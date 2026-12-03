# Gemeinsame Menüs (`assets/menu/`)

Hauptmenü, Beitreten, Lobby, Ergebnis und Regel-Dialog für alle Mehrspieler-Spiele.
Eine Änderung hier wirkt in allen Spielen, die die Bibliothek benutzen.

| Datei | Inhalt |
|---|---|
| `menu.js` | `window.BFMenu.create(element, optionen)` |
| `menu.css` | Aussehen der drei Rahmen (Hell/Dunkel, Freihaltezonen eingebaut) |
| `i18n.js` | Menütexte `menu.*` in allen 8 Sprachen |
| `klapp.js` + `klapp.css` | `window.BFKlapp.leiste(element, optionen)` — Ausklapp-Leiste im Spiel (Regel 11) |

## Drei Rahmen = die Menü-Vorlagen

| Rahmen | Wie | Benutzt von |
|---|---|---|
| `karte` | Panel in der Seite | `_template`, `_template-3d` |
| `dialog` | Lobby als Dialog über dem Spielfeld | `_template-1` |
| `szene` | Vollbild-Menü mit großen Knöpfen | `_template-2` |

## Einbinden

```html
<link rel="stylesheet" href="../../assets/menu/menu.css?v=20261014">
<!-- nach assets/i18n/<lang>.js, VOR assets/i18n.js -->
<script src="../../assets/menu/i18n.js?v=20261014"></script>
<script src="../../assets/menu/menu.js?v=20261014"></script>
```

```js
const menu = BFMenu.create(document.getElementById("menu"), {
  rahmen: "karte",                                   // "karte" | "dialog" | "szene"
  titel: { key: "meins.title", fallback: "Mein Spiel" }, untertitel: "…", logo: "./button.svg",
  akzent: "#65a8ff",
  figur: true, stuhl: true,                          // Meeple-/Stuhlwahl (wie beim 3D-Tisch)
  bots: { min: 0, max: 5, wert: 2 },                 // oder weglassen
  // bots.kompakt: true (neu 2026-11-24) — für viele Bots: Zähler „🤖 Bots − N +“ statt je Bot eine Zeile,
  //   Namen aufklappbar („Namen der Bots“) in mehreren Spalten. Ohne die Option unverändert.
  felder: [{ id: "modus", typ: "auswahl", label: "Variante",
             optionen: [{ wert: "a", text: "A" }, { wert: "b", text: "B" }] }],   // auswahl | zahl | schalter
  // schalter dürfen info: "kurze Erklärung" (oder {key,fallback}) haben → steht klein unter dem Namen
  // wenn: (felder) => bool — Feld nur zeigen, wenn erfüllt (z. B. nur bei einem Modus); neu 2026-11-11
  // optionen[].aus: (felder) => "Grund" | "" — Option ausgegraut, Grund steht dahinter (unmögliche Kombination)
  knoepfe: [{ icon: "📖", text: "Anleitung", onClick: () => menu.regeln("<h2>…</h2>") }],
  on: {
    erstellen(w) {},  beitreten(w) {},  start(w) {},     // w = menu.wahl()
    aendern(w) {},    verlassen() {},   nochmal() {},  zurLobby() {}
  }
});
menu.zeige("start" | "beitreten" | "lobby" | "ende" | null);   // null = Menü weg, Spiel läuft
menu.lobby({ raum, link, istHost, spieler: [{ id, name, zusatz, host, ich, bot, figur, symbol }], bots, felder, hinweis });
// symbol (optional): eigenes Emoji statt der Figur, z. B. ein Avatar des Spiels (Blank & Frech)
menu.ende({ titel, istHost, zeilen: [{ name, wert, sieger }] });
menu.wahl();   // { name, figur, stuhl, bots, felder: {id: wert}, code }
```

- `BFMenu` allein ist nur Oberfläche — das Netz kommt aus `raum.js` (unten) bzw. `assets/netz.js`.
- `menu.zeige()` nur beim Phasenwechsel aufrufen, `menu.lobby()` bei jedem Rendern.
- **Name:** Angemeldet steht standardmäßig der Spielername aus dem Konto im Feld (auch wenn die Anmeldung erst nach dem Laden ankommt — dann meldet das Menü `aendern`). Sonst der zuletzt eingetragene Name. Eine eigene Eingabe im Menü gilt für diese Seite.
- Figur und Stuhl merkt sich die Site spielübergreifend (`localStorage` `bfmenu.*`).
- `ohneFiguren: ["zauberer"]` blendet Figuren in einem Spiel aus (Augury, Abgrenzung); die gemerkte
  Wahl für andere Spiele bleibt dabei unangetastet.
