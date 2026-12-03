# Gemeinsamer 3D-Tisch (`assets/tisch3d/`)

Vorlage für die Ingame-Grafik der Kartentisch-Spiele. Was hier steht, sieht in
allen Spielen gleich aus. Eine Änderung hier — oder an einem Meeple/Stuhl in der
Modell-Sammlung (`/modelle/`, Studio) — wirkt in allen Spielen, die die Vorlage
benutzen:

| Spiel | Renderer | Art |
|---|---|---|
| Hellhound | `games/hellhound/render3d.js` | ES-Modul |
| Durak | `games/durak/render3d.js` | ES-Modul |
| LevelUp | `games/levelup/game.render3d.js` | klassisch, über `three-global.js` |
| Texas Hold'em | `games/texas-hold-em/game.render3d.js` | klassisch, über `three-global.js` |
| Lacuna | `games/lacuna/game.render3d.js` | klassisch, über `three-global.js` |
| Augury | `games/augur/render3d.js` | klassisch, über `three-global.js` |

Alle laufen auf derselben three.js-Fassung (r164, `assets/vendor/three/`), damit
das Licht überall gleich wirkt.

## Was die Vorlage liefert — und was nicht

Aus der Vorlage: Raum (Hintergrund, Nebel, Boden), Licht (Himmel, Spot über dem
Tisch mit Schatten, Fülllicht, Spot je Platz), Tisch (Holz, Filz mit Zeichen,
Wulst, Säulenfuß), Sitzplatz (Meeple auf Stuhl, Ersatzfigur, Leuchtring),
stehende Figur für die Auswahl, Namensschild.

Bleibt im Spiel: Tischgröße (die Karten liegen auf die Maße abgestimmt),
Sitzring-Radius, Karten, Chips, Hunde, Handfächer, Kamera, Platzfarben.

## Einbinden

ES-Modul-Spiel:

```html
<script src="../../assets/tisch3d/tisch3d.js?v=20261014"></script>
<script type="module" src="./render3d.js?v=…"></script>
```

```js
import * as THREE from "../../assets/vendor/three/three.module.min-0.164.1.js";
import { GLTFLoader } from "../../assets/vendor/three/GLTFLoader-0.164.1.js";
const T = window.BFTisch3D.create(THREE, { GLTFLoader });
```

Klassisches Skript (globales `THREE`):

```html
<script src="../../assets/tisch3d/tisch3d.js?v=20261014"></script>
<script type="module" src="../../assets/tisch3d/three-global.js?v=20261014"
        data-danach="game.render3d.js?v=… game.js?v=…"></script>
```

`three-global.js` lädt three + GLTFLoader, setzt `window.THREE` und lädt danach
die Skripte aus `data-danach` der Reihe nach (deren `?v=` dort anheben).

## Aufrufe

```js
T.ambiente(scene, renderer, { tischY: 0.72 });       // Raum + Licht + Schatten
group.add(T.tisch({ rx: 1.95, rz: 1.3, topY: 0.72 })); // Filz-Oberkante = topY + 0.03
const p = T.platz(0xff7a3c);                          // {group, meepleGroup, characterMount, glow, spot, hex}
p.group.position.set(x, 0, z); p.group.lookAt(0, 0, 0);
T.figurSetzen(p, "pirat", "fass");                    // bei jedem sync() aufrufbar
T.stehend("pirat").then(fig => vorschauSzene.add(fig)); // 0.85 hoch, Füße auf y=0
T.vorschauLicht(vorschauSzene);
const schild = T.namensschild("Anna", "3 Karten", "#ff7a3c");
T.figuren, T.stuehle, T.platzfarben, T.sitzWinkel(i, n)
T.figurenBilder({ groesse: 192, ohne: ["zauberer"] })    // → Promise<{id: dataURL}> für menu.bilder()
BFTisch3D.stuhlZuFigur.pirat                           // passender Stuhl je Figur ("fass") — Bots, „Stuhl folgt Figur“
```

