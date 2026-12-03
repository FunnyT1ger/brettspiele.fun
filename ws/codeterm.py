#!/usr/bin/env python3
"""Claude-Code-Webterminal für brettspiele.fun (/code).

Eigenständiger asyncio-Server ohne Fremdpakete, der pro autorisiertem
WebSocket-Client eine Claude-Code-CLI in einem PTY startet und die Rohbytes
durchreicht (Browser-Seite: xterm.js unter /code/).

Sicherheitsmodell:
  - Läuft als eigener, unprivilegierter Unix-User (claudecode) — getrennt vom
    Relay (www-data), kein Zugriff auf Webroot oder Relay-Daten.
  - Autorisierung: Das Session-Cookie des Browsers wird per HTTP an den Relay
    (/api/auth/me) weitergereicht; nur isAdmin oder caps.ai bekommen ein PTY.
    So braucht dieser Prozess keinerlei Lesezugriff auf sessions/users.json.
  - Same-Origin-Schutz: Ist ein Origin-Header vorhanden, muss dessen Host zum
    Host-Header passen (Cross-Site-WebSocket-Hijacking).
  - Limits: max. gleichzeitige Sitzungen + Idle-Timeout (keine Ein-/Ausgabe).
  - Pro Site-User ein eigenes HOME unter USERS_DIR/<username>/ — dadurch hat
    jeder Nutzer seinen EIGENEN Claude-Login (~/.claude bleibt getrennt, im
    Terminal einfach /login ausführen) und ein eigenes Arbeitsverzeichnis.
    Achtung: Unix-seitig läuft alles als derselbe User (claudecode); die
    Trennung ist Komfort/Credential-Isolation, keine harte Sandbox-Grenze.

Protokoll (nach dem WS-Handshake):
  Client → Server (Textframes, JSON):
    {"t":"input","d":"<utf8>"}        Tastatureingabe
    {"t":"resize","cols":C,"rows":R}  Terminalgröße
    {"t":"ping"}                      Keepalive (zählt nicht als Aktivität)
  Server → Client:
    Binärframes                        rohe PTY-Ausgabe
    {"t":"ready"} / {"t":"exit","code":N} / {"t":"denied","reason":"..."}
"""
import asyncio
import base64
import fcntl
import hashlib
import json
import logging
import os
import re
import shlex
import shutil
import signal
import struct
import termios
import threading
import time
import urllib.request
import urllib.error
import uuid
from typing import Dict, Optional
from urllib.parse import urlparse, parse_qs

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_MESSAGE_BYTES = 512 * 1024

BIND = os.environ.get("BRETTSPIELE_CODE_BIND", "127.0.0.1")
PORT = int(os.environ.get("BRETTSPIELE_CODE_PORT", "8788"))
AUTH_URL = os.environ.get("BRETTSPIELE_CODE_AUTH_URL", "http://127.0.0.1:8787/api/me")
# Pro Site-User ein eigenes HOME (eigener Claude-Login + eigenes Workdir).
USERS_DIR = os.environ.get("BRETTSPIELE_CODE_USERS_DIR", os.path.expanduser("~/users"))
# Gemeinsames Startverzeichnis (Testing-Webroot); leer/fehlt → users/<u>/work.
START_DIR = os.environ.get("BRETTSPIELE_CODE_START_DIR", "")
# Live-Webroot: Spiele, die dort existieren, aber nicht registriert sind, sind
# Site-Spiele (nur Admin) — sie können NICHT von Nutzern beansprucht werden.
LIVE_DIR = os.environ.get("BRETTSPIELE_CODE_LIVE_DIR", "/var/www/brettspiele.fun")
CLAUDE_BIN = os.environ.get("BRETTSPIELE_CODE_CLAUDE_BIN", os.path.expanduser("~/.local/bin/claude"))
# Auto-Mode standardmäßig an: Claude Code entscheidet selbst, wann es fragt.
CLAUDE_ARGS = shlex.split(os.environ.get("BRETTSPIELE_CODE_CLAUDE_ARGS", "--permission-mode auto"))
# Höchstzahl gleichzeitig laufender Terminal-Sitzungen (serverweit, über alle
# Konten). 0 = unbegrenzt — dann deckelt nur MemoryMax/TasksMax der Unit.
MAX_SESSIONS = int(os.environ.get("BRETTSPIELE_CODE_MAX_SESSIONS", "0"))
IDLE_TIMEOUT = int(os.environ.get("BRETTSPIELE_CODE_IDLE_TIMEOUT", "900"))
# Wie lange eine Sitzung nach Verbindungsverlust WEITERLÄUFT und zum
# Wieder-Andocken bereitsteht, bevor sie aufgeräumt wird (Nutzerwunsch:
# Verbindung verlieren = Sitzung läuft weiter, Rejoin möglich).
DETACHED_GRACE = int(os.environ.get("BRETTSPIELE_CODE_DETACHED_GRACE", "1800"))
# Harte Höchstlaufzeit einer Sitzung (Nutzerwunsch: spätestens nach einem Tag
# automatisch beenden — praktisch greift ohnehin vorher IDLE_TIMEOUT bzw.
# DETACHED_GRACE).
MAX_SESSION_LIFETIME = int(os.environ.get("BRETTSPIELE_CODE_MAX_LIFETIME", str(86400)))
# Rohausgabe, die pro laufender Sitzung fürs Replay beim Wieder-Andocken
# vorgehalten wird (ungefährer Scrollback — bei Überlauf vorne gekürzt).
OUTPUT_BUFFER_MAX = 256 * 1024
# Gespeicherte Claude-Sitzungen (~/.claude/projects/**.jsonl) nach N Tagen löschen.
SESSION_MAX_AGE_DAYS = int(os.environ.get("BRETTSPIELE_CODE_SESSION_MAX_AGE_DAYS", "1"))
# Feste Verwaltungsbefehle (Deploy/Reset) — liegen bewusst außerhalb von PATH
# und werden ausschließlich über das Dropdown im Frontend ausgelöst.
TOOLS_DIR = os.environ.get("BRETTSPIELE_CODE_TOOLS_DIR", "/opt/brettspiele_fun_ws/bin")
# Sandbox: bwrap (bubblewrap) sperrt die PTY-Sitzung in einen eigenen
# Namensraum. Das ist die ERSTE echte Kernel-Grenze in diesem Terminal — alles
# davor (write_scope_settings, authorize_cmd) sind Werkzeug- bzw.
# Protokollgrenzen, die nur greifen, solange das Kindprogramm mitspielt. Eine
# Shell spielt nicht mit, deshalb läuft sie ausschließlich hier drin.
# Geprüft auf dem Host: läuft als claudecode auch unter NoNewPrivileges=yes,
# trotz kernel.apparmor_restrict_unprivileged_userns=1 (Debian liefert ein
# AppArmor-Profil für bwrap mit).
BWRAP_BIN = os.environ.get("BRETTSPIELE_CODE_BWRAP", "/usr/bin/bwrap")
# Auch Claude-Sitzungen einsperren. Abschaltbar, falls die CLI nach einem
# Update etwas braucht, das in der Sandbox fehlt — dann läuft sie wie früher
# nur mit den Werkzeug-Grenzen (write_scope_settings) weiter.
SANDBOX_CLAUDE = os.environ.get("BRETTSPIELE_CODE_SANDBOX_CLAUDE", "true").lower() in ("1", "true", "yes", "on")
SHELL_BIN = os.environ.get("BRETTSPIELE_CODE_SHELL", "/bin/bash")
# Umfang einer Sitzung: ein Spiel (Slug) oder die ganze Testumgebung.
SITE_TARGET = "site"
# Testwerkzeug (rein lesend, liegt im PATH) und der Stop-Hook, der es nach jeder
# Antwort automatisch auf das Spiel der Sitzung anwendet. Leer = keine Automatik.
TEST_BIN = os.environ.get("BRETTSPIELE_CODE_TEST_BIN", "")
TEST_HOOK = os.environ.get("BRETTSPIELE_CODE_TEST_HOOK", "")
# Hilfsskripte und Browser des Testwerkzeugs (npm-Projekt unter /opt).
TEST_DIR = os.environ.get("BRETTSPIELE_CODE_TEST_DIR", "")
TEST_HOOK_TIMEOUT = int(os.environ.get("BRETTSPIELE_CODE_TEST_HOOK_TIMEOUT", "300"))
# `brettspiele-model`: baut 3D-Modelle im Format des Studios aus einer
# Beschreibung — Claudes Gegenstück zum Zusammenklicken im Studio. Liegt wie das
# Testwerkzeug im PATH und nutzt dessen Browser. Leer = nicht installiert.
MODEL_BIN = os.environ.get("BRETTSPIELE_CODE_MODEL_BIN", "")
# „Bald verfügbar"-Schalter: setzt comingSoon in games/<spiel>/game.json der
# Testumgebung. Liegt wie das Testwerkzeug im PATH. Leer = nicht installiert.
SOON_BIN = os.environ.get("BRETTSPIELE_CODE_SOON_BIN", "")
# Datei-Upload ins Arbeitsverzeichnis der Sitzung (Screenshots o.ä. für Claude).
# Landet in einem versteckten Unterordner, den der Deploy ausklammert — hochgeladene
# Dateien gehen also nie live, sind aber für die Sitzung direkt lesbar.
UPLOAD_DIR_NAME = ".uploads"
# 0 = keine Obergrenze (Nutzerwunsch 2026-09-25). Der Rumpf wird dafür in
# Stücken direkt in die Datei geschrieben und NIE komplett im Speicher
# gehalten — sonst würde ein großer Upload am MemoryMax der Unit sterben und
# alle Sitzungen mitnehmen.
UPLOAD_MAX_BYTES = int(os.environ.get("BRETTSPIELE_CODE_UPLOAD_MAX", str(12 * 1024 * 1024)))
UPLOAD_CHUNK = 1024 * 1024
# Ohne Obergrenze ist die Platte die Grenze — und die teilt sich der Upload mit
# der ganzen Site (nginx, Relay, Nutzerdaten). Diese Reserve bleibt immer frei;
# ein Upload, der sie anknabbern würde, wird abgelehnt statt den Server zu
# füllen. 0 = auch das aus.
UPLOAD_MIN_FREE_BYTES = int(os.environ.get("BRETTSPIELE_CODE_UPLOAD_MIN_FREE", str(2 * 1024 * 1024 * 1024)))
# Kein Gesamt-Timeout mehr (ein 3-GB-Upload darf dauern), aber jedes Stück muss
# innerhalb dieser Zeit kommen — eine tote Verbindung hängt so nicht ewig.
UPLOAD_STALL_TIMEOUT = int(os.environ.get("BRETTSPIELE_CODE_UPLOAD_STALL", "120"))
UPLOAD_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".svg",
    ".txt", ".md", ".json", ".csv", ".log", ".xml", ".yml", ".yaml", ".pdf",
    # 3D-Material (Nutzerwunsch 2026-08-23): Blender-Quelldateien und die
    # gängigen Exportformate. Die Quelldateien sind reines Arbeitsmaterial —
    # .uploads/ wird nie deployt; ins Spiel gehört ein glTF-/GLB-Export.
    ".blend", ".blend1", ".glb", ".gltf", ".obj", ".mtl", ".fbx", ".stl", ".dae",
    # USD (Nutzerwunsch 2026-10-22): .usdz von Apple/Reality Composer, dazu die
    # einzelnen USD-Schichten (Text .usda, binär .usdc, beides als .usd).
    ".usdz", ".usd", ".usda", ".usdc",
    # Archive (Nutzerwunsch 2026-09-25): ein glTF-Export besteht oft aus
    # mehreren Dateien (.gltf + .bin + Texturen), die nur zusammen etwas
    # ergeben. Entpackt wird in der Sitzung, nicht hier — .uploads/ wird nie
    # deployt, und die Sandbox begrenzt, wohin Claude schreiben kann.
    ".zip",
}
# Archive, auf die der Systemprompt eigens hinweist (entpacken + herauskopieren).
ARCHIVE_EXTS = {".zip"}
# Blender-Quelldateien kann auf dem Server kein Werkzeug öffnen (blender ist
# nicht installiert) — dafür gibt es einen eigenen Hinweis im Systemprompt.
BLENDER_EXTS = {".blend", ".blend1"}
# Langzeitgedächtnis je Spiel. Claude Code liest CLAUDE.md aus dem Arbeits-
# verzeichnis beim Start jeder Sitzung automatisch ein; weil das Arbeits-
# verzeichnis der Spielordner IST, bekommt so jedes Spiel sein eigenes,
# dauerhaftes Gedächtnis. Deploy und Zurücksetzen klammern die Datei aus,
# sie bleibt also in der Testumgebung liegen und geht nie live.
GAME_MEMORY_FILE = "CLAUDE.md"

SESSION_ID_RE = re.compile(r"^[0-9a-fA-F-]{8,64}$")
GAME_SLUG_RE = re.compile(r"^[a-z0-9_-]{1,64}$")
# Verwaltbare Spiele (Archivieren/Löschen): ohne Unterstrich — so kann weder
# eine Vorlage (_template*) noch ein anderer Sonderordner getroffen werden.
MANAGED_SLUG_RE = re.compile(r"^[a-z0-9-]{1,64}$")
# Kopiervorlagen für neue Spiele liegen als games/_template* in der
# Testumgebung. Sie sind KEINE Spiele: nicht in der Spieleliste, nicht deploybar.
TEMPLATE_PREFIX = "_template"
# Namen, die die Deploy-/Reset-Knöpfe als Schlüsselwort benutzen.
RESERVED_SLUGS = {"all", "site", "sync", "catalog", "modelle"}
# Root-Runner (brettspiele-deploy-run) über denselben Path-Trigger wie der
# Deploy: Archivieren/Löschen müssen auch den Live-Stand treffen, und der
# gehört root.
DEPLOY_TRIGGER = os.environ.get("BRETTSPIELE_CODE_DEPLOY_TRIGGER", os.path.expanduser("~/.deploy-request"))
DEPLOY_LOG = os.environ.get("BRETTSPIELE_CODE_DEPLOY_LOG", os.path.expanduser("~/.deploy.log"))
ROOT_ACTION_TIMEOUT = int(os.environ.get("BRETTSPIELE_CODE_ROOT_ACTION_TIMEOUT", "120"))
# Lizenzwahl beim Anlegen. Nur feste SPDX-Kennungen — der Wert landet in
# game.json und im Lizenz-Footer, freie Eingaben wären dort Wildwuchs.
LEGAL_PENDING_TEXT = ("Veröffentlichen ist gesperrt, bis du der aktuellen Fassung der Nutzungs- bzw. "
                      "Beitragsbedingungen zustimmst — unter brettspiele.fun/account/ (dort steht auch, was sich geändert hat).")
LICENSE_CODE_CHOICES = ("LicenseRef-All-Rights-Reserved", "MIT", "Apache-2.0",
                        "GPL-3.0-or-later", "AGPL-3.0-or-later")
LICENSE_CONTENT_CHOICES = ("LicenseRef-All-Rights-Reserved", "CC-BY-4.0", "CC-BY-SA-4.0",
                           "CC-BY-NC-4.0", "CC0-1.0")
UPLOAD_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
# 3D-Modelle aus dem Studio (/studio/3d/). Anders als Uploads sind sie Teil des
# Spiels: sie liegen sichtbar in games/<spiel>/models/ und gehen mit dem Spiel
# live. Je Modell eine .glb (die Bearbeitungsdaten des Studios stecken als
# "extras" mit drin — eine Datei, nichts kann auseinanderlaufen) und ein
# Vorschaubild gleichen Namens.
MODEL_DIR_NAME = "models"
MODEL_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
# Keine feste Obergrenze je Modell (0): sie richtet sich nach dem freien Platz
# auf der Platte — wie beim Datei-Upload bleibt UPLOAD_MIN_FREE_BYTES unangetastet.
# Ein Wert > 0 setzt wieder eine feste Grenze. Der Rumpf wird am Stück gelesen,
# deshalb gilt in jedem Fall die Decke MODEL_CEILING_BYTES (deutlich unter
# MemoryMax der Unit).
MODEL_MAX_BYTES = int(os.environ.get("BRETTSPIELE_CODE_MODEL_MAX", "0"))
MODEL_CEILING_BYTES = int(os.environ.get("BRETTSPIELE_CODE_MODEL_CEILING", str(256 * 1024 * 1024)))
MODEL_THUMB_MAX_BYTES = 512 * 1024
MODEL_MAX_PER_GAME = int(os.environ.get("BRETTSPIELE_CODE_MODEL_MAX_COUNT", "100"))
# Schlüssel der Bearbeitungsdaten in den glTF-"extras" — daran erkennt die
# Liste, ob das Studio ein Modell wieder öffnen kann.
MODEL_SOURCE_KEY = "brettspieleStudio"
# Modell-Sammlung: 3D-Modelle gehören nicht mehr einem Spiel, sondern liegen
# gemeinsam unter <Testumgebung>/modelle/<name>.glb (+ .png). Spiele binden sie
# von dort ein (../../modelle/<name>.glb) statt eine Kopie zu halten — eine
# Änderung im Studio ist damit in jedem Spiel sichtbar, das das Modell benutzt.
# Die Gruppe ist ein Etikett in der Begleitdatei und steckt bewusst NICHT im
# Pfad: umsortieren darf kein Spiel brechen. Dort steht auch, wer ein Modell
# angelegt hat — ändern und löschen darf nur diese Person (und wer ohnehin
# alles bearbeiten darf).
LIB_DIR_NAME = "modelle"
LIB_META_NAME = ".sammlung.json"
LIB_MAX_MODELS = int(os.environ.get("BRETTSPIELE_CODE_LIBRARY_MAX_COUNT", "2000"))
LIB_GROUP_MAX = 40
LIB_TITLE = "Modell-Sammlung"
lib_meta_lock = threading.Lock()    # Speichern läuft in Arbeits-Threads
# Modell-Werkstatt: die Claude-Sitzung, der man im 3D-Studio Aufträge zu einem
# Modell gibt. Sie läuft im EIGENEN HOME des Nutzers, die Sammlung sieht sie nur
# lesend. Was sie fertig hat, legt sie nach <Werkstatt>/fertig/<name>.glb; von
# dort übernimmt es dieser Dienst in die Sammlung (adopt_workshop) — mit
# derselben Besitzer-Prüfung wie beim Speichern aus dem Studio. So gilt „nur
# wer es angelegt hat" auch dann, wenn Claude die Datei schreibt: alle
# Sitzungen laufen unter einer Unix-Kennung, ein gemeinsam beschreibbarer
# Sammlungsordner könnte das nicht durchsetzen.
LIB_TARGET = "modelle"
# Werkstatt-Sitzungen zählen nicht gegen MAX_SESSIONS: sonst blockieren zwei
# offene Spiel-Terminals die Eingabe im Studio (und umgekehrt). Sie haben ein
# eigenes Kontingent, und je Konto gibt es höchstens eine — eine zweite
# Verbindung dockt an die laufende an.
MAX_WORKSHOPS = int(os.environ.get("BRETTSPIELE_CODE_MAX_WORKSHOPS", "2"))
WORKSHOP_DIR_NAME = "werkstatt"
WORKSHOP_OUT = "fertig"
WORKSHOP_REJECTED = "abgelehnt"
WORKSHOP_MARKS = "markierung"
WORKSHOP_MARK_MAX_BYTES = 6 * 1024 * 1024
WORKSHOP_MARK_KEEP = 12
MODEL_KINDS = {"glb": ".glb", "png": ".png"}
# Karten-Editor des Studios (/studio/karten/). Karten sind JavaScript-Dateien
# games/<spiel>/maps/<karte>/<karte>.js, die sich in window.WB_MAPS eintragen
# (Format von Warbound Atlas). Der Editor ändert nur vorhandene Karten und
# schickt die ganze Datei zurück; hier wird geprüft, gesichert und ersetzt.
MAP_DIR_NAME = "maps"
MAP_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")
MAP_MAX_BYTES = int(os.environ.get("BRETTSPIELE_CODE_MAP_MAX", str(4 * 1024 * 1024)))
NODE_BIN = shutil.which("node") or ""
MAP_MAX_PER_GAME = int(os.environ.get("BRETTSPIELE_CODE_MAP_MAX_COUNT", "30"))
# Vorlagen-Bilder zum Nachzeichnen einer Karte. Sie sind Arbeitsmaterial und
# liegen deshalb im nie ausgelieferten .uploads/ — der Editor holt sie über
# den Daemon, nicht über nginx.
BACKDROP_DIR = "karten-vorlagen"
BACKDROP_MAX_BYTES = int(os.environ.get("BRETTSPIELE_CODE_BACKDROP_MAX", str(24 * 1024 * 1024)))
BACKDROP_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp"}
# Ton-Studio (/studio/ton/). Wie die Modelle sind Töne Teil des Spiels und
# liegen sichtbar in games/<spiel>/sounds/: je Ton eine Beschreibung
# <name>.json (Effekte und Musik stecken dort als Rezept drin und werden im
# Spiel von /assets/sounds/studio-sound.js erzeugt) und — bei Effekten,
# Aufnahmen und hochgeladenen Dateien — eine Audiodatei gleichen Namens.
SOUND_DIR_NAME = "sounds"
SOUND_NAME_RE = MODEL_NAME_RE
SOUND_SOURCE_KEY = "brettspieleStudio"
SOUND_KINDS = ("sfx", "music", "clip", "speech")
SOUND_AUDIO_TYPES = (".wav", ".mp3", ".ogg", ".m4a", ".webm")
SOUND_MAX_BYTES = int(os.environ.get("BRETTSPIELE_CODE_SOUND_MAX", str(16 * 1024 * 1024)))
SOUND_JSON_MAX_BYTES = 512 * 1024
SOUND_MAX_PER_GAME = int(os.environ.get("BRETTSPIELE_CODE_SOUND_MAX_COUNT", "200"))
# Spielbretter aus dem Brett-Editor des Studios (/studio/brett/): Rundweg mit
# Abzweigen, Feldarten und Gelände, je Brett eine Beschreibung
# games/<spiel>/boards/<name>.json. Daneben pflegt der Daemon boards/index.json
# — ein Spiel kann keinen Ordner auflisten, die Kartenwahl in seiner Lobby
# liest diese Liste. Den Ordner legt das Spiel selbst an: nur Spiele, die
# solche Bretter laden können, bekommen den Editor angeboten.
BOARD_DIR_NAME = "boards"
BOARD_INDEX = "index"
BOARD_JSON_MAX_BYTES = 256 * 1024
BOARD_MAX_PER_GAME = int(os.environ.get("BRETTSPIELE_CODE_BOARD_MAX_COUNT", "40"))
BOARD_GRID_MAX = 48             # Raster höchstens 48 × 48 Zellen
BOARD_LOOP_MAX = 160            # Felder des Rundwegs
BOARD_BRANCH_MAX = 24
BOARD_TERRAIN_MAX = 1500
BOARD_TILE_TYPES = ("blue", "red", "event", "item")
BOARD_KIND_RE = re.compile(r"^[a-z][a-z0-9-]{0,23}$")
# Arenen aus dem Arena-Editor des Studios (/studio/arena/): Karten für einzelne
# Minispiele bzw. Strecken — ein Feld mit Hindernissen, ein Raster oder eine
# Strecke aus Wegpunkten. Je Karte games/<spiel>/arenas/<name>.json, daneben
# führt der Daemon arenas/index.json (daraus wählt das Spiel). Was ein Spiel an
# Arenen kennt, beschreibt es selbst in arenas/schema.json; die legt — wie den
# Ordner — das Spiel an, der Editor liest sie nur.
ARENA_DIR_NAME = "arenas"
ARENA_INDEX = "index"
ARENA_SCHEMA = "schema"
ARENA_JSON_MAX_BYTES = 128 * 1024
ARENA_MAX_PER_GAME = int(os.environ.get("BRETTSPIELE_CODE_ARENA_MAX_COUNT", "120"))
ARENA_KINDS = ("field", "grid", "track")
ARENA_ITEM_MAX = 120            # Hindernisse auf einem Feld
ARENA_GRID_MAX = 48             # Raster höchstens 48 × 48 Zellen
ARENA_POINT_MAX = 64            # Wegpunkte einer Strecke
ARENA_COORD_MAX = 10000.0       # Betrag jeder Koordinate / jedes Zahlenwerts
# Was eine Strecke außer Wegpunkten und opts haben darf: Objekte (wie beim Feld),
# Abschnitte ab einem Wegpunkt, Farben und die Größe der Spielfläche.
ARENA_TRACK_KEYS = {"kind", "points", "opts", "items", "sections", "colors", "size"}
ARENA_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
ARENA_KEY_RE = re.compile(r"^[a-z][a-zA-Z0-9]{0,23}$")
ARENA_ROW_RE = re.compile(r"^[.#A-Za-z0-9]+$")


def build_command(msg: dict):
    """Übersetzt eine Dropdown-Auswahl in ein festes Kommando. Nur die hier
    definierten Aktionen sind möglich — keine freie Terminal-Eingabe."""
    name = str(msg.get("name") or "")
    target = str(msg.get("target") or "all")
    if target != "all" and not GAME_SLUG_RE.match(target):
        return None, None
    deploy = os.path.join(TOOLS_DIR, "brettspiele-deploy")
    reset = os.path.join(TOOLS_DIR, "brettspiele-testing-reset")
    game_arg = [] if target == "all" else [target]
    label = ("ganze Site" if target == "all" else
             "Site-Dateien, ohne Spiele" if target == SITE_TARGET else f"Spiel „{target}“")
    if name == "deploy-dry":
        return [deploy] + game_arg, f"Deploy-Dry-Run ({label})"
    if name == "deploy":
        return [deploy] + game_arg + ["--yes"], f"Deploy → live ({label})"
    if name == "reset":
        if target == "all":
            return [reset, "--yes"], "Testing vom Live-Stand zurücksetzen"
        if target == "site":
            # Nur gemeinsame Site-Dateien (ohne games/) — z.B. nach Ansible-Deploy.
            return [reset, "site", "--yes"], "Site-Dateien in Testing vom Live-Stand aktualisieren"
        return [reset, target, "--yes"], f"{label} vom Live-Stand zurücksetzen"
    return None, None


def command_in_session_scope(session, msg: dict) -> str:
    """Bindet Deploy/Reset an das Spiel, mit dem die Sitzung geöffnet wurde.

    Zweite, sitzungsbezogene Schranke zusätzlich zu authorize_cmd (das nur die
    Kontorechte prüft): eine Sitzung für Spiel A kann Spiel B nicht anfassen,
    selbst wenn der Nutzer beide besitzt. Site-weite Aktionen („all"/„site")
    bleiben davon unberührt — sie sind über authorize_cmd Admins vorbehalten.
    Rückgabe: Fehlertext oder ""."""
    target = str(msg.get("target") or "all")
    if target in ("all", "site"):
        return ""
    # Eine Seiten-Sitzung umfasst die ganze Testumgebung, also auch jedes
    # einzelne Spiel darin — die Spielbindung unten gilt für sie nicht.
    if session.target == SITE_TARGET:
        return ""
    if not session.target:
        return "Diese Sitzung ist keinem Spiel zugeordnet — bitte das Terminal für ein Spiel öffnen."
    if target != session.target:
        return (f"Diese Sitzung ist auf das Spiel „{session.target}“ begrenzt — "
                f"für „{target}“ bitte ein eigenes Terminal öffnen.")
    return ""


def authorize_cmd(msg: dict, auth: dict):
    """Prüft, ob der Nutzer die Dropdown-Aktion ausführen darf.

    Nutzer dürfen nur ihre eigenen bzw. vom Admin freigegebenen Spiele
    deployen/zurücksetzen; Admins alles. Rückgabe: (fehlertext, claim_slug) —
    claim_slug != None bedeutet: das Spiel ist noch unregistriert und muss vor
    dem Deploy für den Nutzer beansprucht werden (Erstellerschaft merken).
    """
    name = str(msg.get("name") or "")
    target = str(msg.get("target") or "all")
    if name == "deploy" and auth.get("legalRestricted"):
        return (LEGAL_PENDING_TEXT, None)
    # Gilt auch für Admins: eine Vorlage ist kein Spiel, und ein archiviertes
    # Spiel ist absichtlich offline — ein Deploy würde es wieder ausliefern.
    if name == "deploy" and target not in ("all", "site"):
        if is_template_slug(target):
            return "Vorlagen werden nicht veröffentlicht.", None
        if game_is_archived(target):
            return f"„{target}“ ist archiviert — erst in der Spielauswahl reaktivieren, dann deployen.", None
    if auth.get("isAdmin"):
        return None, None
    # Das Seiten-Recht (caps.site) schließt die site-weiten Aktionen ein — ohne
    # sie könnte man die ganze Seite zwar bearbeiten, aber nichts davon
    # veröffentlichen. Wer es hat, ist bewusst mit Admin-Wirkung ausgestattet.
    # Alles auf einmal (Site + sämtliche Spiele-Arbeitsstände) bleibt Admins
    # vorbehalten; das Seiten-Recht stellt mit „site" nur die Site-Dateien live.
    if auth.get("canSite"):
        if name == "deploy" and target == "all":
            return "Alles auf einmal live stellen dürfen nur Admins — mit Seiten-Recht: „Site deployen“ (ohne Spiele).", None
        return None, None
    if target == "all":
        return "Nur Admins dürfen die ganze Site deployen/zurücksetzen.", None
    if name == "reset" and target == "site":
        # Site-Dateien aktualisieren (ohne games/) ist für alle Terminal-Nutzer
        # erlaubt — es berührt keine Spiel-Arbeitsstände anderer.
        return None, None
    if target == "site":
        # "site" ist als Schlüsselwort (Site-Dateien ohne Spiele) reserviert —
        # kein Spielname.
        if name in ("deploy", "deploy-dry"):
            return "Die Site-Dateien dürfen nur Admins und Nutzer mit Seiten-Recht live stellen.", None
        return "„site“ ist ein reservierter Name und kein Spiel.", None
    mine = set(auth.get("projects") or [])
    if target in mine:
        return None, None
    taken = set(auth.get("projectsOther") or [])
    if target in taken:
        return f"Kein Zugriff auf „{target}“ — das Spiel gehört einem anderen Nutzer (Freigabe beim Admin anfragen).", None
    if live_game_exists(target):
        # Live, aber unregistriert = Site-Spiel (z. B. die bestehenden Spiele).
        return f"Kein Zugriff auf „{target}“ — Site-Spiel (nur Admins; Freigabe beim Admin anfragen).", None
    # Unregistriertes (neues) Spiel: Dry-Run frei, beim echten Deploy wird es
    # dem Nutzer zugeordnet (Erstellerschaft → Community-Spiel im Katalog).
    if name == "deploy-dry":
        return None, None
    if name == "deploy":
        return None, target
    return f"„{target}“ ist noch keinem Nutzer zugeordnet — erst deployen (dabei wird es dir zugeordnet).", None

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("brettspiele-code")

# Laufende PTY-Sitzungen, entkoppelt von der WebSocket-Verbindung: Schlüssel =
# zufällige attach-ID. Verliert der Client die Verbindung, läuft die Sitzung
# hier weiter; ein neuer WS-Client kann per ?attach=<id> wieder andocken.
live_sessions: Dict[str, "LiveSession"] = {}


# --------------------------------------------------------------------------
# Minimaler HTTP-/WebSocket-Unterbau (gleiche Machart wie relay.py).
# --------------------------------------------------------------------------

async def read_http_headers(reader: asyncio.StreamReader) -> Dict[str, str]:
    raw = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=10)
    lines = raw.decode("latin-1").split("\r\n")
    headers: Dict[str, str] = {":request": lines[0]}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    return headers


async def send_http(writer: asyncio.StreamWriter, status: int, text: str):
    reasons = {200: "OK", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden",
               404: "Not Found", 409: "Conflict", 413: "Payload Too Large", 500: "Internal Server Error",
               503: "Service Unavailable"}
    body = text.encode("utf-8")
    head = (
        f"HTTP/1.1 {status} {reasons.get(status, 'Error')}\r\n"
        "Content-Type: application/json; charset=utf-8\r\n"
        f"Content-Length: {len(body)}\r\n"
        "Connection: close\r\n\r\n"
    )
    writer.write(head.encode("ascii") + body)
    await writer.drain()


async def accept_websocket(writer: asyncio.StreamWriter, headers: Dict[str, str]) -> bool:
    key = headers.get("sec-websocket-key")
    if not key or headers.get("upgrade", "").lower() != "websocket":
        await send_http(writer, 400, '{"ok":false,"error":"bad_request"}')
        return False
    accept = base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()
    writer.write((
        "HTTP/1.1 101 Switching Protocols\r\n"
        "Upgrade: websocket\r\n"
        "Connection: Upgrade\r\n"
        f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
    ).encode("ascii"))
    await writer.drain()
    return True


async def read_frame(reader: asyncio.StreamReader):
    head = await reader.readexactly(2)
    b1, b2 = head[0], head[1]
    opcode = b1 & 0x0F
    masked = bool(b2 & 0x80)
    length = b2 & 0x7F
    if length == 126:
        length = struct.unpack("!H", await reader.readexactly(2))[0]
    elif length == 127:
        length = struct.unpack("!Q", await reader.readexactly(8))[0]
    if length > MAX_MESSAGE_BYTES:
        raise ValueError(f"message too large: {length}")
    mask = await reader.readexactly(4) if masked else b""
    payload = await reader.readexactly(length) if length else b""
    if masked:
        payload = bytes(byte ^ mask[i % 4] for i, byte in enumerate(payload))
    return opcode, payload


def encode_frame(opcode: int, payload: bytes = b"") -> bytes:
    length = len(payload)
    if length < 126:
        header = bytes([0x80 | opcode, length])
    elif length < (1 << 16):
        header = bytes([0x80 | opcode, 126]) + struct.pack("!H", length)
    else:
        header = bytes([0x80 | opcode, 127]) + struct.pack("!Q", length)
    return header + payload


# --------------------------------------------------------------------------
# Autorisierung über den Relay (Session-Cookie → /api/auth/me).
# --------------------------------------------------------------------------

