# Minispiel-Bibliothek (`BFMinispiele`)

**Grundidee (seit 2026-11-22): Jedes Spiel bekommt einen KURZMODUS — das Hauptspiel selbst, verkürzt auf
1–3 Minuten.** Er ist auf der Spielseite als Variante „Kurzspiel“ spielbar (`?kurz=1` wählt sie vor) und läuft
unverändert als Minispiel in **Gruftgesindel** (Arena + nach jeder Brett-Runde): die Bibliothek legt das echte
Spiel als iframe auf die Bühne. Kein nachgebauter Code — Verbesserungen am Spiel wirken sofort auch im Minispiel.
Pilot: Wurfwerk („Wurfwerk-Blitz“, `wurfwerk-kurz`). Eigene kleine Minispiel-Skripte (unten) gehen weiterhin,
sind aber nur noch die Ausnahme.

## Kurzmodus in ein Spiel einbauen

1. `game.json`:
   ```json
   "kurzmodus": { "name":"Wurfwerk-Blitz", "ico":"🎲", "kurz":"Wurfwerk kurz: 4 Kategorien · ~2 Min",
                  "beschreibung":"…", "bot":[20,90] }
   ```
   (optional `seite` (Standard `index.html`), `wertung`, `einheit`, `niedrigerBesser`). `bot` = Spanne, falls ein
   Gastgeber ein Ergebnis ohne Spielen braucht. id wird automatisch `<slug>-kurz`.
2. `index.html`: `<script src="../../assets/minispiele/kurzmodus.js?v=…"></script>` VOR dem Spielcode.
3. Spielcode (`window.BFKurzmodus`):
   - `BFKurzmodus.kurz` → verkürzte Regeln (bei Wurfwerk: `gameModes.kurz`, auch als Menü-Variante).
   - `BFKurzmodus.eingebettet` → kein Menü/Online/Speichern, eigene Verlassen-/Neu-Knöpfe aus;
     `BFKurzmodus.start(({spieler, stufe}) => …)` startet sofort mit `spieler=[{id,name,farbe,cpu}]`
     (Bots = `cpu`, das Spiel steuert sie selbst); am Ende `BFKurzmodus.ende({<id>:{score,scoreText}})`.
     Achtung: ids können `0` sein (Gruftgesindel) → mit `!= null` prüfen.
   - Die Site-Knöpfe (☰, Menü, Privatsphäre) blendet `kurzmodus.js` im iframe selbst aus.
4. `tools/minispiele.py katalog` und `tools/minispiele.py hinzu gruftgesindel <slug>-kurz`.
5. Testen: `/testing/assets/minispiele/spielen.html?id=<slug>-kurz` (Du + 2 Bots, zeigt die Punkte je Spieler).

Ablauf: Bibliothek (`kurzDef` in `minispiele.js`, modus `'zusammen'`) öffnet `seite?kurz=1&einbettung=1` als
`iframe.bfmini-kurz` → Spiel meldet `{bfKurz,typ:'bereit'}` → Gastgeber schickt `start` mit den Spielern →
Spiel schickt `ende` mit dem Ergebnis (postMessage, nur gleiche Herkunft). ✕ oben links bricht ab (alle 0).

## Eigene Minispiel-Skripte (Ausnahme)

| Datei | Zweck |
|---|---|
| `minispiele.js` | Bibliothek: registrieren, laden, Umgebung, `spielen`/`starten`/`modus` |
| `minispiele.css` | Oberfläche des Minispiel-Modus + Bausteine (`.bfmini-hud`, `.bfmini-mitte`, `.bfmini-gross`, `.bfmini-meldung`) |
| `kurzmodus.js` | Spielseite eines Kurzmodus (`BFKurzmodus`): Einbettung erkennen, Start/Ende per postMessage |
| `katalog.json` | **generiert** von `tools/minispiele.py katalog` (aus `game.json` → `"kurzmodus"` und `"minispiele"`) |
| `vorlage.js` | Vorlage für `tools/minispiele.py neu` (reihum) |
| `vorlage-zusammen.js` | Vorlage für `tools/minispiele.py neu … --zusammen` (alle gleichzeitig) |
| `spielen.html` | Testseite: `?id=<id>` spielt genau eins, ohne `id` = Minispiel-Modus mit allen |

CSS-Präfix ist `bfmini-` (`.bfm-` gehört schon `assets/menu`).

## In 3 Schritten ein Minispiel für ein Spiel

```sh
tools/minispiele.py neu <slug> <slug>-<name> "Anzeigename" [--zusammen]   # legt games/<slug>/minispiel*.js an + game.json-Eintrag + Katalog
# spielen(u) in der Datei ausfüllen, ico/kurz in game.json "minispiele" setzen
tools/minispiele.py katalog                                  # nach JEDER Änderung (setzt die Cache-Version v aus dem Dateidatum)
tools/minispiele.py hinzu gruftgesindel <id>                  # in Gruftgesindel standardmäßig einschalten
```
Testen: `/testing/assets/minispiele/spielen.html?id=<id>`.