`figurenBilder` ersetzt die kopierten `loadCharacterThumbnails` (Durak, LevelUp, Hold'em
haben noch ihre eigene Fassung; Umstieg = gleiche Bilder, weniger Code). Neu 2026-10-26 (Augury).

Figuren: zauberer roboter pirat astronaut koch ninja wikinger ritter cowgirl
alien detektiv taucher koenigin rockstar feuerwehr yeti pharao pilot vampir
superheldin. Stühle: holzstuhl thron technik fass hocker baumstumpf.
Dateien: `/modelle/meeple-NN-<id>.glb` (sitzend), `…-stand.glb` (stehend),
`/modelle/seat-NN-<id>.glb`.

### Figurengruppen (seit 2026-11-28)

Welche Figuren ein Spiel anbietet, steht am Skript-Tag — Standard ist `meeple`:

```html
<script src="../../assets/tisch3d/tisch3d.js?v=…" data-figuren="meeple charaktere"></script>
```

| Gruppe | Figuren | Am Tisch |
|---|---|---|
| `meeple` | die 20 oben | sitzende Meeple-Modelle auf dem Stuhl |
| `charaktere` | leon seraphine brom lyra rook zed krag bao nova falko lina finn bruno vega grimm emo geist goettin gott klapper kuerbo moderich morla mortimer mumira vlado wispa zombo | Studio-Gruppe „Charaktere“, per Code hingesetzt (Ober-/Unterschenkel gedreht), Stuhl wie bei Meeples, Idle-Bewegung in Dauerschleife |

- `BFTisch3D.figuren` / `T.figuren` = nur die Figuren der gewählten Gruppen (Lobby, Bots).
  `BFTisch3D.gruppen`, `BFTisch3D.alleGruppen`, `BFTisch3D.istCharakter(id)`.
- Gewählt wird beim Anlegen: Code-Editor „Neu anlegen“ → 3D-Tisch → „Figuren am Tisch“,
  oder `tools/new_game.sh <slug> 3d --figuren meeple,charaktere`.
- **Charaktere kommen aus `assets/tisch3d/figuren/<datei>.glb`**, NICHT aus `/modelle/`:
  leichte Fassungen (~1/6 der Dreiecke). Die Studio-Modelle haben ~140k Dreiecke je Figur
  → mit 4–6 Figuren + Schatten wurde die 3D-Fläche in Brave/Android weiß (2026-11-28).
  Nach einer Änderung im Studio neu erzeugen:
  `cd .uploads/obj-convert && node tischfiguren.mjs ../../modelle/<datei>.glb ../../assets/tisch3d/figuren/<datei>.glb`
  (dann `chmod 644`). Neue Figur: Eintrag in `CHARAKTERE`, `EMOJI`, `STUHL_ZU_FIGUR` in tisch3d.js.
- Die Bewegung läuft über eine eigene `requestAnimationFrame`-Schleife der Bibliothek; eine Figur
  fällt heraus, sobald sie aus der Szene genommen wird. Kleine Teile werfen keinen Schatten.
- Live: `figuren/` liegt unter `assets/` → kommt nur mit „Site deployen“ live (vor den Spielen!).

## Vorlage anpassen

Die Werte stehen oben in `tisch3d.js` unter `VORLAGEN.standard` (Look aus
Hellhound). Eine Änderung dort trifft alle Spiele. Ein einzelnes Spiel kann
einzelne Werte überschreiben, ohne die Vorlage zu verlassen:

```js
const T = BFTisch3D.create(THREE, { GLTFLoader, anpassen: {
  filz: { farben: ["#1f6b4c", "#145238", "#0f4433"], zeichen: "" }   // grüner Filz ohne Zeichen
}});
```

Weitere Vorlagen: neuen Eintrag in `VORLAGEN` anlegen und im Spiel
`create(THREE, { vorlage: "name" })` wählen.

