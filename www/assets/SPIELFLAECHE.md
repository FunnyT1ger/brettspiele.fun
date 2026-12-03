# Spielfläche und Site-Knöpfe — Regeln für alle Spiele

Jede Spielseite hat feste Knöpfe der Site, die immer erreichbar und lesbar
bleiben müssen:

| Knopf | Desktop/Tablet (> 680 px) | Handy (≤ 680 px) |
|---|---|---|
| „← Menü“ (`.game-top-left`) | oben links | unten links |
| Leiste Sprache · Hell · Ton · Profil (`.game-top-actions`, ab ≤ 880 px hinter einem Knopf zusammengeklappt) | oben rechts | unten rechts |
| „Privatsphäre“ (`.privacy-floating-button`) | unten rechts | unten, in derselben Zeile zwischen „← Menü“ und ☰ (Zone unten nur eine Knopfzeile hoch) |

## Die Regeln

1. **Nichts vom Spiel liegt in diesen Zonen.** Kein Text, kein Knopf, kein
   Eingabefeld, kein Bild, kein Punktestand, keine Spielerliste. Gilt in
   jedem Bildschirm des Spiels (Menü, Lobby, Spiel, Rundenende, Dialoge) und
   in allen drei Größen: Desktop 1280×800, Tablet 820×1180, Handy 390×844.
2. **Nichts liegt über den Site-Knöpfen.** Alle Ebenen des Spiels (Overlays,
   Dialoge, Toasts, Konfetti, HUD) bleiben unter `z-index: 80`. Ein
   Dialog-Hintergrund darf den ganzen Bildschirm abdunkeln — die Site-Knöpfe
   liegen dann darüber und bleiben klickbar; der Dialog-Kasten selbst bleibt
   in der freien Fläche.
3. **Die Zonen kommen aus einer Stelle:** `assets/game-chrome.css` setzt
   `--bf-chrome-oben` und `--bf-chrome-unten` (am Handy ist oben 0 und unten
   mehr). Spiele rechnen mit diesen Variablen statt mit festen Pixeln, immer
   mit Fallback: `var(--bf-chrome-oben, 70px)`, `var(--bf-chrome-unten, 50px)`.
   Für einen Seitenrahmen reicht `class="bf-chrome-frei"`.
   Fensterhöhe immer als `var(--bf-hoehe, 100dvh)` statt `100dvh`/`100vh`:
   `game-chrome.js` misst die wirklich sichtbare Höhe — in iOS-Browsern wie Brave
   oder Chrome ist `100dvh` größer als das Sichtbare, das Spiel ragt sonst unter die
   Browserleiste.
4. **Großflächige Hintergründe sind erlaubt:** Ein Spielbrett-/3D-Canvas oder
   Hintergrundbild darf unter den Knöpfen weiterlaufen — aber alles, was man
   lesen oder anklicken soll, bleibt in der freien Fläche (HUD-Elemente mit
   `top: var(--bf-chrome-oben, 70px)` bzw. `bottom: var(--bf-chrome-unten, 50px)`).
5. **Scrollende Seiten:** Beim Scrollen darf Inhalt hinter den festen Knöpfen
   vorbeilaufen. Am Seitenanfang muss die obere Zone frei sein, am Seitenende
   die untere (genug `padding-bottom` mit `--bf-chrome-unten`).
7. **Das Spiel nutzt immer das ganze Fenster.** Der Spielbildschirm füllt die
   komplette freie Fläche zwischen den Zonen — keine schmale Spalte in der
   Mitte, keine leeren Ränder, keine Scrollleiste der Seite (`height: 100dvh`,
   Bereiche mit Flex/Grid verteilen, was nicht passt, scrollt in einem eigenen
   Bereich). Menü-Karten dürfen schmal sein, ihr Hintergrund füllt aber das Fenster.
8. **Keine eigenen Kopien der Site-Knöpfe.** Zurück, Sprache, Theme, Ton und
   Konto liefert die Site (`assets/game-chrome.js`, `auth.js`, `sound.js`).
   Spiel-eigene Menüs gehören in die freie Fläche.
9. **Desktop und Handy immer beide.** Jede Änderung wird für Desktop (Maus,
   breit, Knöpfe oben) UND Handy (Touch, schmal/hochkant, Knöpfe unten)
   gedacht und geprüft — Layout, Bedienung (Tippen statt Hover/Rechtsklick,
   Ziele ≥ 40 px), Schriftgrößen. Kein „mobil kommt später“. Das Prüfskript
   misst immer Desktop 1280×800, Tablet 820×1180 und Handy 390×844.
