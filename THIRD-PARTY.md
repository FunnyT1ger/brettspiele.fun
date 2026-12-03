# Fremdkomponenten

Dieses Projekt enthält Code und Material Dritter. Diese Bestandteile stehen
**nicht** unter der AGPL-3.0 dieses Projekts, sondern unter ihren eigenen,
nachfolgend genannten Lizenzen. Alle sind permissiv und mit der AGPL
kombinierbar; ihre Urheberrechts- und Lizenzhinweise müssen bei jeder
Weitergabe erhalten bleiben.

## three.js (r128)

- **Lizenz:** MIT (`LICENSES/MIT.txt`)
- **Copyright:** © 2010–2021 three.js Authors
- **Bezugsquelle:** https://threejs.org · https://github.com/mrdoob/three.js
- **Dateien:**
  - `www/games/warbound-atlas/three.min.js`
  - `www/games/gruftgesindel/three.min.js`
  - `www/games/gold-mile/three.min.js`
  - `www/games/kronenlande/play.html` (three.js ist in die Seite eingebettet)

## three.js Beispiel-Module (r128, `examples/js`)

- **Lizenz:** MIT (`LICENSES/MIT.txt`)
- **Copyright:** © 2010–2021 three.js Authors
- **Bezugsquelle:** https://github.com/mrdoob/three.js/tree/r128/examples/js
- **Dateien:**
  - `www/games/warbound-atlas/GLTFLoader.js`
  - `www/games/warbound-atlas/SkeletonUtils.js`
- **Hinweis:** Diese Dateien tragen im Original keinen eigenen Lizenzkopf; sie
  fallen unter die Lizenz des three.js-Repositorys.

## three.js (r164, ES-Modul)

- **Lizenz:** MIT (`LICENSES/MIT.txt`)
- **Copyright:** © 2010–2024 three.js Authors
- **Bezugsquelle:** https://github.com/mrdoob/three.js (Fassung 0.164.1)
- **Datei:** `www/assets/vendor/three/three.module.min-0.164.1.js`

## three.js Beispiel-Module (r164, `examples/jsm`)

- **Lizenz:** MIT (`LICENSES/MIT.txt`)
- **Copyright:** © 2010–2024 three.js Authors
- **Bezugsquelle:** https://github.com/mrdoob/three.js/tree/r164/examples/jsm
- **Dateien** (alle unter `www/assets/vendor/three/`):
  - `OrbitControls-0.164.1.js`, `TransformControls-0.164.1.js`
  - `GLTFExporter-0.164.1.js`, `GLTFLoader-0.164.1.js`
  - `BufferGeometryUtils-0.164.1.js`, `TextureUtils-0.164.1.js`
  - `RoomEnvironment-0.164.1.js`
  - `OBJLoader-0.164.1.js`, `MTLLoader-0.164.1.js`, `FBXLoader-0.164.1.js`,
    `STLLoader-0.164.1.js`, `PLYLoader-0.164.1.js`, `ColladaLoader-0.164.1.js`,
    `3MFLoader-0.164.1.js`, `TGALoader-0.164.1.js`
  - `NURBSCurve-0.164.1.js`, `NURBSUtils-0.164.1.js`
- **Hinweis:** Unverändert bis auf die `import`-Pfade — sie zeigen auf die
  selbst gehosteten Nachbardateien statt auf den Paketnamen `three` (die Seite
  kommt ohne Bundler und ohne Import-Map aus). Jede Datei trägt dazu einen
  Kopfkommentar. Benutzt vom 3D-Studio (`www/studio/3d/`); der `GLTFLoader`
  steht Spielen zur Verfügung, die dort gebaute Modelle laden.

## fflate (0.8.2)

- **Lizenz:** MIT (`LICENSES/MIT.txt`)
- **Copyright:** © 2023 Arjun Barrett
- **Bezugsquelle:** https://github.com/101arrowz/fflate (hier in der Fassung, die
  three.js 0.164.1 unter `examples/jsm/libs/fflate.module.js` mitliefert)