## Fallen

- Nach jeder Änderung an `tisch3d.js`/`three-global.js` das `?v=` in den
  `index.html` aller fünf Spiele anheben, sonst liefert der Browser-Cache
  (immutable, 1 Jahr) die alte Fassung.
- Live geht die Vorlage nur mit „Site deployen" (liegt unter `assets/`), die
  Meeples/Stühle nur mit dem Deploy eines Spiels, das sie in `game.json`
  unter `"models"` nennt. Reihenfolge beim ersten Mal: Site, dann Spiele.
- Lichtwerte sind physikalisch (three r155+). Nicht mit alten Werten aus
  three r128 mischen — die waren rund um den Faktor π kleiner.

## Kartenanimationen (`karten-anim.js`)

Gemeinsame Bewegungen für Karten an allen Tischen — fasst zusammen, was
Durak/Hellhound (`animateIn`), Hold'em (`spawnDealt`) und LevelUp
(`tickFlights`) jeweils selbst gebaut haben. Klassisches Skript wie
`tisch3d.js`, läuft also in ES-Modul- und klassischen Spielen:

```html
<script src="../../assets/tisch3d/karten-anim.js?v=20261014"></script>
```

```js
const A = BFKartenAnim.create(THREE);            // optional { dauer: .45, bogen: .18, ease: "outCubic" }
A.tick(dt);                                       // in der Frame-Schleife (dt in Sekunden)

await A.flug(karte, { pos: [x, y, z], rot: [rx, ry, rz] }, { bogen: .25, drehungen: 1, verzoegerung: .1 });
A.austeilen(karte, ziel, { von: stapelPos });     // klein + schräg vom Stapel, „Pop" beim Landen
A.austeilenReihe([{ obj, ziel }, …], { von: stapelPos, abstand: .08 });
A.umdrehen(karte, { achse: "x", mitte: k => vorderseiteSetzen(k) });
A.einsammeln(karten, { pos: ablagePos }, { entfernen: true });
A.mischen(stapelKarten);                          // teilt, fächert auseinander, verzahnt zurück
A.faecher(n, { ebene: "xy" | "xz", radius, schritt, maxWinkel }) // nur Posen [{pos, rot, winkel}]
A.stopp(karte, true); A.alleStopp(); A.aktiv(karte); A.anzahl

// HTML-Hand (Hellhound flyIn): Kopie fliegt vom Stapel auf den Platz von el
const von = A.bildschirmPunkt(deckGroup, camera, canvas, { obenAuf: hoehe });
A.htmlFlug(handKarteEl, von, { verzoegerung: k * 140, start: () => sfx("card") });
```

- Alles im **lokalen** Raum des Objekts (wie `spawnDealt`): funktioniert in der
  Kamera-Hand, im gedrehten Sitzplatz und auf dem Tisch. Für Flüge zwischen
  Gruppen wie bisher `worldToLocal` benutzen.
- Jeder Aufruf gibt ein Promise: `true` fertig, `false` abgebrochen. Eine neue
  Animation auf derselben Karte übernimmt ab der aktuellen Pose.
- „Bewegung reduzieren" im System → springt sofort ans Ziel.
- Benutzt von (seit 2026-10-14): Durak, Hellhound (3D + HTML-Flug in die
  Hand), Texas Hold'em (Austeilen, `ease: "outExpo"`), LevelUp (Flüge mit
  `drehungen` und `beimStart`). Lacuna hat keine Kartenflüge.
- Nach Änderungen an `karten-anim.js` das `?v=` in den `index.html` dieser
  vier Spiele anheben.

## Karten-Handling (`karten.js` + `karten-ziehen.js`)