- `?room=CODE` in der Adresse öffnet direkt „Beitreten“. Raumcodes sind 6 Zeichen aus Buchstaben und Ziffern
  (ohne I/O/0/1, Anzeige „K7M 2Q9“); ältere Codes aus Links gehen weiter.
- Gäste sehen Bots/Einstellungen des Gastgebers (aus `menu.lobby({ bots, felder })`), ändern dürfen nur Gastgeber.
- Regel „Site-Knöpfe frei“ (`assets/SPIELFLAECHE.md`) ist eingebaut: alle Ebenen unter z-index 80.
- **Lobby ohne Scrollen** (2026-11-23): Figur/Stuhl sind eingeklappt (`details.bfm-wahl`, zeigt die aktuelle
  Wahl, Tippen klappt die Auswahl auf). Hat die Lobby Einstellungen, ist sie ab 900px Breite zweispaltig
  (`.bfm-lobby-zwei`: links `.bfm-l-tisch` = Raum/Spieler/Figur, rechts `.bfm-l-einst` mit den Feldern in
  Zeitungsspalten, unten `.bfm-l-fuss` = Hinweis + Knöpfe nebeneinander) und bis 1180px breit — auch wenn das
  Spiel sein Menü schmal hält. Begrenzt ein ELTERN-Element die Breite (Pixel Kart `.menu-screen`), braucht das
  Spiel `@media (min-width:900px){ .eltern:has(.bfm-lobby-zwei){ max-width:1180px } }`. Szene-Titel ist in der
  Lobby kleiner. Handy bleibt einspaltig (dort scrollt eine Lobby mit vielen Einstellungen weiter).

## Mehrspieler-Paket: raum.js (BFRaum)

`BFMenu` ist nur Oberfläche. `raum.js` verbindet es mit `assets/gamekit.js` und
`assets/netz.js` zu einem fertigen Mehrspieler-Gerüst (Pflicht für neue Spiele,
Regel 10 in `assets/SPIELFLAECHE.md`). Reihenfolge der Skripte:

```html
<script src="../../assets/netz.js?v=…"></script>      <!-- BFNetz: Leitung, Raumcodes, Wiedereinstieg -->
<script src="../../assets/gamekit.js?v=…"></script>   <!-- GameKit: Host, Spieler, Stand -->
<script src="../../assets/menu/menu.js?v=…"></script>
<script src="../../assets/menu/raum.js?v=…"></script>
```


```js
const raum = BFRaum.start({
  spiel: 'mein-spiel', element: document.getElementById('menu'),
  menu: { rahmen: 'karte', titel: 'Mein Spiel', bots: { min: 0, max: 5, wert: 1 } },
  onStart: (lobby, kit) => kit.setState({ phase: 'spiel', ... }),  // Host drückt „Spiel starten“
  onOp:    (op, von, kit) => kit.setState(anwenden(kit.state, op, von)), // nur Host
  onState: st => render(st)                                       // alle
});
```

`lobby` in `onStart` = `{ spieler, bots, botNamen, felder }`. `botNamen[i]` ist der Name, den der
Host dem i-ten Bot im Menü gegeben hat (`""` = keiner → Spiel wählt selbst). Seit 2026-11-10 stehen
die Namen auch in `state.lobby.botNamen`, damit Gäste sie in der Lobby sehen (vorher „Bot 1“).

Enthalten: 6-stelliger Raumcode in der Adresse (`?room=`), Neuladen behält den Platz
(ID je Tab), automatischer Wiedereinstieg — angemeldet auch nach einem Absturz (neuer Tab,
12 h), Wiederverbinden nach Abbruch mit Hinweis (sofort bei „online“ bzw. wenn der Tab wieder
sichtbar wird, eingeschlafene Verbindungen nach Handy-Standby werden erkannt), Beitreten mitten im Spiel (Server spielt den
letzten Stand ein; das Spiel nimmt Neue in `onPlayers` auf), Wiederverbinden, Host-Weitergabe,
„öffentlich“ → Raumliste (`kit.setPublic`), Figur/Stuhl je Spieler in `state.lobby.looks`.
`state.phase === 'lobby'` gehört der Bibliothek, jede andere Phase dem Spiel.
Vollständiges Beispiel: `games/_template/game.js`.

## Ausklapp-Leiste im Spiel: klapp.js (BFKlapp)

Regel 11 (`assets/SPIELFLAECHE.md`): Im Spiel muss man nicht scrollen. Was man nicht ständig
braucht (Spielerliste, Verlauf, Regeln, Raum, Punktetabelle …), wandert in eine Leiste mit
kleinen Knöpfen; ein Druck klappt den Inhalt als Fenster über dem Spiel auf (✕, Esc oder
Tippen daneben schließt). Nur dieses Fenster scrollt.