10. **Mehrspieler aus dem gemeinsamen Paket.** Raum erstellen, Beitreten
   (6-stelliger Raumcode aus Buchstaben und Ziffern, Einladungslink, offene Räume), Lobby, Neuladen ohne
   Platzverlust, Beitreten mitten im Spiel, Wiederverbinden nach Abbruch (mit
   Hinweis „Verbindung unterbrochen“) und Host-Weitergabe kommen aus
   `assets/menu/raum.js` (`BFRaum.start`, baut auf `assets/netz.js` (BFNetz) +
   `assets/gamekit.js` + `assets/menu/menu.js`). Kein eigener WebSocket-Code,
   keine eigenen Raumcodes, keine eigene Lobby. Ältere Spiele mit eigenem
   Protokoll nutzen mindestens BFNetz (`BFNetz.socket`, `BFNetz.neuerRaum`,
   `BFNetz.merke`/`wiedereinstieg`) — siehe Kopf von `assets/netz.js`.
   Das Spiel liefert nur `onStart` (Startzustand), `onOp` (Züge anwenden,
   Host) und `onState` (zeichnen). Prüfen: Raum mit zwei Browsern, Gast
   lädt mitten im Spiel neu (landet ohne Klick wieder im Spiel), Host schließt
   den Tab — es muss weiterlaufen. Angemeldete kommen auch nach einem Absturz
   (neuer Tab, gleiches Konto, bis 12 h) automatisch auf ihren Platz zurück.
11. **Im Spiel muss man nicht scrollen.** Alles, was man zum Spielen braucht
   (Tisch/Brett, eigene Hand, Knöpfe für den Zug), steht während des Spiels
   gleichzeitig im Fenster — in allen drei Größen, ohne Scrollen der Seite und
   ohne Scrollen innerhalb eines Bereichs. Was man nicht ständig braucht
   (Spielerliste, Verlauf, Regeln, Raum/Einladung, Punktetabelle …) kommt in die
   Ausklapp-Leiste `assets/menu/klapp.js` (`BFKlapp.leiste`, siehe Kopf der
   Datei): ein Knopf je Inhalt, ein Druck klappt ihn als Fenster über dem Spiel
   auf. Nur dieses Fenster darf in sich scrollen. Passt der Tisch nicht, wird er
   kleiner — nicht die Seite länger. Menü, Lobby und Ergebnis dürfen scrollen.
12. **Spiele am 3D-Tisch sehen im Spiel aus wie Durak und Hellhound.** Schmale
   Kopfzeile (Logo, Titel, Untertitel, rechts die Werkzeuge als Umriss-Knöpfe:
   Ausklapp-Leiste, Vollbild …), darunter der Tisch randlos über die ganze
   Fläche, die Spielerkärtchen oben über dem Tisch, Status und Zug-Knöpfe in
   einer Leiste direkt unter dem Tisch im Farbton der Szene (nicht über dem
   Tisch — dort unten liegt die eigene Hand, Regel 14, und muss antippbar
   bleiben). Keine Karten-/Spalten-Optik um den Tisch. Das kommt aus
   `assets/tisch3d/ansicht.js` (`BFAnsicht.create`, Anleitung in
   `assets/tisch3d/LIESMICH.md`) — nicht nachbauen, sondern dort übergeben, was
   über bzw. unter den Tisch gehört; fehlt etwas, die Bibliothek erweitern.
   Neue 3D-Spiele starten aus `games/_template-3d`, das schon so verdrahtet ist.
   Menü, Lobby und Ergebnis behalten ihren Aufbau.
13. **Jedes Spiel hat einen Vollbild-Knopf (⛶, wie Hellhound).** Er kommt aus
   `assets/tisch3d/vollbild.js` (`BFVollbild`), das `game-chrome.js` auf jeder
   Spielseite nachlädt: Meldet das Spiel keinen eigenen Knopf an, legt die
   Bibliothek ⛶ in die Site-Leiste (am Handy links neben ☰, nicht eingeklappt)
   und im Vollbild ✕ oben rechts. Im Vollbild verschwinden die Site-Knöpfe und
   `--bf-chrome-oben/-unten` schrumpfen auf die Safe-Area — wer mit den Variablen
   rechnet (Regel 3), bekommt das ganze Bild ohne eigenes CSS. Ein Spiel mit
   eigener Kopfzeile darf ⛶ dort zeigen: `BFVollbild.init({ knoepfe: [⛶, ✕] })`
   ersetzt den Knopf der Bibliothek (so Durak, Hellhound und die 3D-Tische).
   Blendet das Spiel die Site-Leiste aus, wandert ⛶ neben „← Menü“. Ein eigener
   ⛶ muss in allen Bildschirmen (Menü, Lobby, Spiel) sichtbar sein.
   Kein eigener Fullscreen-API-Code. Nur wo Vollbild keinen Sinn ergibt:
   `<body data-bf-vollbild="aus">`.