Vier Bibliotheken zusammen ergeben das Kartenverhalten aller Kartentische
(Vorbild Durak/Hellhound): **`karten.js`** (`BFKarten`: Aussehen, Mesh, Stapel,
Fächer, Antippen, 3D-Hand), **`karten-anim.js`** (`BFKartenAnim`: Bewegungen, s. o.),
**`karten-ziehen.js`** (`BFKartenZiehen`: Ziehen & Ablegen mit Maus/Finger) und
**`karten-hand.js` + `.css`** (`BFKartenHand`: die eigene Hand als HTML-Fächer über
dem Tisch, baut auf den beiden davor auf). **Neue Kartenspiele: eigene Hand immer mit
`BFKartenHand`** — nicht als 3D-Fächer an der Kamera (`K.hand`), das ließ sich am
Handy schlecht treffen und ziehen.

```html
<script src="../../assets/tisch3d/karten-ziehen.js?v=…"></script>   <!-- vor game.js -->
<script src="../../assets/tisch3d/karten-anim.js?v=…"></script>
<script src="../../assets/tisch3d/karten.js?v=…"></script>
<link rel="stylesheet" href="../../assets/tisch3d/karten-hand.css?v=…">
<script src="../../assets/tisch3d/karten-hand.js?v=…"></script>        <!-- nach ziehen/anim -->
```

### `BFKarten`

```js
const K = BFKarten.create(THREE, {
  masse: { b: 0.22, h: 0.305, d: 0.006 },
  vorderseite: BFKarten.franzoesisch,          // {r,s} oder {rank,suit}; oder (c, w, h, karte, K) => …
  rueckseite: { grund: "#7d1d22", rand: "#f2d8a7", zeichen: "Д" }   // oder Zeichenfunktion
});
K.karte(info, { obenauf })     // Mesh (Box, Vorder-/Rückseite); K.karte(null) = verdeckt
K.vorderseiteSetzen(mesh, info); K.leuchten(mesh, 0xffd166, 1); K.leeren(gruppe); K.entsorgen(obj)
K.textur(draw, w, h); K.teilen(geometrie)   // geteilte Teile werden beim Leeren nicht weggeworfen
K.faecherVerdeckt(gruppe, n, o)  // Fächer am Platz der Mitspieler (baut nur bei geänderter Anzahl neu)
K.stapel(gruppe, n, o)           // Nachziehstapel; o: max, start, abstand, wackeln, zufall, x/z, daten
K.ablage(gruppe, n, o)           // verdeckt, im goldenen Winkel verstreut
K.treffer(x, y, kamera, canvas, ziele, { radius })  // Strahl, sonst nächstes Ziel im Fangradius → Index/-1
const H = K.hand(kameraGruppe, { kipp, skala, … });  // 3D-Handfächer an der Kamera (Lacuna/LevelUp)
H.setzen(karten, { id, leuchten }); H.ziel(x, y, kamera, canvas); H.hover(id); H.tick();
```

### `BFKartenZiehen`

```js
const Z = BFKartenZiehen.create({
  hand: document.getElementById("hand"),    // HTML-Hand mit [data-card]; optional
  darf, start, gestartet, bewegen: (z, p) => ({ hover, ablegbar }), wechsel, ablegen, abbrechen, ende,
  geist: z => element,                      // eigener Geist (sonst Kopie der Handkarte)
  tippen: z => …,                           // losgelassen ohne Ziehen (nur bei greifen sinnvoll)
  schwelle: 8, fingerVersatz: 0.75, drehung: -4, skala: 1.08
});
Z.greifen(e, id, el, daten)   // Ziehen aus eigenem pointerdown (z. B. 3D-Treffer); daten landen in z
Z.klickSperre(); Z.nachRender(); Z.aktiv; BFKartenZiehen.naechstesElement(…); BFKartenZiehen.faecher(k, n, o)
```

- Am Handy schwebt der Geist über dem Finger; `p` in `bewegen`/`ablegen` ist der
  Kartenpunkt, nicht der Finger — Ziele immer mit `p` prüfen.
