/* Quadrum – 3D-Darstellung (window.Quadrum3D). Nur Darstellung + Zeiger/Kamera; Spiellogik steckt
 * in kern/. Klassisches Skript nach three-global.js (window.THREE).
 *
 * Draw Calls: Zellen (1 InstancedMesh), Symbole + Notizen (1 Billboard-Mesh, Instanz-Attribute,
 * ein Textur-Atlas), Auswahlrahmen, Gitterrahmen, Verbindungslinien, Umgebung (Himmel, Partikel,
 * Deko je Skin, meist instanziert), Figuren. Gezeichnet wird nur, wenn sich etwas bewegt.
 *
 * Spielformen: Würfel (N³), Oberfläche (6 Seiten), Hyperwürfel (N Würfel N³ im Raster).
 * „Schichten“ = was Ebenen-/Schnitt-Ansicht zeigen: schichten[achse][wert] = { zellen:Set, blick }.
 */
(function (g) {
  'use strict';
  const THREE = g.THREE;

  // ------------------------------------------------------------ Symbolsätze ---
  // Farbige Sätze haben IMMER Farbe + eigene Form (Barrierefreiheit: nie nur Farbe).
  const FORM_FARBEN = ['#ff5d6c', '#ffb340', '#ffe14d', '#5fe08a', '#3ad1e6', '#5b8cff', '#b26bff', '#ff7ad9', '#e8eef7'];
  const STEIN_FARBEN = ['#ff3b5c', '#ff9a3c', '#ffd84a', '#33d17a', '#4fe3e8', '#3d6bff', '#a259ff', '#ff6fc8', '#f2f6ff'];
  const STERN_FARBEN = ['#ffe36b', '#fff4c2', '#ffb35c', '#ff7a59', '#9fd8ff', '#7aa2ff', '#c39bff', '#7cffc4', '#ffffff'];
  const RUNEN_FARBEN = ['#ffcf6b', '#7fe0b0', '#ff8a5c', '#9fc4ff', '#f0e6c8', '#ff6b6b', '#c7a0ff', '#6fd1e0', '#e8b07a'];
  const SAETZE = {
    zahlen: { zeile: 0, glyph: i => String(i + 1), farbig: false },
    formen: { zeile: 1, glyph: i => ['●', '▲', '■', '◆', '★', '⬢', '✚', '♥', '☾'][i], farbig: true, farben: FORM_FARBEN },
    buchstaben: { zeile: 2, glyph: i => 'ABCDEFGHI'[i], farbig: false },
    edelsteine: { zeile: 3, farbig: true, farben: STEIN_FARBEN },
    sterne: { zeile: 4, farbig: true, farben: STERN_FARBEN },
    runen: { zeile: 5, farbig: true, farben: RUNEN_FARBEN }
  };
  const ATLAS_SP = 9, ATLAS_ZE = 6, ATLAS_PX = 128;

  function atlas() {
    const c = document.createElement('canvas');
    c.width = ATLAS_SP * ATLAS_PX; c.height = ATLAS_ZE * ATLAS_PX;
    const x = c.getContext('2d');
    for (let z = 0; z < ATLAS_ZE; z++) for (let i = 0; i < 9; i++) {
      zeichneSymbol(x, ['zahlen', 'formen', 'buchstaben', 'edelsteine', 'sterne', 'runen'][z], i, i * ATLAS_PX + ATLAS_PX / 2, z * ATLAS_PX + ATLAS_PX / 2, ATLAS_PX);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  // Ein Symbol weiß (Tönung kommt im Shader bzw. per CSS) auf ein Canvas; px = Kachelgröße
  function zeichneSymbol(x, satz, i, cx, cy, px) {
    x.save();
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineCap = 'round';
    const r = px * 0.36;
    if (satz === 'zahlen' || satz === 'buchstaben') {
      x.font = '800 ' + Math.round(px * 0.74) + 'px system-ui, "Segoe UI", Roboto, sans-serif';
      x.lineWidth = px * 0.09; x.strokeStyle = 'rgba(0,0,0,0.85)';
      x.strokeText(SAETZE[satz].glyph(i), cx, cy + px * 0.04);
      x.fillStyle = '#fff'; x.fillText(SAETZE[satz].glyph(i), cx, cy + px * 0.04);
    } else if (satz === 'formen') { x.translate(cx, cy); pfadForm(x, i, r); fuellen(x, r); }
    else if (satz === 'edelsteine') { x.translate(cx, cy); pfadStein(x, i, r); fuellen(x, r); facetten(x, i, r); }
    else if (satz === 'sterne') { x.translate(cx, cy); pfadStern(x, i, r); fuellen(x, r); }
    else if (satz === 'runen') { x.translate(cx, cy); rune(x, i, r); }
    x.restore();
  }
  function fuellen(x, r) { x.lineWidth = r * 0.2; x.strokeStyle = 'rgba(0,0,0,0.85)'; x.stroke(); x.fillStyle = '#fff'; x.fill(); }
  const poly = (x, n, rr, rot) => { x.beginPath(); for (let k = 0; k < n; k++) { const a = rot + k * 2 * Math.PI / n; k ? x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : x.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); };
  const sternPfad = (x, n, aussen, innen, rot) => { x.beginPath(); for (let k = 0; k < n * 2; k++) { const a = rot + k * Math.PI / n, rr = k % 2 ? innen : aussen; k ? x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : x.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); };
  function pfadForm(x, i, r) {
    switch (i) {
      case 0: x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); break;
      case 1: x.translate(0, r * 0.15); poly(x, 3, r * 1.18, -Math.PI / 2); break;
      case 2: x.beginPath(); x.rect(-r * 0.88, -r * 0.88, r * 1.76, r * 1.76); break;
      case 3: poly(x, 4, r * 1.15, 0); break;
      case 4: sternPfad(x, 5, r * 1.12, r * 0.48, -Math.PI / 2); break;
      case 5: poly(x, 6, r * 1.05, 0); break;
      case 6: { const w = r * 0.42; x.beginPath(); [[-w, -r], [w, -r], [w, -w], [r, -w], [r, w], [w, w], [w, r], [-w, r], [-w, w], [-r, w], [-r, -w], [-w, -w]].forEach(([a, b], k) => k ? x.lineTo(a, b) : x.moveTo(a, b)); x.closePath(); break; }
      case 7: x.beginPath(); x.moveTo(0, r * 0.95); x.bezierCurveTo(-r * 1.6, -r * 0.1, -r * 0.6, -r * 1.25, 0, -r * 0.45); x.bezierCurveTo(r * 0.6, -r * 1.25, r * 1.6, -r * 0.1, 0, r * 0.95); break;
      case 8: x.beginPath(); x.arc(0, 0, r, Math.PI * 0.3, Math.PI * 1.7); x.arc(r * 0.45, 0, r * 0.78, Math.PI * 1.62, Math.PI * 0.38, true); x.closePath(); break;
    }
  }
  // Edelsteine: neun Schliffe
  function pfadStein(x, i, r) {
    switch (i) {
      case 0: poly(x, 8, r * 1.05, Math.PI / 8); break;                                  // Brillant
      case 1: x.beginPath(); [[-0.6, -1], [0.6, -1], [0.85, -0.75], [0.85, 0.75], [0.6, 1], [-0.6, 1], [-0.85, 0.75], [-0.85, -0.75]].forEach(([a, b], k) => k ? x.lineTo(a * r, b * r) : x.moveTo(a * r, b * r)); x.closePath(); break; // Smaragdschliff
      case 2: x.beginPath(); x.moveTo(0, -r * 1.15); x.bezierCurveTo(r * 0.9, -r * 0.2, r * 0.95, r * 0.95, 0, r * 0.95); x.bezierCurveTo(-r * 0.95, r * 0.95, -r * 0.9, -r * 0.2, 0, -r * 1.15); break; // Tropfen
      case 3: x.translate(0, r * 0.1); poly(x, 3, r * 1.2, Math.PI / 2); break;            // Trillion (Spitze unten)
      case 4: x.beginPath(); x.moveTo(-r * 1.15, 0); x.quadraticCurveTo(0, -r * 1.1, r * 1.15, 0); x.quadraticCurveTo(0, r * 1.1, -r * 1.15, 0); break; // Navette
      case 5: x.beginPath(); x.rect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7); break;          // Princess
      case 6: poly(x, 6, r * 1.08, Math.PI / 6); break;                                    // Sechseck
      case 7: x.beginPath(); x.moveTo(0, r * 1.0); x.lineTo(-r * 1.05, -r * 0.2); x.lineTo(-r * 0.55, -r * 0.85); x.lineTo(r * 0.55, -r * 0.85); x.lineTo(r * 1.05, -r * 0.2); x.closePath(); break; // Diamant-Silhouette
      case 8: x.beginPath(); x.rect(-r * 0.45, -r * 1.05, r * 0.9, r * 2.1); break;          // Baguette
    }
  }
  function facetten(x, i, r) {
    x.save(); x.clip();
    x.strokeStyle = 'rgba(0,0,0,0.32)'; x.lineWidth = r * 0.07;
    x.beginPath();
    if (i === 0 || i === 6) { const n = i === 0 ? 8 : 6; for (let k = 0; k < n; k++) { const a = k * 2 * Math.PI / n + (i === 0 ? Math.PI / 8 : Math.PI / 6); x.moveTo(0, 0); x.lineTo(Math.cos(a) * r * 1.1, Math.sin(a) * r * 1.1); } poly(x, n, r * 0.5, i === 0 ? Math.PI / 8 : Math.PI / 6); }
    else if (i === 1 || i === 5 || i === 8) { x.rect(-r * 0.45, -r * 0.6, r * 0.9, r * 1.2); x.moveTo(-r, -r); x.lineTo(-r * 0.45, -r * 0.6); x.moveTo(r, -r); x.lineTo(r * 0.45, -r * 0.6); x.moveTo(-r, r); x.lineTo(-r * 0.45, r * 0.6); x.moveTo(r, r); x.lineTo(r * 0.45, r * 0.6); }
    else if (i === 7) { x.moveTo(-r * 1.05, -r * 0.2); x.lineTo(r * 1.05, -r * 0.2); x.moveTo(-r * 0.3, -r * 0.85); x.lineTo(0, r); x.lineTo(r * 0.3, -r * 0.85); }
    else { x.moveTo(-r, 0); x.lineTo(r, 0); x.moveTo(0, -r * 1.1); x.lineTo(0, r * 1.1); }
    x.stroke(); x.restore();
    x.fillStyle = 'rgba(255,255,255,0.9)'; x.beginPath(); x.arc(-r * 0.35, -r * 0.4, r * 0.12, 0, Math.PI * 2); x.fill();
  }
  // Himmelskörper
  function pfadStern(x, i, r) {
    switch (i) {
      case 0: sternPfad(x, 5, r * 1.15, r * 0.48, -Math.PI / 2); break;                       // Stern
      case 1: x.beginPath(); x.arc(0, 0, r, Math.PI * 0.25, Math.PI * 1.75); x.arc(r * 0.5, 0, r * 0.75, Math.PI * 1.6, Math.PI * 0.4, true); x.closePath(); break; // Mond
      case 2: x.beginPath(); x.ellipse(0, 0, r * 1.25, r * 0.38, -0.35, 0, Math.PI * 2); x.moveTo(r * 0.62, 0); x.arc(0, 0, r * 0.62, 0, Math.PI * 2); break; // Ringplanet
      case 3: x.beginPath(); for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, rr = k % 2 ? r * 0.7 : r * 1.15; k ? x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : x.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); break; // Sonne
      case 4: sternPfad(x, 4, r * 1.2, r * 0.3, -Math.PI / 2); break;                         // Funkeln
      case 5: x.beginPath(); x.arc(r * 0.45, r * 0.45, r * 0.5, 0, Math.PI * 2); x.moveTo(r * 0.1, r * 0.85); x.lineTo(-r * 1.1, -r * 0.5); x.lineTo(r * 0.85, r * 0.1); x.closePath(); break; // Komet
      case 6: sternPfad(x, 6, r * 1.15, r * 0.6, -Math.PI / 2); break;                        // Sechsstern
      case 7: x.beginPath(); x.arc(0, 0, r * 0.95, 0, Math.PI * 2); x.rect(-r * 0.95, -r * 0.18, r * 1.9, r * 0.12); x.rect(-r * 0.9, r * 0.32, r * 1.8, r * 0.12); break; // gestreifter Planet
      case 8: x.beginPath(); [[-0.9, 0.6], [-0.2, -0.7], [0.8, -0.2], [0.4, 0.8]].forEach(([a, b]) => { x.moveTo(a * r + r * 0.24, b * r); x.arc(a * r, b * r, r * 0.24, 0, Math.PI * 2); }); break; // Sternbild
    }
    if (i === 8) { x.save(); x.strokeStyle = '#fff'; x.lineWidth = r * 0.12; x.beginPath(); x.moveTo(-0.9 * r, 0.6 * r); x.lineTo(-0.2 * r, -0.7 * r); x.lineTo(0.8 * r, -0.2 * r); x.lineTo(0.4 * r, 0.8 * r); x.stroke(); x.restore(); }
  }
  // Runen (Ältere Futhark) als Linienzüge, y nach oben positiv
  const RUNEN = [
    [[[-0.3, -1], [-0.3, 1]], [[-0.3, 0.2], [0.5, 0.9]], [[-0.3, -0.3], [0.5, 0.4]]],          // ᚠ
    [[[-0.5, -1], [-0.5, 1], [0.5, 0.4], [0.5, -1]]],                                            // ᚢ
    [[[-0.3, -1], [-0.3, 1]], [[-0.3, 0.55], [0.45, 0], [-0.3, -0.55]]],                         // ᚦ
    [[[-0.4, -1], [-0.4, 1]], [[-0.4, 1], [0.45, 0.45]], [[-0.4, 0.4], [0.45, -0.15]]],          // ᚨ
    [[[-0.4, -1], [-0.4, 1], [0.4, 0.5], [-0.4, 0], [0.45, -1]]],                                // ᚱ
    [[[0.45, 1], [-0.45, 0], [0.45, -1]]],                                                       // ᚲ
    [[[-0.65, 1], [0.65, -1]], [[0.65, 1], [-0.65, -1]]],                                        // ᚷ
    [[[-0.3, -1], [-0.3, 1], [0.45, 0.5], [-0.3, 0]]],                                           // ᚹ
    [[[-0.5, -1], [-0.5, 1]], [[0.5, -1], [0.5, 1]], [[-0.5, 0.4], [0.5, -0.4]]]                // ᚺ
  ];
  function rune(x, i, r) {
    const zug = () => { x.beginPath(); RUNEN[i].forEach(l => l.forEach(([a, b], k) => k ? x.lineTo(a * r, -b * r) : x.moveTo(a * r, -b * r))); };
    zug(); x.lineWidth = r * 0.5; x.strokeStyle = 'rgba(0,0,0,0.85)'; x.stroke();
    zug(); x.lineWidth = r * 0.28; x.strokeStyle = '#fff'; x.stroke();
  }

  // --------------------------------------------------------- Billboard-Shader ---
  const VS = `
    attribute vec3 aPos; attribute float aGlyph; attribute float aScale; attribute vec3 aColor; attribute vec2 aOff; attribute float aLift;
    varying vec2 vUv; varying vec3 vColor; varying float vHide;
    uniform vec2 uAtlas;
    void main() {
      vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
      mv.xyz += normalize(-mv.xyz) * aLift;           // zur Kamera hin, vor die eigene Zelle
      mv.xy += (position.xy + aOff) * aScale;
      gl_Position = projectionMatrix * mv;
      float sp = mod(aGlyph, uAtlas.x), ze = floor(aGlyph / uAtlas.x);
      vUv = vec2((sp + uv.x) / uAtlas.x, 1.0 - (ze + 1.0 - uv.y) / uAtlas.y);
      vColor = aColor; vHide = aGlyph < 0.0 || aScale <= 0.0 ? 1.0 : 0.0;
    }`;
  const FS = `
    uniform sampler2D uMap; varying vec2 vUv; varying vec3 vColor; varying float vHide;
    void main() {
      if (vHide > 0.5) discard;
      vec4 t = texture2D(uMap, vUv);
      if (t.a < 0.08) discard;
      gl_FragColor = vec4(mix(vec3(0.0), vColor, t.r), t.a);
      #include <colorspace_fragment>
    }`;

  const farbe = h => new THREE.Color(h);

  // ------------------------------------------------------------------- Welt ---
  function create(canvas, opts) {
    opts = opts || {};
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, g.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const kamera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
    const welt = new THREE.Group(); scene.add(welt);
    const umgebung = new THREE.Group(); scene.add(umgebung);

    const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x1a1030, 1.5); scene.add(hemi);
    const sonne = new THREE.DirectionalLight(0xffffff, 2.2); sonne.position.set(4, 7, 5); scene.add(sonne);
    const randLicht = new THREE.DirectionalLight(0x9a7bff, 1.2); randLicht.position.set(-6, -2, -4); scene.add(randLicht);
    const unterLicht = new THREE.DirectionalLight(0xffffff, 1.1); unterLicht.position.set(2, -8, 3); scene.add(unterLicht);   // kein Boden: Würfel schwebt, Unterseite bleibt sichtbar
    scene.fog = new THREE.Fog(0x0a0e1c, 18, 60);
    scene.background = new THREE.Color(0x05070f);

    const tex = atlas();
    let T = null, N = 0;
    let zellen = null, pick = null, glyphen = null, auswahlBox = null, rahmen = null, linien = null;
    let basisPos = [];
    const ist = { pos: [], scale: [] }, ziel = { pos: [], scale: [] };
    let farbeIst = [], farbeZiel = [], glanz = [];
    let zustand = null;
    let satz = 'zahlen';
    const modus = { ansicht: 'ganz', achse: 1, ebene: 0, roentgen: false, explosion: 0 };
    const animStaerke = () => (opts.animation == null ? 1 : opts.animation);
    let SK = null;            // aktueller Skin
    const FARBEN = {};
    let effektFarben = { reihe: farbe('#fff3b0'), ebene: farbe('#9ad8ff'), sieg: farbe('#ffe08a'), ping: farbe('#ffd166') };

    // --------------------------------------------------------------- Kamera ---
    const cam = { yaw: 0.72, pitch: 0.5, dist: 10, ziel: new THREE.Vector3() };
    const camZiel = { yaw: 0.72, pitch: 0.5, dist: 10, ziel: new THREE.Vector3() };
    let empfindlich = opts.empfindlichkeit || 1;
    function kameraSetzen() {
      const cp = Math.cos(cam.pitch);
      kamera.position.set(cam.ziel.x + cam.dist * cp * Math.sin(cam.yaw), cam.ziel.y + cam.dist * Math.sin(cam.pitch), cam.ziel.z + cam.dist * cp * Math.cos(cam.yaw));
      // Oben-Richtung läuft mit der Neigung mit → freie 360°-Drehung über oben/unten ohne Anschlag und Sprung
      const sp = Math.sin(cam.pitch);
      kamera.up.set(-sp * Math.sin(cam.yaw), cp, -sp * Math.cos(cam.yaw));
      kamera.lookAt(cam.ziel);
      if (SK) { scene.fog.near = cam.dist + SK.welt.nebel[1]; scene.fog.far = cam.dist + SK.welt.nebel[2]; }
    }
    const rand = { oben: 0, unten: 0, links: 0, rechts: 0 };
    function fov() {
      const h = Math.max(1, kamera.userData.h || 1), w = Math.max(1, kamera.userData.w || 1);
      const frei = Math.max(0.35, (h - rand.oben - rand.unten) / h), freiB = Math.max(0.5, (w - rand.links - rand.rechts) / w);
      const vfov = 2 * Math.atan(Math.tan(kamera.fov * Math.PI / 360) * frei);
      const hfov = 2 * Math.atan(Math.tan(kamera.fov * Math.PI / 360) * kamera.aspect * freiB);
      return Math.min(vfov, hfov);
    }
    // Kugel um alle sichtbaren Zielpositionen (Mittelpunkt = Kameraziel)
    function passendeDistanz() {
      let r = 1;
      if (lobbyAn) r = Math.max(2.2, lobbyFiguren.length * 0.95 + 0.9);
      else for (let c = 0; c < (T ? T.zahl : 0); c++) if (ziel.scale[c] > 0.01) r = Math.max(r, ziel.pos[c].distanceTo(camZiel.ziel) + 0.45);
      if ((modus.ansicht === 'ebene' || flachExplosion()) && !lobbyAn) r = r * 0.74 + 0.2 + (flachExplosion() ? 1.1 : 0);   // flach: halbe Kante statt Diagonale (+ Plattenrand)
      return r / Math.sin(fov() / 2);
    }
    function versatz() {
      const w = kamera.userData.w, h = kamera.userData.h;
      if (!w || !h) return;
      kamera.setViewOffset(w, h, (rand.rechts - rand.links) / 2, (rand.unten - rand.oben) / 2, w, h);
    }

    // ------------------------------------------------------------------ Skin ---
    let himmel = null, partikel = null, deko = null;
    function skin(cfg) {
      SK = cfg;
      const W = cfg.welt;
      // Himmel: Kugel mit Verlauf
      if (himmel) { umgebung.remove(himmel); himmel.geometry.dispose(); }
      himmel = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { oben: { value: farbe(W.himmel[0]) }, unten: { value: farbe(W.himmel[1]) } },
        vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 oben; uniform vec3 unten; varying float h; void main(){ gl_FragColor = vec4(mix(unten, oben, smoothstep(-0.6, 0.8, h)), 1.0); \n#include <colorspace_fragment>\n }'
      }));
      umgebung.add(himmel);
      scene.background = farbe(W.himmel[1]);
      scene.fog.color.set(W.nebel[0]);
      hemi.color.set(W.licht.hemi[0]); hemi.groundColor.set(W.licht.hemi[1]); hemi.intensity = W.licht.hemi[2];
      sonne.color.set(W.licht.sonne[0]); sonne.intensity = W.licht.sonne[1];
      randLicht.color.set(W.licht.rand[0]); randLicht.intensity = W.licht.rand[1];
      // Partikel
      if (partikel) { umgebung.remove(partikel); partikel.geometry.dispose(); }
      const P = W.partikel, pos = new Float32Array(P.n * 3);
      for (let i = 0; i < P.n; i++) {
        const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.max(14, P.radius[0]) + Math.random() * Math.max(4, P.radius[1] - Math.max(14, P.radius[0]));
        pos[i * 3] = Math.sqrt(1 - u * u) * Math.cos(a) * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = Math.sqrt(1 - u * u) * Math.sin(a) * r;
      }
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      partikel = new THREE.Points(pg, new THREE.PointsMaterial({ color: P.farbe, size: P.groesse * 1.6, map: punktTextur(), alphaTest: 0.02, sizeAttenuation: true, fog: false, transparent: true, opacity: 0.9, depthWrite: false }));
      umgebung.add(partikel);
      // Deko
      if (deko) { umgebung.remove(deko); deko.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
      deko = DEKO[W.deko] ? DEKO[W.deko](cfg) : new THREE.Group();
      umgebung.add(deko);
      // Zellfarben, Material
      Object.entries(cfg.zelle.farben).forEach(([k, v]) => { FARBEN[k] = farbe(v); });
      effektFarben = { reihe: farbe(cfg.effekte.reihe), ebene: farbe(cfg.effekte.ebene), sieg: farbe(cfg.effekte.sieg), ping: farbe(cfg.effekte.ping) };
      if (zellen) zellMaterial();
      if (rahmen) rahmen.children.forEach(r => r.material.color.set(cfg.rahmen));
      figurenZubehoer();
      zieleBerechnen(); wecken();
    }

    let punktTex = null;
    function punktTextur() {   // weicher runder Punkt statt Quadrat
      if (punktTex) return punktTex;
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      punktTex = new THREE.CanvasTexture(c); return punktTex;
    }
    // Prozedurale Umgebungen (kein Laden nötig, Farben aus dem Skin)
    const DEKO = {
      hoehle(cfg) {
        const grp = new THREE.Group();
        const n = 70, geo = new THREE.OctahedronGeometry(1, 0); geo.scale(0.5, 1.6, 0.5);
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, metalness: 0.3, flatShading: true, emissive: 0x112233 });
        const im = new THREE.InstancedMesh(geo, mat, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
        const fs = [farbe(cfg.akzent), farbe(cfg.akzent2), farbe('#3e7bff')];
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, r = 16 + Math.random() * 14, oben = i % 3 === 0;
          const y = oben ? 9 + Math.random() * 4 : -9 - Math.random() * 3;
          e.set((Math.random() - 0.5) * 0.7 + (oben ? Math.PI : 0), Math.random() * 3, (Math.random() - 0.5) * 0.7);
          const s = 0.6 + Math.random() * 1.8;
          m.compose(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), q.setFromEuler(e), new THREE.Vector3(s, s, s));
          im.setMatrixAt(i, m); im.setColorAt(i, fs[i % 3]);
        }
        grp.add(im);
        return grp;
      },
      sternwarte(cfg) {
        const grp = new THREE.Group();
        const planet = (r, f, p, ring) => {
          const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), new THREE.MeshStandardMaterial({ color: f, roughness: 0.8, emissive: f, emissiveIntensity: 0.15, fog: false }));
          m.position.copy(p); grp.add(m);
          if (ring) { const rg = new THREE.Mesh(new THREE.RingGeometry(r * 1.4, r * 2.1, 48), new THREE.MeshBasicMaterial({ color: ring, side: THREE.DoubleSide, transparent: true, opacity: 0.6, fog: false })); rg.position.copy(p); rg.rotation.set(1.2, 0.3, 0); grp.add(rg); }
        };
        planet(5, 0xc98b5a, new THREE.Vector3(-38, 14, -45), 0xe8d2a0);
        planet(2.6, 0x6f8fff, new THREE.Vector3(42, -8, -36));
        planet(1.4, 0xd9e2ff, new THREE.Vector3(18, 22, -52));
        // Sternbilder: Linien zwischen hellen Sternen
        const pkt = [], seg = [];
        for (let b = 0; b < 7; b++) {
          const a = Math.random() * Math.PI * 2, h = (Math.random() - 0.3) * 40, mitte = new THREE.Vector3(Math.cos(a) * 60, h, Math.sin(a) * 60);
          let alt = null;
          for (let s = 0; s < 5; s++) { const p = mitte.clone().add(new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 12)); pkt.push(p); if (alt) seg.push(alt, p); alt = p; }
        }
        grp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), new THREE.LineBasicMaterial({ color: cfg.akzent2, transparent: true, opacity: 0.45, fog: false })));
        grp.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(pkt), new THREE.PointsMaterial({ color: 0xffffff, size: 0.6, fog: false })));
        return grp;
      },
      tempel(cfg) {
        const grp = new THREE.Group();
        const stein = new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 0.95, flatShading: true });
        const saeulen = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.9, 1.1, 20, 8), stein, 10), m = new THREE.Matrix4(), q = new THREE.Quaternion();
        for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; m.compose(new THREE.Vector3(Math.cos(a) * 22, -1, Math.sin(a) * 22), q, new THREE.Vector3(1, 1, 1)); saeulen.setMatrixAt(i, m); }
        grp.add(saeulen);
        const menhire = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 6, 1), stein, 8);
        for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; q.setFromEuler(new THREE.Euler(0, -a, (Math.random() - 0.5) * 0.15)); m.compose(new THREE.Vector3(Math.cos(a) * 30, -8, Math.sin(a) * 30), q, new THREE.Vector3(1, 1 + Math.random() * 0.5, 1)); menhire.setMatrixAt(i, m); }
        grp.add(menhire);
        // Feuerschalen: leuchtende Flammen + zwei warme Lichter
        const flamme = new THREE.InstancedMesh(new THREE.ConeGeometry(0.6, 1.6, 8), new THREE.MeshBasicMaterial({ color: 0xffa040 }), 10);
        for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; m.compose(new THREE.Vector3(Math.cos(a) * 22, 9.8, Math.sin(a) * 22), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)); flamme.setMatrixAt(i, m); }
        grp.add(flamme);
        [[-12, 6, 8], [12, 6, -8]].forEach(p => { const l = new THREE.PointLight(0xff9a40, 60, 40, 2); l.position.set(...p); grp.add(l); });
        return grp;
      },
      neon(cfg) {
        const grp = new THREE.Group();
        const gitter1 = new THREE.GridHelper(240, 60, cfg.akzent, cfg.akzent); gitter1.position.y = -45; gitter1.material.transparent = true; gitter1.material.opacity = 0.35; grp.add(gitter1);
        const gitter2 = new THREE.GridHelper(240, 60, cfg.akzent2, cfg.akzent2); gitter2.position.y = 45; gitter2.material.transparent = true; gitter2.material.opacity = 0.2; grp.add(gitter2);
        const sonneM = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.ShaderMaterial({ fog: false, transparent: true,
          uniforms: { a: { value: farbe('#ffd23d') }, b: { value: farbe(cfg.akzent) } },
          vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader: 'uniform vec3 a; uniform vec3 b; varying vec2 vU; void main(){ float s = step(0.5, fract(vU.y * 9.0)) + step(0.55, vU.y); if (s < 0.5) discard; gl_FragColor = vec4(mix(b, a, vU.y), 1.0); \n#include <colorspace_fragment>\n }' }));
        sonneM.position.set(0, 2, -70); grp.add(sonneM);
        [[-26, 4, -30, cfg.akzent2], [28, -2, -26, cfg.akzent], [0, 12, -40, cfg.akzent2]].forEach(([x, y, z, f]) => {
          const r = new THREE.Mesh(new THREE.TorusGeometry(4, 0.12, 8, 64), new THREE.MeshBasicMaterial({ color: f, fog: false })); r.position.set(x, y, z); r.rotation.set(0.3, 0.5, 0); grp.add(r);
        });
        return grp;
      }
    };

    // Zellform und Material je Skin. Eigenleuchten in Zellfarbe per kleinem Shader-Zusatz.
    function zellGeometrie() {
      const f = SK ? SK.zelle.form : 'wuerfel';
      if (f === 'kristall') { const geo = new THREE.OctahedronGeometry(0.44, 0); geo.scale(0.95, 1.2, 0.95); return geo; }
      if (f === 'stein') return abgerundeterWuerfel(0.68, 0.05);
      return abgerundeterWuerfel(0.64, 0.12);
    }
    function zellMaterial() {
      const M = SK ? SK.zelle.material : { roughness: 0.28, metalness: 0.15, emissive: 0.1, opacity: 0.92 };
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: M.roughness, metalness: M.metalness, transparent: M.opacity < 1, opacity: M.opacity, flatShading: SK && SK.zelle.form === 'kristall' });
      mat.onBeforeCompile = sh => {
        sh.uniforms.uGlow = { value: M.emissive };
        sh.fragmentShader = 'uniform float uGlow;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance += vColor.rgb * uGlow;\n#endif');
      };
      mat.customProgramCacheKey = () => 'qd-glow-' + M.emissive;
      if (zellen) { zellen.material.dispose(); zellen.material = mat; const alt = zellen.geometry; zellen.geometry = zellGeometrie(); alt.dispose(); }
      return mat;
    }

    // ---------------------------------------------------------------- Aufbau ---
    let normale = [], blockTon = [], wuerfelVon = [], wuerfelVersatz = [];
    function laden(topologie, o) {
      o = o || {};
      if (zellen) { welt.remove(zellen, pick, glyphen, auswahlBox, rahmen, linien); zellen.geometry.dispose(); glyphen.geometry.dispose(); }
      T = topologie; N = T.n; satz = SAETZE[o.symbole] ? o.symbole : 'zahlen';
      zustand = null; wellen.length = 0; modus.roentgen = false;
      if (exSchilder) { welt.remove(exSchilder); exSchilder = null; }
      const zahl = T.zahl;
      normale = []; blockTon = []; wuerfelVon = []; wuerfelVersatz = [];
      if (T.spec.form === 'oberflaeche') oberflaechenLage();
      else gitterLage();
      schichtenBauen();
      ist.pos = basisPos.map(p => p.clone()); ziel.pos = basisPos.map(p => p.clone());
      ist.scale = new Array(zahl).fill(0.001); ziel.scale = new Array(zahl).fill(1);
      farbeIst = Array.from({ length: zahl }, () => new THREE.Color(0x223355)); farbeZiel = farbeIst.map(c => c.clone());
      glanz = new Array(zahl).fill(0);

      zellen = new THREE.InstancedMesh(zellGeometrie(), zellMaterial(), zahl);
      zellen.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      zellen.setColorAt(0, farbeIst[0]); zellen.instanceColor.setUsage(THREE.DynamicDrawUsage);
      welt.add(zellen);
      pick = new THREE.InstancedMesh(new THREE.BoxGeometry(0.92, 0.92, 0.92), new THREE.MeshBasicMaterial({ visible: false }), zahl);
      welt.add(pick);

      const proZelle = 1 + N, gesamt = zahl * proZelle;
      const ig = new THREE.InstancedBufferGeometry();
      const pl = new THREE.PlaneGeometry(1, 1);
      ig.index = pl.index; ig.setAttribute('position', pl.attributes.position); ig.setAttribute('uv', pl.attributes.uv);
      ig.instanceCount = gesamt;
      const attr = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(gesamt * n), n); a.setUsage(THREE.DynamicDrawUsage); ig.setAttribute(name, a); return a; };
      const A = { pos: attr('aPos', 3), glyph: attr('aGlyph', 1), scale: attr('aScale', 1), color: attr('aColor', 3), off: attr('aOff', 2), lift: attr('aLift', 1) };
      const sp = Math.ceil(Math.sqrt(N)), ze = Math.ceil(N / sp);
      for (let c = 0; c < zahl; c++) for (let j = 1; j < proZelle; j++) { const d = j - 1; A.off.setXY(c * proZelle + j, ((d % sp) - (sp - 1) / 2), (((ze - 1) / 2) - Math.floor(d / sp))); }
      const sm = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
        uniforms: { uMap: { value: tex }, uAtlas: { value: new THREE.Vector2(ATLAS_SP, ATLAS_ZE) } } });
      glyphen = new THREE.Mesh(ig, sm); glyphen.frustumCulled = false; glyphen.renderOrder = 2; glyphen.userData.A = A;
      welt.add(glyphen);

      auswahlBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.86, 0.86, 0.86)), new THREE.LineBasicMaterial({ color: 0xffd34d, transparent: true, depthTest: false }));
      auswahlBox.renderOrder = 3; auswahlBox.visible = false; welt.add(auswahlBox);

      // Rahmen: je Würfel einer (Hyperwürfel: N), Oberfläche/Würfel: einer
      rahmen = new THREE.Group();
      const rahmenFarbe = SK ? SK.rahmen : '#7aa2ff';
      const boxen = T.spec.form === 'hyper' ? wuerfelVersatz : T.spec.form === 'quadrat' ? [] : [new THREE.Vector3()];
      const ext = (N - 1) / 2 + 0.55 + (T.spec.form === 'oberflaeche' && T.spec.kanten !== 'geteilt' ? 0.75 : 0) + (T.spec.block && T.spec.block !== 'aus' ? 0.2 : 0);
      boxen.forEach(v => {
        const r = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(ext * 2, ext * 2, ext * 2)), new THREE.LineBasicMaterial({ color: rahmenFarbe, transparent: true, opacity: 0.35 }));
        r.position.copy(v); rahmen.add(r);
      });
      welt.add(rahmen);
      // Verbindungslinien (Hyperwürfel: Reihe durch die Würfel hindurch)
      linien = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.85, depthTest: false }));
      linien.renderOrder = 3; linien.frustumCulled = false; welt.add(linien);

      modus.ansicht = o.ansicht || 'ganz';
      if (T.spec.form === 'oberflaeche') { modus.achse = 0; modus.ebene = 5; }
      else if (T.spec.form === 'hyper') { modus.achse = 3; modus.ebene = 0; }
      else { modus.achse = 1; modus.ebene = N - 1; }
      modus.explosion = modus.ansicht === 'explosion' ? 1 : 0;
      const start = T.spec.form === 'hyper' ? { yaw: 0.35, pitch: 0.32 } : T.spec.form === 'quadrat' ? { yaw: 0.0001, pitch: 0.0001 } : { yaw: 0.72, pitch: 0.5 };
      cam.yaw = camZiel.yaw = start.yaw; cam.pitch = camZiel.pitch = start.pitch; cam.ziel.set(0, 0, 0); camZiel.ziel.set(0, 0, 0);
      lobby(null);
      zieleBerechnen();
      camZiel.dist = cam.dist = passendeDistanz();
      if (modus.ansicht !== 'ganz') ansicht(modus.ansicht);
      wecken();
    }

    // Würfel / Hyperwürfel: Abstand 1, an Blockgrenzen ein Spalt. Hyperwürfel: Würfel im Raster
    // (4 → 2×2, 3 → 3×1) in der x-y-Ebene, damit man von vorn alle sieht.
    let blockAchsen = [0, 0, 0];
    function lage(v, a) { const b = blockAchsen[a]; return v + (b ? Math.floor(v / b) * 0.28 - ((N / b) - 1) * 0.14 : 0) - (N - 1) / 2; }
    const hyperRaster = () => N === 4 ? { sp: 2, ze: 2 } : { sp: N, ze: 1 };
    const LUECKE = 1.9;
    function gitterLage() {
      const bl = g.QuadrumKern.BLOCK[N] || [N, N];
      blockAchsen = T.spec.form === 'quadrat' ? [bl[0], bl[1], 0] : T.spec.block === 'alle' ? [bl[0], N === 6 ? 3 : bl[1], bl[1]] : T.spec.block === 'horizontal' ? [bl[0], 0, bl[1]] : [0, 0, 0];
      if (T.spec.form === 'hyper') {
        const { sp, ze } = hyperRaster(), schritt = N + LUECKE;
        for (let w = 0; w < N; w++) wuerfelVersatz.push(new THREE.Vector3(((w % sp) - (sp - 1) / 2) * schritt, -((Math.floor(w / sp)) - (ze - 1) / 2) * schritt, 0));
      }
      basisPos = T.coords.map(k => {
        const p = T.spec.form === 'quadrat' ? new THREE.Vector3(lage(k[1], 1), -lage(k[0], 0), 0) : new THREE.Vector3(lage(k[0], 0), lage(k[1], 1), lage(k[2], 2));
        if (T.spec.form === 'hyper') { wuerfelVon.push(k[3]); p.add(wuerfelVersatz[k[3]]); }
        return p;
      });
    }

    // Oberfläche. Geteilte Kanten: Gitterpunkte der Würfelhülle (hohler Würfel). Unabhängig: sechs
    // getrennte N×N-Flächen wie bei einem Zauberwürfel. Blöcke als Schachbrett-Tönung (blockTon).
    function oberflaechenLage() {
      const h = (N - 1) / 2, geteilt = T.spec.kanten === 'geteilt';
      const [br, bc] = g.QuadrumKern.BLOCK[N];
      basisPos = T.zellenInfo.map(z => {
        const nrm = new THREE.Vector3();
        z.seiten.forEach(({ s }) => { const v = new THREE.Vector3(); v.setComponent(s >> 1, s % 2 ? 1 : -1); nrm.add(v); });
        normale.push(nrm.normalize());
        const { s, r, c } = z.seiten[0];
        blockTon.push((Math.floor(r / br) + Math.floor(c / bc)) % 2);
        if (geteilt) return new THREE.Vector3(z.k[0] - h, z.k[1] - h, z.k[2] - h);
        const a = s >> 1, frei = [0, 1, 2].filter(x => x !== a), p = new THREE.Vector3();
        p.setComponent(a, (s % 2 ? 1 : -1) * (h + 0.72));
        p.setComponent(frei[0], r - h + (Math.floor(r / br) - (N / br - 1) / 2) * 0.22);
        p.setComponent(frei[1], c - h + (Math.floor(c / bc) - (N / bc - 1) / 2) * 0.22);
        return p;
      });
    }

    // Schichten: Würfel 3 Achsen × N (Blick von +Achse); Oberfläche 1 × 6 Seiten (Blick von außen);
    // Hyperwürfel X/Y/Z (die Ebene in allen Würfeln nebeneinander) + W (ein ganzer Würfel).
    let schichten = [];
    const BLICK = { x: [Math.PI / 2, 0.0001], '-x': [-Math.PI / 2, 0.0001], y: [0.0001, 1.45], '-y': [0.0001, -1.45], z: [0.0001, 0.0001], '-z': [Math.PI, 0.0001], w: [0.62, 0.42] };
    const blick = k => ({ yaw: BLICK[k][0], pitch: BLICK[k][1] });
    function schichtenBauen() {
      if (T.spec.form === 'oberflaeche') {
        schichten = [T.ebenen.map(e => ({ zellen: new Set(e.zellen), blick: blick((e.wert ? '' : '-') + 'xyz'[e.achse]) }))];
        return;
      }
      if (T.spec.form === 'quadrat') { schichten = []; return; }
      const achsen = T.spec.form === 'hyper' ? 4 : 3;
      schichten = Array.from({ length: achsen }, (_, a) => Array.from({ length: N }, (_, v) => ({
        zellen: new Set(T.coords.map((k, i) => k[a] === v ? i : -1).filter(i => i >= 0)), blick: blick('xyzw'[a]) })));
    }
    const schicht = () => schichten[modus.achse] && schichten[modus.achse][modus.ebene];

    function abgerundeterWuerfel(s, r) {
      const geo = new THREE.BoxGeometry(s, s, s, 2, 2, 2);
      const p = geo.attributes.position, v = new THREE.Vector3(), h = s / 2 - r;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const inner = new THREE.Vector3(Math.max(-h, Math.min(h, v.x)), Math.max(-h, Math.min(h, v.y)), Math.max(-h, Math.min(h, v.z)));
        const d = v.clone().sub(inner);
        if (d.length() > 0) { d.setLength(r); v.copy(inner).add(d); }
        p.setXYZ(i, v.x, v.y, v.z);
      }
      geo.computeVertexNormals();
      return geo;
    }

    // ------------------------------------------------------- Zustand → Ziel ---
    // zustand = { werte[], start[], notizen[], auswahl, markiert:Set, hinweis, besitzer[] (Farbe|null),
    //             gesperrt:Set, fremd:Set (nicht im eigenen Bereich) }
    function aktualisiere(z) { zustand = z; zieleBerechnen(); wecken(); }

    function sichtbarkeit(c) {
      if (lobbyAn) return 0;
      const s = schicht();
      if (modus.ansicht === 'ebene' && s && !s.zellen.has(c)) return 0;
      if (modus.ansicht === 'schnitt' && s && T.coords[c].length > modus.achse && T.coords[c][modus.achse] > modus.ebene) return 0;
      if (modus.roentgen && zustand && zustand.auswahl >= 0 && T.hausVon[zustand.auswahl]) {
        const a = zustand.auswahl;
        if (c !== a && !T.hausVon[c].some(h => T.hausVon[a].includes(h))) return 0.16;
      }
      return 1;
    }

    // Lage einer Zelle in der aktuellen Ansicht
    const V_RECHTS = [new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)];
    const V_OBEN = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)];
    // Explosion (Würfel/Hyperwürfel): alle Schichten der gewählten Achse flach nebeneinander.
    // Würfel: Felder im Raster (4 → 2×2, 9 → 3×3); Hyperwürfel: Zeile = Würfel, Spalte = Ebene.
    // Jede Zelle behält ihre Lage innerhalb der Ebene (wie in der Ebenen-Ansicht von +Achse gesehen).
    const flachExplosion = () => modus.ansicht === 'explosion' && T && (T.spec.form === 'wuerfel' || T.spec.form === 'hyper');
    function exRaster() {
      const a = modus.achse < 3 ? modus.achse : 1, hyper = T.spec.form === 'hyper';
      const sp = hyper ? N : Math.ceil(Math.sqrt(N)), ze = hyper ? N : Math.ceil(N / sp);
      return { a, sp, ze, schritt: N + (T.spec.block && T.spec.block !== 'aus' ? 0.6 : 0) + 1.3 };
    }
    // Feld (Spalte, Zeile) einer Zelle in der Explosion
    function exFeld(c, R) {
      const k = T.coords[c], v = k[R.a], ord = R.a === 1 ? N - 1 - v : v;   // waagrecht: oberste Ebene zuerst
      if (T.spec.form === 'hyper') return { sp: ord, ze: k[3] };
      return { sp: ord % R.sp, ze: Math.floor(ord / R.sp) };
    }
    function exLage(c, p) {
      const R = exRaster(), f = exFeld(c, R);
      const lokal = tmpL.copy(basisPos[c]); if (T.spec.form === 'hyper') lokal.sub(wuerfelVersatz[wuerfelVon[c]]);
      const x = lokal.dot(V_RECHTS[R.a]), y = lokal.dot(V_OBEN[R.a]);
      return p.set(x + (f.sp - (R.sp - 1) / 2) * R.schritt, y - (f.ze - (R.ze - 1) / 2) * R.schritt, 0);
    }
    const tmpL = new THREE.Vector3();
    function zielLage(c, p) {
      p.copy(basisPos[c]);
      if (flachExplosion()) return exLage(c, p);
      const ex = modus.explosion, hyper = T.spec.form === 'hyper';
      if (hyper && modus.ansicht === 'ebene') {
        const k = T.coords[c], w = k[3];
        if (modus.achse === 3) { p.sub(wuerfelVersatz[w]); return p; }       // ein Würfel, in die Mitte geblättert
        // Ebene a aller Würfel nebeneinander: Würfel-Raster in die Bildebene drehen
        const a = modus.achse, { sp, ze } = hyperRaster(), schritt = N + LUECKE * 0.6;
        p.sub(wuerfelVersatz[w]); p.setComponent(a, 0);
        p.addScaledVector(V_RECHTS[a], ((w % sp) - (sp - 1) / 2) * schritt);
        p.addScaledVector(V_OBEN[a], -((Math.floor(w / sp)) - (ze - 1) / 2) * schritt);
        return p;
      }
      if (ex && T.spec.form === 'oberflaeche') p.addScaledVector(normale[c], N * 0.32 * ex);
      else if (ex) {
        if (hyper) p.addScaledVector(wuerfelVersatz[wuerfelVon[c]], 0.45 * ex);
        const a = Math.min(modus.achse, 2), k = T.coords[c][a];
        if (!(hyper && modus.achse === 3)) p.setComponent(a, p.getComponent(a) + (k - (N - 1) / 2) * 0.95 * ex);
      }
      return p;
    }

    const TMP = new THREE.Color();
    function zieleBerechnen() {
      if (!T || !FARBEN.leer) return;
      const z = zustand || { werte: [], start: [], notizen: [], auswahl: -1, markiert: new Set() };
      const a = z.auswahl, aw = a >= 0 ? z.werte[a] : -1;
      const peers = a >= 0 ? new Set(T.nachbarn[a]) : new Set();
      const farbig = SAETZE[satz].farbig;
      for (let c = 0; c < T.zahl; c++) {
        const vis = sichtbarkeit(c);
        const v = z.werte[c] != null ? z.werte[c] : -1;
        const leer = v < 0;
        const flach = modus.ansicht === 'ebene' || flachExplosion();
        ziel.scale[c] = vis === 0 ? 0 : vis < 1 ? vis : (leer ? (c === a ? 0.85 : flach ? 0.68 : 0.5) : 1);
        if (z.fremd && z.fremd.has(c) && vis === 1) ziel.scale[c] *= 0.8;
        zielLage(c, ziel.pos[c]);
        const f = TMP.copy(leer ? FARBEN.leer : (z.start[c] >= 0 ? FARBEN.start : FARBEN.eigen));
        if (blockTon[c]) f.lerp(FARBEN.block, leer ? 0.35 : 0.3);
        if (farbig && !leer) f.set(SAETZE[satz].farben[v]).multiplyScalar(z.start[c] >= 0 ? 0.4 : 0.6);
        if (z.besitzer && z.besitzer[c]) f.lerp(farbe(z.besitzer[c]), 0.7);
        if (z.fremd && z.fremd.has(c)) f.multiplyScalar(0.55);
        if (peers.has(c)) f.lerp(FARBEN.nachbar, 0.55);
        if (aw >= 0 && v === aw && c !== a) f.lerp(FARBEN.gleich, 0.6);
        if (z.gesperrt && z.gesperrt.has(c)) f.lerp(farbe('#555'), 0.7);
        if (z.markiert && z.markiert.has(c)) f.copy(FARBEN.falsch);
        if (c === a) f.lerp(FARBEN.auswahl, 0.55);
        if (z.hinweis === c) f.copy(FARBEN.hinweis);
        farbeZiel[c].copy(f);
      }
    }

    let exSchilder = null;
    function textSprite(text, farbeT) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 96;
      const x = c.getContext('2d'); x.font = '700 60px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.lineWidth = 10; x.strokeStyle = 'rgba(0,0,0,.75)'; x.strokeText(text, 128, 50); x.fillStyle = farbeT || '#fff'; x.fillText(text, 128, 50);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false }));
      sp.scale.set(2.4, 0.9, 1); sp.renderOrder = 4; return sp;
    }
    function exSchilderBauen() {
      if (exSchilder) { welt.remove(exSchilder); exSchilder.traverse(o => { if (o.material && o.material.map) o.material.map.dispose(); }); exSchilder = null; }
      if (!flachExplosion()) return;
      exSchilder = new THREE.Group();
      const R = exRaster(), achsName = 'XYZ'[R.a], hyper = T.spec.form === 'hyper', f = SK ? SK.akzent : '#9fd8ff';
      const halb = (N - 1) / 2 + 0.9, gross = Math.max(1, N / 5);
      const kante = R.schritt - 1.3 + 0.9;
      const platteGeo = new THREE.PlaneGeometry(kante, kante), randGeo = new THREE.EdgesGeometry(platteGeo);
      const platteMat = new THREE.MeshBasicMaterial({ color: f, transparent: true, opacity: 0.07, depthWrite: false });
      const randMat = new THREE.LineBasicMaterial({ color: f, transparent: true, opacity: 0.35 });
      for (let ze = 0; ze < R.ze; ze++) for (let sp = 0; sp < R.sp; sp++) {
        if (!hyper && ze * R.sp + sp >= N) continue;
        const x = (sp - (R.sp - 1) / 2) * R.schritt, y = -(ze - (R.ze - 1) / 2) * R.schritt;
        const pl = new THREE.Mesh(platteGeo, platteMat); pl.position.set(x, y, -0.6); exSchilder.add(pl);
        const rd = new THREE.LineSegments(randGeo, randMat); rd.position.set(x, y, -0.6); exSchilder.add(rd);
      }
      for (let ord = 0; ord < N; ord++) {
        const v = R.a === 1 ? N - 1 - ord : ord;
        const sp = hyper ? ord : ord % R.sp, ze = hyper ? 0 : Math.floor(ord / R.sp);
        const s = textSprite(achsName + ' ' + (v + 1), f); s.scale.multiplyScalar(gross);
        s.position.set((sp - (R.sp - 1) / 2) * R.schritt, -(ze - (R.ze - 1) / 2) * R.schritt + halb + 0.35 * gross, 0);
        exSchilder.add(s);
      }
      if (hyper) for (let w = 0; w < N; w++) {
        const s = textSprite('W ' + (w + 1), '#ffd34d'); s.scale.multiplyScalar(gross);
        s.position.set(-(R.sp - 1) / 2 * R.schritt - halb - 1.4, -(w - (R.ze - 1) / 2) * R.schritt, 0);
        exSchilder.add(s);
      }
      welt.add(exSchilder);
    }

    // ---------------------------------------------------------------- Effekte ---
    const wellen = [];
    function welle(zellenListe, o) {
      o = o || {};
      if (!animStaerke()) return;
      const t0 = performance.now();
      zellenListe.forEach((c, i) => wellen.push({ c, t0: t0 + i * (o.schritt == null ? 70 : o.schritt) / animStaerke(), dauer: o.dauer || 650, farbe: o.farbe, kraft: o.kraft || 1 }));
      wecken();
    }
    function effektReihe(zl) { welle(zl, { schritt: 80, farbe: effektFarben.reihe }); }
    function effektEbene(zl) { welle(zl, { schritt: 0, dauer: 900, farbe: effektFarben.ebene, kraft: 0.8 }); }
    function effektSieg() {
      if (!T) return;
      const ordnung = [...Array(T.zahl).keys()].sort((p, q) => basisPos[p].length() - basisPos[q].length());
      welle(ordnung, { schritt: 1400 / T.zahl, dauer: 1200, farbe: effektFarben.sieg, kraft: 1.4 });
      dreh = 1.6;
    }
    let dreh = 0;
    // Ping: wachsender Ring an einer Zelle (Koop: „Schau hier!“)
    const pings = [];
    function ping(c, f) {
      if (!T || c < 0 || c >= T.zahl) return;
      const ringM = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 40), new THREE.MeshBasicMaterial({ color: f || effektFarben.ping, transparent: true, depthTest: false, side: THREE.DoubleSide }));
      ringM.renderOrder = 4; welt.add(ringM);
      pings.push({ m: ringM, c, t0: performance.now() });
      welle([c], { schritt: 0, dauer: 1200, farbe: farbe(f || effektFarben.ping), kraft: 1.2 });
      wecken();
    }

    // --------------------------------------------------------------- Schleife ---
    let wach = false, letzte = 0;
    function wecken() { if (!wach) { wach = true; letzte = performance.now(); requestAnimationFrame(bild); } }
    const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), sv = new THREE.Vector3(), tmpC = new THREE.Color(), tmpV = new THREE.Vector3();
    const WEISS = new THREE.Color(0xffffff), EIGEN = new THREE.Color(0xbff6ff), NOTIZ = new THREE.Color(0xd8e4ff);
    let symFarben = [];
    function bild(t) {
      const dt = Math.min(0.05, (t - letzte) / 1000); letzte = t;
      let bewegt = false;
      const k = 1 - Math.pow(0.0008, dt);
      ['yaw', 'pitch', 'dist'].forEach(n => { const d = camZiel[n] - cam[n]; if (Math.abs(d) > 1e-4) { cam[n] += d * k; bewegt = true; } else cam[n] = camZiel[n]; });
      if (cam.ziel.distanceToSquared(camZiel.ziel) > 1e-6) { cam.ziel.lerp(camZiel.ziel, k); bewegt = true; }
      if (traegheit.aktiv && !zieh.aktiv) {
        camZiel.yaw += traegheit.vx * dt; camZiel.pitch = klemmePitch(camZiel.pitch + traegheit.vy * dt);
        traegheit.vx *= Math.pow(0.02, dt); traegheit.vy *= Math.pow(0.02, dt);
        if (Math.abs(traegheit.vx) + Math.abs(traegheit.vy) < 0.02) traegheit.aktiv = false;
        bewegt = true;
      }
      if (dreh > 0) { camZiel.yaw += dt * 2.2 * Math.min(1, dreh); dreh -= dt; bewegt = true; }
      kameraSetzen();
      if (T && zellen) bewegt = zellenZeichnen(t, dt) || bewegt;
      for (let i = pings.length - 1; i >= 0; i--) {
        const p = pings[i], f = (t - p.t0) / 1100;
        if (f >= 1) { welt.remove(p.m); p.m.geometry.dispose(); pings.splice(i, 1); continue; }
        p.m.position.copy(ist.pos[p.c] || p.m.position); p.m.quaternion.copy(kamera.quaternion);
        p.m.scale.setScalar(0.6 + f * 2.4); p.m.material.opacity = 1 - f; bewegt = true;
      }
      bewegt = figurenBewegen(t, dt) || bewegt;
      renderer.render(scene, kamera);
      if (bewegt || zieh.aktiv) requestAnimationFrame(bild); else wach = false;
    }

    function zellenZeichnen(t, dt) {
      let bewegt = false;
      const ka = 1 - Math.pow(0.0005, dt * (0.6 + animStaerke()));
      const A = glyphen.userData.A, proZelle = 1 + N;
      const z = zustand || { werte: [], notizen: [] };
      for (let i = 0; i < glanz.length; i++) glanz[i] = 0;
      const glanzFarbe = {};
      for (let i = wellen.length - 1; i >= 0; i--) {
        const w = wellen[i], p = (t - w.t0) / w.dauer;
        if (p >= 1) { wellen.splice(i, 1); continue; }
        if (p < 0) continue;
        const s = Math.sin(p * Math.PI) * w.kraft;
        if (s > glanz[w.c]) { glanz[w.c] = s; glanzFarbe[w.c] = w.farbe; }
      }
      if (wellen.length) bewegt = true;
      const S = SAETZE[satz], zeile = S.zeile;
      if (!symFarben.length || symFarben.satz !== satz) { symFarben = (S.farben || FORM_FARBEN).map(f => new THREE.Color(f)); symFarben.satz = satz; }
      const rueck = normale.length && modus.ansicht !== 'ebene';
      for (let c = 0; c < T.zahl; c++) {
        if (ziel.pos[c].distanceToSquared(ist.pos[c]) > 1e-6) { ist.pos[c].lerp(ziel.pos[c], ka); bewegt = true; } else ist.pos[c].copy(ziel.pos[c]);
        const ds = ziel.scale[c] - ist.scale[c];
        if (Math.abs(ds) > 1e-3) { ist.scale[c] += ds * ka; bewegt = true; } else ist.scale[c] = ziel.scale[c];
        if (!farbeIst[c].equals(farbeZiel[c])) {
          farbeIst[c].lerp(farbeZiel[c], Math.min(1, ka * 1.5)); bewegt = true;
          if (Math.abs(farbeIst[c].r - farbeZiel[c].r) + Math.abs(farbeIst[c].g - farbeZiel[c].g) + Math.abs(farbeIst[c].b - farbeZiel[c].b) < 0.004) farbeIst[c].copy(farbeZiel[c]);
        }
        let sc = ist.scale[c] * (1 + glanz[c] * 0.18);
        // Oberfläche: Zellen auf abgewandten Seiten nur als Punkt (nichts schimmert durch)
        if (rueck && c !== z.auswahl && tmpV.subVectors(kamera.position, ist.pos[c]).normalize().dot(normale[c]) < -0.05) sc *= 0.3;
        m4.compose(ist.pos[c], q0, sv.set(sc, sc, sc)); zellen.setMatrixAt(c, m4);
        const ps = sc > 0.28 ? Math.max(0.62, Math.min(1, sc)) * 0.82 : 0;
        m4.compose(ist.pos[c], q0, sv.set(ps, ps, ps)); pick.setMatrixAt(c, m4);
        tmpC.copy(farbeIst[c]); if (glanz[c]) tmpC.lerp(glanzFarbe[c], Math.min(1, glanz[c]));
        zellen.setColorAt(c, tmpC);
        const v = z.werte[c] != null ? z.werte[c] : -1, nm = z.notizen[c] || 0;
        const zeig = sc > 0.28 ? 1 : 0, basis = c * proZelle;
        A.pos.setXYZ(basis, ist.pos[c].x, ist.pos[c].y, ist.pos[c].z);
        A.glyph.setX(basis, v >= 0 && zeig ? zeile * ATLAS_SP + v : -1);
        A.scale.setX(basis, 0.48 * sc); A.lift.setX(basis, 0.6 * sc);
        const gf = v < 0 ? WEISS : S.farbig ? symFarben[v] : (z.start && z.start[c] < 0 ? EIGEN : WEISS);
        A.color.setXYZ(basis, gf.r, gf.g, gf.b);
        for (let d = 0; d < N; d++) {
          const i = basis + 1 + d, an = v < 0 && zeig && (nm & (1 << d));
          A.pos.setXYZ(i, ist.pos[c].x, ist.pos[c].y, ist.pos[c].z);
          A.glyph.setX(i, an ? zeile * ATLAS_SP + d : -1);
          A.scale.setX(i, an ? 0.17 * Math.max(0.6, sc / 0.5) * (N > 4 ? 0.85 : 1) : 0);
          A.lift.setX(i, 0.45);
          const nf = S.farbig ? symFarben[d] : NOTIZ;
          A.color.setXYZ(i, nf.r, nf.g, nf.b);
        }
      }
      zellen.instanceMatrix.needsUpdate = true; zellen.instanceColor.needsUpdate = true; pick.instanceMatrix.needsUpdate = true;
      zellen.computeBoundingSphere(); pick.computeBoundingSphere();
      Object.values(A).forEach(a => { a.needsUpdate = true; });
      const a = z.auswahl;
      auswahlBox.visible = a >= 0 && ist.scale[a] > 0.05;
      if (auswahlBox.visible) { auswahlBox.position.copy(ist.pos[a]); auswahlBox.material.opacity = 0.75 + 0.25 * Math.sin(t / 220); bewegt = true; }
      rahmen.visible = !lobbyAn && modus.ansicht !== 'ebene' && !modus.explosion;
      if (deko) deko.visible = modus.ansicht !== 'ebene' && !flachExplosion();   // flache Ansicht: nichts hinter den Zellen
      // Hyperwürfel: Linien durch die Würfel zu allen Zellen der W-Reihe der Auswahl
      const pts = [];
      const exA = flachExplosion() && T.spec.form === 'hyper' ? exRaster().a : -1;   // Würfel-Explosion: keine Zickzack-Linien
      if ((T.spec.form === 'hyper' || exA >= 0) && a >= 0 && !lobbyAn) {
        T.hausVon[a].forEach(hi => {
          const h = T.haeuser[hi];
          if (h.art !== 'reihe' || (h.achse !== 3 && h.achse !== exA)) return;
          for (let i = 0; i + 1 < h.zellen.length; i++) { const p1 = h.zellen[i], p2 = h.zellen[i + 1]; if (ist.scale[p1] > 0.05 && ist.scale[p2] > 0.05) pts.push(ist.pos[p1], ist.pos[p2]); }
        });
      }
      linien.geometry.setFromPoints(pts); linien.visible = pts.length > 0;
      return bewegt;
    }

    // --------------------------------------------------------------- Ansicht ---
    const klemmePitch = p => p;   // keine Grenze mehr (freie Drehung, siehe kameraSetzen)
    const ZWEIPI = Math.PI * 2;
    const winkelNorm = w => w - ZWEIPI * Math.round(w / ZWEIPI);
    // Ziel-Blickrichtung setzen, ohne mehrere Umdrehungen zurückzuspulen (nächster gleichwertiger Winkel)
    function blickSetzen(yaw, pitch) {
      cam.yaw = winkelNorm(cam.yaw); cam.pitch = winkelNorm(cam.pitch);
      camZiel.yaw = yaw + ZWEIPI * Math.round((cam.yaw - yaw) / ZWEIPI);
      camZiel.pitch = pitch + ZWEIPI * Math.round((cam.pitch - pitch) / ZWEIPI);
    }
    function ansicht(m) {
      if ((m === 'ebene' || m === 'schnitt') && !schicht()) m = 'ganz';
      modus.ansicht = m;
      modus.explosion = m === 'explosion' ? 1 : 0;
      if (m === 'schnitt' && modus.achse > 2 && T.spec.form !== 'hyper') modus.achse = 1;
      zieleBerechnen();
      if (m === 'ebene') {
        const b = schicht().blick;
        blickSetzen(b.yaw, b.pitch);
        ebeneZentrieren();
      } else if (flachExplosion()) {
        blickSetzen(0.0001, 0.0001); camZiel.ziel.set(0, 0, 0);
      } else {
        camZiel.ziel.set(0, 0, 0);
        const pn = Math.abs(winkelNorm(camZiel.pitch));
        if (pn > 1.3 || pn < 0.05) blickSetzen(T.spec.form === 'hyper' ? 0.35 : 0.72, T.spec.form === 'hyper' ? 0.32 : 0.5);
      }
      camZiel.dist = passendeDistanz();
      exSchilderBauen();
      wecken();
    }
    function ebeneZentrieren() {
      const v = new THREE.Vector3(), zs = [...schicht().zellen];
      zs.forEach(c => v.add(ziel.pos[c])); v.divideScalar(Math.max(1, zs.length));
      camZiel.ziel.copy(v);
    }
    function ebene(achse, wert) {
      if (achse != null && schichten[achse]) modus.achse = achse;
      if (wert != null) modus.ebene = Math.max(0, Math.min(schichten[modus.achse].length - 1, wert));
      zieleBerechnen();
      if (modus.ansicht === 'ebene') { const b = schicht().blick; blickSetzen(b.yaw, b.pitch); ebeneZentrieren(); camZiel.dist = passendeDistanz(); }
      if (flachExplosion()) { camZiel.ziel.set(0, 0, 0); camZiel.dist = passendeDistanz(); exSchilderBauen(); }
      wecken();
    }
    function roentgen(an) { modus.roentgen = !!an; zieleBerechnen(); wecken(); }
    function zentrieren() {
      if (modus.ansicht === 'ebene' || flachExplosion()) { ansicht(modus.ansicht); return; }
      camZiel.ziel.set(0, 0, 0); camZiel.dist = passendeDistanz(); wecken();
    }

    // Pfeiltasten: nächste sichtbare Zelle in Bildschirmrichtung (was = rechts|oben|hinten, vz = ±1)
    function naechste(c, was, vz) {
      kamera.updateMatrixWorld();
      const d = new THREE.Vector3().setFromMatrixColumn(kamera.matrixWorld, { rechts: 0, oben: 1, hinten: 2 }[was]);
      if (was === 'hinten') d.negate();
      d.multiplyScalar(vz);
      let best = -1, bestWert = Infinity;
      const p0 = ziel.pos[c], v = new THREE.Vector3();
      for (let i = 0; i < T.zahl; i++) {
        if (i === c || sichtbarkeit(i) === 0) continue;
        v.subVectors(ziel.pos[i], p0);
        const laengs = v.dot(d);
        if (laengs < 0.35) continue;
        const quer = Math.sqrt(Math.max(0, v.lengthSq() - laengs * laengs));
        if (quer > laengs * 1.2 + 0.3) continue;
        const wert = laengs + quer * 3;
        if (wert < bestWert) { bestWert = wert; best = i; }
      }
      return best;
    }
    // Beim Blättern: gleiche Lage in der neuen Schicht (Würfel/4D über Koordinaten, Oberfläche: nächste Zelle)
    function naechsteInSchicht(c) {
      const s = schicht(); if (!s) return c;
      if (T.spec.form !== 'oberflaeche' && c >= 0) {
        const k = T.coords[c].slice(); k[modus.achse] = modus.ebene;
        let i = 0, f = 1; for (let a = 0; a < k.length; a++) { i += k[a] * f; f *= N; }
        return i;
      }
      let best = -1, bd = Infinity;
      s.zellen.forEach(i => { const d = basisPos[i].distanceToSquared(c >= 0 ? basisPos[c] : camZiel.ziel); if (d < bd) { bd = d; best = i; } });
      return best;
    }
    function ersteZelle() {
      let best = 0, bd = Infinity;
      for (let i = 0; i < T.zahl; i++) { if (sichtbarkeit(i) === 0) continue; const d = ziel.pos[i].distanceToSquared(kamera.position); if (d < bd) { bd = d; best = i; } }
      return best;
    }

    // ---------------------------------------------------------------- Zeiger ---
    const zieh = { aktiv: false, id: null, x: 0, y: 0, sx: 0, sy: 0, bewegt: false, punkte: new Map(), pinch: 0 };
    const traegheit = { vx: 0, vy: 0, aktiv: false };
    const handler = { tippen: null, wischen: null };
    const zoomGrenzen = d => Math.max(Math.max(3, N * 0.8), Math.min(Math.max(30, N * 8), d));
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      zieh.punkte.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (zieh.punkte.size === 1) { Object.assign(zieh, { aktiv: true, id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, bewegt: false }); traegheit.aktiv = false; }
      else if (zieh.punkte.size === 2) { const [p1, p2] = [...zieh.punkte.values()]; zieh.pinch = Math.hypot(p1.x - p2.x, p1.y - p2.y); zieh.bewegt = true; }
      wecken();
    });
    canvas.addEventListener('pointermove', e => {
      if (!zieh.punkte.has(e.pointerId)) return;
      zieh.punkte.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (zieh.punkte.size >= 2) {
        const [p1, p2] = [...zieh.punkte.values()], d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (zieh.pinch > 0) camZiel.dist = zoomGrenzen(camZiel.dist * zieh.pinch / d);
        zieh.pinch = d; wecken(); return;
      }
      if (e.pointerId !== zieh.id) return;
      const dx = e.clientX - zieh.x, dy = e.clientY - zieh.y;
      if (!zieh.bewegt && Math.hypot(e.clientX - zieh.sx, e.clientY - zieh.sy) > 8) zieh.bewegt = true;
      zieh.x = e.clientX; zieh.y = e.clientY;
      if (!zieh.bewegt || modus.ansicht === 'ebene' && !lobbyAn) return;   // Ebene: Wischen blättert (beim Loslassen)
      if (flachExplosion() && !lobbyAn) {   // flache Explosion: Ziehen verschiebt die Ansicht
        const s = cam.dist * Math.tan(kamera.fov * Math.PI / 360) * 2 / Math.max(1, kamera.userData.h || 1);
        camZiel.ziel.x -= dx * s; camZiel.ziel.y += dy * s; cam.ziel.copy(camZiel.ziel); wecken(); return;
      }
      const f = 0.0065 * empfindlich;
      const kopf = Math.cos(cam.pitch) < 0 ? -1 : 1;   // kopfüber: seitliches Ziehen bleibt richtig herum
      camZiel.yaw -= dx * f * kopf; camZiel.pitch = klemmePitch(camZiel.pitch + dy * f);
      cam.yaw = camZiel.yaw; cam.pitch = camZiel.pitch;
      const dtm = Math.max(8, performance.now() - (zieh.tm || 0)); zieh.tm = performance.now();
      traegheit.vx = -dx * f * kopf / dtm * 500; traegheit.vy = dy * f / dtm * 500;
      wecken();
    });
    const loslassen = e => {
      if (!zieh.punkte.has(e.pointerId)) return;
      zieh.punkte.delete(e.pointerId);
      if (zieh.punkte.size) { zieh.pinch = 0; return; }
      const war = zieh.aktiv && e.pointerId === zieh.id;
      zieh.aktiv = false;
      if (!war) return;
      if (!zieh.bewegt) { if (handler.tippen && !lobbyAn) { const l = treffer(e.clientX, e.clientY); handler.tippen(l.length ? l[0] : -1, l); } return; }
      if (modus.ansicht === 'ebene' && !lobbyAn) {
        const dx = e.clientX - zieh.sx, dy = e.clientY - zieh.sy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) > 40 && handler.wischen) handler.wischen((Math.abs(dx) > Math.abs(dy) ? dx : -dy) > 0 ? 1 : -1);
        return;
      }
      traegheit.aktiv = !flachExplosion() && performance.now() - (zieh.tm || 0) < 80; wecken();
    };
    canvas.addEventListener('pointerup', loslassen);
    canvas.addEventListener('pointercancel', loslassen);
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      if (modus.ansicht === 'ebene' && !lobbyAn && handler.wischen && Math.abs(e.deltaY) > 30) { handler.wischen(e.deltaY > 0 ? -1 : 1); return; }
      camZiel.dist = zoomGrenzen(camZiel.dist * Math.pow(1.0012, e.deltaY));
      wecken();
    }, { passive: false });

    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    function treffer(x, y) {
      if (!pick) return [];
      const r = canvas.getBoundingClientRect();
      ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, kamera);
      const h = ray.intersectObject(pick, false), liste = [];
      h.forEach(t => { if (!liste.includes(t.instanceId)) liste.push(t.instanceId); });
      return liste;
    }

    // --------------------------------------------------------------- Figuren ---
    // Spieler-Meeples schweben neben dem Würfel auf Höhe ihrer Zelle; darüber Name (+ Punkte).
    // liste = [{ id, figur, farbe, name, info, zelle (−1 = keine), ich }]. Modelle lädt opts.figurLaden(id).
    const figuren = new Map();
    function schild(text, unter, f) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 160;
      const x = c.getContext('2d');
      x.fillStyle = 'rgba(8,12,28,0.82)'; x.strokeStyle = f; x.lineWidth = 10;
      const r = 40; x.beginPath(); x.moveTo(r, 6); x.arcTo(506, 6, 506, 154, r); x.arcTo(506, 154, 6, 154, r); x.arcTo(6, 154, 6, 6, r); x.arcTo(6, 6, 506, 6, r); x.closePath(); x.fill(); x.stroke();
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '700 ' + (unter ? 54 : 64) + 'px system-ui, sans-serif'; x.fillText(String(text).slice(0, 16), 256, unter ? 58 : 82);
      if (unter) { x.font = '600 42px system-ui, sans-serif'; x.fillStyle = f; x.fillText(String(unter).slice(0, 22), 256, 116); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
      s.scale.set(1.5, 0.47, 1); s.renderOrder = 5;
      return s;
    }
    function ersatzFigur(f) {
      const grp = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: f, roughness: 0.5 });
      const koerper = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.5, 16), mat); koerper.position.y = 0.25; grp.add(koerper);
      const kopf = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), mat); kopf.position.y = 0.66; grp.add(kopf);
      return grp;
    }
    // Zubehör je Skin (an der Figur, Höhe ~0,85)
    function zubehoer(art) {
      const grp = new THREE.Group(); grp.name = 'zubehoer';
      if (art === 'helmlampe') {
        const lampe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.07, 12), new THREE.MeshStandardMaterial({ color: 0xffd23d }));
        lampe.rotation.x = Math.PI / 2; lampe.position.set(0, 0.8, 0.14); grp.add(lampe);
        const licht = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff6c0 })); licht.position.set(0, 0.8, 0.18); grp.add(licht);
      } else if (art === 'sternenhut') {
        const hut = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 16), new THREE.MeshStandardMaterial({ color: 0x2a2f7a, roughness: 0.6 })); hut.position.set(0, 1.0, 0); grp.add(hut);
        const stern = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0xffe36b })); stern.position.set(0, 1.2, 0); grp.add(stern);
      } else if (art === 'fackel') {
        const stab = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.45, 8), new THREE.MeshStandardMaterial({ color: 0x6b4a2a })); stab.position.set(0.24, 0.45, 0.05); grp.add(stab);
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 10), new THREE.MeshBasicMaterial({ color: 0xffa040 })); fl.position.set(0.24, 0.74, 0.05); grp.add(fl);
      } else if (art === 'neonring') {
        const h = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 8, 40), new THREE.MeshBasicMaterial({ color: SK ? SK.akzent : 0xff3dcd })); h.rotation.x = Math.PI / 2; h.position.y = 1.0; grp.add(h);
      }
      return grp;
    }
    function figurenZubehoer() {
      figuren.forEach(f => {
        const alt = f.koerper.getObjectByName('zubehoer'); if (alt) f.koerper.remove(alt);
        if (SK) f.koerper.add(zubehoer(SK.accessoire));
      });
    }
    function spieler(liste) {
      const ids = new Set(liste.map(s => s.id));
      figuren.forEach((f, id) => { if (!ids.has(id)) { welt.remove(f.grp); figuren.delete(id); } });
      liste.forEach((s, i) => {
        let f = figuren.get(s.id);
        if (!f || f.figurId !== s.figur || f.farbe !== s.farbe) {
          if (f) welt.remove(f.grp);
          const grp = new THREE.Group(), koerper = new THREE.Group();
          grp.add(koerper);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.035, 8, 40), new THREE.MeshBasicMaterial({ color: s.farbe, transparent: true, opacity: 0.9 }));
          ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; grp.add(ring);
          const vorher = f;
          f = { grp, koerper, figurId: s.figur, farbe: s.farbe, ist: vorher ? vorher.ist : new THREE.Vector3(0, -50, 0), ziel: new THREE.Vector3(), text: '' };
          figuren.set(s.id, f);
          welt.add(grp);
          const ersatz = ersatzFigur(s.farbe); koerper.add(ersatz);
          if (SK) koerper.add(zubehoer(SK.accessoire));
          if (s.figur && opts.figurLaden) opts.figurLaden(s.figur).then(obj => { if (figuren.get(s.id) !== f) return; koerper.remove(ersatz); koerper.add(obj); wecken(); }).catch(() => {});
          grp.scale.setScalar(1.15);
        }
        const text = s.name + '|' + (s.info || '');
        if (f.text !== text) {
          if (f.schild) f.grp.remove(f.schild);
          f.schild = s.name ? schild(s.name, s.info, s.farbe) : null;
          if (f.schild) { f.schild.position.y = 1.32; f.grp.add(f.schild); }
          f.text = text;
        }
        f.daten = s; f.nr = i;
      });
      wecken();
    }
    // Außenkante der sichtbaren Zellen je Achse
    function aussen() {
      const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      for (let c = 0; c < (T ? T.zahl : 0); c++) if (ziel.scale[c] > 0.01) { min.min(ziel.pos[c]); max.max(ziel.pos[c]); }
      if (!isFinite(min.x)) { min.set(-1, -1, -1); max.set(1, 1, 1); }
      return { min, max };
    }
    function figurenBewegen(t, dt) {
      if (!figuren.size) return false;
      let bewegt = false;
      kamera.updateMatrixWorld();
      const seit = new THREE.Vector3().setFromMatrixColumn(kamera.matrixWorld, 0);
      const ax = Math.abs(seit.x) > Math.abs(seit.z) ? 'x' : 'z';
      const { min, max } = aussen();
      const k = 1 - Math.pow(0.02, dt);
      figuren.forEach(f => {
        const s = f.daten || {};
        if (lobbyAn) {
          const n = lobbyFiguren.length, i = lobbyFiguren.indexOf(f);
          f.ziel.set((i - (n - 1) / 2) * 1.9, -0.6, 0);
        } else {
          const c = s.zelle != null && s.zelle >= 0 ? s.zelle : (s.ich && zustand ? zustand.auswahl : -1);
          if (c >= 0 && ist.pos[c] && ziel.scale[c] > 0) {
            const p = ist.pos[c];
            f.ziel.set(p.x, p.y - 0.42, p.z);
            f.ziel[ax] = Math.sign(seit[ax] || 1) * ((Math.sign(seit[ax] || 1) > 0 ? max[ax] : -min[ax]) + (kamera.aspect < 0.8 ? 0.45 : 1.25) + f.nr * (kamera.aspect < 0.8 ? 0.5 : 0.95));
          } else f.ziel.set(max.x + 1.25 + f.nr * 0.9, min.y - 0.4, 0);
        }
        const vorher = f.ist.clone();
        if (f.ist.y < -40) f.ist.copy(f.ziel); else f.ist.lerp(f.ziel, k);
        if (vorher.distanceToSquared(f.ist) > 1e-6) bewegt = true;
        f.grp.visible = lobbyAn || (modus.ansicht !== 'ebene' && !flachExplosion());
        f.grp.position.copy(f.ist); f.grp.position.y += Math.sin(t / 420 + f.nr) * 0.06;
        f.koerper.lookAt(kamera.position.x, f.grp.position.y, kamera.position.z);
      });
      return bewegt;
    }

    // ----------------------------------------------------------------- Lobby ---
    // Die Meeples aller Spieler stehen nebeneinander, darüber Name + Bereit-Status.
    let lobbyAn = false, lobbyFiguren = [];
    function lobby(liste) {
      lobbyAn = !!liste;
      if (!liste) { lobbyFiguren = []; zieleBerechnen(); return; }
      spieler(liste.map(s => Object.assign({}, s, { zelle: -1 })));
      lobbyFiguren = liste.map(s => figuren.get(s.id));
      camZiel.ziel.set(0, 0.1, 0); blickSetzen(0.0001, 0.18);
      camZiel.dist = passendeDistanz();
      zieleBerechnen(); wecken();
    }

    // ---------------------------------------------------------------- Größe ---
    function groesse() {
      const w = canvas.clientWidth || g.innerWidth, h = canvas.clientHeight || g.innerHeight;
      renderer.setSize(w, h, false);
      kamera.aspect = w / Math.max(1, h); kamera.userData.w = w; kamera.userData.h = h;
      versatz(); kamera.updateProjectionMatrix();
      if (T || lobbyAn) camZiel.dist = passendeDistanz();
      wecken();
    }
    g.addEventListener('resize', groesse);
    groesse();

    return {
      skin, laden, aktualisiere, ansicht, ebene, roentgen, zentrieren, naechste, naechsteInSchicht, ersteZelle,
      spieler, lobby, ping, effektReihe, effektEbene, effektSieg, groesse,
      raender(r) {
        const neu = Object.assign({}, rand, r);
        if (['oben', 'unten', 'links', 'rechts'].every(k => Math.abs(neu[k] - rand[k]) < 2)) return;
        Object.assign(rand, neu); versatz(); kamera.updateProjectionMatrix();
        if (T || lobbyAn) camZiel.dist = passendeDistanz();
        wecken();
      },
      schichtInfo: () => ({
        achsen: schichten.length, anzahl: schichten[modus.achse] ? schichten[modus.achse].length : 0,
        oberflaeche: !!T && T.spec.form === 'oberflaeche', hyper: !!T && T.spec.form === 'hyper'
      }),
      modus: () => Object.assign({}, modus),
      sichtbar: () => ziel.scale.filter(x => x > 0.01).length,
      bilder: () => renderer.info.render.frame,
      kameraWinkel: () => ({ yaw: +cam.yaw.toFixed(2), pitch: +cam.pitch.toFixed(2) }),
      leeren() { if (zellen) { welt.remove(zellen, pick, glyphen, auswahlBox, rahmen, linien); } T = null; zellen = null; spieler([]); wecken(); },
      onTippen(f) { handler.tippen = f; }, onWischen(f) { handler.wischen = f; },
      empfindlichkeit(v) { empfindlich = v; }, animation(v) { opts.animation = v; },
      SAETZE, FORM_FARBEN
    };
  }

  g.Quadrum3D = { create, SAETZE, FORM_FARBEN, zeichneSymbol };
})(window);