- **Datei:** `www/assets/vendor/three/fflate.module-0.164.1.js`
- **Hinweis:** Unverändert. Entpackt ZIP-Archive im 3D-Studio und wird vom
  FBX- und 3MF-Lader gebraucht.

## meshoptimizer (1.3.0) — nur der Vereinfacher

- **Lizenz:** MIT (`LICENSES/MIT.txt`)
- **Copyright:** © 2016–2026 Arseny Kapoulkine
- **Bezugsquelle:** https://github.com/zeux/meshoptimizer (npm-Paket
  `meshoptimizer` 1.3.0, Datei `meshopt_simplifier.js`)
- **Datei:** `www/assets/vendor/three/meshopt_simplifier-1.3.0.js`
- **Hinweis:** Unverändert. Enthält den Vereinfacher als eingebettetes
  WebAssembly — dafür erlaubt die Content-Security-Policy `'wasm-unsafe-eval'`.
  Das 3D-Studio vereinfacht damit beim Hochladen sehr feine Modelle (über
  60.000 Dreiecke).

## xterm.js (inkl. `addon-fit`)

- **Lizenz:** MIT (`LICENSES/MIT.txt`)
- **Copyright:** © 2017 The xterm.js authors · © 2014 The xterm.js authors ·
  © 2012–2013 Christopher Jeffrey
- **Bezugsquelle:** https://xtermjs.org · https://github.com/xtermjs/xterm.js
- **Dateien:** `www/assets/vendor/xterm/xterm.js`, `xterm.css`, `addon-fit.js`

## GuardedCastle — Ritter- und Bogenschützen-Modelle

- **Lizenz:** MIT (siehe `www/games/warbound-atlas/models/guarded/LICENSE`)
- **Copyright:** © 2018 Alex P
- **Bezugsquelle:** https://github.com/AlexP11223/Three.js_GuardedCastle
- **Dateien:** `www/games/warbound-atlas/models/guarded/` (`knight*.json`,
  `archer*.json`, `Knight.png`, `Archer.png` sowie die daraus offline
  konvertierten `*.mesh.json`)
- **Hinweis:** Laut Upstream-README stammen die Basis-Modelle und Texturen von
  opengameart.org. Details zur Konvertierung stehen in der README im Ordner.

## Natural Earth (Kartendaten für Warbound Atlas)

- **Lizenz:** Public Domain — Natural Earth stellt alle Raster- und Vektordaten
  gemeinfrei zur Verfügung; eine Namensnennung ist erlaubt, aber nicht verlangt.
- **Bezugsquelle:** https://www.naturalearthdata.com (Datensatz `admin_0`,
  Welt-Karte aus `ne_110m`)
- **Dateien:** `www/games/warbound-atlas/maps/europa/europa.js` und
  `www/games/warbound-atlas/maps/welt/welt.js` — beide sind abgeleitete Werke:
  aus den Ländergrenzen offline erzeugte, äquirektangular projizierte
  Territorien-Geometrie.
- **Nicht betroffen:** `maps/valcaryn/valcaryn.js` ist eine erfundene
  Fantasy-Karte ohne Fremddaten.

## Schriften (selbst gehostet)

- **Lizenz:** SIL Open Font License 1.1 (`LICENSES/OFL-1.1.txt`)
- **Bezugsquelle:** Google Fonts (fonts.google.com)
- **Dateien:** `www/assets/fonts/*.woff2` sowie die daraus erzeugten
  Stylesheets `core.css`, `gold-mile.css`, `gruftgesindel.css`, `nitpicker.css`
- **Familien:** Instrument Serif, Geist, Geist Mono, Cinzel, Jost, Creepster,
  Fredoka, Nunito, Bricolage Grotesque, Instrument Sans, Space Grotesk
- **Hinweis:** Die `@font-face`-Blöcke stammen unverändert aus der von Google
  ausgelieferten CSS, nur die `src`-Pfade zeigen auf das eigene Verzeichnis.