14. **Kartenspiele: Hand und Tischmitte wie Durak und Hellhound.**
   (a) Die eigene Hand ist ein HTML-Fächer unten über dem Tisch aus
   `assets/tisch3d/karten-hand.js|css` (`BFKartenHand`) — kein 3D-Fächer an der
   Kamera (am Handy schlecht zu treffen). Antippen wählt (oder spielt), Ziehen
   legt ab: erlaubte Ziele am Tisch leuchten beim Ziehen und werden mit
   Fangradius getroffen, „irgendwo auf den Tisch“ ist der Standardzug, zurück
   auf die Hand bricht ab bzw. sortiert. Spielbare Karten leuchten (`.ok`).
   Nur das Kartengesicht gestaltet das Spiel selbst (`.bf-hk.<klasse>`).
   (b) Karten in der Tischmitte — Nachziehstapel, Ablage, Stich, Gemeinschafts-
   karten, ausgespielte Karten — sind **1,3–1,4× so groß** wie die übrigen
   Karten am Tisch (Fächer der Mitspieler, Auslagen an den Plätzen), sonst sind
   sie von den Plätzen aus schlecht zu lesen. Als eine Konstante oben im
   Renderer (`MITTE_SCALE`, `PILE_SCALE` …), Abstände wachsen mit; liegen viele
   Karten in einer Reihe, rücken sie zusammen statt über den Tischrand zu laufen.
   Fliegt eine Karte zwischen Platz und Mitte, wächst bzw. schrumpft sie im Flug
   (`scale` in `BFKartenAnim.flug`). Anleitung: `assets/tisch3d/LIESMICH.md`,
   Abschnitt „Karten-Handling“. Vorbilder: Durak, Hellhound, LevelUp, Lacuna, Hold'em.

## Beispiele

```css
.app      { padding: var(--bf-chrome-oben, 70px) 16px var(--bf-chrome-unten, 50px); }
.hud-top  { position: fixed; top: var(--bf-chrome-oben, 70px); left: 16px; right: 16px; z-index: 20; }
.hud-bot  { position: fixed; bottom: var(--bf-chrome-unten, 50px); z-index: 20; }
.dialog-backdrop { position: fixed; inset: 0; z-index: 60;
                   padding: var(--bf-chrome-oben, 70px) 16px var(--bf-chrome-unten, 50px); }
```

## Prüfen

Das Prüfskript (Playwright) misst in allen drei Größen, ob ein Spielelement in
einer Zone liegt oder ein Site-Knopf verdeckt ist:

    PLAYWRIGHT_BROWSERS_PATH=/opt/brettspiele-test/browsers \
      node /opt/brettspiele-test/check-chrome.mjs https://brettspiele.fun/testing/games/<spiel>/ ['<schritte>']

Schritte (JSON) führen in Lobby oder Spiel, z. B.
`[{"click":"#menuActionBtn"},{"wait":2000},{"click":"#startBtn"},{"wait":4000}]`.
Mit `--vollbild` direkt nach der URL prüft es zusätzlich Regel 7 (für den
Spielbildschirm): Seite scrollt nicht, Inhalt reicht über ≥ 85 % von Breite und
Höhe der freien Fläche. Exit-Code 1 bei Überschneidung.

Es meldet z. B. `im Weg: <h1> „Titel“ unter .game-top-left` oder
`verdeckt: .game-top-left von <div#lobby.backdrop>`.

**Automatisch:** `brettspiele-test <spiel>` (und damit der Stop-Hook jeder
/code-Sitzung) führt die Prüfung für den Startbildschirm und für jeden Zustand
aus `game.json` → `"chromeCheck": [[Schritte…], …]` aus. Eine Überschneidung ist
dort ein harter Fehler. Standard bei Spielen mit Menü-Bibliothek ist die Lobby:
`"chromeCheck": [[{"wait":2500},{"click":"[data-bfm=erstellen]"},{"wait":3500}]]`.