```html
<link rel="stylesheet" href="../../assets/menu/klapp.css?v=…">
<div id="klappLeiste" class="klapp-host"></div>          <!-- dort, wo Platz ist, z. B. Kopfzeile -->
<script src="../../assets/menu/klapp.js?v=…"></script>
```

```js
const klapp = BFKlapp.leiste(document.getElementById("klappLeiste"), {
  schmal: "(max-width: 1050px)",                       // ab wann "schmal"-Einträge einklappen
  eintraege: [
    { id: "spieler", symbol: "👥", titel: { key: "x.players", fallback: "Spieler" },
      inhalt: document.querySelector(".rightbar"), wann: "schmal" },  // breit: bleibt an seinem Platz
    { id: "verlauf", symbol: "📜", titel: () => "Verlauf", inhalt: "#logBox", wann: "immer" }
  ]
});
klapp.aktualisiere();   // Titel neu (Sprachwechsel macht es selbst; Funktion als titel für Raumcode o. Ä.)
```

- Der Inhalt bleibt im DOM und behält seine IDs (eingeklappt in einer unsichtbaren Ablage) —
  das Spiel zeichnet weiter wie bisher hinein.
- Ist nichts eingeklappt, bekommt der Host die Klasse `bfk-leer` (z. B. zum Ausblenden).
- Farben über `--bfk-akzent/-grund/-flaeche/-linie/-text`. Für dunkle Spiele auf `body` setzen,
  nicht auf den Host — das Fenster hängt an `body`.
- Benutzt von: Lacuna, Level Up, Texas, Blank & Frech, Buchstabensturm, Wurfwerk, Gold Mile,
  `_template` (Beispiel).

## Unterbau: assets/netz.js (BFNetz)

Für Spiele mit eigenem Protokoll (alle älteren Spiele) — die Leitung verhält sich wie ein
WebSocket, verbindet sich aber selbst neu:

```js
const code = BFNetz.neuerRaum();                       // 6 Zeichen A–Z/2–9; frischer Raum ignoriert Altstände des Servers
const ws = BFNetz.socket({ spiel: 'mein-spiel', raum: code });
ws.onopen = ev => ws.send(JSON.stringify({ type: 'join', … }));  // bei JEDEM (Wieder-)Verbinden; ev.wieder
ws.onmessage = ev => …;   ws.onstatus = info => …;     // KEIN eigenes onclose-Wiederverbinden
BFNetz.merke('mein-spiel', { raum: code, rolle: 'host', id, … });   // beim Erstellen/Beitreten
const w = BFNetz.wiedereinstieg('mein-spiel');                       // beim Laden → {raum, rolle, id, …} | null
BFNetz.vergiss('mein-spiel');                                        // beim Verlassen
if (!ws.hostWahlErlaubt(8000)) return;   // vor einer Host-Wahl: wer selbst nichts hört, wählt keinen Host
```

Weitere Helfer: `BFNetz.zeige(code)` („K7M 2Q9“), `BFNetz.norm()`, `BFNetz.feld(input)`
(Großbuchstaben), `BFNetz.einladung(code)`, `BFNetz.setzeAdresse(code|null)`.

## Fallen

- Nach Änderungen an `menu.js`/`menu.css`/`i18n.js` das `?v=` in allen Spielen anheben, die sie laden.
- Live geht die Bibliothek mit „Site deployen“ (liegt unter `assets/`) — vor den Spielen, die sie benutzen.
- Neue Menütexte in `i18n.js` für alle 8 Sprachen ergänzen.
- **Host-Wahl im Funkloch:** Ohne Verbindung hört man den Host nicht — er ist aber nicht weg.
  GameKit und die Spiele mit eigener Wahl prüfen deshalb `ws.hostWahlErlaubt()` bzw. ob die
  Leitung offen ist. Ohne diese Sperre erklärt sich ein Gast im Funkloch zum Host und verteilt
  nach dem Wiederverbinden seinen veralteten Stand (2026-10-16 in GameKit und warbound gefunden).
- Mehrspieler testen (mit `PLAYWRIGHT_BROWSERS_PATH=/opt/brettspiele-test/browsers`):
  `node /opt/brettspiele-test/mp-lobby.mjs <url>` (Lobby: Neuladen, Abbruch, Absturz, Host-Neuladen;
  Optionen im Kopf der Datei), `mp-spiel.mjs <url>` (laufendes Spiel, BFRaum-Vorlagen),
  `mp-warbound.mjs` (Warbound Atlas). Zwei schwere 3D-Seiten in EINEM Browser reißen sich auf dem
  Server gegenseitig mit — dann je Spieler einen eigenen Browser nehmen (wie mp-warbound).