def check_auth_blocking(cookie: str) -> dict:
    req = urllib.request.Request(AUTH_URL, headers={"Cookie": cookie, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    user = data.get("user") or {}
    caps = user.get("caps") or {}
    # PTY bekommt, wer Admin ist ODER ein vergebenes Recht hat: KI-Erstellung
    # (caps.ai), Ersteller (caps.creator) oder das Seiten-Recht (caps.site).
    # Der Zugriff bleibt trotzdem auf die eigenen/freigegebenen Spieleordner
    # beschränkt (Symlink-Arbeitsbereich + authorize_cmd prüft Deploy-Rechte
    # frisch). Das Seiten-Recht zählt hier für sich allein: wer die Seite
    # bearbeiten darf, braucht das Terminal — es ist der einzige Weg, in die
    # Testumgebung zu schreiben (Seiten-Sitzung, siehe canSite unten).
    allowed = bool(data.get("authenticated")) and (
        bool(user.get("isAdmin")) or bool(caps.get("ai")) or bool(caps.get("creator"))
        or bool(caps.get("site"))
    )
    # 2FA-Pflicht für Terminal-Nutzer: ohne hinterlegte 2FA kein PTY.
    reason = ""
    if allowed and user.get("twofaRequired"):
        allowed = False
        reason = "twofa_required"
    return {
        "allowed": allowed,
        "username": user.get("username", ""),
        "reason": reason,
        "isAdmin": bool(user.get("isAdmin")),
        # Seiten-Recht: ganze Testumgebung bearbeiten + site-weit deployen.
        "canSite": bool(user.get("isAdmin")) or bool(caps.get("site")),
        # Vom Relay gepflegt: eigene + freigegebene Spiele bzw. fremd vergebene.
        "projects": list(user.get("projects") or []),
        # Davon nur die EIGENEN — Archivieren/Löschen bleibt dem Besitzer.
        "projectsOwned": list(user.get("projectsOwned") or []),
        # Rechtstexte, deren aktueller Fassung noch nicht zugestimmt wurde. Dann
        # gilt die alte Fassung weiter, veröffentlichen geht aber nicht
        # (Nutzungsbedingungen Abschnitt 11) — kein neues Spiel, kein Deploy.
        "legalRestricted": list(((user.get("legal") or {}).get("restricted")) or []),
        "projectsOther": list(user.get("projectsOther") or []),
    }


def claim_project_blocking(cookie: str, slug: str) -> dict:
    """Registriert ein bisher unbeanspruchtes Spiel für den Nutzer (Relay prüft
    Session-Cookie + Rechte selbst). Wird vor dem ersten echten Deploy gerufen."""
    url = AUTH_URL.rsplit("/api/", 1)[0] + "/api/projects/claim"
    payload = json.dumps({"slug": slug}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, method="POST", headers={
        "Cookie": cookie, "Content-Type": "application/json", "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            return json.loads(exc.read().decode("utf-8"))
        except Exception:
            return {"ok": False, "error": f"http_{exc.code}"}
    except (urllib.error.URLError, json.JSONDecodeError, TimeoutError, OSError) as exc:
        return {"ok": False, "error": str(exc)}


def accept_project_terms_blocking(cookie: str, slug: str) -> dict:
    """Rechte-Zusicherung fürs Spiel beim Relay festhalten (Cookie-Auth, das
    Relay prüft die Rechte selbst). Läuft vor jedem echten Deploy."""
    url = AUTH_URL.rsplit("/api/", 1)[0] + "/api/projects/accept-terms"
    payload = json.dumps({"slug": slug, "terms": True}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, method="POST", headers={
        "Cookie": cookie, "Content-Type": "application/json", "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            return json.loads(exc.read().decode("utf-8"))
        except Exception:
            return {"ok": False, "error": f"http_{exc.code}"}
    except (urllib.error.URLError, json.JSONDecodeError, TimeoutError, OSError) as exc:
        return {"ok": False, "error": str(exc)}


def list_testing_games() -> list:
    """Vorhandene Spiel-Verzeichnisse in der Testumgebung (dynamisch — neue
    Spiele erscheinen damit automatisch in den Deploy-/Reset-Dropdowns)."""
    games_dir = os.path.join(START_DIR, "games") if START_DIR else ""
    try:
        entries = os.scandir(games_dir)
    except OSError:
        return []
    out = []
    for e in entries:
        if e.is_dir(follow_symlinks=False) and GAME_SLUG_RE.match(e.name):
            out.append(e.name)
    return sorted(out)


def live_game_exists(slug: str) -> bool:
    return bool(GAME_SLUG_RE.match(slug)) and os.path.isdir(os.path.join(LIVE_DIR, "games", slug))


def is_template_slug(slug: str) -> bool:
    return str(slug or "").startswith(TEMPLATE_PREFIX)


def testing_games_root() -> str:
    return os.path.realpath(os.path.join(START_DIR, "games")) if START_DIR else ""


def read_game_meta(gdir: str) -> dict:
    try:
        with open(os.path.join(gdir, "game.json"), encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def game_is_archived(slug: str) -> bool:
    root = testing_games_root()
    return bool(root) and read_game_meta(os.path.join(root, slug)).get("archived") is True


def _localized(value, lang: str = "de") -> str:
    if isinstance(value, dict):
        return str(value.get(lang) or value.get("en") or next(iter(value.values()), "") or "")
    return str(value or "")


def list_templates() -> list:
    """Vorlagen für den Anlege-Dialog: Ordner games/_template* der Testumgebung
    mit Titel, Kurzbeschreibung und Vorschaubild. Dynamisch — eine neue
    Vorlage erscheint, sobald ihr Ordner existiert."""
    root = testing_games_root()
    # nginx liefert die Testumgebung unter /<letztes Pfadsegment>/ aus
    # (siehe nginx-site.conf.j2 — das Segment MUSS "testing" heißen).
    url_prefix = "/" + os.path.basename(os.path.normpath(START_DIR)) if START_DIR else ""
    out = []
    for slug in list_testing_games():
        if not is_template_slug(slug):
            continue
        gdir = os.path.join(root, slug)
        if not os.path.isfile(os.path.join(gdir, "index.html")):
            continue
        meta = read_game_meta(gdir)
        has_preview = os.path.isfile(os.path.join(gdir, "preview.svg"))
        out.append({
            "id": slug,
            "title": _localized(meta.get("title"))[:60] or slug,
            "subtitle": _localized(meta.get("subtitle"))[:140],
            "preview": f"{url_prefix}/games/{slug}/preview.svg" if (has_preview and url_prefix) else "",
            # Menü und Spielfläche wählt der Dialog getrennt: „rahmen" ist der
            # Menü-Rahmen der Bibliothek (BFRaum, karte/dialog/szene), „tisch"
            # sagt, ob die Vorlage den gemeinsamen 3D-Tisch mitbringt.
            "rahmen": template_rahmen(gdir),
            "tisch": "3d" if os.path.isfile(os.path.join(gdir, "render3d.js")) else "",
        })
    return out


# Menü-Rahmen der gemeinsamen Menü-Bibliothek (assets/menu, BFRaum.start({menu:{rahmen}})).
MENU_RAHMEN = ("karte", "dialog", "szene")
_RAHMEN_RE = re.compile(r"""\brahmen:\s*['"](karte|dialog|szene)['"]""")
# Figurengruppen der Tisch-Bibliothek (assets/tisch3d/tisch3d.js, GRUPPEN) — beim
# Anlegen mit 3D-Tisch wählbar, landen als data-figuren am tisch3d-Skript-Tag.
FIGUREN_GRUPPEN = ("meeple", "charaktere")
_FIGUREN_TAG_RE = re.compile(r'(tisch3d/tisch3d\.js[^"]*" data-figuren=)"[^"]*"')


def clean_figuren(value: str) -> str:
    """„meeple,charaktere“ → „meeple charaktere“; Unbekanntes fällt weg, leer = Vorlage."""
    out = []
    for g in re.split(r"[\s,]+", str(value or "").lower()):
        if g in FIGUREN_GRUPPEN and g not in out:
            out.append(g)
    return " ".join(out)


def template_rahmen(gdir: str) -> str:
    """Menü-Rahmen, den die Vorlage in game.js an BFRaum übergibt ("" = keiner)."""
    try:
        with open(os.path.join(gdir, "game.js"), encoding="utf-8") as fh:
            m = _RAHMEN_RE.search(fh.read())
    except (OSError, UnicodeDecodeError):
        return ""
    return m.group(1) if m else ""


def pick_template(template: str, tisch: str):
    """Menü-Vorlage + Spielfläche aus dem Dialog → (Vorlagen-Ordner, Rahmen) oder None.

    Ohne 3D-Tisch wird die Menü-Vorlage kopiert wie bisher. Mit 3D-Tisch wird
    die 3D-Vorlage kopiert und bekommt den Menü-Rahmen der gewählten
    Menü-Vorlage — Menü und Tisch sind unabhängig voneinander. Rahmen None =
    nichts umstellen."""
    known = {t["id"]: t for t in list_templates()}
    if template and template not in known:
        return None
    if tisch != "3d":
        return template, None
    menu_tpl = known.get(template)
    if not menu_tpl or not menu_tpl["rahmen"]:
        return None          # „Leer" hat kein Bibliotheks-Menü, also auch keine Figurenwahl
    if menu_tpl["tisch"] == "3d":
        return template, None
    base = next((t for t in known.values() if t["tisch"] == "3d" and t["rahmen"]), None)
    if not base:
        return None
    return base["id"], (menu_tpl["rahmen"] if menu_tpl["rahmen"] != base["rahmen"] else None)


def game_status(auth: dict, slug: str) -> str:
    mine = set(auth.get("projects") or [])
    taken = set(auth.get("projectsOther") or [])
    if slug in mine:
        return "mine"
    if slug in taken:
        return "other"            # gehört einem anderen Nutzer
    if live_game_exists(slug):
        return "official"         # live, aber unregistriert → Site-Spiel
    return "unclaimed"            # neu in Testing → beim Deploy zuordenbar


def can_manage_game(auth: dict, slug: str) -> bool:
    """Archivieren/Reaktivieren/Löschen: Admin jedes Spiel, sonst nur der
    BESITZER (Freigegebene dürfen ändern und deployen, aber nicht wegwerfen)
    sowie noch unbeanspruchte Spiele — die darf jeder Terminal-Nutzer ohnehin
    öffnen und leeren, das Löschen verleiht also kein neues Recht."""
    if not MANAGED_SLUG_RE.match(str(slug or "")) or slug in RESERVED_SLUGS:
        return False
    if auth.get("isAdmin"):
        return True
    if slug in set(auth.get("projectsOwned") or []):
        return True
    return game_status(auth, slug) == "unclaimed"


def edits_every_game(auth: dict) -> bool:
    """Darf dieses Konto JEDES Spiel bearbeiten? Admins — und wer das
    Seiten-Recht hat: der kann über eine Seiten-Sitzung ohnehin die ganze
    Testumgebung ändern und alles veröffentlichen (authorize_cmd). Dann sollen
    auch das Studio (Modelle, Töne, Karten, Bretter, Arenen) und das Terminal
    für ein einzelnes Spiel offenstehen, statt den Umweg über die
    Seiten-Sitzung zu erzwingen. Archivieren/Löschen bleibt davon unberührt
    (can_manage_game)."""
    return bool(auth.get("isAdmin")) or bool(auth.get("canSite"))


# Wie der Einzel-Deploy (brettspiele-deploy-run): diese Namen gehen nie live.
DEPLOY_SKIP_DIRS = {".uploads"}
DEPLOY_SKIP_FILES = {"CLAUDE.md"}


def _deploy_tree(root: str, blind: set = None) -> dict:
    """relpath → (Größe, mtime) aller Dateien, die ein Deploy kopieren würde.
    Ordner, die dieser Dienst nicht lesen darf (z. B. tools/ mit 0700 root
    auf Live), landen als relpath in `blind`."""
    out = {}
    def _err(e):
        if blind is not None and getattr(e, "filename", None):
            blind.add(os.path.relpath(e.filename, root))
    for base, dirs, files in os.walk(root, onerror=_err):
        dirs[:] = [d for d in dirs if d not in DEPLOY_SKIP_DIRS]
        for f in files:
            if f in DEPLOY_SKIP_FILES:
                continue
            p = os.path.join(base, f)
            try:
                st = os.lstat(p)
            except OSError:
                continue
            out[os.path.relpath(p, root)] = (st.st_size, int(st.st_mtime))
    return out


def game_sync_state(slug: str):
    """Stimmen Testing und Live eines Spiels überein — und wenn nicht, wo
    liegt der neuere Stand? Der Deploy kopiert mit rsync -a, also samt
    Änderungszeit: gleiche Größe + Zeit heißt „deployt". None = nicht live.

    state: same | testing (Testing neuer, noch nicht deployt) |
           live (Live neuer, z. B. Testing zurückgesetzt) | both."""
    if not live_game_exists(slug):
        return None
    blind = set()
    t = _deploy_tree(os.path.join(testing_games_root(), slug), blind)
    l = _deploy_tree(os.path.join(LIVE_DIR, "games", slug), blind)
    if blind:
        # Unlesbare Ordner auf beiden Seiten ignorieren, sonst zählen sie
        # fälschlich als „nur in Testing“.
        pre = tuple(b + os.sep for b in blind if b != ".")
        t = {k: v for k, v in t.items() if not k.startswith(pre)}
        l = {k: v for k, v in l.items() if not k.startswith(pre)}
    newer_t = newer_l = only_t = only_l = 0
    t_time = l_time = 0
    for rel in set(t) | set(l):
        a, b = t.get(rel), l.get(rel)
        if a == b:
            continue
        if b is None:
            only_t += 1; t_time = max(t_time, a[1])
        elif a is None:
            only_l += 1; l_time = max(l_time, b[1])
        elif a[1] >= b[1]:
            newer_t += 1; t_time = max(t_time, a[1])
        else:
            newer_l += 1; l_time = max(l_time, b[1])
    # Nur live vorhanden heißt meist: in Testing gelöscht, also Testing neuer.
    # Hat Live aber auch neuere Fassungen, ist eher Testing veraltet.
    t_side = newer_t + only_t + (0 if newer_l else only_l)
    l_side = newer_l + (only_l if newer_l else 0)
    state = "same" if not (t_side or l_side) else "both" if (t_side and l_side) \
        else "testing" if t_side else "live"
    return {"state": state, "testingFiles": t_side, "liveFiles": l_side,
            "testingTime": t_time, "liveTime": l_time}


def games_for_user(auth: dict) -> list:
    """Spielliste fürs Dropdown, gefiltert nach Rechten: Admins und Konten mit
    Seiten-Recht sehen alles, Nutzer nur eigene/freigegebene + noch
    unbeanspruchte (neue) Spiele.
    Vorlagen (_template*) sind keine Spiele und fehlen hier für alle."""
    mine = set(auth.get("projects") or [])
    taken = set(auth.get("projectsOther") or [])
    out = []
    for slug in list_testing_games():
        if is_template_slug(slug):
            continue
        if slug in mine:
            status = "mine"
        elif slug in taken:
            status = "other"          # gehört einem anderen Nutzer
        elif live_game_exists(slug):
            status = "official"       # live, aber unregistriert → Site-Spiel
        else:
            status = "unclaimed"      # neu in Testing → beim Deploy zuordenbar
        if edits_every_game(auth) or status in ("mine", "unclaimed"):
            meta = read_game_meta(os.path.join(testing_games_root(), slug))
            lic = meta.get("license") if isinstance(meta.get("license"), dict) else None
            out.append({"id": slug, "status": status,
                        "licenseInfo": license_info(lic),
                        "title": _localized(meta.get("title"))[:60] or slug,
                        "image": game_image_url(slug, meta),
                        "license": ("site" if lic.get("inherit") is not False and lic.get("contribute") is True
                                    else "own") if lic else "",
                        "archived": meta.get("archived") is True,
                        # Für die Studio-Auswahl: gibt es Karten zum Bearbeiten?
                        "maps": count_maps(os.path.join(testing_games_root(), slug)),
                        # … und Spielbretter? None = das Spiel kennt keine.
                        "boards": count_boards(os.path.join(testing_games_root(), slug)),
                        # … und Arenen für Minispiele/Strecken? None = keine.
                        "arenas": count_arenas(os.path.join(testing_games_root(), slug)),
                        "canManage": can_manage_game(auth, slug),
                        # Testing ↔ Live: weicht der Stand ab, und wo ist er neuer?
                        "sync": None if meta.get("archived") is True else game_sync_state(slug)})
    return out


def license_info(lic) -> dict:
    """Lizenzangaben fürs Lizenz-Fenster (nur feste Felder, nichts Freies)."""
    if not isinstance(lic, dict):
        return {"mode": ""}
    mode = "site" if lic.get("inherit") is not False and lic.get("contribute") is True else "own"
    out = {"mode": mode, "holder": clean_holder(lic.get("holder") or ""), "year": str(lic.get("year") or "")[:4]}
    if mode == "own":
        out["code"] = lic.get("code") if lic.get("code") in LICENSE_CODE_CHOICES else LICENSE_CODE_CHOICES[0]
        out["content"] = lic.get("content") if lic.get("content") in LICENSE_CONTENT_CHOICES else LICENSE_CONTENT_CHOICES[0]
    return out


def set_license_block(gdir: str, block: dict) -> None:
    """license-Block in game.json ersetzen, ohne den Rest der Datei neu zu
    formatieren (viele game.json sind von Hand gesetzt). thirdParty des Spiels
    bleibt erhalten — das ist eine Angabe über mitgeliefertes Fremdmaterial,
    keine Lizenzwahl."""
    path = os.path.join(gdir, "game.json")
    try:
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
        data = json.loads(text)
        if not isinstance(data, dict):
            raise ValueError
    except (OSError, ValueError):
        text, data = "", {}
    old = data.get("license") if isinstance(data.get("license"), dict) else {}
    if isinstance(old.get("thirdParty"), list):
        block = {**block, "thirdParty": old["thirdParty"]}
    rendered = json.dumps(block, ensure_ascii=False, indent=2).replace("\n", "\n  ")
    new = None
    m = re.search(r'"license"\s*:\s*', text) if text else None
    if m:
        try:
            _, end = json.JSONDecoder().raw_decode(text, m.end())
            new = text[:m.end()] + rendered + text[end:]
        except ValueError:
            new = None
    elif text.rstrip().endswith("}"):
        body = text.rstrip()[:-1].rstrip()
        sep = "," if data else ""
        new = body + sep + '\n  "license": ' + rendered + "\n}\n"
    if new is not None:
        try:
            parsed = json.loads(new)
            if parsed.get("license") != block or {k: v for k, v in parsed.items() if k != "license"} != \
                    {k: v for k, v in data.items() if k != "license"}:
                new = None
        except ValueError:
            new = None
    if new is None:
        data["license"] = block
        new = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new)


def log_license_blocking(cookie: str, slug: str, block: dict, previous: str) -> dict:
    """Lizenzwahl beim Relay protokollieren (Zeitpunkt, Konto, Wahl)."""
    url = AUTH_URL.rsplit("/api/", 1)[0] + "/api/legal/license-change"
    mode = "site" if block.get("inherit") is not False and block.get("contribute") is True else "own"
    payload = json.dumps({"slug": slug, "license": mode, "holder": block.get("holder", ""),
                          "code": block.get("code", ""), "content": block.get("content", ""),
                          "previous": previous}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, method="POST", headers={
        "Cookie": cookie, "Content-Type": "application/json", "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            return json.loads(exc.read().decode("utf-8"))
        except Exception:
            return {"ok": False, "error": f"http_{exc.code}"}
    except (urllib.error.URLError, json.JSONDecodeError, TimeoutError, OSError) as exc:
        return {"ok": False, "error": str(exc)}


def game_image_url(slug: str, meta: dict) -> str:
    """Kachelbild fürs Spiel aus der Testumgebung (dort liegt der Arbeitsstand,
    auch für nie deployte Spiele). Gleiche Regel wie generate_catalog.py."""
    if not START_DIR:
        return ""
    prefix = "/" + os.path.basename(os.path.normpath(START_DIR))
    gdir = os.path.join(testing_games_root(), slug)
    image = str(meta.get("image") or "").strip()
    if image and "/" in image:
        rel = image.lstrip("./")
        if rel.startswith("games/") and os.path.isfile(os.path.join(os.path.dirname(testing_games_root()), rel)):
            return f"{prefix}/{rel}"
    elif image and os.path.isfile(os.path.join(gdir, image)):
        return f"{prefix}/games/{slug}/{image}"
    for name in ("button.svg", "button.png", "button.webp", "cover.svg", "cover.png", "icon.svg", "icon.png"):
        if os.path.isfile(os.path.join(gdir, name)):
            return f"{prefix}/games/{slug}/{name}"
    return ""


async def check_auth(headers: Dict[str, str]) -> dict:
    cookie = headers.get("cookie", "")
    if not cookie:
        return {"allowed": False, "username": "", "reason": ""}
    try:
        return await asyncio.get_running_loop().run_in_executor(None, check_auth_blocking, cookie)
    except (urllib.error.URLError, json.JSONDecodeError, TimeoutError, OSError) as exc:
        log.warning("auth check failed: %s", exc)
        return {"allowed": False, "username": "", "reason": ""}


def same_origin(headers: Dict[str, str]) -> bool:
    origin = headers.get("origin", "")
    if not origin:
        return True  # Nicht-Browser-Clients senden keinen Origin; Auth greift trotzdem.
    host = (headers.get("host") or "").split(":")[0].lower()
    origin_host = (urlparse(origin).hostname or "").lower()
    return bool(host) and origin_host == host


# --------------------------------------------------------------------------
# PTY-Sitzung
# --------------------------------------------------------------------------

def _child_preexec():
    """Im Kind: eigene Session + das PTY (fd 0) als Controlling TTY, damit
    Ctrl+C/Jobcontrol im Terminal normal funktionieren."""
    os.setsid()
    fcntl.ioctl(0, termios.TIOCSCTTY, 0)


def set_winsize(fd: int, cols: int, rows: int):
    cols = max(20, min(500, int(cols)))
    rows = max(5, min(300, int(rows)))
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


# --------------------------------------------------------------------------
# Gespeicherte Claude-Sitzungen (fürs Wieder-Öffnen per Dropdown + Aufräumen)
# --------------------------------------------------------------------------

def user_home_for(username: str) -> str:
    return os.path.join(USERS_DIR, safe_username(username))


def session_title(path: str) -> str:
    """Kurztitel aus der Session-Datei: bevorzugt der Claude-Summary-Eintrag,
    sonst die erste echte Nutzernachricht. Liest höchstens die ersten Zeilen."""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            fallback = ""
            for _ in range(200):
                line = fh.readline(64 * 1024)
                if not line:
                    break
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if rec.get("type") == "summary" and rec.get("summary"):
                    return " ".join(str(rec["summary"]).split())[:80]
                if not fallback and rec.get("type") == "user":
                    content = (rec.get("message") or {}).get("content")
                    if isinstance(content, list):
                        for blk in content:
                            if isinstance(blk, dict) and blk.get("type") == "text" and blk.get("text"):
                                content = blk["text"]
                                break
                    if isinstance(content, str):
                        text = " ".join(content.split())
                        # Meta-/Kommando-Einträge (<command-name> …) überspringen
                        if text and not text.startswith("<"):
                            fallback = text[:80]
            return fallback
    except OSError:
        return ""


def iter_session_files(user_home: str):
    projects = os.path.join(user_home, ".claude", "projects")
    try:
        proj_dirs = [d for d in os.scandir(projects) if d.is_dir()]
    except OSError:
        return
    for d in proj_dirs:
        try:
            entries = list(os.scandir(d.path))
        except OSError:
            continue
        for f in entries:
            if f.is_file() and f.name.endswith(".jsonl") and SESSION_ID_RE.match(f.name[:-6]):
                yield f


def session_game(cwd: str) -> str:
    """Zu welchem Spiel gehört eine Sitzung? Spiel-Slug, "site" für die ganze
    Testumgebung, sonst "" (Sammel-Arbeitsbereich). Die Spielauswahl zeigt
    gespeicherte Sitzungen damit direkt unter ihrem Spiel."""
    if not cwd:
        return ""
    slug = slug_from_cwd(cwd)
    if slug:
        return slug
    if START_DIR and os.path.realpath(cwd) == os.path.realpath(START_DIR):
        return SITE_TARGET
    return ""


def list_sessions(user_home: str, limit: int = 60) -> list:
    files = []
    for f in iter_session_files(user_home):
        try:
            st = f.stat()
        except OSError:
            continue
        if st.st_size == 0:
            continue
        files.append((st.st_mtime, f))
    files.sort(key=lambda t: -t[0])
    out = []
    for mtime, f in files[:limit]:
        out.append({"id": f.name[:-6], "mtime": int(mtime), "title": session_title(f.path),
                    "game": session_game(_session_file_cwd(f.path))})
    return out


def find_session_file(user_home: str, session_id: str) -> bool:
    if not SESSION_ID_RE.match(session_id or ""):
        return False
    return any(f.name[:-6] == session_id for f in iter_session_files(user_home))


def session_cwd(user_home: str, session_id: str) -> str:
    """Liest das Arbeitsverzeichnis, in dem eine gespeicherte Sitzung lief
    (Claude schreibt `cwd` in seine JSONL-Records). Nötig, damit
    `claude --resume` die Sitzung wiederfindet: der Projektordner ergibt sich
    aus dem cwd — startet man claude woanders, ist die Sitzung „nicht gefunden".
    """
    if not SESSION_ID_RE.match(session_id or ""):
        return ""
    for f in iter_session_files(user_home):
        if f.name[:-6] == session_id:
            return _session_file_cwd(f.path)
    return ""


def _session_file_cwd(path: str) -> str:
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            for _ in range(50):
                line = fh.readline(64 * 1024)
                if not line:
                    break
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    continue
                cwd = rec.get("cwd")
                if isinstance(cwd, str) and cwd:
                    return cwd
    except OSError:
        return ""
    return ""


def cwd_within_allowed(cwd: str, user_home: str) -> bool:
    """Nur Verzeichnisse innerhalb der Testumgebung oder des eigenen HOME als
    Resume-cwd zulassen (defensiv, obwohl der Pfad aus der eigenen Sitzung stammt)."""
    if not cwd:
        return False
    rp = os.path.realpath(cwd)
    roots = []
    if START_DIR:
        roots.append(os.path.realpath(START_DIR))
    roots.append(os.path.realpath(user_home))
    return any(rp == r or rp.startswith(r + os.sep) for r in roots)


def slug_from_cwd(cwd: str) -> str:
    """Spiel-Slug ableiten, wenn cwd ein Spielordner der Testumgebung ist
    (für die Deploy-Buttons beim Fortsetzen einer Sitzung)."""
    games_root = os.path.realpath(os.path.join(START_DIR, "games")) if START_DIR else ""
    if not games_root:
        return ""
    rp = os.path.realpath(cwd)
    if rp.startswith(games_root + os.sep):
        slug = rp[len(games_root) + 1:].split(os.sep)[0]
        return slug if GAME_SLUG_RE.match(slug) else ""
    return ""


async def cleanup_sessions_loop():
    """Löscht gespeicherte Sitzungen, die älter als SESSION_MAX_AGE_DAYS sind
    (Nutzerwunsch: nach einem Monat weg). Läuft alle 6 Stunden."""
    while True:
        try:
            cutoff = time.time() - SESSION_MAX_AGE_DAYS * 86400
            removed = 0
            try:
                user_dirs = [d for d in os.scandir(USERS_DIR) if d.is_dir()]
            except OSError:
                user_dirs = []
            for user_dir in user_dirs:
                for f in list(iter_session_files(user_dir.path) or []):
                    try:
                        if f.stat().st_mtime < cutoff:
                            os.unlink(f.path)
                            removed += 1
                    except OSError:
                        continue
                # leere Projektverzeichnisse gleich mit entsorgen
                projects = os.path.join(user_dir.path, ".claude", "projects")
                try:
                    for d in os.scandir(projects):
                        if d.is_dir() and not os.listdir(d.path):
                            os.rmdir(d.path)
                except OSError:
                    pass
            if removed:
                log.info("session cleanup: %d Datei(en) älter als %d Tage gelöscht", removed, SESSION_MAX_AGE_DAYS)
        except Exception as exc:
            log.warning("session cleanup error: %s", exc)
        await asyncio.sleep(6 * 3600)


def safe_username(username: str) -> str:
    """Benutzername → sicherer Verzeichnisname. Der Relay erlaubt ohnehin nur
    [a-zA-Z0-9_.-]{3,32}, hier trotzdem defensiv filtern."""
    cleaned = "".join(ch for ch in str(username or "").lower() if ch.isalnum() or ch in ("-", "_", "."))
    cleaned = cleaned.strip(".")
    return cleaned[:32]


_STARTER_HTML = """<!doctype html>
<html lang="de" data-game="__SLUG__">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>__TITLE__ – brettspiele.fun</title>
  <meta name="description" content="__TITLE__ auf brettspiele.fun">
  <link rel="icon" href="./button.svg" type="image/svg+xml">
  <script>try{var m=localStorage.getItem('brettspiele.themeMode')||'auto';var d=matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.dataset.theme=m==='auto'?(d?'dark':'light'):m;}catch(e){document.documentElement.dataset.theme='dark';}</script>
  <!-- Gemeinsame Bausteine der Seite. Bitte stehen lassen: sie liefern
       Kopfzeile mit Zurück-Knopf, Sprachwahl, Hell/Dunkel, Anmeldung,
       Einwilligung, Controller-Bedienung und Klänge — alles, was ein Spiel
       hier haben soll, ohne dass du es selbst baust. -->
  <link rel="stylesheet" href="../../assets/game-chrome.css">
  <link rel="stylesheet" href="./styles.css">
  <script src="../../assets/runtime-config.js"></script>
  <script src="../../assets/auth.js"></script>
  <script src="../../assets/consent.js"></script>
  <script src="../../assets/game-chrome.js"></script>
  <script src="../../assets/gamepad.js"></script>
  <script src="../../assets/sounds/sound.js"></script>
  <!-- Mehrspieler (Regel 10 in assets/SPIELFLAECHE.md): BFNetz = Leitung mit
       Wiederverbinden, 6-stellige Raumcodes, Wiedereinstieg nach Neuladen;
       GameKit = Raum, Spielerliste, Namen, HOST-WEITERGABE, Spielstand.
       Siehe assets/netz.js und assets/gamekit.js — bau das nicht selbst nach. -->
  <script src="../../assets/netz.js"></script>
  <script src="../../assets/gamekit.js"></script>
</head>
<body>
  <div class="app">
    <header class="top">
      <div class="brand"><div class="logo">🎲</div>
        <div><h1>__TITLE__</h1><div class="subtitle">Neues Spiel – hier entsteht etwas.</div></div>
      </div>
      <div class="game-top-actions">
        <select class="game-language-select" data-language-select aria-label="Sprache"></select>
        <button class="game-theme-toggle" id="themeToggle" type="button">Theme</button>
      </div>
    </header>

    <main class="board">
      <section class="panel">
        <h2>Runde</h2>
        <p class="hint">Raumcode <strong id="roomOut">—</strong> · <span id="connOut">verbinde …</span></p>
        <div class="row">
          <label for="nameInput">Dein Name</label>
          <input id="nameInput" maxlength="24" autocomplete="nickname">
        </div>
        <div class="row">
          <button id="copyInvite" type="button">🔗 Einladungslink kopieren</button>
        </div>
        <h3>Mitspieler</h3>
        <ul id="players" class="players"></ul>
        <p class="hint" id="hostOut"></p>
      </section>

      <section class="panel">
        <h2>Spielfeld</h2>
        <!-- Hier entsteht dein Spiel. Der geteilte Zustand liegt in kit.state;
             ändern darf ihn der Host über kit.setState(...), alle anderen
             schicken Züge mit kit.send({...}). -->
        <p id="stage" class="stage">Noch nichts gebaut.</p>
        <button id="demoBtn" type="button">Beispiel: Zähler erhöhen</button>
      </section>
    </main>
  </div>
  <script src="./game.js"></script>
</body>
</html>
"""


_STARTER_CSS = """/* Grundgerüst für __TITLE__. game-chrome.css bringt Kopfzeile, Sprachwahl
   und Theme-Umschalter mit; hier steht nur, was diesem Spiel gehört. */
:root { --bg:#0d1117; --panel:#161b22; --line:#30363d; --text:#e6edf3; --muted:#8b949e; --accent:#7ee787; }
:root[data-theme="light"] { --bg:#f4f6fa; --panel:#ffffff; --line:rgba(0,0,0,.12); --text:#141a24; --muted:#5a6675; --accent:#1e9e5a; }
body { margin:0; background:var(--bg); color:var(--text); font-family:system-ui,-apple-system,"Segoe UI",sans-serif; }
.app { max-width:1000px; margin:0 auto; padding:16px; }
.top { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:16px; }
.brand { display:flex; align-items:center; gap:12px; }
.logo { font-size:32px; }
h1 { margin:0; font-size:clamp(20px,4vw,30px); }
.subtitle { color:var(--muted); font-size:13px; }
.board { display:grid; grid-template-columns:minmax(240px,320px) 1fr; gap:16px; align-items:start; }
@media (max-width:760px) { .board { grid-template-columns:1fr; } }
.panel { background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:16px; }
.panel h2 { margin:0 0 10px; font-size:16px; }
.panel h3 { margin:16px 0 6px; font-size:14px; }
.hint { color:var(--muted); font-size:13px; line-height:1.5; }
.row { display:flex; gap:8px; align-items:center; margin:10px 0; flex-wrap:wrap; }
.row label { font-size:13px; color:var(--muted); }
input, button { font:inherit; color:inherit; background:var(--bg); border:1px solid var(--line);
  border-radius:8px; padding:8px 10px; }
button { cursor:pointer; }
button:hover { border-color:var(--accent); }
.players { list-style:none; margin:0; padding:0; }
.players li { display:flex; justify-content:space-between; gap:8px; padding:6px 0; border-bottom:1px solid var(--line); font-size:14px; }
.players li:last-child { border-bottom:0; }
.players .tag { color:var(--muted); font-size:12px; }
.stage { font-size:clamp(20px,5vw,40px); margin:0 0 12px; }
"""


_STARTER_JS = """/* __TITLE__ — Startgerüst.
 *
 * Die Grundfunktionen kommen aus assets/gamekit.js und sind hier schon
 * verdrahtet: Raum, Einladungslink, Spielername (aus dem Konto, sonst
 * gemerkt), Anwesenheitsliste, HOST-WEITERGABE und der geteilte Spielstand.
 * Bau das bitte nicht nach — erweitere es.
 *
 * Die zwei Regeln, an denen sich alles Weitere aufhängt:
 *   1. Den Spielstand ändert NUR der Host, über kit.setState(...).
 *   2. Alle anderen schicken Absichten mit kit.send({...}); der Host wertet sie
 *      in onOp aus und ruft dann kit.setState(...). So gibt es genau eine
 *      Wahrheit, und die Host-Weitergabe funktioniert von allein weiter.
 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };

  var kit = GameKit.start({
    game: "__SLUG__",
    initialState: { zaehler: 0 },

    // Anwesenheitsliste hat sich geändert (jemand kam, ging oder wurde Host).
    onPlayers: function (list) {
      $("players").innerHTML = list.map(function (p) {
        var tags = [];
        if (p.host) tags.push("Host");
        if (p.me) tags.push("du");
        return "<li><span>" + escapeHtml(p.name) + "</span><span class='tag'>" + tags.join(" · ") + "</span></li>";
      }).join("");
      $("hostOut").textContent = kit.host
        ? "Du bist Gastgeber dieser Runde."
        : "Die Runde wird von jemand anderem geführt.";
    },

    // Geteilter Spielstand — egal ob selbst gesetzt, vom Host empfangen oder
    // beim Beitreten vom Server wiederhergestellt.
    onState: function (state) { render(state); },

    // Ein Mitspieler möchte etwas tun. Nur der Host entscheidet.
    onOp: function (op) {
      if (!kit.host) return;
      if (op && op.t === "hoch") {
        kit.setState({ zaehler: (kit.state.zaehler || 0) + 1 });
      }
    },

    onHost: function (info) {
      if (info.takeover) {
        // Der bisherige Gastgeber ist weg — diese Seite hat übernommen.
        note("Der Gastgeber hat die Runde verlassen. Du führst sie jetzt weiter.");
      }
    },

    onConnection: function (c) {
      $("connOut").textContent = c.connected ? "verbunden" : "Verbindung verloren – versuche es erneut …";
    }
  });

  function render(state) { $("stage").textContent = String((state && state.zaehler) || 0); }
  function note(text) { $("hostOut").textContent = text; }
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c];
    });
  }

  $("roomOut").textContent = kit.room;
  $("nameInput").value = kit.me.name;
  $("nameInput").addEventListener("change", function () { kit.setName(this.value); });
  $("copyInvite").addEventListener("click", function () {
    var link = kit.inviteLink();
    navigator.clipboard.writeText(link).then(
      function () { note("Einladungslink kopiert."); },
      function () { note("Einladungslink: " + link); }
    );
  });
  // Auch der Host geht über send(): so läuft der Zug immer denselben Weg,
  // egal wer ihn auslöst — und der Code bleibt nach einer Host-Weitergabe gültig.
  $("demoBtn").addEventListener("click", function () {
    if (kit.host) kit.setState({ zaehler: (kit.state.zaehler || 0) + 1 });
    else kit.send({ t: "hoch" });
  });

  render(kit.state);
})();
"""


def slug_from_name(name: str) -> str:
    """Spielname → sicherer Slug (Kleinbuchstaben/Ziffern/-)."""
    s = re.sub(r"[^a-z0-9]+", "-", str(name or "").strip().lower()).strip("-")[:40].strip("-")
    return s if s and GAME_SLUG_RE.match(s) else ""


def scaffold_new_game(gdir: str, slug: str, title: str, license_block: Optional[dict] = None) -> None:
    """Neues Spielverzeichnis mit einem LAUFFÄHIGEN Startspiel anlegen.

    Bewusst kein leeres Blatt: die Grundfunktionen, die jedes Mehrspieler-Spiel
    hier braucht — Raum und Einladungslink, Spielername aus dem Konto,
    Anwesenheitsliste, Host-Weitergabe, geteilter Spielstand, Kopfzeile mit
    Sprachwahl/Theme/Zurück-Knopf, Klänge und Controller-Bedienung — sind schon
    verdrahtet. Vorher hat jedes Spiel das neu erfunden, mit dem Ergebnis, dass
    es NIRGENDS eine Host-Weitergabe gab: verließ der Gastgeber die Runde, stand
    sie. Das steckt jetzt in assets/gamekit.js und kommt automatisch mit.

    Bestehende Dateien werden nie überschrieben — die Funktion läuft auch für
    Verzeichnisse, die es schon gibt.
    """
    os.makedirs(gdir, exist_ok=True)
    safe = (title.replace("&", "&amp;").replace("<", "&lt;")
                 .replace(">", "&gt;").replace('"', "&quot;")[:80] or slug)
    for name, tpl in (("index.html", _STARTER_HTML), ("styles.css", _STARTER_CSS), ("game.js", _STARTER_JS)):
        path = os.path.join(gdir, name)
        if not os.path.exists(path):
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(tpl.replace("__TITLE__", safe).replace("__SLUG__", slug))
    btn = os.path.join(gdir, "button.svg")
    if not os.path.exists(btn):
        # Platzhalter-Kachel, damit der Katalog nicht auf eine fehlende Datei zeigt.
        with open(btn, "w", encoding="utf-8") as fh:
            fh.write(_STARTER_SVG.replace("__TITLE__", safe))
    gj = os.path.join(gdir, "game.json")
    if not os.path.exists(gj):
        with open(gj, "w", encoding="utf-8") as fh:
            meta = {"title": title[:60] or slug, "description": "", "category": "Community",
                    "image": f"games/{slug}/button.svg", "order": 999}
            if license_block:
                meta["license"] = license_block
            json.dump(meta, fh, ensure_ascii=False, indent=2)
            fh.write("\n")


# Textdateien, in denen der Platzhalter TEMPLATE_SLUG ersetzt wird.
_TEMPLATE_TEXT_EXTS = {".html", ".htm", ".js", ".mjs", ".css", ".json", ".md", ".svg", ".txt", ".webmanifest"}
# Nur für die Auswahl bzw. die Arbeit an der Vorlage selbst — nicht fürs Spiel.
_TEMPLATE_SKIP = {"preview.svg", ".uploads", ".claude"}


def clean_holder(value: str) -> str:
    """Namensnennung: druckbare Zeichen, eine Zeile, höchstens 60 Zeichen."""
    text = re.sub(r"\s+", " ", str(value or ""))
    return "".join(ch for ch in text if ch.isprintable()).strip()[:60]


def build_license_block(choice: str, holder: str, code: str = "", content: str = "") -> dict:
    """license-Block für game.json aus der Auswahl im Anlege-Dialog.

    "site": Spiel steht unter derselben Lizenz wie die Seite (erbt
    games/LICENSE.json, also AGPL-3.0-or-later + CC BY-SA 4.0).
    "own": eigene Lizenz, nichts wird geerbt — nur feste SPDX-Kennungen,
    alles Unbekannte wird zu „alle Rechte vorbehalten“ (die engste Wahl ist
    die sichere, falls jemand am Formular vorbei schickt)."""
    block = {"holder": clean_holder(holder), "year": time.strftime("%Y")}
    if choice == "own":
        block = {"inherit": False,
                 "code": code if code in LICENSE_CODE_CHOICES else LICENSE_CODE_CHOICES[0],
                 "content": content if content in LICENSE_CONTENT_CHOICES else LICENSE_CONTENT_CHOICES[0],
                 **block, "contribute": False, "thirdParty": []}
    else:
        block = {"inherit": True, **block, "contribute": True, "thirdParty": []}
    return block


def _localize_all(value, text: str) -> dict:
    langs = list(value.keys()) if isinstance(value, dict) and value else []
    for lang in ("de", "en"):
        if lang not in langs:
            langs.append(lang)
    return {lang: text for lang in langs}


def scaffold_from_template(gdir: str, slug: str, title: str, template: str,
                           license_block: Optional[dict] = None,
                           rahmen: Optional[str] = None, figuren: str = "") -> None:
    """Neues Spiel als Kopie einer Vorlage (games/_template*) anlegen.

    Macht dasselbe wie tools/new_game.sh in der Testumgebung: kopieren,
    Vorlagen-Ballast (preview.svg) weglassen, TEMPLATE_SLUG ersetzen, game.json
    scharf schalten — und zusätzlich Titel und Lizenz aus dem Dialog eintragen.
    `rahmen` stellt den Menü-Rahmen in game.js um (3D-Tisch mit dem Menü einer
    anderen Vorlage, siehe pick_template).
    Symlinks werden NICHT mitkopiert: eine Vorlage soll nie auf etwas außerhalb
    des neuen Spielordners zeigen können."""
    src = os.path.join(testing_games_root(), template)
    if os.path.exists(gdir):
        raise FileExistsError(gdir)

    def _ignore(directory, names):
        skip = set()
        for name in names:
            if name in _TEMPLATE_SKIP or os.path.islink(os.path.join(directory, name)):
                skip.add(name)
        return skip

    shutil.copytree(src, gdir, symlinks=False, ignore=_ignore)
    safe_title = title.strip()[:60] or slug
    today = time.strftime("%Y-%m-%d")
    for dirpath, _dirs, files in os.walk(gdir):
        for name in files:
            path = os.path.join(dirpath, name)
            if os.path.splitext(name)[1].lower() not in _TEMPLATE_TEXT_EXTS and name != GAME_MEMORY_FILE:
                continue
            try:
                with open(path, encoding="utf-8") as fh:
                    text = fh.read()
            except (OSError, UnicodeDecodeError):
                continue
            new = text.replace("TEMPLATE_SLUG", slug)
            if figuren and name.endswith(".html"):
                new = _FIGUREN_TAG_RE.sub(lambda m: m.group(1) + '"' + figuren + '"', new)
            if rahmen in MENU_RAHMEN and dirpath == gdir:
                if name == "game.js":
                    new = _RAHMEN_RE.sub(f"rahmen: '{rahmen}'", new, count=1)
                elif name == "index.html":
                    new = re.sub(r'Rahmen "(karte|dialog|szene)"', f'Rahmen "{rahmen}"', new)
                elif name == GAME_MEMORY_FILE:
                    new = new.replace(f"aus games/{template}.",
                                      f"aus games/{template} mit Menü-Rahmen „{rahmen}“.")
            if name == GAME_MEMORY_FILE and dirpath == gdir:
                new = (new.replace("<SPIELNAME>", safe_title).replace("<slug>", slug)
                          .replace("<DATUM>", today))
                new = re.sub(r"<!-- Beim Kopieren der Vorlage:.*?-->\n?", "", new)
            if new != text:
                with open(path, "w", encoding="utf-8") as fh:
                    fh.write(new)
    meta = read_game_meta(gdir)
    meta.pop("enabled", None)          # Vorlagen tragen enabled:false
    meta.pop("archived", None)
    meta["title"] = _localize_all(meta.get("title"), safe_title)
    # Texte der Vorlage beschreiben die Vorlage, nicht das neue Spiel.
    for key in ("subtitle", "description"):
        meta[key] = _localize_all(meta.get(key), "")
    meta["category"] = "Community"
    meta["tags"] = []
    meta["theme"] = slug
    if license_block:
        meta["license"] = license_block
    with open(os.path.join(gdir, "game.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
        fh.write("\n")


_STARTER_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 800" role="img" aria-label="__TITLE__">
  <rect width="640" height="800" rx="48" fill="#161b22"/>
  <circle cx="320" cy="330" r="150" fill="#21262d" stroke="#30363d" stroke-width="6"/>
  <text x="320" y="380" text-anchor="middle" font-size="150">🎲</text>
  <text x="320" y="700" text-anchor="middle" font-family="system-ui, sans-serif"
        font-size="46" font-weight="800" fill="#e6edf3">__TITLE__</text>
</svg>
"""


_MEMORY_TEMPLATE = """# Gedächtnis: __TITLE__

Diese Datei ist das Langzeitgedächtnis für das Spiel `__SLUG__` auf brettspiele.fun.
Claude Code liest sie zu Beginn **jeder** Terminal-Sitzung automatisch ein — sie ist
das Einzige, was von einer Sitzung zur nächsten übrig bleibt. Sie wird nie mit
deployt und übersteht Deploy wie Zurücksetzen.

Bitte am Ende einer Aufgabe knapp nachtragen, was die nächste Sitzung wissen muss.
Kurze Stichpunkte, keine Romane; Überholtes löschen statt anhäufen.

Angelegt am __DATE__.

## Worum geht es?
<!-- Spielidee in ein paar Sätzen: Regeln, Spielerzahl, Zielgruppe, Ton. -->
_(noch nichts notiert)_

## Aufbau
<!-- Welche Datei macht was? Besonderheiten (Framework, Netzwerk, Assets). -->
_(noch nichts notiert)_

## Entscheidungen
<!-- Warum etwas so und nicht anders gelöst ist — jeweils mit Datum. -->
_(noch nichts notiert)_

## Offen / als Nächstes
<!-- Was fehlt, was ist halbfertig, was war gerade in Arbeit? -->
_(noch nichts notiert)_

## Stolperfallen
<!-- Was schon einmal schiefging und nicht wieder passieren soll. -->
_(noch nichts notiert)_
"""


def ensure_game_memory(gdir: str, slug: str, title: str = "") -> bool:
    """Gedächtnisdatei des Spiels anlegen, falls sie noch fehlt. Wird bei JEDEM
    Sitzungsstart aufgerufen — bestehende Spiele bekommen ihre Datei damit beim
    nächsten Öffnen, neue direkt beim Anlegen. Vorhandenes wird nie angefasst.
    Rückgabe: True, wenn neu angelegt."""
    path = os.path.join(gdir, GAME_MEMORY_FILE)
    try:
        if os.path.lexists(path):
            return False
        if not title:
            try:
                with open(os.path.join(gdir, "game.json"), encoding="utf-8") as fh:
                    title = str(json.load(fh).get("title") or "")
            except (OSError, ValueError):
                title = ""
        text = (_MEMORY_TEMPLATE
                .replace("__TITLE__", (title or slug)[:80])
                .replace("__SLUG__", slug)
                .replace("__DATE__", time.strftime("%Y-%m-%d")))
        # "x" statt "w": zwei gleichzeitig startende Sitzungen dürfen sich die
        # Datei nicht gegenseitig überschreiben.
        with open(path, "x", encoding="utf-8") as fh:
            fh.write(text)
        os.chmod(path, 0o644)
        log.info("Gedächtnis für %s angelegt", slug)
        return True
    except FileExistsError:
        return False
    except OSError as exc:
        log.warning("Gedächtnis für %s fehlgeschlagen: %s", slug, exc)
        return False


def resolve_game_workdir(auth: dict, workdir: str, sel_game: str, new_game: str,
                         new_opts: Optional[dict] = None, cookie: str = ""):
    """Startverzeichnis für die gewählte Spiel-Bearbeitung ermitteln.

    Das Arbeitsverzeichnis ist das Spielverzeichnis SELBST (kein Sammel-
    Workspace mit Nachbarspielen): damit ist die Claude-Sitzung von Haus aus auf
    dieses eine Spiel begrenzt — alles darüber liegt außerhalb des
    Arbeitsverzeichnisses und wird von Claude Code abgelehnt. Rechte:
    Admin=jedes; Nutzer nur eigene bzw. unbeanspruchte (neue) Spiele.

    Rückgabe: (cwd, slug, error) — bei error != "" darf die Sitzung NICHT
    starten (kein stiller Rückfall auf einen Arbeitsbereich mit fremden
    Spielen)."""
    try:
        games_root = os.path.realpath(os.path.join(START_DIR, "games")) if START_DIR else ""
        if not games_root or not os.path.isdir(games_root):
            return workdir, "", "games_dir_missing"
        created = False
        if str(new_game or "").strip():
            if auth.get("legalRestricted"):
                return workdir, "", "legal_pending"
            slug = slug_from_name(new_game)
            if not slug or slug in RESERVED_SLUGS:
                return workdir, "", "bad_game_name"
            gdir = os.path.join(games_root, slug)
            # „Neu anlegen“ legt wirklich neu an. Früher öffnete ein bekannter
            # Name still das bestehende Spiel — mit Vorlage und Lizenzwahl
            # würden die Angaben aus dem Dialog dann einfach verpuffen.
            if os.path.lexists(gdir) or live_game_exists(slug):
                return workdir, "", "game_exists"
            opts = new_opts or {}
            license_block = opts.get("license")
            picked = pick_template(str(opts.get("template") or ""), str(opts.get("tisch") or ""))
            if picked is None:
                return workdir, "", "bad_template"
            template, rahmen = picked
            # Wer anlegt, ist ab sofort Besitzer — nicht erst beim ersten
            # Deploy. Sonst stand ein neues Spiel bis dahin als „unbeansprucht"
            # jedem Terminal-Nutzer offen. Zuerst registrieren, dann anlegen:
            # ohne Eintrag kein Ordner.
            res = claim_project_blocking(cookie, slug) if cookie else {"ok": False, "error": "no_cookie"}
            if res.get("error") == "forbidden":
                # Relay ordnet nur KI-berechtigten Konten zu (caps.ai/Admin);
                # nur mit creator/site bleibt es beim Zuordnen beim Deploy.
                res = {"ok": True, "alreadyOwned": True, "unclaimed": True}
            if not res.get("ok"):
                log.warning("neues Spiel %s: Zuordnung fehlgeschlagen: %s", slug, res.get("error"))
                return workdir, "", ("game_exists" if res.get("error") in ("already_claimed", "site_game")
                                     else "game_error")
            try:
                if template:
                    scaffold_from_template(gdir, slug, str(new_game).strip(), template, license_block, rahmen,
                                           clean_figuren(opts.get("figuren") or ""))
                else:
                    scaffold_new_game(gdir, slug, str(new_game).strip(), license_block)
            except Exception:
                if not res.get("alreadyOwned"):
                    delete_project_blocking(cookie, slug)
                raise
            # Die Rechte in `auth` stammen von vor der Zuordnung.
            if not res.get("unclaimed"):
                auth = {**auth, "projects": sorted(set(auth.get("projects") or []) | {slug}),
                        "projectsOwned": sorted(set(auth.get("projectsOwned") or []) | {slug})}
            created = True
        elif str(sel_game or "").strip():
            if not GAME_SLUG_RE.match(sel_game):
                return workdir, "", "bad_game_name"
            slug = sel_game
            # Vorlagen pflegt nur, wer die ganze Seite bearbeiten darf.
            if is_template_slug(slug) and not auth.get("canSite"):
                return workdir, "", "game_denied"
            if game_is_archived(slug):
                return workdir, "", "game_archived"
        else:
            return workdir, "", ""      # kein Spiel gewählt → Sammel-Workspace
        gdir = os.path.join(games_root, slug)
        if not os.path.isdir(gdir):
            return workdir, "", "game_missing"
        # Rechteprüfung (außer Admin/Seiten-Recht): nur eigene/unbeanspruchte Spiele.
        if not edits_every_game(auth) and slug not in {g["id"] for g in games_for_user(auth)}:
            return workdir, "", "game_denied"
        if created:
            log.info("neues Spiel %s angelegt", slug)
        return gdir, slug, ""
    except Exception as exc:  # pragma: no cover — defensiv, nie die Sitzung killen
        log.warning("resolve_game_workdir failed: %s", exc)
        return workdir, "", "game_error"


def set_archived_flag(gdir: str, archived: bool) -> None:
    """"archived": true in game.json setzen bzw. entfernen.

    Chirurgisch per Textersetzung statt json.dump (wie brettspiele-soon): viele
    game.json sind von Hand formatiert und sollen nicht komplett umgebrochen
    werden. Nur wenn das Muster nicht sauber passt, wird neu geschrieben."""
    path = os.path.join(gdir, "game.json")
    try:
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
        data = json.loads(text)
        if not isinstance(data, dict):
            raise ValueError("game.json ist kein Objekt")
    except FileNotFoundError:
        text, data = "", {}
    key_re = re.compile(r'\n?[ \t]*"archived"\s*:\s*(true|false|null)\s*,?[ \t]*(?=\n|\})')
    new = None
    if text:
        if archived:
            if '"archived"' in text:
                new = re.sub(r'("archived"\s*:\s*)(true|false|null)', r"\1true", text, count=1)
            else:
                new = re.sub(r"^\{", '{\n  "archived": true,', text.lstrip("\ufeff"), count=1)
                if data == {}:
                    new = '{\n  "archived": true\n}\n'
        else:
            new = key_re.sub("", text, count=1)
        try:
            parsed = json.loads(new)
            ok = isinstance(parsed, dict) and (parsed.get("archived") is True) == archived \
                and {k: v for k, v in parsed.items() if k != "archived"} == \
                    {k: v for k, v in data.items() if k != "archived"}
        except ValueError:
            ok = False
        if not ok:
            new = None
    if new is None:
        if archived:
            data["archived"] = True
        else:
            data.pop("archived", None)
        new = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new)


_root_action_lock: Optional[asyncio.Lock] = None


def delete_project_blocking(cookie: str, slug: str) -> dict:
    """Registry-Eintrag beim Relay entfernen (Cookie-Auth, Relay prüft Besitz)."""
    url = AUTH_URL.rsplit("/api/", 1)[0] + "/api/projects/delete"
    payload = json.dumps({"slug": slug}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, method="POST", headers={
        "Cookie": cookie, "Content-Type": "application/json", "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            return json.loads(exc.read().decode("utf-8"))
        except Exception:
            return {"ok": False, "error": f"http_{exc.code}"}
    except (urllib.error.URLError, json.JSONDecodeError, TimeoutError, OSError) as exc:
        return {"ok": False, "error": str(exc)}


def request_root_action_blocking(slug: str, action: str) -> tuple:
    """Archivieren/Reaktivieren/Löschen des LIVE-Stands beim Root-Runner
    anfordern und auf das Ergebnis warten. Gleicher Weg wie brettspiele-deploy:
    Trigger-Datei → brettspiele-deploy.path → brettspiele-deploy-run (root).
    Rückgabe: (ok, log_text)."""
    if action == "model":
        # Einzelnes Modell der Sammlung live stellen (Studio „🚀 Live stellen“).
        if not MODEL_NAME_RE.match(slug):
            return False, "ungültige Anforderung"
    elif action not in ("archive", "unarchive", "delete", "license") or not MANAGED_SLUG_RE.match(slug):
        return False, "ungültige Anforderung"
    # Läuft gerade ein Deploy (Log ohne Endmarke, frisch beschrieben), nicht
    # dazwischenfunken — der Runner kennt nur EINEN Trigger.
    try:
        st = os.stat(DEPLOY_LOG)
        with open(DEPLOY_LOG, encoding="utf-8", errors="replace") as fh:
            current = fh.read()
        if current.strip() and "DEPLOY-ENDE" not in current and time.time() - st.st_mtime < ROOT_ACTION_TIMEOUT:
            return False, "busy"
    except OSError:
        pass
    with open(DEPLOY_LOG, "w", encoding="utf-8"):
        pass
    with open(DEPLOY_TRIGGER, "w", encoding="utf-8") as fh:
        fh.write(f"{time.time_ns()} {slug} {action}\n")
    deadline = time.time() + ROOT_ACTION_TIMEOUT
    text = ""
    while time.time() < deadline:
        try:
            with open(DEPLOY_LOG, encoding="utf-8", errors="replace") as fh:
                text = fh.read()
        except OSError:
            text = ""
        if "DEPLOY-ENDE" in text:
            return "DEPLOY-ENDE OK" in text, text
        time.sleep(0.5)
    return False, text or "timeout"


async def manage_game(auth: dict, slug: str, action: str, cookie: str = "") -> tuple:
    """Archivieren / Reaktivieren / Löschen eines Spiels aus der Spielauswahl.

    - archive:   Live-Stand wandert beim Root-Runner ins Archiv (offline), in
                 Testing wird game.json als archiviert markiert — der Code
                 bleibt, das Spiel lässt sich nicht öffnen oder deployen.
    - unarchive: Markierung weg, archivierter Live-Stand kommt zurück.
    - delete:    Testing-Ordner, Live-Stand und Archiv werden entfernt, danach
                 auch der Registry-Eintrag (Besitz, Freigaben, Zusicherung) —
                 der komplette Eintrag ist weg, der Name wieder frei.
    Rückgabe: (http_status, payload)."""
    global _root_action_lock
    if action not in ("archive", "unarchive", "delete"):
        return 404, {"ok": False, "error": "not_found"}
    root = testing_games_root()
    if not MANAGED_SLUG_RE.match(slug) or slug in RESERVED_SLUGS or not root:
        return 400, {"ok": False, "error": "bad_game_name"}
    gdir = os.path.join(root, slug)
    if not os.path.isdir(gdir) or os.path.islink(gdir):
        return 404, {"ok": False, "error": "game_missing"}
    if not can_manage_game(auth, slug):
        return 403, {"ok": False, "error": "game_denied"}
    if action in ("archive", "delete"):
        in_use = [s for s in live_sessions.values()
                  if s.target == slug and not s.dead and not s.closing]
        if in_use:
            return 409, {"ok": False, "error": "game_in_use", "sessions": len(in_use)}
    # Gab es das Spiel je live? Unbeanspruchte Spiele wurden nie deployt
    # (beim ersten Deploy werden sie beansprucht) — dann bleibt root außen vor.
    touch_live = game_status(auth, slug) != "unclaimed" or live_game_exists(slug)
    loop = asyncio.get_running_loop()
    if _root_action_lock is None:
        _root_action_lock = asyncio.Lock()
    async with _root_action_lock:
        if action == "unarchive":
            await loop.run_in_executor(None, set_archived_flag, gdir, False)
        if touch_live:
            ok, text = await loop.run_in_executor(None, request_root_action_blocking, slug, action)
            if not ok:
                # Bei unarchive bleibt die Markierung entfernt — Wiederholen ist gefahrlos.
                err = "busy" if text == "busy" else "live_failed"
                log.warning("game %s %s: Root-Runner fehlgeschlagen: %s", action, slug, text[-500:])
                return (503 if err == "busy" else 500), {"ok": False, "error": err}
        if action == "archive":
            await loop.run_in_executor(None, set_archived_flag, gdir, True)
        elif action == "delete":
            await loop.run_in_executor(None, shutil.rmtree, gdir)
    registry = ""
    registered = slug in set(auth.get("projects") or []) | set(auth.get("projectsOther") or [])
    if action == "delete" and registered:
        res = await loop.run_in_executor(None, delete_project_blocking, cookie, slug)
        registry = "deleted" if res.get("ok") else str(res.get("error") or "failed")
        if not res.get("ok"):
            log.warning("game delete %s: Registry-Eintrag nicht entfernt: %s", slug, registry)
    log.info("game %s: %s by %s (live=%s registry=%s)", action, slug, auth.get("username"), touch_live, registry)
    payload = {"ok": True, "id": slug, "action": action, "live": touch_live}
    if registry:
        payload["registry"] = registry
    return 200, payload


async def change_license(auth: dict, slug: str, body: dict, cookie: str) -> tuple:
    """Lizenz eines Spiels nachträglich ändern (AGB.md 3.4).

    Dürfen: Besitzer, Admin, bei unbeanspruchten Spielen wer sie verwalten darf
    (wie Archivieren). Zur Lizenz der SEITE nur mit angenommenen aktuellen
    Bedingungen — weg von ihr immer (das ist ein Rückzug, keine neue Erklärung).
    Geschrieben wird in Testing; war das Spiel live, zieht der Root-Runner den
    license-Block (und nur den) in die ausgelieferte game.json nach, damit der
    Quellcode-Export sofort die neue Wahl sieht."""
    global _root_action_lock
    root = testing_games_root()
    if not MANAGED_SLUG_RE.match(slug) or slug in RESERVED_SLUGS or not root:
        return 400, {"ok": False, "error": "bad_game_name"}
    gdir = os.path.join(root, slug)
    if not os.path.isdir(gdir) or os.path.islink(gdir):
        return 404, {"ok": False, "error": "game_missing"}
    if not can_manage_game(auth, slug):
        return 403, {"ok": False, "error": "game_denied"}
    choice = "own" if body.get("license") == "own" else "site"
    holder = clean_holder(body.get("holder") or "")
    if choice == "site" and auth.get("legalRestricted"):
        return 403, {"ok": False, "error": "legal_pending"}
    if choice == "site" and not holder:
        return 400, {"ok": False, "error": "holder_required"}
    previous = license_info(read_game_meta(gdir).get("license")).get("mode") or "none"
    block = build_license_block(choice, holder or auth.get("username", ""),
                                str(body.get("code") or ""), str(body.get("content") or ""))
    loop = asyncio.get_running_loop()
    if _root_action_lock is None:
        _root_action_lock = asyncio.Lock()
    async with _root_action_lock:
        await loop.run_in_executor(None, set_license_block, gdir, block)
        live = live_game_exists(slug)
        if live:
            ok, text = await loop.run_in_executor(None, request_root_action_blocking, slug, "license")
            if not ok:
                log.warning("license %s: Root-Runner fehlgeschlagen: %s", slug, text[-500:])
                return (503 if text == "busy" else 500), {"ok": False, "error": "busy" if text == "busy" else "live_failed",
                                                          "testingUpdated": True}
    res = await loop.run_in_executor(None, log_license_blocking, cookie, slug, block, previous)
    log.info("license %s: %s -> %s by %s (live=%s, log=%s)", slug, previous, choice,
             auth.get("username"), live, res.get("ok"))
    return 200, {"ok": True, "id": slug, "license": license_info(block), "live": live, "logged": bool(res.get("ok"))}


# Site-Einträge der Testumgebung, die Spiel-Sitzungen lesen (nicht ändern)
# dürfen; alles andere dort ist für sie gesperrt.
SITE_READABLE = ("assets", GAME_MEMORY_FILE)

# Gemeinsame Spiel-Bibliotheken unter assets/, die Spiel-Sitzungen auch ÄNDERN
# dürfen (Nutzerentscheidung 2026-10-17: „auch ändern“). Eine Änderung trifft in
# der Testumgebung sofort alle Spiele, die sie einbinden; live geht sie erst mit
# einem Seiten-/Gesamt-Deploy (nur Admin/Seiten-Recht). Nur ORDNER: bwrap bindet
# einzelne Dateien so ein, dass Speichern per Ersatzdatei + Umbenennen scheitert
# (netz.js/gamekit.js bleiben deshalb nur lesbar).
SHARED_LIBS = ("menu", "tisch3d")


def shared_lib_paths() -> list:
    """Echte Bibliotheksordner unter testing/assets/ (realpath, keine Symlinks).
    Ein Symlink an dieser Stelle würde über `bwrap --bind` und die Edit-Freigabe
    sonst ein beliebiges Ziel schreibbar machen (z.B. die ganze Testumgebung)."""
    if not START_DIR:
        return []
    assets = os.path.join(os.path.realpath(START_DIR), "assets")
    if os.path.islink(assets) or not os.path.isdir(assets):
        return []
    out = []
    for name in SHARED_LIBS:
        path = os.path.join(assets, name)
        if os.path.islink(path) or not os.path.isdir(path) or os.path.realpath(path) != path:
            continue
        out.append(path)
    return out


def md_excludes(paths) -> list:
    """Gesperrte Pfade auch als Anweisungsdateien ausschließen. Seit Claude
    Code 2.1.292 lädt die CLI eine CLAUDE.md unter einer Read-Sperre nicht mehr
    und meldet bei jedem Start „Instruction file not loaded" — z.B. die
    Site-Datei /var/www/testing/CLAUDE.md, die über dem Spielordner liegt."""
    out = []
    for path in paths:
        ap = os.path.realpath(path)
        out += [ap, ap + "/**"]
    return out


def scope_settings_path(user_home: str, sid: str) -> str:
    return os.path.join(user_home, ".session-scope", sid + ".json")


def write_scope_settings(user_home: str, sid: str, slug: str, gdir: str) -> str:
    """Sitzungseigene Claude-Settings: geändert werden darf nur das gewählte
    Spiel. Zusammen mit dem Arbeitsverzeichnis (= Spielordner) ist die Sitzung
    damit auf genau dieses Spiel begrenzt; die Site-Dateien, die
    Live-Auslieferung und die HOMEs der anderen Nutzer sind für die Tools gar
    nicht erreichbar. Die anderen Spiele der Testumgebung sind LESBAR
    (Nachschlagen, wie andere Spiele etwas lösen — Nutzerwunsch), aber nicht
    änderbar. Rückgabe: Pfad der Settings-Datei ("" bei Fehler — die Sitzung
    startet dann ohne diese zusätzliche Sperre)."""
    blocked = []      # weder lesen noch ändern
    read_only = []    # lesen erlaubt, ändern gesperrt
    extra_dirs = []   # außerhalb des cwd lesbar (sonst lehnt Claude Code ab)
    live_root = os.path.realpath(LIVE_DIR) if LIVE_DIR else ""
    if live_root:
        blocked.append(live_root)
    if USERS_DIR:
        blocked.append(os.path.realpath(USERS_DIR))
    if TOOLS_DIR:
        blocked.append(os.path.realpath(TOOLS_DIR))
    if START_DIR:
        testing = os.path.realpath(START_DIR)
        games_root = os.path.join(testing, "games")
        try:
            # Site-Dateien der Testumgebung (assets/, index.html, admin/ …)
            # Ausnahme: die Modell-Sammlung — jedes Spiel darf ihre Modelle
            # einbinden, also muss die Sitzung sie sehen können (nur lesen:
            # geändert werden sie im Studio).
            # Lesbar (nicht änderbar) bleiben die Regeln und Bausteine für
            # alle Spiele: assets/ (SPIELFLAECHE.md, LIESMICH.md, gamekit.js …)
            # und das Site-Gedächtnis CLAUDE.md, das Claude Code als Anweisung
            # über dem Spielordner mitlädt.
            libs = set(shared_lib_paths())
            for e in os.scandir(testing):
                if e.name in ("games", LIB_DIR_NAME):
                    continue
                if e.name == "assets" and libs:
                    # assets/ einzeln sperren statt als Ganzes (Deny schlägt
                    # Allow): lesbar bleibt alles, änderbar nur die
                    # Bibliotheksordner. Neue Dateien direkt unter assets/
                    # verhindert die Sandbox (dort nur lesbar eingebunden).
                    extra_dirs.append(e.path)
                    read_only.extend(a.path for a in os.scandir(e.path) if a.path not in libs)
                    continue
                if e.name in SITE_READABLE:
                    read_only.append(e.path)
                    if e.is_dir():
                        extra_dirs.append(e.path)
                else:
                    blocked.append(e.path)
            lib_root = os.path.join(testing, LIB_DIR_NAME)
            if os.path.isdir(lib_root) and not os.path.islink(lib_root):
                read_only.append(lib_root)
                extra_dirs.append(lib_root)
            # Jedes andere Spiel einzeln nur gegen Änderungen sperren (games/
            # selbst darf nicht gesperrt werden — Deny schlägt Allow, das eigene
            # Spiel liegt darunter).
            read_only.extend(e.path for e in os.scandir(games_root) if e.name != slug)
            # Lesen außerhalb des Arbeitsverzeichnisses erlauben: ohne diesen
            # Eintrag verweigert Claude Code jeden Zugriff auf games/<anderes>.
            if os.path.isdir(games_root):
                extra_dirs.append(games_root)
        except OSError as exc:
            log.warning("scope scan failed: %s", exc)
    deny = []
    # Regelsyntax für absolute Pfade: doppelter Schrägstrich, also
    # "Read(//var/www/testing/assets/**)".
    # Nur Read + Edit: Edit-Regeln decken laut Claude Code ALLE dateiändernden
    # Werkzeuge ab, Write-Regeln greifen bei der Dateiprüfung nicht (die CLI
    # warnt sonst bei jedem Start).
    for paths, tools in ((blocked, ("Read", "Edit")), (read_only, ("Edit",))):
        for path in paths:
            abs_path = os.path.realpath(path)
            for tool in tools:
                deny.append("%s(/%s)" % (tool, abs_path))
                deny.append("%s(/%s/**)" % (tool, abs_path))
    settings = {"permissions": {"deny": deny, "additionalDirectories": extra_dirs},
                "claudeMdExcludes": md_excludes(blocked)}
    # Automatischer Test: Claude Code ruft den Stop-Hook auf, sobald eine Antwort
    # fertig ist. Der Hook testet GENAU das Spiel dieser Sitzung und meldet harte
    # Fehler mit Exit-Code 2 zurück — Claude arbeitet sie ab, ohne dass jemand
    # den Testlauf anstoßen muss. (Der Hook selbst bricht nie eine Sitzung ab.)
    if TEST_HOOK and slug and os.access(TEST_HOOK, os.X_OK):
        settings["hooks"] = {"Stop": [{"hooks": [{
            "type": "command",
            "command": "%s %s" % (shlex.quote(TEST_HOOK), shlex.quote(slug)),
            "timeout": TEST_HOOK_TIMEOUT,
        }]}]}
    path = scope_settings_path(user_home, sid)
    try:
        os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(settings, fh)
        os.chmod(path, 0o600)
        return path
    except OSError as exc:
        log.warning("scope settings failed: %s", exc)
        return ""


def scope_args(user_home: str, sid: str, slug: str, gdir: str) -> list:
    """Kommandozeilen-Argumente, die die Claude-Sitzung an ein Spiel binden."""
    args = []
    settings = write_scope_settings(user_home, sid, slug, gdir)
    if settings:
        args += ["--settings", settings]
    test_hint = ""
    if TEST_BIN:
        test_hint = (
            f"Nach jeder Änderung wird automatisch getestet ({os.path.basename(TEST_BIN)} {slug}): "
            "JS-Syntax, JSON, HTML-Struktur, referenzierte Dateien, Übersetzungsschlüssel aller "
            "Sprachen und ein echter Browserlauf der Seite (Konsolenfehler, fehlgeschlagene "
            "Requests, Handy-Viewport). Gemeldete Fehler bitte selbst beheben; du kannst den "
            f"Test jederzeit selbst starten: {os.path.basename(TEST_BIN)} {slug} "
            "(Optionen: --no-browser für einen schnellen Durchlauf). "
        )
    model_hint = ""
    if MODEL_BIN:
        tool = os.path.basename(MODEL_BIN)
        model_hint = (
            f"Du kannst solche Modelle auch selbst bauen — mit {tool}, deinem Gegenstück zum "
            "Zusammenklicken im Studio: Du beschreibst das Modell als JSON (Teile aus Grundformen mit "
            "Farbe, Lage, Drehung, Größe und Ankerpunkt, dazu Einzelteile aus mehreren Teilen und "
            f"Bewegungen), `{tool} bauen <beschreibung.json>` legt daraus {MODEL_DIR_NAME}/<name>.glb samt "
            "Vorschaubild an — dieselbe Datei, die das Studio beim Speichern schreibt, der Nutzer kann "
            f"sie dort also öffnen und weiterbearbeiten. `{tool} formen` zeigt das Format mit allen Formen "
            f"und Bewegungsarten, `{tool} beispiel` eine Vorlage, `{tool} zeigen <name>` gibt die "
            "Beschreibung eines vorhandenen Studio-Modells aus (zum Abwandeln und Neubauen). Nach dem "
            f"Bauen das Blatt mit vier Ansichten unter {UPLOAD_DIR_NAME}/modell-ansichten/<name>.png ansehen "
            "und nachbessern, bis das Modell stimmt — erst dann im Spiel einbinden. Hochgeladene Modelle "
            "(Blender-Exporte) lassen sich so nicht nachbauen; ein Modell, das eines enthält, überschreibt "
            "das Werkzeug nicht. "
        )
    soon_hint = ""
    if SOON_BIN:
        soon = os.path.basename(SOON_BIN)
        soon_hint = (
            "Solange ein Spiel noch nicht fertig ist, kann es im Katalog als „Bald verfügbar\" "
            "stehen: eine ausgegraute Kachel, die man nicht anklicken kann. Der Schalter dafür "
            "ist das Feld \"comingSoon\" in der game.json deines Spiels — es gibt keine zentrale "
            f"Liste. Umlegen am besten mit {soon} {slug} on bzw. {soon} {slug} off, Stand aller "
            f"Spiele mit {soon}. Wirksam wird es live erst mit dem nächsten Deploy. "
        )
    games_root = os.path.join(os.path.realpath(START_DIR), "games") if START_DIR else ""
    peek_hint = ""
    if games_root:
        peek_hint = (
            f"Die anderen Spiele unter {games_root}/ darfst du zum Nachschlagen LESEN (wie lösen "
            "sie Aufbau, Übersetzungen, Spiellogik?) — ändern kannst und darfst du dort nichts, "
            "das ist serverseitig gesperrt. Kopiere übernommene Ideen immer in dein eigenes Spiel. "
        )
    # Ohne diesen Hinweis baut Claude die Lobby jedes Mal neu — genau das war
    # der Grund, warum es in KEINEM Spiel eine Host-Weitergabe gab.
    kit_hint = (
        "Mehrspieler kommt immer aus der gemeinsamen Bibliothek (Regel 10 in "
        "/assets/SPIELFLAECHE.md): /assets/menu/raum.js (BFRaum.start = Menüs + Lobby + "
        "Netz), darunter /assets/gamekit.js (Host, Spielerliste, Spielstand) und "
        "/assets/netz.js (BFNetz: Leitung mit automatischem Wiederverbinden, 6-stellige "
        "Raumcodes, Einladungslink, Wiedereinstieg nach Neuladen und — angemeldet — nach "
        "Absturz). Damit sind Raum erstellen/beitreten, offene Räume, Beitreten mitten im "
        "Spiel und automatische Host-Weitergabe schon da; die Vorlagen haben es verdrahtet, "
        "Anleitung in /assets/menu/LIESMICH.md. Bau es NICHT nach: kein eigener "
        "WebSocket-Code, keine eigenen Raumcodes, keine eigene Lobby — erweitere die "
        "Bibliothek. Die Regel dahinter: den Spielstand ändert nur der Host über "
        "kit.setState(...), alle anderen schicken Züge mit kit.send(...), die der "
        "Host auswertet. Nur so überlebt eine Runde den Wechsel des Gastgebers. Prüfen mit "
        "/opt/brettspiele-test/mp-lobby.mjs und mp-spiel.mjs (zwei Browser). "
    )
    libs = shared_lib_paths()
    lib_hint = ""
    if libs:
        assets_dir = os.path.dirname(libs[0])
        lib_hint = (
            f"Die gemeinsamen Spiel-Bibliotheken {', '.join(p + '/' for p in libs)} darfst du auch "
            "ÄNDERN: menu/ (BFMenu = Hauptmenü/Lobby/Ergebnis, BFRaum = Mehrspieler-Paket, "
            "BFKlapp = Ausklapp-Leiste für Regel 11) und tisch3d/ (BFTisch3D = 3D-Tisch mit Figuren "
            "und Stühlen, BFVollbild = Vollbild am Handy, BFAnsicht = Spielansicht wie Durak: schmale "
            "Kopfzeile, randloser Tisch, Spielerkärtchen darüber). Je Ordner erklärt eine LIESMICH.md "
            "die Benutzung. Was einem Spiel fehlt und auch anderen nützt, ergänzt du in der "
            "Bibliothek statt es im Spiel nachzubauen. ABER: jede Änderung dort wirkt in der "
            "Testumgebung SOFORT in allen Spielen, die die Bibliothek einbinden. Deshalb nur "
            "abwärtskompatibel ändern (neue Option statt geänderter Bedeutung), die LIESMICH.md "
            "nachziehen, ?v= an der Einbindung in deinem Spiel erhöhen und mindestens zwei andere "
            f"Spiele, die die Bibliothek nutzen (grep -l im Ordner {games_root or 'games'}/), in der "
            "Vorschau prüfen. Live geht eine Bibliothek NICHT mit dem Deploy deines Spiels, sondern "
            "erst, wenn ein Admin bzw. jemand mit Seiten-Recht die Seite deployt — sag das dem "
            f"Nutzer. Alles andere unter {assets_dir}/ (auch netz.js und gamekit.js) bleibt nur lesbar. "
        )
    memory_hint = (
        f"Das Langzeitgedächtnis dieses Spiels ist {GAME_MEMORY_FILE} im Arbeitsverzeichnis; sie "
        "wird dir zu Beginn jeder Sitzung automatisch vorgelegt und ist das Einzige, was von einer "
        "Sitzung zur nächsten übrig bleibt (jede Sitzung fängt sonst bei null an). Lies sie, bevor "
        "du etwas änderst, und trage am Ende einer Aufgabe knapp nach, was die nächste Sitzung "
        "wissen muss: Spielidee, Aufbau der Dateien, getroffene Entscheidungen samt Begründung, "
        "offene Punkte, Stolperfallen. Stichpunkte statt Fließtext, Überholtes löschen statt "
        "anhäufen. Die Datei wird nie mit deployt und übersteht Deploy und Zurücksetzen. "
    )
    args += ["--append-system-prompt", (
        f"Diese Sitzung gehört zum Spiel „{slug}“ auf brettspiele.fun und ist ausschließlich "
        f"dafür da. Arbeitsverzeichnis ist {gdir} — ändern darfst du nur Dateien darin. "
        + peek_hint +
        "Die gemeinsamen Site-Dateien (bis auf die unten genannten Spiel-Bibliotheken), die "
        "Live-Auslieferung und die Konten anderer Nutzer sind tabu und serverseitig gesperrt; frag "
        "nicht nach Ausnahmen, sondern erkläre die Grenze. "
        f"Dateien, die der Nutzer im Browser hochlädt (z.B. Screenshots oder 3D-Modelle), landen in "
        f"{UPLOAD_DIR_NAME}/ im Arbeitsverzeichnis — dieser Ordner wird nie mit deployt und ist nur "
        "Arbeitsmaterial; was ins Spiel soll, kopierst du daraus heraus. ZIP-Archive entpackst du "
        f"dort ebenfalls (unzip ist da) und kopierst nur die gebrauchten Dateien heraus — im "
        f"{UPLOAD_DIR_NAME}/ liegen zu lassen kostet nichts, im Spiel kostet es Ladezeit. "
        "Blender-Quelldateien "
        "(.blend) kann auf dem Server kein Werkzeug öffnen — soll ein Modell ins Spiel, bitte den "
        "Nutzer um einen glTF-/GLB-Export (in Blender: Datei › Exportieren › glTF 2.0), den kannst "
        "du direkt einbinden. "
        f"3D-Modelle baut und ändert der Nutzer im Studio (brettspiele.fun/studio/3d/). Sie gehören "
        f"keinem einzelnen Spiel, sondern liegen in der gemeinsamen Modell-Sammlung: vom Spielordner "
        f"aus unter ../../{LIB_DIR_NAME}/<name>.glb, daneben je ein Vorschaubild <name>.png (sieh es dir "
        f"an, um zu wissen, wie das Modell aussieht; ls ../../{LIB_DIR_NAME}/ zeigt, was es gibt). Binde "
        f"ein Modell IMMER über genau diesen relativen Pfad ein — also loader.load('../../{LIB_DIR_NAME}/"
        "<name>.glb') als ausgeschriebene Zeichenkette im Code — und kopiere es NICHT in den "
        "Spielordner: nur so zeigt das Spiel spätere Änderungen aus dem Studio von selbst, und nur "
        "an diesem ausgeschriebenen Pfad erkennt das Veröffentlichen, welche Modelle das Spiel "
        "braucht (sie gehen mit dem Deploy des Spiels live). Setzt du Modellnamen erst zur Laufzeit "
        "zusammen, liste sie zusätzlich in game.json unter \"models\": [\"<name>\", …]. Die Sammlung "
        f"ist für dich nur lesbar. Ältere Spiele haben noch eigene Kopien im Ordner {MODEL_DIR_NAME}/; "
        "die ändert das Studio nicht mehr — stelle auf Wunsch auf die Sammlung um (gleicher Name, "
        f"falls dort vorhanden). Für alle Modelle gilt: Eine Einheit entspricht etwa einem Spielfeld, der Ursprung liegt unten in der "
        "Mitte. Die im Studio angelegten Bewegungen (drehen, hüpfen, wackeln …) stecken als "
        "Animationen in der Datei: nach dem Laden in gltf.animations, jede unter dem Namen, den "
        "der Nutzer ihr gegeben hat, als Schleife gedacht; abspielen mit "
        "new THREE.AnimationMixer(gltf.scene) und mixer.clipAction(clip).play(). Einmalige "
        "Bewegungen (im Studio „Aufgehen“, „Erscheinen“) enden in ihrer Endstellung: mit "
        "action.setLoop(THREE.LoopOnce, 1) und action.clampWhenFinished = true abspielen. Jedes Teil und "
        "jedes im Studio zusammengefasste Einzelteil (z.B. ein Arm aus mehreren Formen) ist ein "
        "eigener, benannter Knoten (gltf.scene.getObjectByName); sein Ursprung ist der im Studio "
        "gesetzte Ankerpunkt, eigene Drehungen im Spielcode laufen also von selbst um diesen Punkt. "
        "Befestigungspunkte aus dem Studio sind leere, benannte Knoten (z.B. „Hand“): etwas daran "
        "hängen mit gltf.scene.getObjectByName(name).add(objekt). Was im Studio „fest verbunden“ wurde "
        "(der Hut am Kopf), hängt in der Datei schon als Kind unter seinem Ziel und folgt dessen "
        "Bewegungen von selbst. Einbinden mit three.js r164 und dem GLTFLoader, beides selbst gehostet unter "
        "/assets/vendor/three/ (three.module.min-0.164.1.js, GLTFLoader-0.164.1.js) — nichts "
        "von einem CDN laden. Die .glb-Dateien nicht von Hand ändern; das Studio überschreibt sie "
        "beim nächsten Speichern. "
        + model_hint +
        f"Hat das Spiel Karten im Format {MAP_DIR_NAME}/<karte>/<karte>.js (window.WB_MAPS), kann der "
        "Nutzer sie im Karten-Editor des Studios ändern: Gebiete, Namen, Reiche, Nachbarschaften, "
        "Burgen, Häfen und die Umrisse. Der Editor ersetzt dabei nur die betroffenen Listen "
        "(continents, regions, allTerritories, castles, harbors, capitals) und lässt den Rest der "
        "Datei stehen; Kommentare innerhalb dieser Listen gehen dabei verloren. Die Fassung vor jedem "
        f"Speichern liegt unter {UPLOAD_DIR_NAME}/karten-sicherung/. "
        "Neue Karten legt der Editor als eigene Datei an und bindet sie hinter dem letzten "
        "Karten-Skript in die index.html ein; erreichbar sind sie dann über ?map=<karte>. Soll eine "
        "neue Karte auch in der Lobby des Spiels wählbar sein, ist das deine Aufgabe (Kachel/Auswahl "
        "im Spiel ergänzen, Übersetzungen der Gebietsnamen). "
        f"Im Ordner {SOUND_DIR_NAME}/ liegen Töne aus dem Ton-Studio (brettspiele.fun/studio/ton/): je "
        "Ton eine Beschreibung <name>.json mit \"kind\" = sfx (Effekt), music (Musik, meist als "
        "Schleife), clip (Aufnahme oder hochgeladene Datei, z.B. ein gesprochener Kommentar) oder "
        "speech (Sprechtext, den das Gerät des Spielers vorliest) und \"title\" als Name. Effekte "
        "und Musik sind dort als Rezept gespeichert und werden erst im Browser erzeugt — abgespielt "
        "wird deshalb über das Skript /assets/sounds/studio-sound.js (klassisches <script> mit "
        "?v=<Datum>, nichts von einem CDN): BrettStudioSound.play('sounds/<name>') lädt und spielt "
        "einen Ton; für Musik const m = await BrettStudioSound.load('sounds/<name>'), dann "
        "m.play({fade: 1.5}) und m.stop({fade: 2}). play() nimmt außerdem volume (0…1), rate "
        "(Tonhöhe von Effekten/Aufnahmen), loop und bei Sprechtexten text/lang (z.B. die "
        "Übersetzung in der Sprache des Spielers). Das Skript beachtet die Stummschaltung und die "
        "Lautstärkeregler der Seite von selbst. Browser geben Ton erst nach dem ersten Klick oder "
        "Tastendruck frei — Musik also beim Spielstart-Knopf beginnen, nicht beim Laden der Seite. "
        "Das Studio bekommt laufend neue Instrumente und Klangregler; der Browser behält das Skript "
        "aber unter seinem ?v= dauerhaft. Klingt eine Musik im Spiel anders als im Studio (z.B. "
        "Klavier statt des gewählten Instruments), ?v= an der Einbindung auf das heutige Datum setzen. "
        "Effekte und Aufnahmen liegen zusätzlich als Audiodatei gleichen Namens daneben. Die "
        "Dateien nicht von Hand ändern; das Ton-Studio überschreibt sie beim nächsten Speichern. "
        f"Gibt es einen Ordner {BOARD_DIR_NAME}/, liegen darin Spielbretter aus dem Brett-Editor "
        "(brettspiele.fun/studio/brett/): je Karte <name>.json mit board.loop (Rundweg als "
        "[Zeile, Spalte] in Laufrichtung, loop[0] = Start), board.branches ({from, to, cells} — "
        "Abzweig zwischen zwei Rundweg-Feldern), board.types (fest gesetzte Feldarten), "
        "board.terrain ([Zeile, Spalte, Art]) und board.fill. index.json daneben führt der Server "
        "selbst; das Spiel liest daraus seine Kartenwahl. Beides nicht von Hand ändern. Soll ein "
        f"Spiel solche Bretter bekommen, den Ordner {BOARD_DIR_NAME}/ anlegen — dann bietet das "
        "Studio den Editor dafür an. "
        f"Gibt es einen Ordner {ARENA_DIR_NAME}/, liegen darin Karten aus dem Arena-Editor "
        "(brettspiele.fun/studio/arena/) für einzelne Minispiele oder Strecken: je Karte <name>.json "
        "mit game (für welches Minispiel) und arena — kind \"field\" (radius, items [{t, x, z, r, …}]), "
        "\"grid\" (cols, rows, cells als Zeilen aus Zeichen) oder \"track\" (points [[x, z], …], "
        "geschlossene Schleife in Fahrtrichtung; dazu optional items wie beim Feld, sections "
        "[{from: Wegpunkt, …Zahlen}] für Abschnitte, colors {key: \"#rrggbb\"} und size {w, h} für die Größe "
        "der Spielfläche) — sowie arena.opts (Zahlen wie die Spielzeit). "
        "index.json führt der Server selbst, beides nicht von Hand ändern. Was der Editor anbietet "
        f"(Minispiele, Bausteine, Grenzen, Vorlagen), steht in {ARENA_DIR_NAME}/{ARENA_SCHEMA}.json — "
        "die gehört zum Spiel und wird von Hand gepflegt: bekommt ein weiteres Minispiel Karten, dort "
        "einen Eintrag ergänzen und im Spiel die Karte auswerten. Bei Strecken bietet das Schema außerdem "
        "items (setzbare Objekte), sections ({label, props}: Werte je Abschnitt), colors, area (Größe der "
        "Spielfläche) und opts mit options (Auswahl) an. WICHTIG: Baust du etwas Neues ein, das auf einer "
        "Karte vorkommen kann (ein Objekt, Hindernis, Belag, eine Einstellung), trage es im selben Schritt im "
        f"Schema ein und werte es im Spiel aus — so kann der Nutzer es sofort im Studio setzen. "
        + kit_hint + lib_hint + memory_hint +
        "Deploy und Zurücksetzen laufen ausschließlich über die "
        f"Buttons in der Terminal-Leiste und wirken immer nur auf „{slug}“. "
        + soon_hint + test_hint +
        f"Vorschau während der Entwicklung: https://brettspiele.fun/testing/games/{slug}/"
    )]
    return args


def safe_upload_name(name: str) -> str:
    """Dateinamen aus dem Browser entschärfen: nur der Basisname, harmlose
    Zeichen, bekannte Endung, begrenzte Länge. "" = abgelehnt."""
    name = os.path.basename(str(name or "").strip().replace("\\", "/"))
    name = UPLOAD_NAME_RE.sub("-", name).strip("-.")
    stem, ext = os.path.splitext(name)
    if ext.lower() not in UPLOAD_EXTS:
        return ""
    return (stem[:60] or "datei") + ext.lower()


def reserve_upload_path(workdir: str, name: str):
    """.uploads/ anlegen, auf Ausbruch prüfen und einen freien Namen finden.
    Rückgabe: (absoluter Pfad, Pfad relativ zum Arbeitsverzeichnis)."""
    updir = os.path.join(workdir, UPLOAD_DIR_NAME)
    os.makedirs(updir, mode=0o755, exist_ok=True)
    # Der Ordner gehört derselben UID wie die Claude-Sitzung; ein untergeschobener
    # Symlink darf den Upload nicht aus dem Arbeitsverzeichnis herausführen.
    root = os.path.realpath(workdir)
    if os.path.islink(updir) or not os.path.realpath(updir).startswith(root + os.sep):
        raise OSError("upload dir escapes workdir")
    stem, ext = os.path.splitext(name)
    final, n = name, 1
    while os.path.exists(os.path.join(updir, final)):
        n += 1
        if n > 999:
            raise OSError("too many uploads named " + name)
        final = "%s-%d%s" % (stem, n, ext)
    return os.path.join(updir, final), os.path.join(UPLOAD_DIR_NAME, final)


def _discard_partial_upload(path: str) -> None:
    """Halbe Datei nach Abbruch wegräumen — sonst liegt ein unbrauchbarer
    Torso in .uploads/ und der nächste Versuch bekommt "-2" angehängt."""
    try:
        os.unlink(path)
    except OSError:
        pass


def model_max_bytes(gdir: str) -> int:
    """Wie groß darf ein Modell in diesem Spiel gerade sein? Feste Grenze, wenn
    eine gesetzt ist — sonst so viel, wie die Platte über die Reserve hinaus
    hergibt, höchstens MODEL_CEILING_BYTES."""
    if MODEL_MAX_BYTES > 0:
        return MODEL_MAX_BYTES
    free = upload_free_bytes(gdir)
    if free < 0:
        return MODEL_CEILING_BYTES
    return max(0, min(MODEL_CEILING_BYTES, free - UPLOAD_MIN_FREE_BYTES))


def upload_free_bytes(workdir: str) -> int:
    """Freier Platz auf dem Dateisystem des Arbeitsverzeichnisses (-1 = unbekannt)."""
    try:
        return shutil.disk_usage(workdir).free
    except OSError:
        return -1


def store_upload(workdir: str, name: str, data: bytes) -> str:
    """Hochgeladene Datei in <workdir>/.uploads/ ablegen, ohne je etwas zu
    überschreiben. Rückgabe: Pfad relativ zum Arbeitsverzeichnis — genau das
    tippt das Frontend anschließend in die Claude-Eingabe."""
    path, rel = reserve_upload_path(workdir, name)
    with open(path, "wb") as fh:
        fh.write(data)
    os.chmod(path, 0o644)
    return rel


def editable_game_dir(auth: dict, slug: str):
    """Spielordner der Testumgebung, in den der Nutzer schreiben darf — für das
    3D-Studio. Gleiche Regel wie beim Öffnen einer Terminal-Sitzung
    (resolve_game_workdir): Admin und Seiten-Recht jedes Spiel, sonst nur eigene, freigegebene
    und noch unbeanspruchte; Vorlagen nur mit Seiten-Recht, Archiviertes gar
    nicht. Rückgabe: (gdir, error)."""
    slug = str(slug or "")
    if not GAME_SLUG_RE.match(slug) or slug in RESERVED_SLUGS:
        return "", "bad_game_name"
    games_root = testing_games_root()
    if not games_root or not os.path.isdir(games_root):
        return "", "games_dir_missing"
    if is_template_slug(slug) and not auth.get("canSite"):
        return "", "game_denied"
    gdir = os.path.join(games_root, slug)
    if os.path.islink(gdir) or not os.path.isdir(gdir):
        return "", "game_missing"
    if game_is_archived(slug):
        return "", "game_archived"
    if not edits_every_game(auth) and slug not in {g["id"] for g in games_for_user(auth)}:
        return "", "game_denied"
    return gdir, ""


def public_dir(path: str) -> None:
    """Ordner anlegen, den der Webserver lesen darf. Der Dienst läuft mit
    UMask 0077, und die beschneidet auch makedirs(mode=0o755) auf 0700 — nginx
    fände darin nichts (404 für jeden Ton, jedes Modell, jede Karte)."""
    os.makedirs(path, mode=0o755, exist_ok=True)
    if not os.path.islink(path):
        os.chmod(path, 0o755)


def library_dir(create: bool = False) -> str:
    """Ordner der Modell-Sammlung in der Testumgebung ("" = gibt es nicht)."""
    if not START_DIR or not os.path.isdir(START_DIR):
        return ""
    ldir = os.path.join(os.path.realpath(START_DIR), LIB_DIR_NAME)
    if os.path.islink(ldir):
        return ""
    if create:
        try:
            public_dir(ldir)
        except OSError as exc:
            log.warning("library dir failed: %s", exc)
            return ""
    return ldir if os.path.isdir(ldir) else ""


def is_library_dir(gdir: str) -> bool:
    return bool(START_DIR) and os.path.realpath(gdir) == os.path.join(os.path.realpath(START_DIR), LIB_DIR_NAME)


def lib_meta_load(ldir: str) -> dict:
    """Begleitdatei der Sammlung: {"models": {name: {owner, group, created}}}.
    Fehlt sie oder ist sie kaputt, gilt jedes Modell als herrenlos — dann darf
    nur ändern, wer ohnehin alles bearbeiten darf."""
    path = os.path.join(ldir, LIB_META_NAME)
    meta = {}
    try:
        if not os.path.islink(path):
            with open(path, encoding="utf-8") as fh:
                meta = json.load(fh)
    except (OSError, ValueError):
        meta = {}
    if not isinstance(meta, dict):
        meta = {}
    if not isinstance(meta.get("models"), dict):
        meta["models"] = {}
    return meta


def lib_meta_save(ldir: str, meta: dict) -> None:
    path = os.path.join(ldir, LIB_META_NAME)
    if os.path.islink(path):
        raise OSError("library meta is a symlink")
    tmp = os.path.join(ldir, ".%s.%s.tmp" % (LIB_META_NAME.strip("."), uuid.uuid4().hex[:8]))
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=1, sort_keys=True)
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def clean_group(value) -> str:
    """Gruppenname, wie ihn jemand eintippt: eine Zeile, ohne Steuerzeichen."""
    text = re.sub(r"[\x00-\x1f\x7f]+", " ", str(value or ""))
    return re.sub(r"\s+", " ", text).strip()[:LIB_GROUP_MAX]


def lib_entry(meta: dict, name: str) -> dict:
    entry = meta.get("models", {}).get(name)
    return entry if isinstance(entry, dict) else {}


def lib_can_edit(auth: dict, entry: dict) -> bool:
    """Ändern/Löschen eines Sammlungs-Modells: wer es angelegt hat — und wer
    das Seiten-Recht hat oder Admin ist. Benutzen dürfen es alle."""
    if edits_every_game(auth):
        return True
    owner = entry.get("owner") if entry else ""
    return bool(owner) and owner == auth.get("username")


_live_state_cache: Dict[str, tuple] = {}


def lib_live_state(ldir: str, name: str) -> str:
    """Stand eines Sammlungs-Modells gegenüber live: "aktuell", "geaendert"
    (Testing weicht ab) oder "neu" (noch nie live). Der Inhaltsvergleich wird
    über Größe + Zeitstempel beider Dateien zwischengespeichert."""
    if not LIVE_DIR:
        return ""
    src = os.path.join(ldir, name + ".glb")
    dst = os.path.join(LIVE_DIR, LIB_DIR_NAME, name + ".glb")
    try:
        sd = os.stat(dst)
    except OSError:
        return "neu"
    try:
        ss = os.stat(src)
    except OSError:
        return ""
    key = (ss.st_size, ss.st_mtime_ns, sd.st_size, sd.st_mtime_ns)
    hit = _live_state_cache.get(src)
    if hit and hit[0] == key:
        return hit[1]
    state = "geaendert"
    if ss.st_size == sd.st_size:
        try:
            with open(src, "rb") as a, open(dst, "rb") as b:
                state = "aktuell" if a.read() == b.read() else "geaendert"
        except OSError:
            return ""
    _live_state_cache[src] = (key, state)
    return state


def lib_update(ldir: str, name: str, change) -> None:
    """Eintrag eines Modells unter der Sperre ändern; change(entry) liefert den
    neuen Eintrag oder None zum Entfernen."""
    with lib_meta_lock:
        meta = lib_meta_load(ldir)
        entry = change(dict(lib_entry(meta, name)))
        if entry is None:
            meta["models"].pop(name, None)
        else:
            meta["models"][name] = entry
        lib_meta_save(ldir, meta)


def workshop_dir(user_home: str, create: bool = False) -> str:
    """Arbeitsordner der Modell-Werkstatt im HOME des Nutzers."""
    wdir = os.path.join(user_home, WORKSHOP_DIR_NAME)
    if create:
        for sub in ("", WORKSHOP_OUT, WORKSHOP_MARKS):
            os.makedirs(os.path.join(wdir, sub), mode=0o700, exist_ok=True)
    return wdir


def is_workshop_dir(cwd: str, user_home: str) -> bool:
    return bool(cwd) and os.path.realpath(cwd) == os.path.realpath(workshop_dir(user_home))


def adopt_workshop(auth: dict, user_home: str, ldir: str) -> dict:
    """Fertige Modelle aus <Werkstatt>/fertig/ in die Sammlung übernehmen.
    Jede Datei wird geprüft wie ein Upload aus dem Studio (gültige .glb, alles
    eingebettet, Größe) und darf ein vorhandenes Modell nur ersetzen, wenn es
    dem Nutzer gehört. Die bisherige Fassung wird vorher gesichert. Was nicht
    geht, wandert mit Begründung nach fertig/abgelehnt/ — sonst meldete jede
    Abfrage dieselbe Datei erneut."""
    out = os.path.join(workshop_dir(user_home), WORKSHOP_OUT)
    adopted, rejected = [], []
    if os.path.islink(out) or not os.path.isdir(out):
        return {"adopted": adopted, "rejected": rejected}
    now = time.time()
    try:
        entries = sorted(os.scandir(out), key=lambda e: e.name)
    except OSError:
        entries = []
    for e in entries:
        stem, ext = os.path.splitext(e.name)
        if ext != ".glb" or not e.is_file(follow_symlinks=False):
            continue
        st = e.stat(follow_symlinks=False)
        if now - st.st_mtime < 2:
            continue                      # wird vermutlich noch geschrieben
        err, data = "", b""
        if not MODEL_NAME_RE.match(stem):
            err = "bad_name"
        elif st.st_size > model_max_bytes(ldir):
            err = "too_large"
        else:
            try:
                with open(e.path, "rb") as fh:
                    data = fh.read()
            except OSError:
                continue
            err = glb_problem(data)
            if err == "not_glb" and now - st.st_mtime < 30:
                continue                  # halbe Datei eines laufenden Schreibvorgangs
        final = os.path.join(ldir, stem + ".glb")
        entry, exists = {}, False
        if not err:
            entry = lib_entry(lib_meta_load(ldir), stem)
            exists = bool(entry) or os.path.lexists(final)
            if exists and not lib_can_edit(auth, entry):
                err = "model_denied"
        if not err:
            if exists and os.path.isfile(final) and not os.path.islink(final):
                backup_file(ldir, "modelle-sicherung", final)
            err = save_model(ldir, stem, "glb", data, True)
        png = os.path.join(out, stem + ".png")
        if err:
            try:
                rdir = os.path.join(out, WORKSHOP_REJECTED)
                os.makedirs(rdir, mode=0o700, exist_ok=True)
                os.replace(e.path, os.path.join(rdir, e.name))
                with open(os.path.join(rdir, stem + ".txt"), "w", encoding="utf-8") as fh:
                    fh.write(WORKSHOP_REJECT_TEXT.get(err, err) + "\n")
            except OSError as exc:
                log.warning("workshop reject failed %s: %s", e.path, exc)
            rejected.append({"name": stem, "error": err})
            continue
        has_thumb = False
        try:
            if os.path.isfile(png) and not os.path.islink(png) and os.path.getsize(png) <= MODEL_THUMB_MAX_BYTES:
                with open(png, "rb") as fh:
                    has_thumb = save_model(ldir, stem, "png", fh.read(), True) == ""
            if not entry:
                lib_update(ldir, stem, lambda old: {"owner": auth["username"], "group": "", "created": int(now)})
            os.unlink(e.path)
            if os.path.lexists(png):
                os.unlink(png)
        except OSError as exc:
            log.warning("workshop adopt cleanup failed %s: %s", e.path, exc)
        adopted.append({"name": stem, "new": not exists, "thumb": has_thumb})
        log.info("model adopt user=%s name=%s new=%s bytes=%d", auth["username"], stem, not exists, len(data))
    return {"adopted": adopted, "rejected": rejected}


WORKSHOP_REJECT_TEXT = {
    "bad_name": "Abgelehnt: der Dateiname ist kein gültiger Modellname (a-z, 0-9, Bindestrich, höchstens 40 Zeichen).",
    "too_large": "Abgelehnt: die Datei ist zu groß.",
    "not_glb": "Abgelehnt: keine gültige glTF-2.0-Binärdatei (.glb).",
    "external_refs": "Abgelehnt: die Datei verweist auf Dateien außerhalb (Texturen/Puffer per URL). Alles muss in der .glb eingebettet sein.",
    "model_denied": "Abgelehnt: ein Modell dieses Namens gibt es schon, und es gehört jemand anderem. Unter einem anderen Namen speichern.",
    "too_many_models": "Abgelehnt: die Sammlung ist voll.",
    "write_failed": "Abgelehnt: die Datei ließ sich nicht in die Sammlung schreiben.",
}


def store_mark(user_home: str, name: str, data: bytes) -> str:
    """Bild einer Markierung aus dem Studio in der Werkstatt ablegen (damit
    Claude es ansehen kann). Rückgabe: Pfad relativ zur Werkstatt oder ""."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return ""
    mdir = os.path.join(workshop_dir(user_home, create=True), WORKSHOP_MARKS)
    if os.path.islink(mdir):
        return ""
    stem = name if MODEL_NAME_RE.match(name or "") else "modell"
    fname = "%s-%s.png" % (stem, time.strftime("%H%M%S"))
    try:
        with open(os.path.join(mdir, fname), "wb") as fh:
            fh.write(data)
        old = sorted((e for e in os.scandir(mdir) if e.name.endswith(".png")), key=lambda e: e.stat().st_mtime)
        for e in old[:-WORKSHOP_MARK_KEEP]:
            os.unlink(e.path)
    except OSError as exc:
        log.warning("mark store failed: %s", exc)
        return ""
    return WORKSHOP_MARKS + "/" + fname


def workshop_scope_args(user_home: str, sid: str, wdir: str) -> list:
    """Kommandozeilen-Argumente der Modell-Werkstatt: Spiele und Sammlung
    lesbar, geschrieben wird nur im eigenen Arbeitsordner."""
    deny, extra, unreadable = [], [], []
    def block(path, tools):
        ap = os.path.realpath(path)
        if "Read" in tools:
            unreadable.append(ap)
        for tool in tools:
            deny.append("%s(/%s)" % (tool, ap))
            deny.append("%s(/%s/**)" % (tool, ap))
    if LIVE_DIR:
        block(LIVE_DIR, ("Read", "Edit"))
    if TOOLS_DIR:
        block(TOOLS_DIR, ("Read", "Edit"))
    if START_DIR and os.path.isdir(START_DIR):
        testing = os.path.realpath(START_DIR)
        try:
            for e in os.scandir(testing):
                if e.name in ("games", LIB_DIR_NAME):
                    block(e.path, ("Edit",))
                    extra.append(e.path)
                else:
                    block(e.path, ("Read", "Edit"))
        except OSError as exc:
            log.warning("workshop scope scan failed: %s", exc)
    args = []
    path = scope_settings_path(user_home, sid)
    try:
        os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"permissions": {"deny": deny, "additionalDirectories": extra},
                       "claudeMdExcludes": md_excludes(unreadable)}, fh)
        os.chmod(path, 0o600)
        args += ["--settings", path]
    except OSError as exc:
        log.warning("workshop settings failed: %s", exc)
    lib = os.path.join(os.path.realpath(START_DIR), LIB_DIR_NAME) if START_DIR else LIB_DIR_NAME
    three = os.path.join(TEST_DIR, "site", "assets", "vendor", "three") if TEST_DIR else ""
    builder = os.path.basename(MODEL_BIN) if MODEL_BIN else ""
    args += ["--append-system-prompt", (
        "Diese Sitzung ist die Modell-Werkstatt des 3D-Studios von brettspiele.fun. Der Nutzer sitzt im "
        "Studio (brettspiele.fun/studio/3d/), hat dort ein 3D-Modell geöffnet und schickt dir von dort "
        "Aufträge dazu; das Terminal ist neben dem Modell eingeblendet. Jede Nachricht aus dem Studio "
        "nennt das Modell. Hat der Nutzer etwas markiert, stehen die markierten Teile dabei (Name, Lage "
        "und Größe in Modell-Einheiten) und der Pfad eines Bildes, auf dem die Markierung rosa "
        f"hervorgehoben ist ({WORKSHOP_MARKS}/…png) — sieh dir dieses Bild IMMER zuerst an, daran erkennst "
        "du, welche Stelle gemeint ist. "
        f"Die Modelle liegen in der gemeinsamen Modell-Sammlung {lib}/ als <name>.glb mit Vorschaubild "
        "<name>.png. Die Sammlung und die Spiele sind für dich nur lesbar. "
        f"So lieferst du ein Ergebnis ab: schreibe das fertige Modell nach {WORKSHOP_OUT}/<name>.glb in "
        f"deinem Arbeitsverzeichnis ({wdir}). Gleicher Name wie das geöffnete Modell = es wird ersetzt; "
        "ein anderer Name = ein neues Modell. Der Server übernimmt die Datei innerhalb weniger Sekunden "
        "in die Sammlung, und das Studio lädt sie von selbst neu — der Nutzer sieht deine Änderung also "
        "sofort, ohne etwas zu tun. Die vorige Fassung wird dabei gesichert. Übernommen wird nur eine "
        "gültige glTF-2.0-Binärdatei, in der alles eingebettet ist (keine Texturen oder Puffer per "
        "Verweis), und ein vorhandenes Modell nur, wenn es dem Nutzer gehört; sonst liegt die Datei "
        f"danach in {WORKSHOP_OUT}/{WORKSHOP_REJECTED}/ mit einer <name>.txt, die den Grund nennt — dann "
        "unter neuem Namen abliefern und dem Nutzer sagen, warum. "
        + ((
            f"Modelle, die im Studio aus Grundformen gebaut wurden: {builder} zeigen <name> gibt ihre "
            f"Beschreibung als JSON aus; die änderst du und baust mit {builder} bauen <datei.json> neu — "
            f"das Werkzeug schreibt selbst nach {WORKSHOP_OUT}/ und legt vier Ansichten unter "
            f"ansichten/<name>.png ab (ansehen und prüfen). {builder} formen nennt alle Formen, "
            "Oberflächen und Bewegungsarten. Der Nutzer kann so ein Modell danach im Studio Teil für "
            "Teil weiterbearbeiten — das ist der bevorzugte Weg. Modelle mit einem hochgeladenen Teil "
            "baut das Werkzeug nicht neu. "
        ) if builder else "")
        + ((
            "Hochgeladene Modelle (Netze, Texturen, Skelette, fremde .glb) bearbeitest du mit einem "
            f"node-Skript: three.js r164 samt GLTFLoader und GLTFExporter liegt unter {three}/ "
            "(three.module.min-0.164.1.js, GLTFLoader-0.164.1.js, GLTFExporter-0.164.1.js); weitere "
            "npm-Pakete kannst du im Arbeitsverzeichnis installieren. Achte darauf, dass Texturen beim "
            "Schreiben eingebettet bleiben. "
        ) if three else "")
        + "Ändere nur, was der Auftrag nennt. Namen der Knoten, Ankerpunkte (Ursprung der Teile), die "
        "Lage des Modells (steht auf dem Boden, Ursprung unten in der Mitte, eine Einheit ≈ ein "
        "Spielfeld) und vorhandene Animationen bleiben erhalten — Spiele, die das Modell benutzen, "
        "verlassen sich darauf. Die Bearbeitungsdaten des Studios stehen in scenes[0].extras."
        f"{MODEL_SOURCE_KEY} der .glb; nimm sie nicht heraus, sonst lässt sich das Modell im Studio nicht "
        "mehr in Einzelteilen bearbeiten (bei einem Netz-Umbau, zu dem sie nicht mehr passen, dem "
        "Nutzer das sagen). Arbeite in kleinen Schritten, liefere nach jedem Schritt ab und sag in ein, "
        "zwei Sätzen, was sich geändert hat. Spiele änderst du hier nicht — ein Modell in ein Spiel "
        "einbauen geschieht im Terminal des Spiels (brettspiele.fun/code/). "
        f"Die Datei {GAME_MEMORY_FILE} im Arbeitsverzeichnis ist dein Gedächtnis für diese Werkstatt: "
        "notiere dort knapp, was die nächste Sitzung wissen muss (Arbeitsweisen, die funktioniert haben, "
        "Stolperfallen), und halte sie aktuell."
    )]
    return args


def model_dir(gdir: str, create: bool = False) -> str:
    """models/ im Spielordner. Der Ordner gehört derselben UID wie die
    Terminal-Sitzungen — ein untergeschobener Symlink darf das Speichern nicht
    aus dem Spiel herausführen. Für die Sammlung ist es ihr Ordner selbst."""
    if is_library_dir(gdir):
        if create:
            public_dir(gdir)
        if os.path.islink(gdir):
            raise OSError("library dir is a symlink")
        return gdir
    mdir = os.path.join(gdir, MODEL_DIR_NAME)
    if create:
        public_dir(mdir)
    root = os.path.realpath(gdir)
    if os.path.islink(mdir) or not os.path.realpath(mdir).startswith(root + os.sep):
        raise OSError("model dir escapes game")
    return mdir


def backup_file(gdir: str, kind: str, src: str, keep: int = 20) -> str:
    """Sicherung einer Datei, die das Studio gleich ersetzt, nach
    <spiel>/.uploads/<kind>/<name>-<zeit><endung>. Der Ordner wird nie deployt
    und von nginx nicht ausgeliefert; die Claude-Sitzung des Spiels kann die
    Sicherung zurückkopieren. Rückgabe: Pfad relativ zum Spiel ("" = keine)."""
    try:
        updir = os.path.join(gdir, UPLOAD_DIR_NAME)
        bdir = os.path.join(updir, kind)
        os.makedirs(bdir, mode=0o755, exist_ok=True)
        root = os.path.realpath(gdir)
        if os.path.islink(updir) or os.path.islink(bdir) or not os.path.realpath(bdir).startswith(root + os.sep):
            raise OSError("backup dir escapes game")
        stem, ext = os.path.splitext(os.path.basename(src))
        name = "%s-%s%s" % (stem, time.strftime("%Y%m%d-%H%M%S"), ext)
        shutil.copyfile(src, os.path.join(bdir, name))
        # Nur die jüngsten Sicherungen DIESER Datei behalten.
        mine = sorted(n for n in os.listdir(bdir) if n.startswith(stem + "-") and n.endswith(ext))
        for old in mine[:-keep]:
            os.unlink(os.path.join(bdir, old))
        return os.path.join(UPLOAD_DIR_NAME, kind, name)
    except OSError as exc:
        log.warning("backup failed %s: %s", src, exc)
        return ""


def glb_problem(data: bytes) -> str:
    """Prüft, ob der Rumpf wirklich eine glTF-2.0-Binärdatei ist ("" = in
    Ordnung). Die Datei wird später öffentlich als Teil des Spiels
    ausgeliefert — hier kommt nichts durch, was nur so heißt."""
    if len(data) < 20 or data[:4] != b"glTF":
        return "not_glb"
    version, total = struct.unpack_from("<II", data, 4)
    if version != 2 or total != len(data):
        return "not_glb"
    chunk_len, chunk_type = struct.unpack_from("<II", data, 12)
    if chunk_type != 0x4E4F534A or 20 + chunk_len > len(data):   # "JSON"
        return "not_glb"
    try:
        doc = json.loads(data[20:20 + chunk_len].decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return "not_glb"
    if not isinstance(doc, dict) or not isinstance(doc.get("asset"), dict):
        return "not_glb"
    # Verweise nach außen (Texturen/Puffer per URL) hätten in einem Spiel
    # nichts zu suchen — das Studio bettet alles ein.
    for key in ("buffers", "images"):
        for item in doc.get(key) or []:
            if isinstance(item, dict) and "uri" in item:
                return "external_refs"
    return ""


def glb_is_editable(path: str) -> bool:
    """Trägt die Datei die Bearbeitungsdaten des Studios? Liest nur den
    JSON-Teil am Anfang, nicht die Geometrie."""
    try:
        with open(path, "rb") as fh:
            head = fh.read(20)
            if len(head) < 20 or head[:4] != b"glTF":
                return False
            chunk_len = struct.unpack_from("<I", head, 12)[0]
            if chunk_len > MODEL_CEILING_BYTES:
                return False
            return ('"%s"' % MODEL_SOURCE_KEY).encode() in fh.read(chunk_len)
    except OSError:
        return False


def list_models(slug: str, gdir: str) -> list:
    """Modelle eines Spiels für die Studio-Seitenleiste, neueste zuerst."""
    try:
        mdir = model_dir(gdir)
        entries = list(os.scandir(mdir))
    except OSError:
        return []
    prefix = "/" + os.path.basename(os.path.normpath(START_DIR)) if START_DIR else ""
    base = f"{prefix}/{LIB_DIR_NAME}" if is_library_dir(gdir) else f"{prefix}/games/{slug}/{MODEL_DIR_NAME}"
    out = []
    for e in entries:
        stem, ext = os.path.splitext(e.name)
        if ext != ".glb" or not MODEL_NAME_RE.match(stem) or not e.is_file(follow_symlinks=False):
            continue
        st = e.stat(follow_symlinks=False)
        has_thumb = os.path.isfile(os.path.join(mdir, stem + ".png"))
        out.append({
            "name": stem, "size": st.st_size, "mtime": int(st.st_mtime),
            "url": f"{base}/{stem}.glb",
            "thumb": f"{base}/{stem}.png" if has_thumb else "",
            # Von Hand hineinkopierte Modelle (z.B. Blender-Export) zeigt die
            # Liste, das Studio kann sie aber nicht in Einzelteile zerlegen.
            "editable": glb_is_editable(e.path),
        })
    out.sort(key=lambda m: (-m["mtime"], m["name"]))
    return out


def save_model(gdir: str, name: str, kind: str, data: bytes, overwrite: bool = True) -> str:
    """Modell bzw. Vorschaubild ablegen. Rückgabe: "" oder Fehlerkennung.
    Geschrieben wird über eine Nachbardatei + rename — ein Spiel, das die
    Datei gerade lädt, sieht nie eine halbe."""
    if not MODEL_NAME_RE.match(name) or kind not in MODEL_KINDS:
        return "bad_name"
    if kind == "glb":
        problem = glb_problem(data)
        if problem:
            return problem
    elif data[:8] != b"\x89PNG\r\n\x1a\n":
        return "not_png"
    try:
        mdir = model_dir(gdir, create=True)
        final = os.path.join(mdir, name + MODEL_KINDS[kind])
        if os.path.islink(final):
            return "write_failed"
        exists = os.path.exists(final)
        if kind == "glb" and exists and not overwrite:
            return "model_exists"
        if kind == "glb" and not exists:
            count = sum(1 for n in os.listdir(mdir) if n.endswith(".glb"))
            if count >= (LIB_MAX_MODELS if is_library_dir(gdir) else MODEL_MAX_PER_GAME):
                return "too_many_models"
        # Eine Datei, die nicht aus dem Studio stammt (z.B. Blender-Export),
        # wird beim ersten Speichern umgebaut — die alte Fassung aufheben.
        if kind == "glb" and exists and not glb_is_editable(final):
            backup_file(gdir, "modelle-sicherung", final)
        tmp = os.path.join(mdir, ".%s.%s.tmp" % (name, uuid.uuid4().hex[:8]))
        try:
            with open(tmp, "wb") as fh:
                fh.write(data)
            os.chmod(tmp, 0o644)
            os.replace(tmp, final)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
    except OSError as exc:
        log.warning("model save failed %s/%s: %s", gdir, name, exc)
        return "write_failed"
    return ""


def delete_model(gdir: str, name: str) -> str:
    """Modell samt Vorschaubild entfernen. Rückgabe: "" oder Fehlerkennung."""
    if not MODEL_NAME_RE.match(name):
        return "bad_name"
    try:
        mdir = model_dir(gdir)
        path = os.path.join(mdir, name + ".glb")
        if not os.path.isfile(path) or os.path.islink(path):
            return "not_found"
        os.unlink(path)
        thumb = os.path.join(mdir, name + ".png")
        if os.path.isfile(thumb) and not os.path.islink(thumb):
            os.unlink(thumb)
    except OSError as exc:
        log.warning("model delete failed %s/%s: %s", gdir, name, exc)
        return "not_found" if not os.path.isdir(os.path.join(gdir, MODEL_DIR_NAME)) else "write_failed"
    return ""


def sound_dir(gdir: str, create: bool = False) -> str:
    """sounds/ im Spielordner — gleiche Vorsicht wie bei model_dir."""
    sdir = os.path.join(gdir, SOUND_DIR_NAME)
    if create:
        public_dir(sdir)
    root = os.path.realpath(gdir)
    if os.path.islink(sdir) or not os.path.realpath(sdir).startswith(root + os.sep):
        raise OSError("sound dir escapes game")
    return sdir


def audio_kind(data: bytes) -> str:
    """Dateiendung nach dem Inhalt ("" = kein erlaubtes Audioformat). Die
    Datei wird später öffentlich als Teil des Spiels ausgeliefert — der Name
    allein zählt nicht."""
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return ".wav"
    if data[:4] == b"OggS":
        return ".ogg"
    if data[4:8] == b"ftyp":
        return ".m4a"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return ".webm"
    # MP3: ID3-Kopf oder gleich der erste Frame (Sync-Bits, Layer nicht "reserviert").
    if data[:3] == b"ID3" or (len(data) > 3 and data[0] == 0xFF and data[1] & 0xE0 == 0xE0 and data[1] & 0x06):
        return ".mp3"
    return ""


def sound_json_problem(name: str, data: bytes):
    """Prüft die Beschreibung eines Tons. Rückgabe: (Fehlerkennung, Inhalt).
    Die Zahlen des Rezepts prüft hier niemand — das Abspiel-Skript klemmt
    jeden Wert selbst ein. Wichtig ist nur, dass "file" nicht aus dem Ordner
    herauszeigt."""
    try:
        doc = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return "not_a_sound", {}
    if not isinstance(doc, dict) or not doc.get(SOUND_SOURCE_KEY) or doc.get("kind") not in SOUND_KINDS:
        return "not_a_sound", {}
    ref = doc.get("file")
    if ref:
        stem, ext = os.path.splitext(ref) if isinstance(ref, str) else ("", "")
        if stem != name or ext not in SOUND_AUDIO_TYPES:
            return "bad_file", {}
    elif doc["kind"] == "clip":
        return "bad_file", {}
    return "", doc


def sound_files(sdir: str, name: str) -> list:
    """Vorhandene Dateien eines Tons (Beschreibung und Audio), ohne Symlinks."""
    out = []
    for ext in (".json",) + SOUND_AUDIO_TYPES:
        path = os.path.join(sdir, name + ext)
        if os.path.isfile(path) and not os.path.islink(path):
            out.append(path)
    return out


def list_sounds(slug: str, gdir: str) -> list:
    """Töne eines Spiels für die Studio-Seitenleiste, neueste zuerst. Auch
    Audiodateien ohne Beschreibung (von Hand hineinkopiert) tauchen auf — das
    Studio kann sie übernehmen."""
    try:
        sdir = sound_dir(gdir)
        entries = list(os.scandir(sdir))
    except OSError:
        return []
    prefix = "/" + os.path.basename(os.path.normpath(START_DIR)) if START_DIR else ""
    base = f"{prefix}/games/{slug}/{SOUND_DIR_NAME}"
    found: Dict[str, dict] = {}
    for e in entries:
        stem, ext = os.path.splitext(e.name)
        if not SOUND_NAME_RE.match(stem) or not e.is_file(follow_symlinks=False):
            continue
        if ext != ".json" and ext not in SOUND_AUDIO_TYPES:
            continue
        st = e.stat(follow_symlinks=False)
        item = found.setdefault(stem, {"name": stem, "kind": "clip", "title": "", "url": "", "audio": "",
                                       "size": 0, "mtime": 0, "editable": False})
        item["size"] += st.st_size
        item["mtime"] = max(item["mtime"], int(st.st_mtime))
        if ext != ".json":
            item["audio"] = f"{base}/{e.name}"
            continue
        try:
            with open(e.path, "rb") as fh:
                err, doc = sound_json_problem(stem, fh.read(SOUND_JSON_MAX_BYTES + 1))
        except OSError:
            err, doc = "not_a_sound", {}
        if not err:
            item.update(kind=doc["kind"], title=str(doc.get("title") or "")[:60],
                        url=f"{base}/{e.name}", editable=True)
    # Eine Beschreibung, die sich nicht lesen lässt und keine Audiodatei hat, ist kein Ton.
    out = [i for i in found.values() if i["editable"] or i["audio"]]
    out.sort(key=lambda i: (-i["mtime"], i["name"]))
    return out


def save_sound(gdir: str, name: str, kind: str, data: bytes, overwrite: bool = True):
    """Beschreibung (kind="json") oder Audiodatei (kind="audio") eines Tons
    ablegen. Rückgabe: (Fehlerkennung, Info). Das Studio schickt bei Tönen mit
    Audiodatei erst die Datei, dann die Beschreibung."""
    if not SOUND_NAME_RE.match(name) or kind not in ("json", "audio"):
        return "bad_name", {}
    doc: dict = {}
    if kind == "audio":
        ext = audio_kind(data)
        if not ext:
            return "not_audio", {}
    else:
        ext = ".json"
        err, doc = sound_json_problem(name, data)
        if err:
            return err, {}
    try:
        sdir = sound_dir(gdir, create=True)
        final = os.path.join(sdir, name + ext)
        if os.path.islink(final):
            return "write_failed", {}
        mine = sound_files(sdir, name)
        if mine and not overwrite:
            return "sound_exists", {}
        if not mine:
            stems = {os.path.splitext(n)[0] for n in os.listdir(sdir)
                     if os.path.splitext(n)[1] in (".json",) + SOUND_AUDIO_TYPES}
            if len(stems) >= SOUND_MAX_PER_GAME:
                return "too_many_sounds", {}
        described = os.path.join(sdir, name + ".json") in mine
        if kind == "json" and doc.get("file") and os.path.join(sdir, doc["file"]) not in mine:
            return "file_missing", {}
        # Eine Audiodatei ohne Beschreibung stammt nicht aus dem Studio — vor
        # dem Ersetzen aufheben.
        if kind == "audio" and not described:
            for old in mine:
                backup_file(gdir, "toene-sicherung", old)
        tmp = os.path.join(sdir, ".%s.%s.tmp" % (name, uuid.uuid4().hex[:8]))
        try:
            with open(tmp, "wb") as fh:
                fh.write(data)
            os.chmod(tmp, 0o644)
            os.replace(tmp, final)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        # Genau EINE Audiodatei je Ton: ältere in anderem Format bzw. die eines
        # Tons, der jetzt keine mehr braucht (z.B. Musik), räumen wir weg.
        keep = final if kind == "audio" else os.path.join(sdir, doc["file"]) if doc.get("file") else ""
        for old in mine:
            if not old.endswith(".json") and old != keep:
                os.unlink(old)
    except OSError as exc:
        log.warning("sound save failed %s/%s: %s", gdir, name, exc)
        return "write_failed", {}
    return "", {"file": name + ext}


def delete_sound(gdir: str, name: str) -> str:
    """Ton samt Audiodatei entfernen. Rückgabe: "" oder Fehlerkennung."""
    if not SOUND_NAME_RE.match(name):
        return "bad_name"
    try:
        mine = sound_files(sound_dir(gdir), name)
        if not mine:
            return "not_found"
        for path in mine:
            os.unlink(path)
    except OSError as exc:
        log.warning("sound delete failed %s/%s: %s", gdir, name, exc)
        return "not_found" if not os.path.isdir(os.path.join(gdir, SOUND_DIR_NAME)) else "write_failed"
    return ""


def map_file(gdir: str, map_id: str) -> str:
    """Pfad der Kartendatei oder "" — nur vorhandene, echte Dateien innerhalb
    des Spiels (kein Symlink, der woandershin zeigt)."""
    if not MAP_ID_RE.match(str(map_id or "")):
        return ""
    path = os.path.join(gdir, MAP_DIR_NAME, map_id, map_id + ".js")
    root = os.path.realpath(gdir)
    if os.path.islink(path) or not os.path.isfile(path) or not os.path.realpath(path).startswith(root + os.sep):
        return ""
    return path


def file_sha(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def count_maps(gdir: str) -> int:
    try:
        return sum(1 for e in os.scandir(os.path.join(gdir, MAP_DIR_NAME))
                   if e.is_dir(follow_symlinks=False) and map_file(gdir, e.name))
    except OSError:
        return 0


def list_maps(slug: str, gdir: str) -> list:
    try:
        names = sorted(e.name for e in os.scandir(os.path.join(gdir, MAP_DIR_NAME))
                       if e.is_dir(follow_symlinks=False))
    except OSError:
        return []
    prefix = "/" + os.path.basename(os.path.normpath(START_DIR)) if START_DIR else ""
    out = []
    for name in names:
        path = map_file(gdir, name)
        if not path:
            continue
        try:
            with open(path, encoding="utf-8", errors="replace") as fh:
                head = fh.read(8192)
            st = os.stat(path)
        except OSError:
            continue
        m = re.search(r"""\bname\s*:\s*(["'])(.{1,60}?)\1""", head)
        out.append({"id": name, "name": m.group(2) if m else name, "size": st.st_size,
                    "mtime": int(st.st_mtime),
                    "url": f"{prefix}/games/{slug}/{MAP_DIR_NAME}/{name}/{name}.js"})
    return out


def js_syntax_problem(text: str) -> str:
    """Syntaxprüfung mit node, wenn vorhanden ("" = in Ordnung oder nicht
    prüfbar). Eine Karte mit Syntaxfehler würde das ganze Spiel lahmlegen —
    sie wird vor allen anderen Skripten geladen."""
    if not NODE_BIN:
        return ""
    import subprocess
    import tempfile
    try:
        with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as fh:
            fh.write(text)
            tmp = fh.name
        try:
            res = subprocess.run([NODE_BIN, "--check", tmp], capture_output=True, text=True, timeout=30)
        finally:
            os.unlink(tmp)
        if res.returncode != 0:
            lines = [ln for ln in res.stderr.splitlines() if "Error" in ln]
            return (lines[0] if lines else "Syntaxfehler")[:200]
    except (OSError, subprocess.SubprocessError) as exc:
        log.warning("node --check nicht möglich: %s", exc)
    return ""


def bump_map_marker(gdir: str, map_id: str) -> bool:
    """?v=-Marker des Karten-Skripts in der index.html des Spiels anheben. Live
    liefert nginx .js-Dateien ein Jahr lang als unveränderlich aus — ohne neuen
    Marker sähen wiederkehrende Spieler nach dem Deploy weiter die alte Karte."""
    path = os.path.join(gdir, "index.html")
    try:
        if os.path.islink(path):
            return False
        with open(path, encoding="utf-8") as fh:
            html = fh.read()
        ref = re.escape(f"{MAP_DIR_NAME}/{map_id}/{map_id}.js")
        stamp = time.strftime("%Y%m%d-%H%M%S") + "-studio"
        new, n = re.subn(r"(%s)(\?v=[^\"'\s>]*)?" % ref, lambda m: m.group(1) + "?v=" + stamp, html)
        if not n or new == html:
            return False
        tmp = path + ".studio.tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(new)
        os.chmod(tmp, 0o644)           # sonst 0600 (UMask) → das Spiel antwortet mit 403
        os.replace(tmp, path)
        return True
    except OSError as exc:
        log.warning("cache marker for map %s not bumped: %s", map_id, exc)
        return False


def map_text_problem(map_id: str, data: bytes):
    """Gemeinsame Inhaltsprüfung für Speichern und Anlegen. Rückgabe:
    (Fehlerkennung, Info, Text)."""
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return "bad_text", {}, ""
    if "WB_MAPS" not in text or ('"%s"' % map_id not in text and "'%s'" % map_id not in text):
        return "not_a_map", {}, ""
    problem = js_syntax_problem(text)
    if problem:
        return "syntax_error", {"detail": problem}, ""
    return "", {}, text


def wire_map_script(gdir: str, map_id: str) -> bool:
    """Neue Karte in der index.html des Spiels einbinden: ein <script> hinter
    dem letzten vorhandenen Karten-Skript. Ohne das würde das Spiel die Datei
    nie laden. Gibt es dort noch kein Karten-Skript, bleibt die Seite
    unangetastet (False) — dann ist das Einbinden Handarbeit im Terminal."""
    path = os.path.join(gdir, "index.html")
    try:
        if os.path.islink(path):
            return False
        with open(path, encoding="utf-8") as fh:
            html = fh.read()
        tags = list(re.finditer(r"<script\b[^>]*\bsrc=[\"']%s/[^\"']+\.js[^\"']*[\"'][^>]*>\s*</script>" % MAP_DIR_NAME, html))
        if not tags:
            return False
        stamp = time.strftime("%Y%m%d-%H%M%S") + "-studio"
        tag = '<script src="%s/%s/%s.js?v=%s"></script>' % (MAP_DIR_NAME, map_id, map_id, stamp)
        at = tags[-1].end()
        tmp = path + ".studio.tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(html[:at] + tag + html[at:])
        os.chmod(tmp, 0o644)           # sonst 0600 (UMask) → das Spiel antwortet mit 403
        os.replace(tmp, path)
        return True
    except OSError as exc:
        log.warning("map %s not wired into index.html: %s", map_id, exc)
        return False


def create_map(gdir: str, map_id: str, data: bytes):
    """Neue Karte anlegen. Rückgabe: (Fehlerkennung, Info)."""
    if not MAP_ID_RE.match(str(map_id or "")):
        return "bad_name", {}
    mroot = os.path.join(gdir, MAP_DIR_NAME)
    root = os.path.realpath(gdir)
    if os.path.islink(mroot) or not os.path.isdir(mroot) or not os.path.realpath(mroot).startswith(root + os.sep):
        return "no_maps_dir", {}
    mdir = os.path.join(mroot, map_id)
    if os.path.lexists(mdir):
        return "map_exists", {}
    if count_maps(gdir) >= MAP_MAX_PER_GAME:
        return "too_many_maps", {}
    err, info, _ = map_text_problem(map_id, data)
    if err:
        return err, info
    try:
        os.mkdir(mdir, 0o755)
        os.chmod(mdir, 0o755)          # UMask 0077 des Dienstes, siehe public_dir
        path = os.path.join(mdir, map_id + ".js")
        with open(path, "xb") as fh:
            fh.write(data)
        os.chmod(path, 0o644)
        return "", {"sha": file_sha(path), "wired": wire_map_script(gdir, map_id)}
    except OSError as exc:
        log.warning("map create failed %s/%s: %s", gdir, map_id, exc)
        return "write_failed", {}


def backdrop_paths(gdir: str, map_id: str, create: bool = False):
    """(Ordner, vorhandene Bilddatei oder "", Pfad der Lage-Angaben)."""
    updir = os.path.join(gdir, UPLOAD_DIR_NAME)
    bdir = os.path.join(updir, BACKDROP_DIR)
    if create:
        os.makedirs(bdir, mode=0o755, exist_ok=True)
    root = os.path.realpath(gdir)
    if os.path.islink(updir) or os.path.islink(bdir) or (
            os.path.exists(bdir) and not os.path.realpath(bdir).startswith(root + os.sep)):
        raise OSError("backdrop dir escapes game")
    image = ""
    for ext in BACKDROP_TYPES:
        cand = os.path.join(bdir, map_id + ext)
        if os.path.isfile(cand) and not os.path.islink(cand):
            image = cand
            break
    return bdir, image, os.path.join(bdir, map_id + ".json")


def image_kind(data: bytes) -> str:
    """Dateiendung nach dem Inhalt ("" = kein erlaubtes Bild)."""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if data[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return ""


def store_backdrop(gdir: str, map_id: str, kind: str, data: bytes) -> str:
    """Vorlagen-Bild (kind="image") oder dessen Lage (kind="meta") ablegen,
    kind="delete" räumt beides weg. Rückgabe: "" oder Fehlerkennung."""
    try:
        bdir, image, meta = backdrop_paths(gdir, map_id, create=True)
        if kind == "delete":
            for path in (image, meta):
                if path and os.path.isfile(path):
                    os.unlink(path)
            return ""
        if kind == "meta":
            try:
                raw = json.loads(data.decode("utf-8"))
                clean = {k: float(raw[k]) for k in ("x", "y", "w", "h", "opacity")}
            except (ValueError, KeyError, TypeError, UnicodeDecodeError):
                return "bad_meta"
            if not all(-1e6 < v < 1e6 for v in clean.values()) or clean["w"] <= 0 or clean["h"] <= 0:
                return "bad_meta"
            clean["show"] = bool(raw.get("show", True))
            target, payload = meta, json.dumps(clean).encode()
        else:
            ext = image_kind(data)
            if not ext:
                return "not_an_image"
            if image:
                os.unlink(image)
            target, payload = os.path.join(bdir, map_id + ext), data
        tmp = target + ".tmp"
        with open(tmp, "wb") as fh:
            fh.write(payload)
        os.chmod(tmp, 0o644)
        os.replace(tmp, target)
        return ""
    except OSError as exc:
        log.warning("backdrop %s failed %s/%s: %s", kind, gdir, map_id, exc)
        return "write_failed"


async def send_bytes(writer: asyncio.StreamWriter, ctype: str, body: bytes):
    writer.write((
        "HTTP/1.1 200 OK\r\n"
        f"Content-Type: {ctype}\r\n"
        f"Content-Length: {len(body)}\r\n"
        "Cache-Control: no-store\r\n"
        "X-Content-Type-Options: nosniff\r\n"
        "Connection: close\r\n\r\n"
    ).encode("ascii") + body)
    await writer.drain()


def save_map(gdir: str, map_id: str, data: bytes, base_sha: str):
    """Karte ersetzen. Rückgabe: (Fehlerkennung, Info). `base_sha` ist der
    Stand, von dem der Editor ausging — hat inzwischen jemand anderes die Datei
    geändert (typisch: die Claude-Sitzung desselben Spiels), wird nicht
    überschrieben."""
    path = map_file(gdir, map_id)
    if not path:
        return "map_missing", {}
    try:
        if file_sha(path) != base_sha:
            # Vor der (teuren) Inhaltsprüfung, aber nach den billigen Formfehlern.
            try:
                probe = data.decode("utf-8")
            except UnicodeDecodeError:
                return "bad_text", {}
            if "WB_MAPS" not in probe or ('"%s"' % map_id not in probe and "'%s'" % map_id not in probe):
                return "not_a_map", {}
            return "changed", {}
        err, info, _ = map_text_problem(map_id, data)
        if err:
            return err, info
        backup = backup_file(gdir, "karten-sicherung", path)
        tmp = os.path.join(os.path.dirname(path), ".%s.%s.tmp" % (map_id, uuid.uuid4().hex[:8]))
        try:
            with open(tmp, "wb") as fh:
                fh.write(data)
            os.chmod(tmp, 0o644)
            os.replace(tmp, path)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        return "", {"sha": file_sha(path), "backup": backup, "bumped": bump_map_marker(gdir, map_id)}
    except OSError as exc:
        log.warning("map save failed %s/%s: %s", gdir, map_id, exc)
        return "write_failed", {}


async def handle_map_request(reader, writer, headers: Dict[str, str], request: str, parsed) -> None:
    """HTTP-Endpunkte des Karten-Editors: /ws/terminal/maps (Liste) und
    /ws/terminal/map/save."""
    listing = parsed.path == "/ws/terminal/maps"
    action = "list" if listing else parsed.path.rsplit("/", 1)[-1]
    if action not in ("list", "save", "create", "backdrop"):
        await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
        return
    method = request.split(" ")[0].upper()
    reading = action == "list" or (action == "backdrop" and method == "GET")
    if not reading:
        if method != "POST":
            await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
            return
        if not same_origin(headers):
            await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
            return
    auth = await check_auth(headers)
    if not auth["allowed"] or not safe_username(auth["username"]):
        await send_http(writer, 401, json.dumps(
            {"ok": False, "error": auth.get("reason") or "not_authorized"}))
        return
    q = parse_qs(parsed.query)
    slug = (q.get("game") or [""])[0]
    gdir, err = editable_game_dir(auth, slug)
    if err:
        code = 403 if err in ("game_denied", "game_archived") else 404 if err == "game_missing" else 400
        await send_http(writer, code, json.dumps({"ok": False, "error": err}))
        return
    loop = asyncio.get_running_loop()
    if listing:
        meta = read_game_meta(gdir)
        maps = await loop.run_in_executor(None, list_maps, slug, gdir)
        await send_http(writer, 200, json.dumps({
            "ok": True,
            "game": {"id": slug, "title": _localized(meta.get("title"))[:60] or slug},
            "base": ("/" + os.path.basename(os.path.normpath(START_DIR)) + f"/games/{slug}/") if START_DIR else "",
            "maps": maps, "max": MAP_MAX_PER_GAME,
        }))
        return
    map_id = (q.get("map") or [""])[0]
    if not MAP_ID_RE.match(map_id):
        await send_http(writer, 400, '{"ok":false,"error":"bad_name"}')
        return
    kind = (q.get("kind") or ["image"])[0]
    if action == "backdrop":
        if kind not in ("image", "meta", "delete") or not map_file(gdir, map_id):
            await send_http(writer, 404, '{"ok":false,"error":"map_missing"}')
            return
        if method == "GET":
            try:
                _, image, meta_path = backdrop_paths(gdir, map_id)
                path = meta_path if kind == "meta" else image
                if not path or not os.path.isfile(path):
                    raise OSError("none")
                with open(path, "rb") as fh:
                    body = fh.read()
            except OSError:
                # Keine Vorlage ist der Normalfall, kein Fehler.
                await send_http(writer, 200 if kind == "meta" else 404, '{"ok":true,"none":true}')
                return
            ctype = "application/json" if kind == "meta" else BACKDROP_TYPES[os.path.splitext(path)[1]]
            await send_bytes(writer, ctype, body)
            return
    limit = MAP_MAX_BYTES
    if action == "backdrop":
        limit = BACKDROP_MAX_BYTES if kind == "image" else 4096
    try:
        length = int(headers.get("content-length", "0"))
    except ValueError:
        length = 0
    if length <= 0 and not (action == "backdrop" and kind == "delete"):
        await send_http(writer, 400, '{"ok":false,"error":"bad_length"}')
        return
    if length > limit:
        await send_http(writer, 413, json.dumps({"ok": False, "error": "too_large", "max": limit}))
        return
    free = upload_free_bytes(gdir)
    if UPLOAD_MIN_FREE_BYTES and free >= 0 and free - length < UPLOAD_MIN_FREE_BYTES:
        await send_http(writer, 507, '{"ok":false,"error":"no_space"}')
        return
    try:
        data = await asyncio.wait_for(reader.readexactly(length), timeout=UPLOAD_STALL_TIMEOUT) if length else b""
    except (asyncio.IncompleteReadError, asyncio.TimeoutError):
        await send_http(writer, 400, '{"ok":false,"error":"truncated"}')
        return
    if action == "backdrop":
        err = await loop.run_in_executor(None, store_backdrop, gdir, map_id, kind, data)
        await send_http(writer, 500 if err == "write_failed" else 400 if err else 200,
                        json.dumps({"ok": not err, **({"error": err} if err else {})}))
        return
    if action == "create":
        err, info = await loop.run_in_executor(None, create_map, gdir, map_id, data)
    else:
        err, info = await loop.run_in_executor(None, save_map, gdir, map_id, data, (q.get("base") or [""])[0])
    if err:
        code = (404 if err == "map_missing" else 409 if err in ("changed", "map_exists", "too_many_maps")
                else 500 if err == "write_failed" else 400)
        await send_http(writer, code, json.dumps({"ok": False, "error": err, **info}))
        return
    log.info("map %s user=%s game=%s map=%s bytes=%d", action, auth["username"], slug, map_id, length)
    await send_http(writer, 200, json.dumps({"ok": True, **info}))


async def handle_model_request(reader, writer, headers: Dict[str, str], request: str, parsed) -> None:
    """HTTP-Endpunkte des 3D-Studios: /ws/terminal/models (Liste) sowie
    /ws/terminal/model/save und /ws/terminal/model/delete. Mit ?game=<spiel>
    geht es um die Modelle im Ordner eines Spiels (alter Weg), mit ?lib=1 um
    die gemeinsame Modell-Sammlung; dort kommt /ws/terminal/model/group dazu."""
    method = request.split(" ")[0].upper()
    action = "list" if parsed.path == "/ws/terminal/models" else parsed.path.rsplit("/", 1)[-1]
    if action not in ("list", "save", "delete", "group", "adopt", "mark", "live"):
        await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
        return
    if action != "list":
        if method != "POST":
            await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
            return
        if not same_origin(headers):
            await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
            return
    auth = await check_auth(headers)
    if not auth["allowed"] or not safe_username(auth["username"]):
        await send_http(writer, 401, json.dumps(
            {"ok": False, "error": auth.get("reason") or "not_authorized"}))
        return
    q = parse_qs(parsed.query, keep_blank_values=True)
    loop = asyncio.get_running_loop()
    lib = (q.get("lib") or [""])[0] == "1"
    if lib:
        # Die Sammlung steht jedem offen, der ins Studio darf; wer was ändern
        # darf, entscheidet sich je Modell (lib_can_edit).
        slug = ""
        gdir = library_dir(create=True)
        if not gdir:
            await send_http(writer, 400, '{"ok":false,"error":"games_dir_missing"}')
            return
        user_home = user_home_for(auth["username"])
        if action == "adopt":
            # Das Studio fragt alle paar Sekunden, solange das Claude-Fenster offen ist.
            result = await loop.run_in_executor(None, adopt_workshop, auth, user_home, gdir)
            await send_http(writer, 200, json.dumps({"ok": True, **result}))
            return
        if action == "mark":
            try:
                length = int(headers.get("content-length", "0"))
            except ValueError:
                length = 0
            if length <= 0 or length > WORKSHOP_MARK_MAX_BYTES:
                await send_http(writer, 413 if length > 0 else 400, '{"ok":false,"error":"bad_length"}')
                return
            try:
                data = await asyncio.wait_for(reader.readexactly(length), timeout=UPLOAD_STALL_TIMEOUT)
            except (asyncio.IncompleteReadError, asyncio.TimeoutError):
                await send_http(writer, 400, '{"ok":false,"error":"truncated"}')
                return
            rel = await loop.run_in_executor(None, store_mark, user_home, (q.get("name") or [""])[0], data)
            await send_http(writer, 200 if rel else 400,
                            json.dumps({"ok": bool(rel), **({"path": rel} if rel else {"error": "not_png"})}))
            return
        lmeta = await loop.run_in_executor(None, lib_meta_load, gdir)
    else:
        if action in ("group", "adopt", "mark", "live"):
            await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
            return
        slug = (q.get("game") or [""])[0]
        gdir, err = editable_game_dir(auth, slug)
        if err:
            code = 403 if err in ("game_denied", "game_archived") else 404 if err == "game_missing" else 400
            await send_http(writer, code, json.dumps({"ok": False, "error": err}))
            return
    if action == "list" and lib:
        models = await loop.run_in_executor(None, list_models, "", gdir)
        for mo in models:
            entry = lib_entry(lmeta, mo["name"])
            mo["group"] = clean_group(entry.get("group"))
            # Wer es angelegt hat, bleibt unter den Nutzern ungenannt — das
            # Studio muss nur wissen, ob MAN SELBST es ändern darf.
            mo["mine"] = lib_can_edit(auth, entry)
            mo["live"] = lib_live_state(gdir, mo["name"])
        await send_http(writer, 200, json.dumps({
            "ok": True, "library": True,
            "game": {"id": "", "title": LIB_TITLE},
            "base": "",
            "models": models,
            "groups": sorted({mo["group"] for mo in models if mo["group"]}, key=str.lower),
            "max": LIB_MAX_MODELS, "maxBytes": model_max_bytes(gdir),
        }))
        return
    if action == "list":
        meta = read_game_meta(gdir)
        models = await loop.run_in_executor(None, list_models, slug, gdir)
        await send_http(writer, 200, json.dumps({
            "ok": True,
            "game": {"id": slug, "title": _localized(meta.get("title"))[:60] or slug},
            # Adresse des Spiels in der Testumgebung — das Studio lässt es dort
            # laufen, um per Code gebaute Figuren zu übernehmen.
            "base": ("/" + os.path.basename(os.path.normpath(START_DIR)) + f"/games/{slug}/") if START_DIR else "",
            "models": models, "max": MODEL_MAX_PER_GAME, "maxBytes": model_max_bytes(gdir),
        }))
        return
    name = (q.get("name") or [""])[0]
    if not MODEL_NAME_RE.match(name):
        await send_http(writer, 400, '{"ok":false,"error":"bad_name"}')
        return
    is_new_entry = False
    if lib:
        # Ein vorhandenes Modell fasst nur an, wer es darf. „Vorhanden" heißt:
        # Eintrag ODER Datei — eine Datei ohne Eintrag ist herrenlos.
        entry = lib_entry(lmeta, name)
        exists = bool(entry) or os.path.lexists(os.path.join(gdir, name + ".glb"))
        if exists and not lib_can_edit(auth, entry):
            await send_http(writer, 403, '{"ok":false,"error":"model_denied"}')
            return
        is_new_entry = not entry
        if action == "group":
            if not exists:
                await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
                return
            group = clean_group((q.get("group") or [""])[0])
            try:
                await loop.run_in_executor(None, lib_update, gdir, name, lambda e: {
                    **e, "owner": e.get("owner") or "", "group": group})
            except OSError as exc:
                log.warning("library group failed %s: %s", name, exc)
                await send_http(writer, 500, '{"ok":false,"error":"write_failed"}')
                return
            log.info("model group user=%s name=%s group=%s", auth["username"], name, group)
            await send_http(writer, 200, json.dumps({"ok": True, "group": group}))
            return
        if action == "live":
            # Nur dieses eine Modell live stellen — gleicher Weg wie die
            # Spiel-Verwaltung (Trigger → Root-Runner, der kopiert streng geprüft).
            # Wer es ändern darf (Besitzer, Seiten-Recht, Admin), darf es auch
            # live stellen; das hat lib_can_edit oben schon entschieden.
            if not os.path.isfile(os.path.join(gdir, name + ".glb")):
                await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
                return
            global _root_action_lock
            if _root_action_lock is None:
                _root_action_lock = asyncio.Lock()
            async with _root_action_lock:
                ok, text = await loop.run_in_executor(None, request_root_action_blocking, name, "model")
            if not ok:
                log.warning("model live failed user=%s name=%s: %s", auth["username"], name, text[-300:])
                await send_http(writer, 409 if text == "busy" else 500,
                                json.dumps({"ok": False, "error": "busy" if text == "busy" else "deploy_failed"}))
                return
            log.info("model live user=%s name=%s", auth["username"], name)
            await send_http(writer, 200, json.dumps({"ok": True, "live": lib_live_state(gdir, name)}))
            return
    if action == "delete":
        err = await loop.run_in_executor(None, delete_model, gdir, name)
        if not err and lib:
            try:
                await loop.run_in_executor(None, lib_update, gdir, name, lambda e: None)
            except OSError as exc:
                log.warning("library meta cleanup failed %s: %s", name, exc)
        if not err:
            log.info("model delete user=%s game=%s name=%s", auth["username"], slug or LIB_DIR_NAME, name)
        await send_http(writer, 404 if err == "not_found" else 500 if err else 200,
                        json.dumps({"ok": not err, **({"error": err} if err else {})}))
        return
    kind = (q.get("kind") or ["glb"])[0]
    if kind not in MODEL_KINDS:
        await send_http(writer, 400, '{"ok":false,"error":"bad_kind"}')
        return
    try:
        length = int(headers.get("content-length", "0"))
    except ValueError:
        length = 0
    if length <= 0:
        await send_http(writer, 400, '{"ok":false,"error":"bad_length"}')
        return
    limit = model_max_bytes(gdir) if kind == "glb" else MODEL_THUMB_MAX_BYTES
    if length > limit:
        await send_http(writer, 413, json.dumps({"ok": False, "error": "too_large", "max": limit}))
        return
    free = upload_free_bytes(gdir)
    if UPLOAD_MIN_FREE_BYTES and free >= 0 and free - length < UPLOAD_MIN_FREE_BYTES:
        await send_http(writer, 507, '{"ok":false,"error":"no_space"}')
        return
    try:
        data = await asyncio.wait_for(reader.readexactly(length), timeout=UPLOAD_STALL_TIMEOUT)
    except (asyncio.IncompleteReadError, asyncio.TimeoutError):
        await send_http(writer, 400, '{"ok":false,"error":"truncated"}')
        return
    # "new=1": das Studio legt ein NEUES Modell an und will kein vorhandenes
    # gleichen Namens stillschweigend ersetzen.
    overwrite = (q.get("new") or [""])[0] != "1"
    err = await loop.run_in_executor(None, save_model, gdir, name, kind, data, overwrite)
    if err:
        code = 409 if err in ("model_exists", "too_many_models") else 500 if err == "write_failed" else 400
        await send_http(writer, code, json.dumps({"ok": False, "error": err}))
        return
    if lib and kind == "glb" and is_new_entry:
        # Erstes Speichern: wer es anlegt, dem gehört es. Die Gruppe kommt vom
        # Studio mit (die, in der man gerade arbeitet) und lässt sich ändern.
        group = clean_group((q.get("group") or [""])[0])
        try:
            await loop.run_in_executor(None, lib_update, gdir, name, lambda e: {
                "owner": auth["username"], "group": group, "created": int(time.time())})
        except OSError as exc:
            log.warning("library meta failed %s: %s", name, exc)
    log.info("model save user=%s game=%s name=%s kind=%s bytes=%d",
             auth["username"], slug or LIB_DIR_NAME, name, kind, length)
    await send_http(writer, 200, json.dumps({"ok": True, "name": name, "size": length}))


def board_dir(gdir: str) -> str:
    """boards/ im Spielordner. Wird nie angelegt: gibt es ihn nicht, kann das
    Spiel keine Bretter laden (OSError)."""
    bdir = os.path.join(gdir, BOARD_DIR_NAME)
    root = os.path.realpath(gdir)
    if os.path.islink(bdir) or not os.path.isdir(bdir) or not os.path.realpath(bdir).startswith(root + os.sep):
        raise OSError("no board dir")
    return bdir


def _board_cell(v) -> bool:
    return (isinstance(v, list) and len(v) == 2
            and all(isinstance(n, int) and not isinstance(n, bool) and 0 <= n < BOARD_GRID_MAX for n in v))


def board_json_problem(data: bytes):
    """Prüft die Beschreibung eines Bretts. Rückgabe: (Fehlerkennung, Dokument).
    Geprüft wird die Form — Größen, Typen, Zellen im Raster, zusammenhängender
    Rundweg. Das Spiel prüft beim Laden noch einmal selbst und fällt sonst auf
    ein Zufallsbrett zurück; hier geht es darum, dass im Spielordner nichts
    landet, was kein Brett ist."""
    if len(data) > BOARD_JSON_MAX_BYTES:
        return "too_large", {}
    try:
        doc = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return "not_a_board", {}
    mark = doc.get(SOUND_SOURCE_KEY) if isinstance(doc, dict) else None
    if not isinstance(mark, dict) or mark.get("type") != "board" or not isinstance(doc.get("board"), dict):
        return "not_a_board", {}
    b = doc["board"]
    loop = b.get("loop")
    if not isinstance(loop, list) or not 6 <= len(loop) <= BOARD_LOOP_MAX or not all(_board_cell(c) for c in loop):
        return "bad_loop", {}
    seen = {tuple(c) for c in loop}
    near = lambda a, c: max(abs(a[0] - c[0]), abs(a[1] - c[1])) == 1
    if len(seen) != len(loop) or not all(near(loop[i], loop[(i + 1) % len(loop)]) for i in range(len(loop))):
        return "bad_loop", {}
    branches = b.get("branches", [])
    if not isinstance(branches, list) or len(branches) > BOARD_BRANCH_MAX:
        return "bad_branch", {}
    for br in branches:
        cells = br.get("cells") if isinstance(br, dict) else None
        ends = [br.get("from"), br.get("to")] if isinstance(br, dict) else []
        if (not isinstance(cells, list) or not 1 <= len(cells) <= BOARD_LOOP_MAX
                or not all(_board_cell(c) for c in cells)
                or not all(isinstance(e, int) and not isinstance(e, bool) and 0 <= e < len(loop) for e in ends)
                or ends[0] == ends[1]):
            return "bad_branch", {}
        chain = [loop[ends[0]]] + cells + [loop[ends[1]]]
        if any(tuple(c) in seen for c in cells) or not all(near(chain[i], chain[i + 1]) for i in range(len(chain) - 1)):
            return "bad_branch", {}
        seen.update(tuple(c) for c in cells)
    types = b.get("types", {})
    if not isinstance(types, dict) or len(types) > len(seen) or not all(
            isinstance(k, str) and re.match(r"^\d{1,2},\d{1,2}$", k) and v in BOARD_TILE_TYPES for k, v in types.items()):
        return "bad_types", {}
    terrain = b.get("terrain", [])
    if not isinstance(terrain, list) or len(terrain) > BOARD_TERRAIN_MAX or not all(
            isinstance(t, list) and len(t) == 3 and _board_cell(t[:2])
            and isinstance(t[2], str) and BOARD_KIND_RE.match(t[2]) for t in terrain):
        return "bad_terrain", {}
    if not isinstance(doc.get("title", ""), str):
        return "not_a_board", {}
    return "", doc


def board_files(bdir: str) -> list:
    """(Name, Pfad) aller Brett-Beschreibungen, ohne die Liste selbst und ohne Symlinks."""
    out = []
    for e in os.scandir(bdir):
        stem, ext = os.path.splitext(e.name)
        if ext == ".json" and stem != BOARD_INDEX and SOUND_NAME_RE.match(stem) and e.is_file(follow_symlinks=False):
            out.append((stem, e.path))
    return sorted(out)


def count_boards(gdir: str):
    """Zahl der Bretter fürs Studio; None, wenn das Spiel keine kennt."""
    try:
        return len(board_files(board_dir(gdir)))
    except OSError:
        return None


def list_boards(slug: str, gdir: str) -> list:
    """Bretter eines Spiels für die Seitenleiste des Editors, neueste zuerst."""
    try:
        files = board_files(board_dir(gdir))
    except OSError:
        return []
    prefix = "/" + os.path.basename(os.path.normpath(START_DIR)) if START_DIR else ""
    out = []
    for stem, path in files:
        try:
            st = os.stat(path)
            with open(path, "rb") as fh:
                err, doc = board_json_problem(fh.read(BOARD_JSON_MAX_BYTES + 1))
        except OSError:
            continue
        if err:
            continue
        b = doc["board"]
        out.append({"name": stem, "title": str(doc.get("title") or "")[:60], "size": st.st_size,
                    "mtime": int(st.st_mtime), "rev": doc.get("rev") if isinstance(doc.get("rev"), int) else 0,
                    "tiles": len(b["loop"]) + sum(len(br["cells"]) for br in b.get("branches", [])),
                    "url": f"{prefix}/games/{slug}/{BOARD_DIR_NAME}/{stem}.json"})
    out.sort(key=lambda i: (-i["mtime"], i["name"]))
    return out


def write_board_index(slug: str, gdir: str) -> None:
    """boards/index.json neu schreiben: was die Kartenwahl im Spiel anbietet."""
    bdir = board_dir(gdir)
    items = sorted(list_boards(slug, gdir), key=lambda i: (i["title"].lower(), i["name"]))
    body = json.dumps({SOUND_SOURCE_KEY: {"type": "board-index", "version": 1},
                       "boards": [{"id": i["name"], "title": i["title"] or i["name"], "tiles": i["tiles"], "rev": i["rev"]}
                                  for i in items]}, ensure_ascii=False)
    final = os.path.join(bdir, BOARD_INDEX + ".json")
    if os.path.islink(final):
        raise OSError("index is a link")
    tmp = os.path.join(bdir, ".%s.%s.tmp" % (BOARD_INDEX, uuid.uuid4().hex[:8]))
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(body)
        os.chmod(tmp, 0o644)
        os.replace(tmp, final)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def save_board(slug: str, gdir: str, name: str, data: bytes, overwrite: bool = True):
    """Brett ablegen und die Liste nachführen. Rückgabe: (Fehlerkennung, Info)."""
    if not SOUND_NAME_RE.match(name) or name == BOARD_INDEX:
        return "bad_name", {}
    err, _doc = board_json_problem(data)
    if err:
        return err, {}
    try:
        bdir = board_dir(gdir)
    except OSError:
        return "no_boards_dir", {}
    try:
        final = os.path.join(bdir, name + ".json")
        if os.path.islink(final):
            return "write_failed", {}
        if os.path.exists(final):
            if not overwrite:
                return "board_exists", {}
        elif len(board_files(bdir)) >= BOARD_MAX_PER_GAME:
            return "too_many_boards", {}
        tmp = os.path.join(bdir, ".%s.%s.tmp" % (name, uuid.uuid4().hex[:8]))
        try:
            with open(tmp, "wb") as fh:
                fh.write(data)
            os.chmod(tmp, 0o644)
            os.replace(tmp, final)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        write_board_index(slug, gdir)
    except OSError as exc:
        log.warning("board save failed %s/%s: %s", gdir, name, exc)
        return "write_failed", {}
    return "", {"file": name + ".json"}


def delete_board(slug: str, gdir: str, name: str) -> str:
    """Brett entfernen (eine Sicherung bleibt unter .uploads/). Rückgabe: "" oder Fehlerkennung."""
    if not SOUND_NAME_RE.match(name) or name == BOARD_INDEX:
        return "bad_name"
    try:
        path = os.path.join(board_dir(gdir), name + ".json")
        if os.path.islink(path) or not os.path.isfile(path):
            return "not_found"
        backup_file(gdir, "bretter-sicherung", path)
        os.unlink(path)
        write_board_index(slug, gdir)
    except OSError as exc:
        log.warning("board delete failed %s/%s: %s", gdir, name, exc)
        return "not_found" if not os.path.isdir(os.path.join(gdir, BOARD_DIR_NAME)) else "write_failed"
    return ""


async def handle_board_request(reader, writer, headers: Dict[str, str], request: str, parsed) -> None:
    """HTTP-Endpunkte des Brett-Editors: /ws/terminal/boards (Liste) sowie
    /ws/terminal/board/save und /ws/terminal/board/delete."""
    method = request.split(" ")[0].upper()
    action = "list" if parsed.path == "/ws/terminal/boards" else parsed.path.rsplit("/", 1)[-1]
    if action not in ("list", "save", "delete"):
        await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
        return
    if action != "list":
        if method != "POST":
            await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
            return
        if not same_origin(headers):
            await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
            return
    auth = await check_auth(headers)
    if not auth["allowed"] or not safe_username(auth["username"]):
        await send_http(writer, 401, json.dumps(
            {"ok": False, "error": auth.get("reason") or "not_authorized"}))
        return
    q = parse_qs(parsed.query)
    slug = (q.get("game") or [""])[0]
    gdir, err = editable_game_dir(auth, slug)
    if err:
        code = 403 if err in ("game_denied", "game_archived") else 404 if err == "game_missing" else 400
        await send_http(writer, code, json.dumps({"ok": False, "error": err}))
        return
    loop = asyncio.get_running_loop()
    if action == "list":
        if count_boards(gdir) is None:
            await send_http(writer, 404, '{"ok":false,"error":"no_boards_dir"}')
            return
        meta = read_game_meta(gdir)
        boards = await loop.run_in_executor(None, list_boards, slug, gdir)
        await send_http(writer, 200, json.dumps({
            "ok": True,
            "game": {"id": slug, "title": _localized(meta.get("title"))[:60] or slug},
            "base": ("/" + os.path.basename(os.path.normpath(START_DIR)) + f"/games/{slug}/") if START_DIR else "",
            "boards": boards, "max": BOARD_MAX_PER_GAME,
            "limits": {"grid": BOARD_GRID_MAX, "loop": BOARD_LOOP_MAX, "branches": BOARD_BRANCH_MAX,
                       "terrain": BOARD_TERRAIN_MAX},
        }))
        return
    name = (q.get("name") or [""])[0]
    if not SOUND_NAME_RE.match(name) or name == BOARD_INDEX:
        await send_http(writer, 400, '{"ok":false,"error":"bad_name"}')
        return
    if action == "delete":
        err = await loop.run_in_executor(None, delete_board, slug, gdir, name)
        if not err:
            log.info("board delete user=%s game=%s name=%s", auth["username"], slug, name)
        await send_http(writer, 404 if err == "not_found" else 500 if err else 200,
                        json.dumps({"ok": not err, **({"error": err} if err else {})}))
        return
    try:
        length = int(headers.get("content-length", "0"))
    except ValueError:
        length = 0
    if length <= 0:
        await send_http(writer, 400, '{"ok":false,"error":"bad_length"}')
        return
    if length > BOARD_JSON_MAX_BYTES:
        await send_http(writer, 413, json.dumps({"ok": False, "error": "too_large", "max": BOARD_JSON_MAX_BYTES}))
        return
    try:
        data = await asyncio.wait_for(reader.readexactly(length), timeout=UPLOAD_STALL_TIMEOUT)
    except (asyncio.IncompleteReadError, asyncio.TimeoutError):
        await send_http(writer, 400, '{"ok":false,"error":"truncated"}')
        return
    # "new=1": ein NEUES Brett soll kein vorhandenes gleichen Namens ersetzen.
    overwrite = (q.get("new") or [""])[0] != "1"
    err, info = await loop.run_in_executor(None, save_board, slug, gdir, name, data, overwrite)
    if err:
        code = (409 if err in ("board_exists", "too_many_boards") else 500 if err == "write_failed"
                else 404 if err == "no_boards_dir" else 400)
        await send_http(writer, code, json.dumps({"ok": False, "error": err}))
        return
    log.info("board save user=%s game=%s name=%s bytes=%d", auth["username"], slug, name, length)
    await send_http(writer, 200, json.dumps({"ok": True, "name": name, "size": length, **info}))


def arena_dir(gdir: str) -> str:
    """arenas/ im Spielordner. Wird nie angelegt (OSError, wenn er fehlt)."""
    adir = os.path.join(gdir, ARENA_DIR_NAME)
    root = os.path.realpath(gdir)
    if os.path.islink(adir) or not os.path.isdir(adir) or not os.path.realpath(adir).startswith(root + os.sep):
        raise OSError("no arena dir")
    return adir


def _arena_num(v, lo: float = -ARENA_COORD_MAX, hi: float = ARENA_COORD_MAX) -> bool:
    return (isinstance(v, (int, float)) and not isinstance(v, bool)
            and v == v and lo <= v <= hi)


def _arena_numbers(d, skip=()) -> bool:
    """Ein flaches Objekt aus höchstens 12 benannten Zahlen (Einstellungen, Maße)."""
    return (isinstance(d, dict) and len(d) <= 12 + len(skip)
            and all(isinstance(k, str) and ARENA_KEY_RE.match(k) for k in d)
            and all(_arena_num(v) for k, v in d.items() if k not in skip))


def arena_json_problem(data: bytes):
    """Prüft die Beschreibung einer Arena. Rückgabe: (Fehlerkennung, Dokument).
    Geprüft wird nur die Form (Typen, Größen, Grenzen) — ob eine Karte spielbar
    ist, weiß allein das Spiel; es prüft beim Laden selbst und nimmt sonst seine
    eingebaute Arena."""
    if len(data) > ARENA_JSON_MAX_BYTES:
        return "too_large", {}
    try:
        doc = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return "not_an_arena", {}
    mark = doc.get(SOUND_SOURCE_KEY) if isinstance(doc, dict) else None
    if not isinstance(mark, dict) or mark.get("type") != "arena" or not isinstance(doc.get("arena"), dict):
        return "not_an_arena", {}
    if not isinstance(doc.get("title", ""), str) or len(doc.get("title", "")) > 60:
        return "not_an_arena", {}
    if not isinstance(doc.get("game"), str) or not ARENA_KEY_RE.match(doc["game"]):
        return "bad_game", {}
    a = doc["arena"]
    kind = a.get("kind")
    if kind not in ARENA_KINDS:
        return "bad_kind", {}
    if not _arena_numbers(a.get("opts", {})):
        return "bad_opts", {}
    if kind == "field":
        items = a.get("items", [])
        if not _arena_num(a.get("radius"), 1, ARENA_COORD_MAX):
            return "bad_field", {}
        if not isinstance(items, list) or len(items) > ARENA_ITEM_MAX:
            return "bad_items", {}
        for it in items:
            if (not _arena_numbers(it, skip=("t",)) or not isinstance(it.get("t"), str)
                    or not ARENA_KEY_RE.match(it["t"]) or not _arena_num(it.get("x")) or not _arena_num(it.get("z"))):
                return "bad_items", {}
    elif kind == "grid":
        cols, rows, cells = a.get("cols"), a.get("rows"), a.get("cells")
        if not all(isinstance(n, int) and not isinstance(n, bool) and 2 <= n <= ARENA_GRID_MAX for n in (cols, rows)):
            return "bad_grid", {}
        if (not isinstance(cells, list) or len(cells) != rows or not all(
                isinstance(r, str) and len(r) == cols and ARENA_ROW_RE.match(r) for r in cells)):
            return "bad_grid", {}
    else:
        pts = a.get("points")
        if (not isinstance(pts, list) or not 3 <= len(pts) <= ARENA_POINT_MAX or not all(
                isinstance(q, list) and len(q) == 2 and all(_arena_num(n) for n in q) for q in pts)):
            return "bad_track", {}
        if len({(q[0], q[1]) for q in pts}) != len(pts):
            return "bad_track", {}
        if not set(a) <= ARENA_TRACK_KEYS:
            return "bad_track", {}
        items = a.get("items", [])
        if not isinstance(items, list) or len(items) > ARENA_ITEM_MAX:
            return "bad_items", {}
        for it in items:
            if (not _arena_numbers(it, skip=("t",)) or not isinstance(it.get("t"), str)
                    or not ARENA_KEY_RE.match(it["t"]) or not _arena_num(it.get("x")) or not _arena_num(it.get("z"))):
                return "bad_items", {}
        secs = a.get("sections", [])
        if not isinstance(secs, list) or len(secs) > ARENA_POINT_MAX:
            return "bad_sections", {}
        for q in secs:
            frm = q.get("from") if isinstance(q, dict) else None
            if (not _arena_numbers(q) or not isinstance(frm, int) or isinstance(frm, bool)
                    or not 0 <= frm < len(pts)):
                return "bad_sections", {}
        colors = a.get("colors", {})
        if (not isinstance(colors, dict) or len(colors) > 12 or not all(
                isinstance(k, str) and ARENA_KEY_RE.match(k) and isinstance(v, str) and ARENA_COLOR_RE.match(v)
                for k, v in colors.items())):
            return "bad_colors", {}
        size = a.get("size")
        if size is not None and not (isinstance(size, dict) and set(size) == {"w", "h"}
                                     and _arena_num(size["w"], 100) and _arena_num(size["h"], 100)):
            return "bad_size", {}
    return "", doc


def arena_files(adir: str) -> list:
    """(Name, Pfad) aller Arenen, ohne Liste, Schema und Symlinks."""
    out = []
    for e in os.scandir(adir):
        stem, ext = os.path.splitext(e.name)
        if (ext == ".json" and stem not in (ARENA_INDEX, ARENA_SCHEMA) and SOUND_NAME_RE.match(stem)
                and e.is_file(follow_symlinks=False)):
            out.append((stem, e.path))
    return sorted(out)


def count_arenas(gdir: str):
    """Zahl der Arenen fürs Studio; None, wenn das Spiel keine kennt."""
    try:
        return len(arena_files(arena_dir(gdir)))
    except OSError:
        return None


def list_arenas(slug: str, gdir: str) -> list:
    """Arenen eines Spiels für die Seitenleiste des Editors, neueste zuerst."""
    try:
        files = arena_files(arena_dir(gdir))
    except OSError:
        return []
    prefix = "/" + os.path.basename(os.path.normpath(START_DIR)) if START_DIR else ""
    out = []
    for stem, path in files:
        try:
            st = os.stat(path)
            with open(path, "rb") as fh:
                err, doc = arena_json_problem(fh.read(ARENA_JSON_MAX_BYTES + 1))
        except OSError:
            continue
        if err:
            continue
        out.append({"name": stem, "title": str(doc.get("title") or "")[:60], "size": st.st_size,
                    "mtime": int(st.st_mtime), "rev": doc.get("rev") if isinstance(doc.get("rev"), int) else 0,
                    "game": doc["game"], "kind": doc["arena"]["kind"],
                    "url": f"{prefix}/games/{slug}/{ARENA_DIR_NAME}/{stem}.json"})
    out.sort(key=lambda i: (-i["mtime"], i["name"]))
    return out


def write_arena_index(slug: str, gdir: str) -> None:
    """arenas/index.json neu schreiben: woraus das Spiel seine Karten wählt."""
    adir = arena_dir(gdir)
    items = sorted(list_arenas(slug, gdir), key=lambda i: (i["game"], i["title"].lower(), i["name"]))
    body = json.dumps({SOUND_SOURCE_KEY: {"type": "arena-index", "version": 1},
                       "arenas": [{"id": i["name"], "title": i["title"] or i["name"], "game": i["game"],
                                   "kind": i["kind"], "rev": i["rev"]} for i in items]}, ensure_ascii=False)
    final = os.path.join(adir, ARENA_INDEX + ".json")
    if os.path.islink(final):
        raise OSError("index is a link")
    tmp = os.path.join(adir, ".%s.%s.tmp" % (ARENA_INDEX, uuid.uuid4().hex[:8]))
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(body)
        os.chmod(tmp, 0o644)
        os.replace(tmp, final)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def save_arena(slug: str, gdir: str, name: str, data: bytes, overwrite: bool = True):
    """Arena ablegen und die Liste nachführen. Rückgabe: (Fehlerkennung, Info)."""
    if not SOUND_NAME_RE.match(name) or name in (ARENA_INDEX, ARENA_SCHEMA):
        return "bad_name", {}
    err, _doc = arena_json_problem(data)
    if err:
        return err, {}
    try:
        adir = arena_dir(gdir)
    except OSError:
        return "no_arenas_dir", {}
    try:
        final = os.path.join(adir, name + ".json")
        if os.path.islink(final):
            return "write_failed", {}
        if os.path.exists(final):
            if not overwrite:
                return "arena_exists", {}
        elif len(arena_files(adir)) >= ARENA_MAX_PER_GAME:
            return "too_many_arenas", {}
        tmp = os.path.join(adir, ".%s.%s.tmp" % (name, uuid.uuid4().hex[:8]))
        try:
            with open(tmp, "wb") as fh:
                fh.write(data)
            os.chmod(tmp, 0o644)
            os.replace(tmp, final)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        write_arena_index(slug, gdir)
    except OSError as exc:
        log.warning("arena save failed %s/%s: %s", gdir, name, exc)
        return "write_failed", {}
    return "", {"file": name + ".json"}


def delete_arena(slug: str, gdir: str, name: str) -> str:
    """Arena entfernen (eine Sicherung bleibt unter .uploads/). Rückgabe: "" oder Fehlerkennung."""
    if not SOUND_NAME_RE.match(name) or name in (ARENA_INDEX, ARENA_SCHEMA):
        return "bad_name"
    try:
        path = os.path.join(arena_dir(gdir), name + ".json")
        if os.path.islink(path) or not os.path.isfile(path):
            return "not_found"
        backup_file(gdir, "arenen-sicherung", path)
        os.unlink(path)
        write_arena_index(slug, gdir)
    except OSError as exc:
        log.warning("arena delete failed %s/%s: %s", gdir, name, exc)
        return "not_found" if not os.path.isdir(os.path.join(gdir, ARENA_DIR_NAME)) else "write_failed"
    return ""


async def handle_arena_request(reader, writer, headers: Dict[str, str], request: str, parsed) -> None:
    """HTTP-Endpunkte des Arena-Editors: /ws/terminal/arenas (Liste) sowie
    /ws/terminal/arena/save und /ws/terminal/arena/delete."""
    method = request.split(" ")[0].upper()
    action = "list" if parsed.path == "/ws/terminal/arenas" else parsed.path.rsplit("/", 1)[-1]
    if action not in ("list", "save", "delete"):
        await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
        return
    if action != "list":
        if method != "POST":
            await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
            return
        if not same_origin(headers):
            await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
            return
    auth = await check_auth(headers)
    if not auth["allowed"] or not safe_username(auth["username"]):
        await send_http(writer, 401, json.dumps(
            {"ok": False, "error": auth.get("reason") or "not_authorized"}))
        return
    q = parse_qs(parsed.query)
    slug = (q.get("game") or [""])[0]
    gdir, err = editable_game_dir(auth, slug)
    if err:
        code = 403 if err in ("game_denied", "game_archived") else 404 if err == "game_missing" else 400
        await send_http(writer, code, json.dumps({"ok": False, "error": err}))
        return
    loop = asyncio.get_running_loop()
    if action == "list":
        if count_arenas(gdir) is None:
            await send_http(writer, 404, '{"ok":false,"error":"no_arenas_dir"}')
            return
        meta = read_game_meta(gdir)
        arenas = await loop.run_in_executor(None, list_arenas, slug, gdir)
        base = ("/" + os.path.basename(os.path.normpath(START_DIR)) + f"/games/{slug}/") if START_DIR else ""
        await send_http(writer, 200, json.dumps({
            "ok": True,
            "game": {"id": slug, "title": _localized(meta.get("title"))[:60] or slug},
            "base": base, "schema": base + f"{ARENA_DIR_NAME}/{ARENA_SCHEMA}.json" if base else "",
            "arenas": arenas, "max": ARENA_MAX_PER_GAME,
            "limits": {"items": ARENA_ITEM_MAX, "grid": ARENA_GRID_MAX, "points": ARENA_POINT_MAX},
        }))
        return
    name = (q.get("name") or [""])[0]
    if not SOUND_NAME_RE.match(name) or name in (ARENA_INDEX, ARENA_SCHEMA):
        await send_http(writer, 400, '{"ok":false,"error":"bad_name"}')
        return
    if action == "delete":
        err = await loop.run_in_executor(None, delete_arena, slug, gdir, name)
        if not err:
            log.info("arena delete user=%s game=%s name=%s", auth["username"], slug, name)
        await send_http(writer, 404 if err == "not_found" else 500 if err else 200,
                        json.dumps({"ok": not err, **({"error": err} if err else {})}))
        return
    try:
        length = int(headers.get("content-length", "0"))
    except ValueError:
        length = 0
    if length <= 0:
        await send_http(writer, 400, '{"ok":false,"error":"bad_length"}')
        return
    if length > ARENA_JSON_MAX_BYTES:
        await send_http(writer, 413, json.dumps({"ok": False, "error": "too_large", "max": ARENA_JSON_MAX_BYTES}))
        return
    try:
        data = await asyncio.wait_for(reader.readexactly(length), timeout=UPLOAD_STALL_TIMEOUT)
    except (asyncio.IncompleteReadError, asyncio.TimeoutError):
        await send_http(writer, 400, '{"ok":false,"error":"truncated"}')
        return
    # "new=1": eine NEUE Arena soll keine vorhandene gleichen Namens ersetzen.
    overwrite = (q.get("new") or [""])[0] != "1"
    err, info = await loop.run_in_executor(None, save_arena, slug, gdir, name, data, overwrite)
    if err:
        code = (409 if err in ("arena_exists", "too_many_arenas") else 500 if err == "write_failed"
                else 404 if err == "no_arenas_dir" else 400)
        await send_http(writer, code, json.dumps({"ok": False, "error": err}))
        return
    log.info("arena save user=%s game=%s name=%s bytes=%d", auth["username"], slug, name, length)
    await send_http(writer, 200, json.dumps({"ok": True, "name": name, "size": length, **info}))


async def handle_sound_request(reader, writer, headers: Dict[str, str], request: str, parsed) -> None:
    """HTTP-Endpunkte des Ton-Studios: /ws/terminal/sounds (Liste) sowie
    /ws/terminal/sound/save und /ws/terminal/sound/delete."""
    method = request.split(" ")[0].upper()
    action = "list" if parsed.path == "/ws/terminal/sounds" else parsed.path.rsplit("/", 1)[-1]
    if action not in ("list", "save", "delete"):
        await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
        return
    if action != "list":
        if method != "POST":
            await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
            return
        if not same_origin(headers):
            await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
            return
    auth = await check_auth(headers)
    if not auth["allowed"] or not safe_username(auth["username"]):
        await send_http(writer, 401, json.dumps(
            {"ok": False, "error": auth.get("reason") or "not_authorized"}))
        return
    q = parse_qs(parsed.query)
    slug = (q.get("game") or [""])[0]
    gdir, err = editable_game_dir(auth, slug)
    if err:
        code = 403 if err in ("game_denied", "game_archived") else 404 if err == "game_missing" else 400
        await send_http(writer, code, json.dumps({"ok": False, "error": err}))
        return
    loop = asyncio.get_running_loop()
    if action == "list":
        meta = read_game_meta(gdir)
        sounds = await loop.run_in_executor(None, list_sounds, slug, gdir)
        await send_http(writer, 200, json.dumps({
            "ok": True,
            "game": {"id": slug, "title": _localized(meta.get("title"))[:60] or slug},
            "base": ("/" + os.path.basename(os.path.normpath(START_DIR)) + f"/games/{slug}/") if START_DIR else "",
            "sounds": sounds, "max": SOUND_MAX_PER_GAME, "maxBytes": SOUND_MAX_BYTES,
        }))
        return
    name = (q.get("name") or [""])[0]
    if not SOUND_NAME_RE.match(name):
        await send_http(writer, 400, '{"ok":false,"error":"bad_name"}')
        return
    if action == "delete":
        err = await loop.run_in_executor(None, delete_sound, gdir, name)
        if not err:
            log.info("sound delete user=%s game=%s name=%s", auth["username"], slug, name)
        await send_http(writer, 404 if err == "not_found" else 500 if err else 200,
                        json.dumps({"ok": not err, **({"error": err} if err else {})}))
        return
    kind = (q.get("kind") or ["json"])[0]
    if kind not in ("json", "audio"):
        await send_http(writer, 400, '{"ok":false,"error":"bad_kind"}')
        return
    try:
        length = int(headers.get("content-length", "0"))
    except ValueError:
        length = 0
    if length <= 0:
        await send_http(writer, 400, '{"ok":false,"error":"bad_length"}')
        return
    limit = SOUND_MAX_BYTES if kind == "audio" else SOUND_JSON_MAX_BYTES
    if length > limit:
        await send_http(writer, 413, json.dumps({"ok": False, "error": "too_large", "max": limit}))
        return
    free = upload_free_bytes(gdir)
    if UPLOAD_MIN_FREE_BYTES and free >= 0 and free - length < UPLOAD_MIN_FREE_BYTES:
        await send_http(writer, 507, '{"ok":false,"error":"no_space"}')
        return
    try:
        data = await asyncio.wait_for(reader.readexactly(length), timeout=UPLOAD_STALL_TIMEOUT)
    except (asyncio.IncompleteReadError, asyncio.TimeoutError):
        await send_http(writer, 400, '{"ok":false,"error":"truncated"}')
        return
    # "new=1": ein NEUER Ton soll keinen vorhandenen gleichen Namens ersetzen.
    overwrite = (q.get("new") or [""])[0] != "1"
    err, info = await loop.run_in_executor(None, save_sound, gdir, name, kind, data, overwrite)
    if err:
        code = 409 if err in ("sound_exists", "too_many_sounds") else 500 if err == "write_failed" else 400
        await send_http(writer, code, json.dumps({"ok": False, "error": err}))
        return
    log.info("sound save user=%s game=%s name=%s kind=%s bytes=%d",
             auth["username"], slug, name, kind, length)
    await send_http(writer, 200, json.dumps({"ok": True, "name": name, "size": length, **info}))


def prepare_workspace(user_home: str, auth: dict) -> str:
    """Arbeitsbereich für Nicht-Admins: users/<u>/work verlinkt NUR die eigenen
    bzw. vom Admin freigegebenen Spiele aus der Testumgebung und erklärt die
    Regeln in einer CLAUDE.md. Achtung: alle Sitzungen laufen unter derselben
    Unix-UID — das ist eine Scope-/UX-Grenze für die Claude-Sitzung, keine
    harte Sandbox (harte Grenze ist die Deploy-Autorisierung in authorize_cmd)."""
    workdir = os.path.join(user_home, "work")
    os.makedirs(workdir, mode=0o700, exist_ok=True)
    games_dir = os.path.realpath(os.path.join(START_DIR, "games")) if START_DIR else ""
    slugs = [s for s in (auth.get("projects") or []) if GAME_SLUG_RE.match(s)]
    # Verwaltete Symlinks (alles, was in die Testumgebung zeigt) aktualisieren:
    # entzogene Freigaben und verwaiste Links entfernen, neue anlegen.
    try:
        entries = list(os.scandir(workdir))
    except OSError:
        entries = []
    for e in entries:
        if not e.is_symlink():
            continue
        dest = os.path.realpath(e.path)
        if games_dir and dest.startswith(games_dir + os.sep):
            if e.name not in slugs or not os.path.isdir(dest):
                try:
                    os.unlink(e.path)
                except OSError:
                    pass
    for slug in slugs:
        target = os.path.join(games_dir, slug)
        link = os.path.join(workdir, slug)
        if os.path.isdir(target) and not os.path.lexists(link):
            try:
                os.symlink(target, link)
            except OSError:
                pass
    game_list = ", ".join(slugs) if slugs else "— noch keine —"
    try:
        with open(os.path.join(workdir, "CLAUDE.md"), "w", encoding="utf-8") as fh:
            fh.write(
                f"# brettspiele.fun — Arbeitsbereich von {auth.get('username', '')}\n\n"
                f"- Die Verzeichnisse hier sind Links auf die Spiele, die dieser Nutzer bearbeiten darf: {game_list}.\n"
                f"- Bearbeite AUSSCHLIESSLICH diese Spiele. Alles andere unter {START_DIR}/ "
                "(fremde Spiele, geteilte Assets, Startseite) ist tabu — Freigaben vergibt der Admin.\n"
                f"- Neues Spiel anlegen: Verzeichnis {START_DIR}/games/<slug>/ mit index.html "
                "(Slug: Kleinbuchstaben/Ziffern/-/_). Beim ersten Deploy über das Dropdown wird es "
                "diesem Nutzer automatisch zugeordnet und erscheint auf der Startseite als Community-Spiel.\n"
                "- Deploy und Zurücksetzen laufen nur über die Dropdowns in der Terminal-Leiste, "
                "nicht über eigene Befehle.\n"
                + (f"- Tests: `{os.path.basename(TEST_BIN)} <slug>` prüft Syntax, Übersetzungen, "
                   "referenzierte Dateien und lädt die Seite in einem echten Browser "
                   "(Konsolenfehler, 404er, Handy-Ansicht). Läuft nach jeder Änderung automatisch; "
                   "gemeldete Fehler bitte beheben.\n" if TEST_BIN else "")
                + (f"- Noch nicht fertig? `{os.path.basename(SOON_BIN)} <slug> on` zeigt das Spiel "
                   "im Katalog als ausgegraute „Bald verfügbar\"-Kachel, `off` gibt es frei. "
                   "Der Schalter ist das Feld \"comingSoon\" in games/<slug>/game.json — "
                   "live wirkt er erst mit dem nächsten Deploy.\n" if SOON_BIN else "")
                + "- Vorschau während der Entwicklung: https://brettspiele.fun/testing/games/<slug>/\n"
            )
    except OSError:
        pass
    return workdir


class LiveSession:
    """Eine laufende Claude-PTY-Sitzung, ENTKOPPELT von der WS-Verbindung.

    Die PTY-Ausgabe wird unabhängig vom angedockten Client gelesen und in einem
    Ringpuffer vorgehalten. Verliert der Client die Verbindung, läuft der
    Prozess weiter (nur „losgelöst"); ein neuer Client dockt per ?attach=<id>
    wieder an und bekommt den Puffer als Wiederholung."""

    def __init__(self, sid, username, proc, master, workdir, env, target, is_admin, loop):
        self.id = sid
        self.username = username
        self.proc = proc
        self.master = master
        self.workdir = workdir
        self.env = env
        self.target = target            # Spiel-Slug, SITE_TARGET oder ""
        self.mode = "claude"            # "claude" | "shell" (in create_session gesetzt)
        self.is_admin = is_admin
        self.loop = loop
        self.buffer = bytearray()        # Rohausgabe fürs Replay beim Andocken
        self.sink: Optional[asyncio.Queue] = None  # gesetzt, solange ein Client dranhängt
        self.attach_gen = 0
        self.attach_task = None          # Task der aktuell angedockten Verbindung
        self.cmd_state = {"running": False}
        self.created = loop.time()
        self.last_activity = loop.time()
        self.detached_since = loop.time()   # startet losgelöst bis zum ersten Andocken
        self.dead = False
        self.closing = False             # manuell beendet: nicht mehr anbieten
        self.cleaned = False
        self.monitor = None
        self.reaper = None

    def emit(self, data: bytes):
        """Ausgabe puffern und – falls ein Client dranhängt – weiterreichen."""
        if not data:
            return
        self.buffer += data
        if len(self.buffer) > OUTPUT_BUFFER_MAX:
            del self.buffer[:len(self.buffer) - OUTPUT_BUFFER_MAX]
        q = self.sink
        if q is not None:
            try:
                q.put_nowait(bytes(data))
            except asyncio.QueueFull:
                pass  # langsamer Client: Frame verwerfen statt Speicher fluten

    def on_pty_readable(self):
        try:
            data = os.read(self.master, 65536)
        except BlockingIOError:
            return
        except OSError:
            data = b""
        if not data:  # EOF: der Prozess ist weg (session_reaper räumt auf)
            try:
                self.loop.remove_reader(self.master)
            except (OSError, ValueError):
                pass
            return
        self.last_activity = self.loop.time()
        self.emit(data)

    def title(self):
        return ("Spiel " + self.target) if self.target else "laufende Sitzung"

    def kill(self):
        p = self.proc
        if p.returncode is None:
            try:
                os.killpg(p.pid, signal.SIGHUP)
            except (ProcessLookupError, PermissionError):
                pass
            self.loop.call_later(5, self._force_kill)

    def _force_kill(self):
        if self.proc.returncode is None:
            try:
                os.killpg(self.proc.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass

    def request_close(self):
        """Manuelles Schließen (Nutzer hat eine Sitzung zu viel offen). Ab
        sofort weder auflistbar noch andockbar; das eigentliche Aufräumen macht
        wie immer der session_reaper, sobald der Prozess wirklich weg ist."""
        if self.closing:
            return
        self.closing = True
        self.emit("\r\n\x1b[33m ⏹ Sitzung wird beendet …\x1b[0m\r\n".encode("utf-8"))
        self.kill()


def teardown_session(session: "LiveSession"):
    """Endgültiges Aufräumen, sobald der Claude-Prozess beendet ist."""
    if session.cleaned:
        return
    session.cleaned = True
    session.dead = True
    try:
        session.loop.remove_reader(session.master)
    except (OSError, ValueError):
        pass
    q = session.sink
    if q is not None:
        try:
            q.put_nowait(None)  # angedockten Client aufwecken → Exit senden
        except asyncio.QueueFull:
            pass
    if session.monitor:
        session.monitor.cancel()
    live_sessions.pop(session.id, None)
    try:
        os.close(session.master)
    except OSError:
        pass
    try:  # sitzungseigene Scope-Settings entfernen
        os.unlink(scope_settings_path(user_home_for(session.username), session.id))
    except OSError:
        pass
    log.info("session end user=%s pid=%d id=%s code=%s active=%d",
             session.username, session.proc.pid, session.id, session.proc.returncode, len(live_sessions))


async def session_reaper(session: "LiveSession"):
    """Wartet auf das Prozessende und räumt die Sitzung dann auf — unabhängig
    davon, ob gerade ein Client angedockt ist."""
    try:
        await session.proc.wait()
    except Exception:
        pass
    teardown_session(session)


async def session_idle_monitor(session: "LiveSession"):
    """Beendet Sitzungen bei Untätigkeit (angedockt), nach abgelaufener
    Nachfrist (losgelöst) oder nach der harten Höchstlaufzeit."""
    loop = session.loop
    try:
        while not session.dead:
            await asyncio.sleep(30)
            now = loop.time()
            if now - session.created > MAX_SESSION_LIFETIME:
                log.info("session lifetime cap user=%s id=%s", session.username, session.id)
                session.kill()
                return
            if session.sink is None:
                if session.detached_since is not None and now - session.detached_since > DETACHED_GRACE:
                    log.info("session detached grace expired user=%s id=%s", session.username, session.id)
                    session.kill()
                    return
            elif now - session.last_activity > IDLE_TIMEOUT:
                log.info("session idle timeout user=%s id=%s", session.username, session.id)
                session.kill()
                return
    except asyncio.CancelledError:
        pass


async def run_admin_command(session: "LiveSession", argv, banner):
    """Fester Verwaltungsbefehl als eigener Prozess (NICHT in der Claude-
    Sitzung). Die Ausgabe läuft über den Session-Puffer und überlebt so ein
    Wieder-Andocken bzw. einen zwischenzeitlichen Verbindungsverlust."""
    loop = session.loop
    try:
        session.emit(f"\r\n\x1b[36m ⚙ {banner} …\x1b[0m\r\n".encode("utf-8"))
        proc2 = await asyncio.create_subprocess_exec(
            *argv, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
            cwd=session.workdir, env=session.env,
        )
        while True:
            chunk = await proc2.stdout.read(4096)
            if not chunk:
                break
            session.last_activity = loop.time()
            session.emit(chunk.replace(b"\n", b"\r\n"))
        rc = await proc2.wait()
        session.cmd_state["rc"] = rc
        colour = b"\x1b[32m" if rc == 0 else b"\x1b[31m"
        session.emit(colour + f" ⚙ {banner}: beendet (exit {rc})\x1b[0m\r\n".encode("utf-8"))
    except Exception as exc:
        session.emit(f"\r\n\x1b[31m ⚙ Befehl fehlgeschlagen: {exc}\x1b[0m\r\n".encode("utf-8"))
    finally:
        session.cmd_state["running"] = False
        session.last_activity = loop.time()


async def run_guarded_command(session: "LiveSession", cookie, msg, argv, banner):
    """Autorisierung frisch vom Relay unmittelbar vor der Ausführung (Freigaben/
    Entzug wirken sofort), ggf. neues Spiel zuordnen, dann Kommando starten."""
    loop = session.loop
    try:
        fresh = await check_auth({"cookie": cookie}) if cookie else {"allowed": False}
        if not fresh.get("allowed"):
            session.emit("\r\n\x1b[31m ⚙ Keine Berechtigung (Sitzung abgelaufen? Seite neu laden).\x1b[0m\r\n".encode("utf-8"))
            return
        err, claim_slug = authorize_cmd(msg, fresh)
        if err:
            session.emit(f"\r\n\x1b[31m ⚙ {err}\x1b[0m\r\n".encode("utf-8"))
            return
        if claim_slug:
            res = await loop.run_in_executor(None, claim_project_blocking, cookie, claim_slug)
            if not res.get("ok"):
                session.emit(f"\r\n\x1b[31m ⚙ Spiel „{claim_slug}“ konnte nicht zugeordnet werden: {res.get('error', 'unbekannt')}\x1b[0m\r\n".encode("utf-8"))
                return
            if not res.get("alreadyOwned"):
                session.emit(f"\r\n\x1b[36m ⚙ Neues Spiel „{claim_slug}“ ist jetzt dir zugeordnet (Community-Spiel).\x1b[0m\r\n".encode("utf-8"))
        # Zusicherung erst NACH der Rechteprüfung festhalten — sonst stünde am
        # Spiel eine Erklärung von jemandem, der es gar nicht deployen durfte.
        # Ein einzelnes Spiel trägt sie am Projekt; „all"/„site" sind
        # site-weite Wartung des Betreibers und brauchen keine.
        if str(msg.get("name") or "") == "deploy":
            slug = str(msg.get("target") or "")
            if slug and slug not in ("all", "site"):
                res = await loop.run_in_executor(None, accept_project_terms_blocking, cookie, slug)
                if not res.get("ok"):
                    session.emit(f"\r\n\x1b[31m ⚙ Rechte-Zusicherung konnte nicht vermerkt werden: "
                                 f"{res.get('error', 'unbekannt')} — Deploy abgebrochen.\x1b[0m\r\n".encode("utf-8"))
                    return
        await run_admin_command(session, argv, banner)
    except Exception as exc:
        session.emit(f"\r\n\x1b[31m ⚙ Befehl fehlgeschlagen: {exc}\x1b[0m\r\n".encode("utf-8"))
    finally:
        session.cmd_state["running"] = False


# Deploy/Dry-Run/Reset direkt aus der Spielauswahl, ohne Terminal-Sitzung
# (Nutzerwunsch 2026-10-15: deployen, ohne erst Claude zu starten). Dieselben
# Prüfungen wie der cmd-Zweig einer Sitzung — nur die Sitzungsbindung
# (command_in_session_scope) entfällt, es zählen allein die Kontorechte
# (authorize_cmd, frisch vom Relay unmittelbar vor dem Lauf).
DIRECT_JOB_KEEP = 1800            # fertige Läufe so lange abrufbar (s)
DIRECT_JOB_OUT_MAX = 256 * 1024   # Ausgabe je Lauf, vorne gekürzt
ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
direct_jobs: Dict[str, "DirectJob"] = {}


class DirectJob:
    """Stellvertreter für LiveSession: run_guarded_command/run_admin_command
    laufen unverändert, die Ausgabe landet aber in einem Puffer, den die
    Spielauswahl abfragt, statt in einem PTY."""

    def __init__(self, username: str, name: str, target: str):
        self.id = uuid.uuid4().hex
        self.username = username
        self.name = name
        self.target = target
        self.loop = asyncio.get_running_loop()
        self.out = bytearray()
        self.cmd_state = {"running": True, "rc": None}
        self.finished_at = 0.0
        self.last_activity = self.loop.time()
        home = user_home_for(username)
        self.workdir = home if os.path.isdir(home) else "/"
        self.env = {
            "HOME": self.workdir,
            "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
            "LANG": os.environ.get("LANG", "C.UTF-8"),
            "USER": os.environ.get("USER", "claudecode"),
        }

    def emit(self, data: bytes):
        self.out += data
        if len(self.out) > DIRECT_JOB_OUT_MAX:
            del self.out[:len(self.out) - DIRECT_JOB_OUT_MAX]

    def text(self) -> str:
        raw = self.out.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")
        return ANSI_RE.sub("", raw)


async def run_direct_job(job: DirectJob, cookie: str, msg: dict, argv, banner):
    try:
        await run_guarded_command(job, cookie, msg, argv, banner)
    finally:
        job.cmd_state["running"] = False
        job.finished_at = time.time()


def prune_direct_jobs():
    now = time.time()
    for jid in [j.id for j in direct_jobs.values()
                if j.finished_at and now - j.finished_at > DIRECT_JOB_KEEP]:
        direct_jobs.pop(jid, None)


# Was eine Shell aus /etc WIRKLICH braucht. Der Rest von /etc geht sie nichts
# an: dort liegen die nginx-Site, die systemd-Units samt Environment-Zeilen,
# /etc/brettspiele mit den Geheimnissen und /etc/ssh. Ohne diese Liste wäre
# /etc komplett lesbar — technisch nötig ist davon fast nichts.
# Wie eine Spiel-Shell die Welt sieht (Nutzerwunsch 2026-09-15: „nicht aus dem
# Spiel hinausgehen, nichts außer den eigenen Dateien sehen"): das Spiel liegt
# unter einem neutralen Pfad, das HOME ist ein leeres tmpfs ohne Kontonamen im
# Pfad. Der echte Serverpfad (/var/www/testing/games/<slug>) kommt innen nicht vor.
SHELL_GAME_MOUNT = "/spiel"
SHELL_HOME = "/home/spieler"
# `cd` bleibt im Spiel. Die harte Grenze ist die Sandbox (außer dem Spiel und
# schreibgeschützten Systemdateien existiert innen nichts); das hier ist die
# Bedienungsgrenze darüber, damit `cd ..` nicht ins leere System führt.
SHELL_CD_GUARD = (
    '() { local ziel="${1:-%s}"; [ "$ziel" = "-" ] && ziel="$OLDPWD"; '
    'local echt; echt="$(builtin cd -- "$ziel" 2>/dev/null && pwd -P)" || { builtin cd -- "$ziel"; return; }; '
    'case "$echt" in %s|%s/*) builtin cd -- "$ziel" ;; '
    '*) echo "cd: außerhalb des Spiels nicht möglich — hier gibt es nur %s" >&2; return 1 ;; esac; }'
) % (SHELL_GAME_MOUNT, SHELL_GAME_MOUNT, SHELL_GAME_MOUNT, SHELL_GAME_MOUNT)

SHELL_ETC = (
    "/etc/resolv.conf", "/etc/hosts", "/etc/host.conf", "/etc/nsswitch.conf",
    "/etc/passwd", "/etc/group",              # Namensauflösung für ls/ps/id
    "/etc/ssl", "/etc/ca-certificates.conf", "/etc/ca-certificates",
    "/etc/localtime", "/etc/timezone",
    "/etc/alternatives",                      # viele Werkzeuge hängen daran
    "/etc/profile", "/etc/profile.d", "/etc/bash.bashrc", "/etc/inputrc",
    "/etc/terminfo",
)


def sandbox_argv(user_home: str, workdir: str, site_scope: bool, mode: str = "claude") -> list:
    """bwrap-Argumente, die eine PTY-Sitzung in einen eigenen Namensraum sperren.

    Das ist die erste KERNEL-Grenze in diesem Terminal. Alles andere hier
    (write_scope_settings, authorize_cmd, command_in_session_scope) sind
    Werkzeug- bzw. Protokollgrenzen: sie wirken nur, solange das Kindprogramm
    mitspielt. Claude Code tut das; eine Shell nicht. Was hier zugebunden wird
    und warum — jede Zeile schließt eine konkrete Lücke:

      · `--tmpfs /home` + nur das EIGENE HOME einbinden
        Alle Sitzungen laufen unter derselben Unix-Kennung `claudecode`. Die
        HOMEs sind zwar 0700, das schützt aber nicht zwischen Nutzern DERSELBEN
        UID. Ohne diese Zeile könnte jeder die `~/.claude`-Zugangsdaten aller
        anderen lesen — also deren Anthropic-Anmeldung übernehmen.
      · `/home/claudecode` selbst bleibt draußen
        Dort liegt `.deploy-request`. Der Root-Runner
        (brettspiele-deploy-run) prüft nur, ob das Ziel ein gültiger Slug ist —
        NICHT, wer es angefordert hat. Wer die Datei schreiben kann, deployt die
        ganze Seite an authorize_cmd vorbei. Innen existiert sie nicht.
      · `--tmpfs /opt`
        Versteckt TOOLS_DIR. Deploy/Reset laufen ausschließlich über die
        WS-Nachricht `cmd` → authorize_cmd → run_guarded_command, und das führt
        der Daemon AUSSERHALB der Sandbox aus. Damit ist die Rechteprüfung der
        einzige Weg statt bloß der bequemste.
      · Live-Webroot gar nicht eingebunden
        Er ist root:www-data und ohnehin nicht schreibbar, aber unsichtbar ist
        eindeutiger als „nicht schreibbar".
      · Testumgebung nur lesbar, das eigene Spiel darüber schreibbar
        Reihenfolge zählt: bwrap wertet Bindungen der Reihe nach aus, die
        spätere schreibbare gewinnt über die frühere lesbare.

    `--ro-bind-try /run/systemd/resolve` ist NICHT optional: /etc/resolv.conf
    ist ein Symlink dorthin, und ohne diese Zeile hat die Sitzung kein DNS
    (getestet — Netz ist sonst tot, was in der Sandbox wie ein Ausfall aussieht).
    """
    args = [
        BWRAP_BIN,
        "--die-with-parent",
        "--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts",
        "--proc", "/proc", "--dev", "/dev",
        "--tmpfs", "/tmp", "--tmpfs", "/run", "--tmpfs", "/opt",
        "--tmpfs", "/home", "--tmpfs", "/var", "--tmpfs", "/root", "--tmpfs", "/srv",
        "--ro-bind", "/usr", "/usr",
        # Debian ist merged-usr: /bin, /sbin, /lib, /lib64 sind Symlinks nach usr.
        "--symlink", "usr/bin", "/bin",
        "--symlink", "usr/sbin", "/sbin",
        "--symlink", "usr/lib", "/lib",
        "--symlink", "usr/lib64", "/lib64",
        "--ro-bind-try", "/run/systemd/resolve", "/run/systemd/resolve",
    ]
    shell = mode == "shell"
    # Das Testwerkzeug (läuft nach jeder Änderung als Stop-Hook) hat seine
    # Hilfsskripte und den Browser unter /opt — das die Sandbox leert. Ohne sie
    # meldete es jede Übersetzungsdatei als „lässt sich nicht auswerten“.
    if not shell and TEST_DIR and os.path.isdir(TEST_DIR):
        args += ["--ro-bind", TEST_DIR, TEST_DIR]
    if shell:
        # Nur die Handvoll Dateien aus /etc, die eine Shell zum Laufen braucht.
        args += ["--tmpfs", "/etc"]
        for path in SHELL_ETC:
            args += ["--ro-bind-try", path, path]
        # Eigenes HOME als leeres tmpfs: eine Shell braucht ein beschreibbares
        # HOME, aber NICHT den Inhalt — dort lägen sonst die eigenen
        # Anthropic-Zugangsdaten aus ~/.claude. Was hochgeladen wird, landet
        # ohnehin im Spielordner, nicht im HOME. Neutraler Pfad statt
        # users/<konto>: innen soll kein Kontoname auftauchen.
        args += ["--tmpfs", SHELL_HOME if not site_scope else user_home]
    else:
        args += ["--ro-bind", "/etc", "/etc", "--bind", user_home, user_home]
    # Claude Code liegt im HOME des DIENSTkontos (~/.local/bin/claude, ein
    # Symlink nach ~/.local/share/claude/versions/<v>). Das verschwindet mit
    # `--tmpfs /home`, deshalb ausdrücklich lesbar dazubinden — sonst startet
    # in der Sandbox gar kein Claude. Nur .local, nicht das ganze HOME: dort
    # liegt auch `.deploy-request`, und genau die soll unerreichbar bleiben.
    if not shell:
        svc_local = os.path.join(os.path.expanduser("~"), ".local")
        if os.path.isdir(svc_local):
            args += ["--ro-bind", svc_local, svc_local]
    start = os.path.realpath(START_DIR) if START_DIR else ""
    if start and os.path.isdir(start):
        work = os.path.realpath(workdir)
        if site_scope:
            args += ["--bind", start, start]          # ganze Testumgebung schreibbar
        elif shell:
            # Eine Shell sieht ausschließlich ihr eigenes Spiel — unter /spiel,
            # nicht unter seinem Serverpfad. Kein schreibgeschützter Blick auf
            # die Nachbarn wie bei Claude — dort ist das Nachschlagen
            # ausdrücklich erwünscht, hier nicht.
            if work != start and work.startswith(start + os.sep):
                args += ["--bind", work, SHELL_GAME_MOUNT]
                # Die gemeinsamen Bibliotheken unter /assets/<name> — so stimmen
                # die relativen Pfade des Spiels (../../assets/…) auch in der Shell.
                for lib in shared_lib_paths():
                    args += ["--bind", lib, "/assets/" + os.path.basename(lib)]
                args += ["--chdir", SHELL_GAME_MOUNT, "--"]
                return args
        else:
            args += ["--ro-bind", start, start]
            if work != start and work.startswith(start + os.sep):
                args += ["--bind", work, work]        # nur das eigene Spiel schreibbar
                for lib in shared_lib_paths():        # … und die gemeinsamen Bibliotheken
                    args += ["--bind", lib, lib]
    args += ["--chdir", workdir, "--"]
    return args


async def create_session(auth: dict, resume_id: str = "", sel_game: str = "", new_game: str = "",
                         mode: str = "claude", new_opts: Optional[dict] = None, cookie: str = ""):
    """Startet eine neue PTY-Sitzung und registriert sie in live_sessions.

    Zwei Achsen, die unabhängig voneinander sind:
      · WERKZEUG (`mode`): "claude" = Claude Code, "shell" = nackte Bash.
      · UMFANG (`sel_game`): ein Spiel-Slug oder SITE_TARGET für die ganze
        Testumgebung (nur Admin bzw. caps.site).

    Eine Shell läuft IMMER in der Sandbox — sie befolgt keine
    Werkzeug-Einstellungen, also muss die Grenze vom Kernel kommen.
    Rückgabe: (session, "") bzw. (None, reason) bei Fehler."""
    username = auth.get("username", "")
    # Eigenes HOME pro Site-User: eigener Claude-Login (~/.claude), eigenes work/.
    user_home = user_home_for(username)
    workdir = os.path.join(user_home, "work")
    os.makedirs(workdir, mode=0o700, exist_ok=True)
    os.chmod(user_home, 0o700)
    # Wieder-Öffnen einer gespeicherten Sitzung: nur eigene, ID strikt validiert.
    resume_args = []
    if resume_id:
        if find_session_file(user_home, resume_id):
            resume_args = ["--resume", resume_id]
        else:
            return None, "session_not_found"
    # Admins starten direkt in der Testumgebung; alle anderen in ihrem eigenen
    # Arbeitsbereich, der nur die eigenen/freigegebenen Spiele verlinkt.
    if START_DIR and os.path.isdir(START_DIR):
        if auth.get("isAdmin"):
            workdir = START_DIR
        else:
            workdir = prepare_workspace(user_home, auth)
    # Gewähltes bzw. neu angelegtes Spiel: cwd in dessen Verzeichnis. Nur bei
    # frischen Sitzungen (beim Fortsetzen bleibt der gespeicherte Kontext).
    target = ""
    if resume_id:
        # `claude --resume` findet die Sitzung nur im ursprünglichen cwd
        # (= Projektordner). Diesen aus der JSONL lesen und dorthin wechseln,
        # sonst schlägt das Fortsetzen für Sitzungen aus Spielordnern fehl.
        scwd = session_cwd(user_home, resume_id)
        if scwd and os.path.isdir(scwd) and cwd_within_allowed(scwd, user_home):
            workdir = scwd
            target = LIB_TARGET if is_workshop_dir(scwd, user_home) else slug_from_cwd(scwd)
            # Fortgesetzte Spiel-Sitzungen sind an dasselbe Spiel gebunden —
            # Rechte können sich seit dem letzten Mal geändert haben.
            if target and target != LIB_TARGET and not edits_every_game(auth) \
                    and target not in {g["id"] for g in games_for_user(auth)}:
                return None, "game_denied"
            if target and target != LIB_TARGET and game_is_archived(target):
                return None, "game_archived"
    elif sel_game == LIB_TARGET:
        # Modell-Werkstatt (aus dem 3D-Studio): Arbeitsordner im eigenen HOME.
        workdir = workshop_dir(user_home, create=True)
        target = LIB_TARGET
    elif sel_game == SITE_TARGET:
        # Ganze Seite bearbeiten: Arbeitsverzeichnis ist die Wurzel der
        # Testumgebung, also Site-Dateien UND alle Spiele. Wer das darf, darf
        # faktisch jeden ausgelieferten Inhalt ändern — deshalb hart geprüft.
        if not auth.get("canSite"):
            return None, "site_denied"
        if not (START_DIR and os.path.isdir(START_DIR)):
            return None, "games_dir_missing"
        workdir = os.path.realpath(START_DIR)
        target = SITE_TARGET
    elif sel_game or new_game:
        # Im Executor: beim Anlegen fragt resolve_game_workdir beim Relay an.
        workdir, target, err = await asyncio.get_running_loop().run_in_executor(
            None, resolve_game_workdir, auth, workdir, sel_game, new_game, new_opts, cookie)
        if err:
            return None, err
    # Arbeitsverzeichnis ist die Wurzel der Testumgebung, aber kein Ziel gesetzt:
    # das ist eine Seiten-Sitzung, die über einen anderen Weg hierher kam — vor
    # allem beim FORTSETZEN (slug_from_cwd kennt nur Spielordner und liefert für
    # die Wurzel nichts) und beim Admin-Start ohne Spielauswahl. Ohne diese
    # Zeilen lief so eine Sitzung als „kein Ziel": die Sandbox band die ganze
    # Testumgebung dann nur lesbar ein, und jede Änderung scheiterte mit
    # „Read-only file system". Dieselbe harte Prüfung wie bei der frischen
    # Seiten-Sitzung oben.
    if not target and START_DIR and os.path.isdir(START_DIR) \
            and os.path.realpath(workdir) == os.path.realpath(START_DIR):
        if not auth.get("canSite"):
            return None, "site_denied"
        target = SITE_TARGET
    master, slave = os.openpty()
    set_winsize(master, 100, 30)
    env = {
        "HOME": user_home,
        "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin") + ":" + os.path.dirname(CLAUDE_BIN),
        "TERM": "xterm-256color",
        "COLORTERM": "truecolor",
        "LANG": os.environ.get("LANG", "C.UTF-8"),
        "USER": os.environ.get("USER", "claudecode"),
        "SHELL": "/bin/bash",
    }
    # Spiel der Sitzung für Hilfswerkzeuge im PATH (brettspiele-soon): damit ein
    # Terminal für Spiel A nicht versehentlich an Spiel B schraubt. Bequemlich-
    # keitsschranke, keine Sicherheitsgrenze — die macht write_scope_settings.
    if target == LIB_TARGET:
        # Für brettspiele-model: gebaut wird in die Werkstatt, gelesen aus der Sammlung.
        env["BRETTSPIELE_WERKSTATT"] = workdir
        env["BRETTSPIELE_SAMMLUNG"] = os.path.join(os.path.realpath(START_DIR), LIB_DIR_NAME) if START_DIR else ""
    elif target:
        env["BRETTSPIELE_GAME"] = target
    # Optionaler geteilter Key: nur setzen, wenn konfiguriert — sonst meldet
    # sich jeder Nutzer selbst an (/login im Terminal, persistiert im User-HOME).
    if os.environ.get("ANTHROPIC_API_KEY"):
        env["ANTHROPIC_API_KEY"] = os.environ["ANTHROPIC_API_KEY"]
    # Langzeitgedächtnis des Spiels sicherstellen (auch beim Fortsetzen und bei
    # Spielen, die es schon vor dieser Funktion gab). Claude Code liest die
    # CLAUDE.md aus dem Arbeitsverzeichnis beim Start von allein ein.
    if target and os.path.isdir(workdir):
        ensure_game_memory(workdir, target)
    # Sitzungs-ID vor dem Start: die Scope-Settings hängen daran.
    sid = uuid.uuid4().hex
    site_scope = target == SITE_TARGET
    if mode == "shell":
        # Nackte Shell: keine Werkzeug-Einstellungen (eine Shell befolgt keine),
        # dafür zwingend die Sandbox. Ohne bwrap gibt es hier gar keine Shell —
        # lieber verweigern als eine Sitzung ohne Grenze aufmachen.
        if not os.path.isfile(BWRAP_BIN):
            os.close(master)
            os.close(slave)
            return None, "sandbox_missing"
        argv = sandbox_argv(user_home, workdir, site_scope, "shell") + [SHELL_BIN, "-l"]
        env["BRETTSPIELE_SANDBOX"] = "1"
        if not site_scope:
            env["HOME"] = SHELL_HOME
            env["PWD"] = SHELL_GAME_MOUNT
            env["BASH_FUNC_cd%%"] = SHELL_CD_GUARD
    else:
        if target == LIB_TARGET:
            limit_args = workshop_scope_args(user_home, sid, workdir)
        else:
            limit_args = scope_args(user_home, sid, target, workdir) if target and not site_scope else []
        argv = [CLAUDE_BIN, *CLAUDE_ARGS, *limit_args, *resume_args]
        # Die Werkzeug-Grenzen (write_scope_settings) bleiben — sie sind
        # feiner als die Sandbox (z.B. „andere Spiele lesbar, nicht änderbar").
        # Die Sandbox kommt als KERNEL-Grenze darunter: was Claude Code
        # freiwillig einhält, hält der Kernel jetzt auch ohne dessen Mitwirkung.
        if SANDBOX_CLAUDE and os.path.isfile(BWRAP_BIN):
            argv = sandbox_argv(user_home, workdir, site_scope) + argv
            env["BRETTSPIELE_SANDBOX"] = "1"
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            stdin=slave, stdout=slave, stderr=slave,
            cwd=workdir, env=env, preexec_fn=_child_preexec,
        )
    except FileNotFoundError:
        os.close(master)
        os.close(slave)
        return None, "sandbox_missing" if mode == "shell" else "claude_missing"
    os.close(slave)
    os.set_blocking(master, False)
    loop = asyncio.get_running_loop()
    session = LiveSession(sid, username, proc, master, workdir, env, target, bool(auth.get("isAdmin")), loop)
    session.mode = mode
    live_sessions[sid] = session
    loop.add_reader(master, session.on_pty_readable)
    session.reaper = asyncio.create_task(session_reaper(session))
    session.monitor = asyncio.create_task(session_idle_monitor(session))
    log.info("session start user=%s pid=%d id=%s mode=%s target=%s active=%d",
             username, proc.pid, sid, mode, target or "-", len(live_sessions))
    return session, ""


async def attach_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, session: "LiveSession", cookie: str):
    """Dockt den WS-Client an eine laufende Sitzung an: Puffer wiederholen,
    Ein-/Ausgabe durchreichen. Bei Verbindungsverlust wird die Sitzung nur
    LOSGELÖST (läuft weiter, Rejoin per ?attach=<id> möglich)."""
    loop = session.loop
    if session.dead:
        writer.write(encode_frame(0x1, b'{"t":"denied","reason":"attach_gone"}'))
        writer.write(encode_frame(0x8, b""))
        await writer.drain()
        return
    # Übernahme: eine evtl. noch (halb tot) hängende Verbindung dieser Sitzung
    # ablösen — genau das ermöglicht den Rejoin nach einem Verbindungsabriss,
    # den der Server selbst noch nicht bemerkt hat.
    prev = session.attach_task
    if prev is not None and not prev.done():
        prev.cancel()
    session.attach_gen += 1
    my_gen = session.attach_gen
    q: asyncio.Queue = asyncio.Queue(maxsize=512)
    snapshot = bytes(session.buffer)   # atomar mit der nächsten Zeile (kein await!)
    session.sink = q
    session.detached_since = None
    session.attach_task = asyncio.current_task()

    ready = {"t": "ready", "game": session.target, "isAdmin": session.is_admin,
             "mode": getattr(session, "mode", "claude"),
             "attach": session.id, "resumed": bool(snapshot)}
    writer.write(encode_frame(0x1, json.dumps(ready).encode()))
    if snapshot:
        writer.write(encode_frame(0x2, snapshot))  # bisherigen Terminalinhalt zurückspielen
    await writer.drain()

    async def pump_output():
        while True:
            data = await q.get()
            if data is None:  # Sitzung beendet (teardown_session)
                return
            writer.write(encode_frame(0x2, data))
            await writer.drain()

    async def pump_input():
        while True:
            opcode, payload = await read_frame(reader)
            if opcode == 0x8:  # close
                return
            if opcode == 0x9:  # ping
                writer.write(encode_frame(0xA, payload))
                await writer.drain()
                continue
            if opcode != 0x1:
                continue
            try:
                msg = json.loads(payload.decode("utf-8", errors="replace"))
            except json.JSONDecodeError:
                continue
            t = msg.get("t")
            if t == "input":
                session.last_activity = loop.time()
                data = str(msg.get("d", "")).encode("utf-8")
                if data:
                    try:
                        os.write(session.master, data)
                    except OSError:
                        return
            elif t == "resize":
                session.last_activity = loop.time()
                try:
                    set_winsize(session.master, msg.get("cols", 100), msg.get("rows", 30))
                    os.kill(session.proc.pid, signal.SIGWINCH)
                except (OSError, ProcessLookupError, TypeError, ValueError):
                    pass
            elif t == "cmd":
                # Verwaltungsbefehle nur über die Buttons (feste Aktionen).
                session.last_activity = loop.time()
                scope_err = command_in_session_scope(session, msg)
                # Ein echter Deploy stellt Inhalt öffentlich — genau da gehört
                # die Rechte-Zusicherung hin, und zwar bei JEDEM Mal. Der
                # Dry-Run und das Zurücksetzen brauchen sie nicht: dort wird
                # nichts veröffentlicht. „all"/„site" sind site-weite Wartung
                # des Betreibers (authorize_cmd: Admin/Seiten-Recht) — der
                # Knopf fragt dort keine ab, siehe run_guarded_command.
                if (not scope_err and str(msg.get("name") or "") == "deploy" and not msg.get("terms")
                        and str(msg.get("target") or "all") not in ("all", "site")):
                    scope_err = ("Vor dem Veröffentlichen ist die Rechte-Zusicherung nötig. "
                                 "Bitte den Deploy-Knopf benutzen — er fragt sie ab.")
                argv, banner = build_command(msg)
                if scope_err:
                    session.emit(f"\r\n\x1b[31m ⚙ {scope_err}\x1b[0m\r\n".encode("utf-8"))
                elif not argv:
                    session.emit("\r\n\x1b[31m ⚙ Unbekannter Befehl.\x1b[0m\r\n".encode("utf-8"))
                elif session.cmd_state["running"]:
                    session.emit("\r\n\x1b[33m ⚙ Es läuft bereits ein Befehl — bitte warten.\x1b[0m\r\n".encode("utf-8"))
                else:
                    session.cmd_state["running"] = True
                    log.info("admin command user=%s: %s", session.username, " ".join(argv))
                    # Eigenständige Task: läuft weiter, auch wenn der Client
                    # zwischendurch die Verbindung verliert.
                    asyncio.create_task(run_guarded_command(session, cookie, msg, argv, banner))
            # "ping" hält nur Proxies wach und zählt bewusst nicht als Aktivität.

    out_task = asyncio.create_task(pump_output())
    in_task = asyncio.create_task(pump_input())
    try:
        done, _pending = await asyncio.wait({out_task, in_task}, return_when=asyncio.FIRST_COMPLETED)
        for t in done:
            if not t.cancelled():
                t.exception()  # Exceptions konsumieren ("never retrieved"-Warnung)
    finally:
        out_task.cancel()
        in_task.cancel()
        # Nur loslösen, wenn WIR noch der aktive Client sind — sonst hat gerade
        # eine Übernahme stattgefunden und darf nicht überschrieben werden.
        if session.attach_gen == my_gen and not session.dead:
            session.sink = None
            session.detached_since = loop.time()
        if session.dead:
            try:
                code = session.proc.returncode if session.proc.returncode is not None else -1
                writer.write(encode_frame(0x1, json.dumps({"t": "exit", "code": code}).encode()))
                writer.write(encode_frame(0x8, b""))
                await writer.drain()
            except (ConnectionError, OSError):
                pass


async def handle_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
    peer = str(writer.get_extra_info("peername"))
    try:
        headers = await read_http_headers(reader)
        request = headers.get(":request", "")
        target = request.split(" ")[1] if len(request.split(" ")) > 1 else "/"
        parsed = urlparse(target)
        if parsed.path == "/ws/terminal/sessions":
            # Plain-HTTP: eigene Sitzungen auflisten — laufende (zum Wieder-
            # Andocken) UND gespeicherte (zum Fortsetzen per --resume).
            auth = await check_auth(headers)
            if not auth["allowed"] or not safe_username(auth["username"]):
                await send_http(writer, 401, '{"ok":false,"error":"not_authorized"}')
                return
            sessions = list_sessions(user_home_for(auth["username"]))
            loop = asyncio.get_running_loop()
            usable = [s for s in live_sessions.values() if not s.dead and not s.closing]
            live = [
                {"id": s.id, "target": s.target, "title": s.title(),
                 "attached": s.sink is not None, "age": int(loop.time() - s.created)}
                for s in usable if s.username == auth["username"]
            ]
            live.sort(key=lambda s: s["age"])
            # Jeder sieht nur seine eigenen Sitzungen — auch Admins (Nutzerwunsch
            # 2026-10-15; seit es kein serverweites Limit mehr gibt, blockiert
            # ein fremdes vergessenes Terminal niemanden).
            await send_http(writer, 200, json.dumps({
                "ok": True, "sessions": sessions, "live": live,
                "max": MAX_SESSIONS, "used": sum(1 for s in usable if s.target != LIB_TARGET),
            }))
            return
        if parsed.path == "/ws/terminal/close":
            # Laufende Sitzung manuell beenden (eine zu viel geöffnet, Slot
            # blockiert). POST + Origin-Check, damit kein fremdes Formular
            # per Cookie Sitzungen abschießen kann.
            if request.split(" ")[0].upper() != "POST":
                await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
                return
            if not same_origin(headers):
                await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
                return
            auth = await check_auth(headers)
            if not auth["allowed"] or not safe_username(auth["username"]):
                await send_http(writer, 401, '{"ok":false,"error":"not_authorized"}')
                return
            sid = (parse_qs(parsed.query).get("id") or [""])[0]
            session = live_sessions.get(sid)
            if not session or session.dead:
                await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
                return
            if session.username != auth["username"]:
                await send_http(writer, 403, '{"ok":false,"error":"not_yours"}')
                return
            log.info("session close by user=%s id=%s owner=%s", auth["username"], sid, session.username)
            session.request_close()
            await send_http(writer, 200, '{"ok":true}')
            return
        if parsed.path == "/ws/terminal/run":
            # Deploy/Dry-Run/Reset ohne Terminal-Sitzung (aus der Spielauswahl).
            # Startet den Lauf und gibt eine Job-ID zurück; die Ausgabe holt
            # /ws/terminal/job — so übersteht der Lauf auch ein Neuladen.
            if request.split(" ")[0].upper() != "POST":
                await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
                return
            if not same_origin(headers):
                await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
                return
            auth = await check_auth(headers)
            if not auth["allowed"] or not safe_username(auth["username"]):
                await send_http(writer, 401, '{"ok":false,"error":"not_authorized"}')
                return
            q = parse_qs(parsed.query)
            msg = {"name": (q.get("name") or [""])[0], "target": (q.get("target") or [""])[0] or "all",
                   "terms": (q.get("terms") or [""])[0] == "1"}
            argv, banner = build_command(msg)
            if not argv:
                await send_http(writer, 400, '{"ok":false,"error":"bad_command"}')
                return
            # Wie im cmd-Zweig: ein echter Deploy eines Spiels nur mit Zusicherung.
            if msg["name"] == "deploy" and not msg["terms"] and msg["target"] not in ("all", "site"):
                await send_http(writer, 400, '{"ok":false,"error":"terms_required"}')
                return
            prune_direct_jobs()
            if any(j.username == auth["username"] and j.cmd_state["running"] for j in direct_jobs.values()):
                await send_http(writer, 409, '{"ok":false,"error":"busy"}')
                return
            job = DirectJob(auth["username"], msg["name"], msg["target"])
            direct_jobs[job.id] = job
            log.info("direct command user=%s: %s", job.username, " ".join(argv))
            asyncio.create_task(run_direct_job(job, headers.get("cookie", ""), msg, argv, banner))
            await send_http(writer, 200, json.dumps({"ok": True, "job": job.id}))
            return
        if parsed.path == "/ws/terminal/job":
            auth = await check_auth(headers)
            if not auth["allowed"] or not safe_username(auth["username"]):
                await send_http(writer, 401, '{"ok":false,"error":"not_authorized"}')
                return
            job = direct_jobs.get((parse_qs(parsed.query).get("id") or [""])[0])
            if not job or job.username != auth["username"]:
                await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
                return
            running = job.cmd_state["running"]
            await send_http(writer, 200, json.dumps({
                "ok": True, "done": not running, "success": (not running) and job.cmd_state.get("rc") == 0,
                "name": job.name, "target": job.target, "out": job.text(),
            }))
            return
        if parsed.path == "/ws/terminal/upload":
            # Datei (typisch: Screenshot) ins Arbeitsverzeichnis der Sitzung
            # legen, damit Claude sie ansehen kann. Rohbody statt multipart —
            # Dateiname und Sitzung stehen in der Query.
            if request.split(" ")[0].upper() != "POST":
                await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
                return
            if not same_origin(headers):
                await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
                return
            auth = await check_auth(headers)
            if not auth["allowed"] or not safe_username(auth["username"]):
                await send_http(writer, 401, '{"ok":false,"error":"not_authorized"}')
                return
            q = parse_qs(parsed.query)
            session = live_sessions.get((q.get("id") or [""])[0])
            if not session or session.dead or session.closing:
                await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
                return
            # Nur in die EIGENE Sitzung — anders als beim Schließen gibt es hier
            # bewusst keine Admin-Ausnahme (Hochladen ist Schreibzugriff).
            if session.username != auth["username"]:
                await send_http(writer, 403, '{"ok":false,"error":"not_yours"}')
                return
            fname = safe_upload_name((q.get("name") or [""])[0])
            if not fname:
                await send_http(writer, 400, '{"ok":false,"error":"bad_name"}')
                return
            try:
                length = int(headers.get("content-length", "0"))
            except ValueError:
                length = 0
            if length <= 0:
                await send_http(writer, 400, '{"ok":false,"error":"bad_length"}')
                return
            if UPLOAD_MAX_BYTES and length > UPLOAD_MAX_BYTES:
                await send_http(writer, 413, json.dumps(
                    {"ok": False, "error": "too_large", "max": UPLOAD_MAX_BYTES}))
                return
            # Ohne Obergrenze entscheidet die Platte. Vorher fragen statt beim
            # Schreiben auflaufen: der Upload darf die Reserve nicht antasten.
            free = upload_free_bytes(session.workdir)
            if UPLOAD_MIN_FREE_BYTES and free >= 0 and free - length < UPLOAD_MIN_FREE_BYTES:
                log.warning("upload rejected (disk) user=%s want=%d free=%d",
                            auth["username"], length, free)
                await send_http(writer, 507, json.dumps(
                    {"ok": False, "error": "no_space", "free": max(0, free - UPLOAD_MIN_FREE_BYTES)}))
                return
            # Stückweise in die Zieldatei — ein mehrere GB großer Upload darf
            # nicht im Speicher des Daemons landen (MemoryMax der Unit).
            loop = asyncio.get_running_loop()
            try:
                path, rel = await loop.run_in_executor(
                    None, reserve_upload_path, session.workdir, fname)
            except OSError as exc:
                log.warning("upload failed user=%s: %s", auth["username"], exc)
                await send_http(writer, 500, '{"ok":false,"error":"write_failed"}')
                return
            written = 0
            try:
                with open(path, "wb") as fh:
                    while written < length:
                        chunk = await asyncio.wait_for(
                            reader.read(min(UPLOAD_CHUNK, length - written)),
                            timeout=UPLOAD_STALL_TIMEOUT)
                        if not chunk:
                            raise asyncio.IncompleteReadError(b"", length)
                        await loop.run_in_executor(None, fh.write, chunk)
                        written += len(chunk)
                        # Der Upload selbst hält die Sitzung wach — ein großer
                        # Anhang darf nicht in den Idle-Timeout laufen.
                        session.last_activity = session.loop.time()
                os.chmod(path, 0o644)
            except (asyncio.IncompleteReadError, asyncio.TimeoutError):
                await loop.run_in_executor(None, _discard_partial_upload, path)
                await send_http(writer, 400, '{"ok":false,"error":"truncated"}')
                return
            except OSError as exc:
                # Typisch: ENOSPC trotz Vorprüfung (paralleler Schreiber).
                log.warning("upload failed user=%s: %s", auth["username"], exc)
                await loop.run_in_executor(None, _discard_partial_upload, path)
                await send_http(writer, 500, '{"ok":false,"error":"write_failed"}')
                return
            session.last_activity = session.loop.time()
            log.info("upload user=%s id=%s file=%s bytes=%d",
                     auth["username"], session.id, rel, written)
            await send_http(writer, 200, json.dumps(
                {"ok": True, "path": rel, "name": os.path.basename(rel), "size": written}))
            return
        if parsed.path == "/ws/terminal/maps" or parsed.path.startswith("/ws/terminal/map/"):
            # Karten-Editor des Studios: Karten eines Spiels auflisten, speichern.
            await handle_map_request(reader, writer, headers, request, parsed)
            return
        if parsed.path == "/ws/terminal/boards" or parsed.path.startswith("/ws/terminal/board/"):
            # Brett-Editor: Spielbretter eines Spiels auflisten, speichern, löschen.
            await handle_board_request(reader, writer, headers, request, parsed)
            return
        if parsed.path == "/ws/terminal/arenas" or parsed.path.startswith("/ws/terminal/arena/"):
            # Arena-Editor: Karten der Minispiele auflisten, speichern, löschen.
            await handle_arena_request(reader, writer, headers, request, parsed)
            return
        if parsed.path == "/ws/terminal/sounds" or parsed.path.startswith("/ws/terminal/sound/"):
            # Ton-Studio: Töne eines Spiels auflisten, speichern, löschen.
            await handle_sound_request(reader, writer, headers, request, parsed)
            return
        if parsed.path == "/ws/terminal/models" or parsed.path.startswith("/ws/terminal/model/"):
            # 3D-Studio: Modelle eines Spiels auflisten, speichern, löschen.
            await handle_model_request(reader, writer, headers, request, parsed)
            return
        if parsed.path.startswith("/ws/terminal/game/"):
            # Spiel archivieren / reaktivieren / löschen (Spielauswahl).
            # POST + Origin-Check wie /close; Rechte prüft manage_game.
            if request.split(" ")[0].upper() != "POST":
                await send_http(writer, 400, '{"ok":false,"error":"bad_method"}')
                return
            if not same_origin(headers):
                await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
                return
            auth = await check_auth(headers)
            if not auth["allowed"] or not safe_username(auth["username"]):
                await send_http(writer, 401, '{"ok":false,"error":"not_authorized"}')
                return
            try:
                length = int(headers.get("content-length", "0"))
            except ValueError:
                length = 0
            if length <= 0 or length > 4096:
                await send_http(writer, 400, '{"ok":false,"error":"bad_length"}')
                return
            try:
                body = json.loads((await asyncio.wait_for(reader.readexactly(length), timeout=10)).decode("utf-8"))
            except (asyncio.IncompleteReadError, asyncio.TimeoutError, ValueError):
                await send_http(writer, 400, '{"ok":false,"error":"bad_body"}')
                return
            slug = str((body or {}).get("id") or "") if isinstance(body, dict) else ""
            action = parsed.path.rsplit("/", 1)[-1]
            if action == "license":
                code, payload = await change_license(auth, slug, body if isinstance(body, dict) else {},
                                                     headers.get("cookie", ""))
            else:
                code, payload = await manage_game(auth, slug, action, headers.get("cookie", ""))
            await send_http(writer, code, json.dumps(payload))
            return
        if parsed.path == "/ws/terminal/games":
            # Plain-HTTP: Spiele der Testumgebung für die Deploy-/Reset-Dropdowns,
            # gefiltert nach den Projekt-Rechten des Nutzers.
            auth = await check_auth(headers)
            if not auth["allowed"]:
                await send_http(writer, 401, '{"ok":false,"error":"not_authorized"}')
                return
            await send_http(writer, 200, json.dumps({
                "ok": True, "isAdmin": bool(auth.get("isAdmin")), "games": games_for_user(auth),
                # Vorlagen für den Anlege-Dialog — getrennt von den Spielen.
                "templates": list_templates(),
                "licenseChoices": {"code": list(LICENSE_CODE_CHOICES),
                                   "content": list(LICENSE_CONTENT_CHOICES)},
                # Steuert, ob der Picker „Gesamte Seite" und den Shell-Umschalter
                # anbietet. Die Oberfläche blendet danach nur aus — verbindlich
                # geprüft wird in create_session (site_denied).
                "canSite": bool(auth.get("canSite")),
                "canShell": os.path.isfile(BWRAP_BIN),
            }))
            return
        if parsed.path not in ("/ws/terminal", "/"):
            await send_http(writer, 404, '{"ok":false,"error":"not_found"}')
            return
        if not same_origin(headers):
            await send_http(writer, 403, '{"ok":false,"error":"bad_origin"}')
            return
        auth = await check_auth(headers)
        if auth["allowed"] and not safe_username(auth["username"]):
            auth["allowed"] = False  # ohne brauchbaren Namen kein User-HOME
        if not auth["allowed"]:
            # Handshake trotzdem annehmen, damit der Browser eine saubere
            # Fehlermeldung bekommt (HTTP-Fehler sind im WS-API unsichtbar).
            if await accept_websocket(writer, headers):
                reason = auth.get("reason") or "not_authorized"
                writer.write(encode_frame(0x1, json.dumps({"t": "denied", "reason": reason}).encode()))
                writer.write(encode_frame(0x8, b""))
                await writer.drain()
            return
        _q = parse_qs(parsed.query)
        attach_id = (_q.get("attach") or [""])[0]
        cookie = headers.get("cookie", "")
        # Wieder-Andocken an eine laufende Sitzung (Rejoin nach Verbindungsabriss
        # oder Seitenneuladen): nur an EIGENE, noch lebende Sitzungen.
        if attach_id:
            session = live_sessions.get(attach_id)
            if not (session and session.username == auth["username"]
                    and not session.dead and not session.closing):
                if await accept_websocket(writer, headers):
                    writer.write(encode_frame(0x1, b'{"t":"denied","reason":"attach_gone"}'))
                    writer.write(encode_frame(0x8, b""))
                    await writer.drain()
                return
            if not await accept_websocket(writer, headers):
                return
            await attach_client(reader, writer, session, cookie)
            return
        # Modell-Werkstatt (aus dem 3D-Studio): läuft für dieses Konto schon
        # eine, wird an sie angedockt statt eine zweite zu starten.
        wants_workshop = (_q.get("game") or [""])[0] == LIB_TARGET and not (_q.get("resume") or [""])[0]
        if wants_workshop:
            mine = next((s for s in live_sessions.values() if s.target == LIB_TARGET
                         and s.username == auth["username"] and not s.dead and not s.closing), None)
            if mine:
                if not await accept_websocket(writer, headers):
                    return
                await attach_client(reader, writer, mine, cookie)
                return
        # Frische Sitzung: Limit zählt laufende Sitzungen (Andocken zählt nicht;
        # gerade geschlossene ebenfalls nicht — der Slot ist praktisch frei).
        # Werkstatt und Spiel-Terminals haben getrennte Kontingente.
        running = [s for s in live_sessions.values() if not s.closing]
        workshops = sum(1 for s in running if s.target == LIB_TARGET)
        if (workshops >= MAX_WORKSHOPS) if wants_workshop else (0 < MAX_SESSIONS <= len(running) - workshops):
            if await accept_websocket(writer, headers):
                writer.write(encode_frame(0x1, b'{"t":"denied","reason":"busy"}'))
                writer.write(encode_frame(0x8, b""))
                await writer.drain()
            return
        if not await accept_websocket(writer, headers):
            return
        resume_id = (_q.get("resume") or [""])[0]
        sel_game = (_q.get("game") or [""])[0]
        new_game = (_q.get("newGame") or [""])[0]
        # Werkzeug: alles außer dem ausdrücklichen "shell" ist Claude — ein
        # unbekannter Wert darf niemals versehentlich eine Shell aufmachen.
        mode = "shell" if (_q.get("mode") or [""])[0] == "shell" else "claude"
        new_opts = None
        if new_game:
            def _qv(key):
                return (_q.get(key) or [""])[0]
            new_opts = {
                "template": _qv("template"),
                "tisch": _qv("tisch"),
                "figuren": _qv("figuren"),
                "license": build_license_block(
                    "own" if _qv("license") == "own" else "site",
                    _qv("holder") or auth.get("username", ""),
                    _qv("code"), _qv("content")),
            }
        session, err = await create_session(auth, resume_id, sel_game, new_game, mode, new_opts, cookie)
        if not err and new_game and new_opts and session and session.target:
            # Lizenzwahl beim Anlegen gehört ins Protokoll wie jede spätere Änderung.
            asyncio.get_running_loop().run_in_executor(
                None, log_license_blocking, cookie, session.target, new_opts["license"], "none")
        if err:
            writer.write(encode_frame(0x1, json.dumps({"t": "denied", "reason": err}).encode()))
            writer.write(encode_frame(0x8, b""))
            await writer.drain()
            return
        await attach_client(reader, writer, session, cookie)
    except (asyncio.IncompleteReadError, asyncio.TimeoutError, ConnectionError, OSError):
        pass
    except Exception as exc:
        log.warning("client error %s: %s", peer, exc)
    finally:
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass


async def main():
    os.makedirs(USERS_DIR, mode=0o700, exist_ok=True)
    server = await asyncio.start_server(handle_client, BIND, PORT)
    log.info("brettspiele.fun claude code terminal listening on %s:%s (cmd=%s %s)", BIND, PORT, CLAUDE_BIN, " ".join(CLAUDE_ARGS))
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)
    cleanup_task = asyncio.create_task(cleanup_sessions_loop())
    async with server:
        await stop.wait()
        cleanup_task.cancel()
        server.close()
        await server.wait_closed()


if __name__ == "__main__":
    asyncio.run(main())
