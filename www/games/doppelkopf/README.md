# Doppelkopf (`games/doppelkopf`)

Doppelkopf zu viert nach den Turnierspielregeln des DKV – online mit Freunden oder Bots.
Sonderregeln sind in der Lobby als Checkboxen wählbar.

- `game.js` – Teil 1 `DokoRegeln` (reine Regel-Engine, in Node testbar: `require('./game.js')`),
  Teil 2 Oberfläche (BFRaum, BFKartenHand, BFAnsicht, BFKlapp).
- `render3d.js` – 3D-Tisch (three.js über `assets/tisch3d/three-global.js`, `window.Doko3D`).
- `styles.css`, `i18n/<lang>.js` (Präfix `dk.`, 8 Sprachen), `game.json`, `button.svg`.

Lizenz: erbt die Site-Lizenz (siehe `license` in `game.json`).