## Reihum oder zusammen? (`modus`)

Jedes Minispiel legt fest, wie gespielt wird – im JS (`modus:`) **und** im `game.json`-Eintrag (`"modus"`, damit
Gastgeber es vor dem Laden wissen):

| `modus` | Ablauf | `spielen(u)` |
|---|---|---|
| `'nacheinander'` (Standard) | eine Runde je Mensch, am selben Gerät reihum mit Weiterreichen; Bots bekommen `bot`-Ergebnis | `u.spieler`, `u.ende(score)` |
| `'zusammen'` | **eine** Runde für alle am Gerät gleichzeitig; Bots spielt das Minispiel live mit (`u.stufe`) | `u.alle/u.lokal/u.bots`, `u.ende({id:score,…})` |

Bei `'zusammen'` hat jeder Mensch am Gerät eine eigene Taste `u.alle[i].taste` (`{code,label}`, nach `e.code`:
allein Leertaste, sonst A · L · Leertaste · Enter) und sollte einen eigenen Knopf bekommen (Mehrfach-Touch).
Online spielt jedes Gerät seine Runde parallel (Host: seine Menschen + alle Bots, Gast: nur er selbst).
(Die früheren Beispiele Würfel-Blitz/Pasch-Schnapp aus Wurfwerk wurden 2026-11-22 durch den Kurzmodus ersetzt.)

## Definition

```js
BFMinispiele.registrieren({
  id:'wurfwerk-blitz', spiel:'Wurfwerk', name:'Würfel-Blitz', ico:'🎲', kurz:'…', beschreibung:'…',
  wertung:'Punkte', einheit:'Pkt',        // Beschriftung in der Wertung, Einheit am Ergebnis
  modus:'nacheinander',                    // oder 'zusammen'
  niedrigerBesser:false,                   // z. B. Zeit: true
  steuerung:['tap'],                       // Gruftgesindel-Kürzel (tap, move, fire, swipe, lanes, draw …) oder [['👆','Text']]
  bot:[4,16],                              // Spanne für Bot-Ergebnisse, oder bot(stufe 0…1) → {score,scoreText}
  text:s=>s+' Pkt',                        // optional: Ergebnis-Text
  spielen(u){ … u.ende(punkte); }          // oder Promise → {score,scoreText}
});
```

## Umgebung `u`
- `u.buehne` – leeres Element über die ganze Fläche (Gastgeber positioniert es). Alles hier hinein.
- `u.spieler {id,name,farbe}`, `u.stufe` 0…1, `u.reduce`, `u.THREE` (falls die Seite three hat), `u.esc()`.
- `u.ton.{klick,gut,schlecht,muenze,sieg,los}()` – Gruftgesindel leitet auf seine `sfx`, sonst kleiner Synth.
- `u.leinwand()` → `{cv,ctx,W,H}` (2D, dpr-scharf).
- `u.schleife(fn(dt,t))`, `u.nach(ms,fn)`, `u.taste(fn)`, `u.pad({act,move})` – werden bei `u.ende` automatisch abgebaut.
- `u.ende(score, text?)` – genau einmal; `u.vorbei` ist danach true.

Regeln: kein globaler Zustand außer eigenem `<style id=…>`; Spielzeit ~20–45 s; Ergebnis muss
zwischen Spielern vergleichbar sein (Zufall gleich verteilen, Können entscheidet).

## Einen Minispiel-Modus in ein Spiel einbauen

```html
<link rel="stylesheet" href="../../assets/minispiele/minispiele.css?v=…">
<script src="../../assets/minispiele/minispiele.js?v=…"></script>
<script>
  BFMinispiele.ladeKatalog().then(k => BFMinispiele.modus({
    ziel: document.getElementById('minispielFlaeche'),        // position:fixed/absolute, volle Fläche
    ids: ['wurfwerk-blitz'],                                 // weglassen = alle bereits registrierten
    spieler: [{name:'Du',farbe:'#f59e0b'},{name:'Bot',farbe:'#4ad6ff',cpu:true}],
    beiEnde: tabelle => { /* zurück ins Spielmenü */ } }));
</script>
```
`BFMinispiele.starten(id,{ziel,spieler})` spielt eine Runde mit Intro + 3·2·1 und liefert `{score,scoreText}`.

## Gruftgesindel als Gastgeber
- Standard für alle: `games/gruftgesindel/minispiele.json` = `{"extern":[ids], "aus":[eingebaute kinds]}`
  (`tools/minispiele.py hinzu|weg gruftgesindel <id|kind>`).
- Im Spiel: „🧩 Minispiele verwalten“ (Startseite + Arena) – eigene Auswahl je Gerät (localStorage
  `gruftgesindel.minispiele`), „Standard“ setzt auf die Datei zurück. Als Host bestimmt sie, was gespielt wird;
  Gäste laden fremde Minispiele beim Start nach.
