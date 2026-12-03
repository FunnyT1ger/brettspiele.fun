# Spiel-Vorlage (`games/_template-3d`)

Kopiervorlage für ein neues brettspiele.fun-Spiel. Enthält ein lauffähiges
Minimal-Gerüst: Lobby mit Raumcode, Einladungslink, Spielerliste und die
host-autoritative Netzwerklogik über den geteilten WebSocket-Relay (`/ws`).
Die Demo (geteilter Punktezähler) ersetzt du durch deine echte Spiellogik.

Der Ordner ist bewusst `_template` genannt und trägt `"enabled": false` in
`game.json` — dadurch taucht er **nicht** im Katalog, in der Sitemap oder in
den Sprachseiten auf (`tools/generate_catalog.py` überspringt ihn). Das gilt
für alle Vorlagen (`_template*`).

## Vorlagen-Familie (Auswahl beim Anlegen)

Beim Anlegen eines neuen Spiels wählst du die Struktur — im Code-Editor
(`/code/` → „✚ Neues Spiel“) öffnet sich dafür ein Fenster mit Name,
Vorlage (mit **Vorschaubild**) und Lizenz. In der Spielauswahl selbst tauchen
die Vorlagen nicht auf. Alternativ per Skript in der Testumgebung:

| Auswahl   | Ordner          | Was drin ist                                             |
|-----------|-----------------|----------------------------------------------------------|
| Leer      | –               | Nur Grundgerüst, ohne Vorlage.                           |
| Minimal   | `_template`     | Lobby + Raumcode + **host-autoritatives Netzwerk-Beispiel**. |
| Vorlage 1 | `_template-1`   | 3-Spalten-Layout mit Lobby & Modals (Basis: Let's Draw). |
| Vorlage 2 | `_template-2`   | Vollbild-Szenenmenüs + In-Game-☰-Menü (Basis: Warbound Atlas). |
| 3D-Tisch  | `_template-3d`  | Wie Minimal, dazu **3D-Tisch mit Meeples** aus der gemeinsamen Vorlage `assets/tisch3d/` (Look wie Hellhound). |

Vorlage 1 & 2 enthalten **nur die Struktur** (Menüs, Lobby, Modals, Chrome) —
keine Spiel-Engine. Der Spielbereich ist ein Platzhalter, `game.js` ein Stub.
Jede `preview.svg` im Vorlagenordner ist das Vorschaubild der Auswahl.

## Pflicht: Site-Knöpfe frei

Kein Spiel legt etwas in die Zonen der Site-Knöpfe („← Menü“, Leiste oben
rechts bzw. am Handy unten, „Privatsphäre“) oder darüber. Abstände kommen aus
`--bf-chrome-oben` / `--bf-chrome-unten` (assets/game-chrome.css), Spiel-Ebenen
bleiben unter `z-index` 80. Regeln und Prüfskript: `assets/SPIELFLAECHE.md`.
Alle vier Vorlagen halten das ein.

## Geteilte Bausteine (eine Änderung wirkt überall)

Alle Vorlagen binden die Chrome aus **geteilten Modulen** ein statt inline zu
kopieren — so wirkt eine Änderung dort sofort in allen Spielen:

- `assets/game-chrome.js` / `.css` — Theme-Umschalter, Sprachwähler, Zurück-Button, Mobile-Menü.
- `assets/game-credits.js` — Lizenz-/Attributions-Footer.
- `assets/i18n.js` + `assets/i18n/<lang>.js` — Übersetzungs-Runtime + Site-Strings.
- `assets/menu/` — Menüs: Hauptmenü, Beitreten, Lobby, Ergebnis in drei Rahmen (karte/dialog/szene); alle vier Vorlagen benutzen sie (Anleitung: `LIESMICH.md` dort).
- `assets/tisch3d/` — 3D-Tisch: Raum, Licht, Tisch, Meeples/Stühle, Namensschilder (Anleitung: `LIESMICH.md` dort). Benutzt von `_template-3d`, Hellhound, Durak, LevelUp, Texas Hold'em, Lacuna.

Wenn du etwas anpasst, das in mehreren Spielen steckt: ins geteilte Modul,
nicht pro Spiel kopieren.

## Neues Spiel anlegen

Am einfachsten im Code-Editor (`/code/` → „✚ Neues Spiel“): der Server kopiert
die Vorlage, ersetzt `skat`, lässt `preview.svg` weg, schaltet das
Spiel scharf und trägt Titel und Lizenz in `game.json` ein.

Im Terminal geht es auch mit dem Skript (setzt Slug, entfernt Ballast, schaltet scharf):

```bash
tools/new_game.sh <dein-slug> [leer|minimal|1|2]   # Standard: minimal
python3 tools/generate_catalog.py --web-root <web-root>
```

Oder von Hand:

```bash
cp -r games/_template games/<dein-slug>   # oder _template-1 / _template-2
cd games/<dein-slug>
rm -f preview.svg
grep -rl skat . | xargs sed -i 's/skat/<dein-slug>/g'
```

Danach:

1. `game.json` ausfüllen (Titel/Untertitel/Beschreibung in allen Sprachen,
   `accent`, `theme`, `order`) und `"enabled": false` entfernen, wenn es live
   soll.
2. `i18n/<lang>.js` mit deinen Texten füllen (Präfix `tpl.` auf deinen Slug
   umstellen, falls gewünscht).
3. In `game.js` `applyAction()` und `renderGame()` durch deine Spiellogik
   ersetzen. Lobby/Netzwerk-Gerüst kann meist bleiben.
4. `button.svg` (Kachelbild) und ggf. `wallpaper.png` austauschen.
5. Katalog neu bauen: `python3 tools/generate_catalog.py --web-root <web-root>`.

## Lizenz — bewusste Wahl pro Spiel

Die **Standardlizenz der Site** steht in `games/LICENSE` (menschenlesbar) und
`games/LICENSE.json` (maschinenlesbar): Code **AGPL-3.0-or-later**, Inhalte
**CC BY-SA 4.0**. Beim Anlegen im Code-Editor entscheidest du, ob dein Spiel
darunter steht; das Ergebnis landet im `license`-Block der `game.json`:

### A) Dieselbe Lizenz wie die Seite

```json
"license": {
  "inherit": true,
  "holder": "Dein Name",
  "year": "2026",
  "contribute": true
}
```

- `inherit: true` übernimmt die Site-Lizenz für alles, was du nicht selbst
  setzt; `holder` sorgt für die **Namensnennung**.
- Nur Spiele mit dieser Wahl werden in das öffentliche Quellcode-Repository
  aufgenommen — mit `holder` und dem Anzeigenamen des Kontos in
  `CONTRIBUTORS.md`. Einzelheiten: `/AGB.md` (Beitrags- und Lizenzbedingungen).

### B) Eigene Lizenz (voller Override)

```json
"license": {
  "inherit": false,
  "code": "LicenseRef-All-Rights-Reserved",
  "content": "CC-BY-4.0",
  "holder": "Dein Name",
  "year": "2026",
  "contribute": false
}
```

- `inherit: false` ignoriert die Site-Standardwerte komplett — es gilt nur, was
  du hier angibst. Du bist dann selbst für Lizenztext und Rechte verantwortlich.
- Unabhängig von der Wahl gelten für veröffentlichte Spiele die
  Nutzungsbedingungen (Abschnitt 4, `/nutzungsbedingungen/`).

### Fremdmaterial immer eintragen

Bibliotheken, Schriften, Grafiken oder Sounds, die du **mitlieferst**, gehören
in `thirdParty`, damit die Attribution mitwandert:

```json
"thirdParty": [
  { "name": "three.js", "license": "MIT", "url": "https://github.com/mrdoob/three.js", "files": ["three.min.js"] }
]
```

Site-weite Abhängigkeiten (Schriften Geist & Instrument Serif) stehen bereits im
Site-Standard und erscheinen bei `inherit: true` automatisch.

## Anzeige

`assets/game-credits.js` (im `index.html` eingebunden) liest `game.json` +
`games/LICENSE.json`, löst die Vererbung mit denselben Regeln wie der Build auf
und zeigt Lizenz + Attribution als Footer — mehrsprachig, theme-fähig.
`tools/generate_catalog.py` schreibt dieselbe aufgelöste Lizenz zusätzlich in
`games/catalog.json` (Feld `license`).