- Geist-CSS im Spiel: `position:fixed; left:0; top:0; pointer-events:none` — die
  Bibliothek setzt `transform` (Position, Drehung, Größe).

### `BFKartenHand` (eigene Hand, Durak/Hellhound-Verhalten)

```js
const H = BFKartenHand.create({
  tisch: document.querySelector("#gameStage .table-wrap"),   // Hand hängt unten darin (position:relative!)
  id: k => k.id, inhalt: k => "<span class='…'>…</span>", klasse: k => "…", titel: k => "…",
  ok: k => spielbar, sel: k => gewaehlt, aus: k => abgedunkelt,
  tippen: (id, k) => …,                          // Antippen (Klick nach dem Ablegen zählt nicht)
  vergroessern: true,                            // opt-in Großansicht (s. u.); oder { spielenLabel, schliessenLabel, spielbar, beim }
  spielen: (id, k) => …,                         // Spielaktion für Großansicht/Doppelklick (Fallback: tippen)
  von: () => stapelBildschirmPunkt,              // neue Karten fliegen von dort ein (optional)
  karteZu: id => karte,                          // für greifen() von Karten, die nicht in der Hand stehen
  zurueck: (z, index) => …,                      // über der Hand losgelassen (Sortieren, Zurücknehmen)
  faecher: { grad, gesamt, bogen }, breite: "clamp(…)",
  ziehen: { darf: k => …, start, bewegen: (z, p) => ({ hover, ablegbar }), ablegen: (z, p) => …, ende, … }
});
H.setzen(karten); H.greifen(e, id, el, daten); H.ueberTisch(p); H.ueberHand(p); H.einfuegeIndex(p, ohneId)
H.zeigen(karte); H.lupeZu();                     // Großansicht von Hand aus öffnen/schließen
```

- **Großansicht `vergroessern` (opt-in, seit 2026-10-29):** einfacher Klick (oder Rechtsklick) auf
  eine Handkarte zeigt sie groß über dem Tisch (`.bf-hk-lupe`, Overlay auf `document.body`). Gespielt
  wird dann per **Doppelklick**, per **Ziehen in die Mitte** (wie gehabt über `ziehen`) oder per
  **„Spielen“-Knopf** in der Großansicht. Der Knopf erscheint, wenn die Karte spielbar ist
  (`vergroessern.spielbar(k)`, sonst Fallback auf `ok(k)`) und ruft `spielen(id,k)` bzw. — ohne
  eigenes `spielen` — `tippen(id,k)` auf. Overlay schließt per „Schließen“, Klick auf den Hintergrund
  oder Esc. **Standardmäßig AUS** — ohne `vergroessern` bleibt der einfache Klick = `tippen()` wie
  bisher, bestehende Spiele ändern sich nicht. Labels (`spielenLabel`/`schliessenLabel`) am besten mit
  `tr(...)` aus der i18n füllen. Kartengesichter mit em-basierten Größen wachsen in der Großansicht
  mit (`.bf-hk-gross { font-size: … }`); feste px-Gesichter ggf. per `.bf-hk-gross .deineKlasse { … }`
  nachjustieren. `beim(k, el)` erlaubt letztes Feintuning am großen Karten-Element.
- Muster wie Durak: Ziele (z. B. Karten/Felder am 3D-Tisch) beim Ziehen hervorheben
  und mit Fangradius treffen (`K.treffer(…, { radius })`); „irgendwo über den Tisch“
  (`H.ueberTisch(p)`) = Standardzug, über der Hand losgelassen = abbrechen/sortieren.
- Kartengesicht gestaltet das Spiel (`.bf-hk.<eigene Klasse>`); Form, Fächer, Zustände
  (`.ok/.sel/.aus/.dragging/.ghost/.can-drop/.incoming/.landed`) kommen aus `karten-hand.css`.
- Bei vollen Händen wird der Bogen flacher (sonst rutschen die äußeren Karten unter den Tischrand).

| Spiel | karten.js | karten-anim.js | karten-ziehen.js | karten-hand.js |
|---|---|---|---|---|
| Durak | Mesh, Stapel, Ablage, Fächer, Treffer | Flug | HTML-Hand (eigenes Markup) | — (Vorbild) |
| Hellhound | dto. + eigene Kartentexte | Flug, HTML-Flug | HTML-Hand (eigenes Markup) | — (Vorbild) |
| LevelUp | Texturen (3D-Hand leer) | Flüge, Einflug | über karten-hand | ✔ Tablett/Gruppe/Ablage, Sortieren |
| Texas Hold'em | Mesh, Texturen | Austeilen, Einflug | über karten-hand | ✔ Ziehen auf Tisch = Fold |
| Lacuna | Stapel, Leuchten, Treffer | Einflug | über karten-hand | ✔ Tisch = Lücke, Fünfer auf Rahmenkarte |

**Tischmitte größer (Regel 14b in `assets/SPIELFLAECHE.md`):** Stapel, Ablage, Stich,
Gemeinschafts- und ausgespielte Karten 1,3–1,4× so groß wie die übrigen Karten am Tisch —
als Konstante im Renderer (Durak/Hellhound `MITTE_SCALE`, LevelUp `PILE_SCALE`, Lacuna
`TRICK_SCALE`, Hold'em `COMMUNITY_SCALE`). Einfach die Gruppe skalieren, wenn die Karten
darin nur lokal fliegen (Stapel-/Ablagegruppe, Hold'em-Gemeinschaftskarten); fliegen sie
in Tischkoordinaten herein (Durak-Angriffe), die Karte selbst skalieren und im Flug
mitwachsen lassen: `A.flug(m, { pos, rot, scale: 1.3 }, { von: { pos, rot, scale: 1 } })`.

Durak/Hellhound haben ihr Hand-Markup (`.hcard`) noch selbst; Umstieg auf `BFKartenHand`
wäre der nächste Schritt (gleiches Verhalten, dann auch gleicher Code).

Nach Änderungen das `?v=` in den `index.html` der Spiele aus der Tabelle anheben.

## Spielansicht wie Durak/Hellhound (`ansicht.js` + `ansicht.css`, `BFAnsicht`)

Solange die Partie läuft, macht die Bibliothek aus dem normalen Seitenaufbau
(große Kopfzeile, Karten, Seitenspalten) die Durak-Ansicht: schmale Kopfzeile
(Logo, Titel, Untertitel, rechts Umriss-Knöpfe), darunter der Tisch randlos über
die ganze Fläche. Spielerkärtchen und Hinweise liegen oben über dem Tisch, Status
und Aktionsknöpfe in einer Leiste direkt darunter — im Farbton der Szene
(`#0e0605`), damit Tisch und Leiste eine Fläche bilden. Die Leiste liegt bewusst
*unter* und nicht *über* dem Tisch: der Hand-Fächer ist ein 3D-Objekt am unteren
Bildrand und muss antippbar bleiben. Menü, Lobby und Ergebnis bleiben, wie sie sind.

```html
<link rel="stylesheet" href="../../assets/tisch3d/ansicht.css?v=…">
<script src="../../assets/tisch3d/ansicht.js?v=…"></script>
```

```js
BFAnsicht.create({
  kopf:      document.querySelector(".app > .top"),        // .brand > .logo + h1 + .subtitle
  buehne:    document.getElementById("gameStage"),          // sichtbar = Partie läuft
  tisch:     document.querySelector("#gameStage .table-wrap"),
  werkzeuge: [document.getElementById("fsBtn")],            // in die Kopfzeile (.klapp-host kommt mit)
  spieler:   document.getElementById("playersList"),        // .list > .item > .row1/.row2 → Kärtchen
  oben:      [document.getElementById("turnBanner")],
  unten:     [document.getElementById("handPanel"),         // Kasten (folgt Hell/Dunkel)
              { el: document.getElementById("actionBar"), frei: true }]   // ohne Kasten
});
```

- Die Elemente werden nur umgehängt und behalten ihre IDs — das Spiel zeichnet weiter hinein.
- Umschalter ist `body.bfa-tisch` (MutationObserver auf `class`/`hidden` der Bühne).
- Alles zwischen `.app` und Bühne wird flach (`.bfa-pfad`), alles daneben (Seitenspalten,
  Footer) ausgeblendet (`.bfa-neben`). Was sonst noch in der Bühne steht, ist ebenfalls weg:
  in die Ausklapp-Leiste (`assets/menu/klapp.js`) damit oder als `oben`/`unten` übergeben.
- Farben `--bfa-grund/-szene/-panel/-linie/-text/-gedaempft/-akzent`; hat die Szene einen
  anderen Hintergrund, `--bfa-szene` im Spiel setzen.
- Vollbild (`vollbild.js`): die Kopfzeile bleibt nur mit den Werkzeugen (inkl. ✕).
  `vollbild.js` gilt inzwischen für alle Spiele: `game-chrome.js` lädt es nach; ohne eigenes
  `init({knoepfe})` legt es ⛶ in die Site-Leiste (Regel 13, `assets/SPIELFLAECHE.md`).
- Benutzt von: Texas Hold'em, Lacuna, Level Up, `_template-3d`. Durak und Hellhound haben
  denselben Aufbau noch als eigenen Code (Vorbild der Bibliothek).
- **Testfalle:** In 3D-Spielen laufen Playwright-Klicks (`page.click`, auch mit `force`) oft
  in Zeitüberschreitungen — Software-WebGL macht die Animationsbilder so langsam, dass die
  Stabilitätsprüfung nie fertig wird. `page.mouse.click(x, y)` auf die Elementmitte geht;
  ein Klick per `element.click()` zählt dagegen nicht als Nutzergeste (Vollbild verweigert).

## Wächter für three-global.js
`tisch3d.js` passt auf, ob `three-global.js` anläuft (am iPhone nach dem Neuladen nicht immer):
nach 6 s zweiter Versuch mit neuer Adresse, nach 12 s lädt `BFDanach` die Skripte aus
`data-danach` selbst (ohne 3D). Deshalb `tisch3d.js` immer VOR `three-global.js` einbinden.
**Regel:** Jedes Spiel mit three.js lädt es so — keine eigenen `import … from three` in
Spiel-Dateien. Spiel-Renderer sind klassische Skripte (`(function(){ const THREE = window.THREE; … })()`),
die per `data-danach` nach three.js laden und ohne `window.THREE` einen Ersatz (2D) zeigen.
Umgestellt: LevelUp, Hold'em, Lacuna, Goldmeile, Durak, Hellhound, Wurfwerk, `_template-3d`.
`assets/nachladen.js` gehört als ERSTES Skript in den <head> jedes 3D-Spiels: Schlägt eine Datei
derselben Herkunft fehl (Skript, Modul, Stylesheet, modulepreload; auch der three-`import()` über
`BFNachladen()` in three-global.js), wird die Seite neu geladen (bis 3 Versuche, Pausen 1/2,5/5 s, nur in den
ersten 40 s; Zähler zurück nach fehlerfreiem Laden).
Am iPhone (Brave) schlugen nach dem Neuladen manchmal alle /assets-Skripte zugleich fehl.
Spiele, deren Hauptskript NICHT in `data-danach` steht (Goldmeile), starten über
`BFDanach.fertig(fn)` (fn einmal, sobald alle `data-danach`-Skripte geladen sind; auch Ereignis
`bf-danach-fertig`) — nicht über `load`, sonst hängt das Bild davon ab, ob three.js vorher fertig war.
