/* Augury — 3D-Tisch (three.js r164 über ../../assets/tisch3d/three-global.js).
   Reine Darstellung: game.js ruft window.Augur3D.sync(payload) bei jedem Rendern;
   hier wird nie Spielstand verändert.

   Gemeinsam mit Durak/Hellhound/LevelUp/Hold'em/Lacuna (nicht hier nachbauen):
     Raum, Licht, Tisch, Meeples/Stühle, Namensschilder  ../../assets/tisch3d/tisch3d.js   (BFTisch3D)
     Karten-Mesh, Stapel, Fächer, Treffer              ../../assets/tisch3d/karten.js    (BFKarten)
     Flüge                                             ../../assets/tisch3d/karten-anim.js (BFKartenAnim)
   Kamera/Orbit und Sitzring wie Durak (render3d.js dort). Augury-eigen: Stich in der
   Mitte (jede Karte vor dem Platz, der sie gespielt hat), Reststapel mit offener
   oberster Karte (= Trumpf), gewonnene Stiche als kleine Stapel vor den Plätzen. */
(function () {
"use strict";
if (!window.THREE || !window.THREE.GLTFLoader) { console.warn("[augur] three.js fehlt — ohne 3D-Tisch"); return; }
const THREE = window.THREE;
const T = window.BFTisch3D.create(THREE, { GLTFLoader: THREE.GLTFLoader, anpassen: {
  // Nachtblauer Filz statt Rot: passt zu Vorzeichen und Sternenhimmel.
  filz: { farben: ["#2a3a6e", "#1c2852", "#121a3a"], zeichen: "" }
} });

// ===== Maße (wie Durak) =====
const CARD_W = 0.22, CARD_H = 0.305, CARD_T = 0.006;
const TABLE_RX = 1.85, TABLE_RZ = 1.15, TABLE_TOP_Y = 0.72;
const SURFACE_Y = TABLE_TOP_Y + 0.032;
const SEAT_RX = 2.55, SEAT_RZ = 1.9;
// Karten in der Tischmitte (Stich, Stapel) größer als die übrigen (Regel 14b).
const MITTE_SCALE = 1.35;
const PI = Math.PI;

const ORBIT_TARGET = new THREE.Vector3(0, 0.62, 0.15);
const ORBIT_RADIUS_DEFAULT = 3.15, ORBIT_RADIUS_MIN = 2.2, ORBIT_RADIUS_MAX = 4.6;
const ORBIT_ELEV_DEFAULT = THREE.MathUtils.degToRad(55), ORBIT_ELEV_MIN = THREE.MathUtils.degToRad(35), ORBIT_ELEV_MAX = THREE.MathUtils.degToRad(80);
const ORBIT_AZ_MAX = THREE.MathUtils.degToRad(70);
const ORBIT_EASE = 0.12;

let renderer, scene, camera, canvas;
let tableGroup, trickGroup, deckGroup;
const seats = [];
let t0 = 0, clockNow = 0;
let orbitAz = 0, orbitEl = ORBIT_ELEV_DEFAULT, orbitR = ORBIT_RADIUS_DEFAULT;
let orbitTAz = 0, orbitTEl = ORBIT_ELEV_DEFAULT, orbitTR = ORBIT_RADIUS_DEFAULT;
let dragging = false, lastX = 0, lastY = 0, zoomed = false;
const pinch = new Map();
let pinchDist = 0;
const A = window.BFKartenAnim.create(THREE, { dauer: 0.32, bogen: 0.2 });

// ===== Karten: Gesichter aus karten/gesicht.js (auch für die HTML-Hand) =====
const K = window.BFKarten.create(THREE, {
  masse: { b: CARD_W, h: CARD_H, d: CARD_T },
  textur: [256, 358],
  schluessel: id => String(id),
  vorderseite: (c, w, h, id) => window.AugurKarten.zeichne(c, w, h, id),
  rueckseite: (c, w, h) => window.AugurKarten.rueckseite(c, w, h)
});
// Bild nachgeladen / Sprache gewechselt → vorhandene Texturen neu zeichnen.
window.AugurKarten.beiAenderung(() => {
  if (!scene) return;
  const done = new Set();
  scene.traverse(o => {
    if (!o.isMesh || !Array.isArray(o.material)) return;
    [2, 3].forEach(i => {
      const t = o.material[i] && o.material[i].map;
      if (!t || done.has(t) || !t.image || !t.image.getContext) return;
      done.add(t);
      const id = i === 2 ? o.userData.karte : null;
      const c = t.image.getContext("2d");
      if (id) window.AugurKarten.zeichne(c, t.image.width, t.image.height, id);
      else window.AugurKarten.rueckseite(c, t.image.width, t.image.height);
      t.needsUpdate = true;
    });
  });
});

// ===== Sitzplätze =====
function seatAngle(i, n) { return PI / 2 + (i / n) * PI * 2; }
function buildSeat(hex) {
  const seat = T.platz(hex);
  const fan = new THREE.Group();
  fan.position.set(0, 0.92, 0.5);
  fan.rotation.x = -0.45;
  seat.group.add(fan);
  // gewonnene Stiche: Reihe verdeckter Karten auf dem Tisch vor dem Platz
  const pile = new THREE.Group();
  tableGroup.add(pile);
  return Object.assign(seat, { fan, pile, pileSig: "", nameSprite: null, nameSig: "", seed: Math.random() * 10 });
}
function ensureSeats(n) {
  while (seats.length < n) {
    const hex = new THREE.Color(T.platzfarben[seats.length % T.platzfarben.length]).getHex();
    const s = buildSeat(hex);
    seats.push(s);
    tableGroup.add(s.group);
  }
  while (seats.length > n) {
    const s = seats.pop();
    tableGroup.remove(s.group); K.leeren(s.pile); tableGroup.remove(s.pile);
  }
  seats.forEach((s, i) => {
    const a = seatAngle(i, n);
    const x = Math.cos(a) * SEAT_RX, z = Math.sin(a) * SEAT_RZ;
    s.group.position.set(x, 0, z);
    s.group.lookAt(0, 0, 0);
    s.baseQuat = s.group.quaternion.clone();
    s.base = { x, z, a };
    // Stichreihe: auf dem Tisch vor dem Platz, quer zur Blickrichtung
    const px = Math.cos(a) * TABLE_RX * 0.72;
    const pz = Math.sin(a) * TABLE_RZ * 0.72;
    s.pile.position.set(px, SURFACE_Y, pz);
    s.pile.rotation.y = -a + PI / 2;
  });
}
function setLabel(seat, name, sub, hot) {
  const sig = name + "|" + sub + "|" + hot;
  if (sig === seat.nameSig) return;
  seat.nameSig = sig;
  if (seat.nameSprite) { seat.group.remove(seat.nameSprite); seat.nameSprite.material.map.dispose(); seat.nameSprite.material.dispose(); }
  const spr = T.namensschild(name, sub, hot ? "#ffd166" : "#" + seat.hex.toString(16).padStart(6, "0"));
  spr.position.set(0, 1.62, 0);
  seat.nameSprite = spr;
  seat.group.add(spr);
}
// Gewonnene Stiche als Reihe nebeneinander (je Stich eine verdeckte Karte, halb überlappend),
// nach je 5 eine kleine Lücke zum leichten Abzählen; wird es zu breit, rücken sie enger.
const PILE_STEP = 0.11, PILE_GAP = 0.05, PILE_MAXW = 0.8;
function buildPile(seat, n) {
  const sig = String(n);
  if (sig === seat.pileSig) return;
  const neu = n > (Number(seat.pileSig) || 0);
  seat.pileSig = sig;
  K.leeren(seat.pile);
  seat.pileLetzte = null;
  const gaps = Math.floor(Math.max(0, n - 1) / 5);
  const step = n > 1 ? Math.min(PILE_STEP, (PILE_MAXW - CARD_W - gaps * PILE_GAP) / (n - 1)) : 0;
  const breite = (n - 1) * step + gaps * PILE_GAP;
  for (let k = 0; k < n; k++) {
    const m = K.karte(null);
    m.rotation.set(PI, Math.sin(k * 2.3 + seat.seed) * 0.05, 0);
    m.position.set(-breite / 2 + k * step + Math.floor(k / 5) * PILE_GAP, 0.004 + k * 0.0015, 0);
    seat.pile.add(m);
    if (k === n - 1 && neu) seat.pileLetzte = m;
  }
  seat.pile.scale.setScalar(0.8);
}
// Bildschirmpunkt eines Sitzes / Stapels (Einflug der Handkarten, Hinweise)
function toScreen(v) {
  if (!camera || !canvas) return null;
  const p = v.clone().project(camera);
  if (p.z > 1) return null;
  const r = canvas.getBoundingClientRect();
  return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
}
function seatScreen(li) { const s = seats[li]; return s ? toScreen(new THREE.Vector3(s.base.x, SURFACE_Y + 0.75, s.base.z)) : null; }
function stapelScreen() { return deckGroup ? toScreen(deckGroup.position.clone().setY(SURFACE_Y + 0.05)) : null; }
function seatOrigin(li) {
  const s = seats[li];
  return s ? new THREE.Vector3(s.base.x * 0.75, 1.05, s.base.z * 0.75) : new THREE.Vector3(0, 1.2, 2);
}

// ===== Stich in der Mitte =====
let trickMeshes = new Map();   // id → mesh
let trickSig = "";
function trickPose(li, n, order) {
  const a = seatAngle(li, n);
  const pos = new THREE.Vector3(Math.cos(a) * 0.42 * MITTE_SCALE, SURFACE_Y + 0.004 + order * 0.004, Math.sin(a) * 0.3 * MITTE_SCALE);
  // aufrecht lesbar, nur leicht zum Spieler gedreht
  const rot = new THREE.Euler(0, Math.atan2(Math.cos(a), Math.sin(a)) * 0.22, 0);
  return { pos, rot };
}
// Siegerkarte im Stich: grüner Rahmen um die Karte (statt hellem Leuchten)
let rahmenGeo = null;
const rahmenMat = new THREE.MeshBasicMaterial({ color: 0x35d07f, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
function rundRechteck(w, h, r) {
  const sh = new THREE.Shape(), x = -w / 2, y = -h / 2;
  sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r);
  sh.lineTo(x + w, y + h - r); sh.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  sh.lineTo(x + r, y + h); sh.quadraticCurveTo(x, y + h, x, y + h - r);
  sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y);
  return sh;
}
function rahmen(m, an) {
  let r = m.userData.rahmen;
  if (!an) { if (r) r.visible = false; return; }
  if (!r) {
    if (!rahmenGeo) {
      const aussen = rundRechteck(CARD_W + 0.026, CARD_H + 0.026, 0.024);
      aussen.holes.push(rundRechteck(CARD_W - 0.006, CARD_H - 0.006, 0.012));
      rahmenGeo = K.teilen(new THREE.ShapeGeometry(aussen, 6));
    }
    r = new THREE.Mesh(rahmenGeo, rahmenMat);
    r.rotation.x = -PI / 2;
    r.position.y = CARD_T / 2 + 0.0015;
    m.add(r);
    m.userData.rahmen = r;
  }
  r.visible = true;
}
function buildTrick(p) {
  const n = p.seats.length, toLocal = i => (i - p.myIndex + n) % n;
  const stich = p.stich || [];
  const sig = stich.map(s => s.karte).join(",") + "|" + p.stichGewinner;
  if (sig === trickSig) return;
  trickSig = sig;
  const now = new Map();
  stich.forEach((s, order) => {
    const li = toLocal(s.sitz);
    const pose = trickPose(li, n, order);
    let m = trickMeshes.get(s.karte);
    if (!m) {
      m = K.karte(s.karte);
      trickGroup.add(m);
      A.flug(m, { pos: pose.pos, rot: pose.rot, scale: MITTE_SCALE }, { von: { pos: seatOrigin(li), rot: new THREE.Euler(0.5, 0.6, 0.2), scale: 1 } });
    }
    now.set(s.karte, m);
    rahmen(m, order === p.stichGewinner);
  });
  // Karten, die verschwinden, fliegen zum Gewinner des letzten Stichs
  trickMeshes.forEach((m, id) => {
    if (now.has(id)) return;
    const g = p.letzter && p.letzter.gewinner != null ? toLocal(p.letzter.gewinner) : -1;
    if (g < 0 || !seats[g]) { trickGroup.remove(m); K.entsorgen(m); return; }
    rahmen(m, false);
    // Ziel: der neue Platz in der Stichreihe (bleibt bis zur Landung unsichtbar);
    // die übrigen Karten des Stichs landen mit darauf
    const seat = seats[g], platz = seat.pileLetzte;
    let ziel = seat.pile.position.clone().setY(SURFACE_Y + 0.08), rotY = -seat.pile.rotation.y;
    if (platz) {
      platz.visible = false;
      seat.pile.updateMatrixWorld(true);
      ziel = trickGroup.worldToLocal(platz.getWorldPosition(new THREE.Vector3())).setY(SURFACE_Y + 0.01);
      rotY += platz.rotation.y;   // Rx(π)·Ry(y) = Ry(−y)·Rx(π)
    }
    A.flug(m, { pos: ziel, rot: new THREE.Euler(PI, rotY, 0), scale: 0.8 }, { verzoegerung: 0.05 }).then(() => {
      trickGroup.remove(m); K.entsorgen(m);
      if (platz) platz.visible = true;
    });
  });
  trickMeshes = now;
}

// ===== Reststapel mit offener oberster Karte =====
let deckSig = "";
// Der Stapel liegt in der Lücke zwischen dem eigenen Platz und dem rechten Nachbarn —
// dort landen weder Stichkarten noch Stichstapel.
function deckStelle(n) {
  const a = PI / 2 - PI / Math.max(2, n);
  deckGroup.position.set(Math.cos(a) * TABLE_RX * 0.6, SURFACE_Y, Math.sin(a) * TABLE_RZ * 0.6);
}
function buildDeck(p) {
  deckStelle(p.seats.length);
  const sig = (p.stapel || 0) + ":" + (p.oben || "") + ":" + p.seats.length;
  if (sig === deckSig) return;
  deckSig = sig;
  K.leeren(deckGroup);
  const rest = Math.max(0, (p.stapel || 0) - (p.oben ? 1 : 0));
  K.stapel(deckGroup, rest, { max: 24, start: 0.01, abstand: 0.0055, wackeln: 0.01 });
  if (p.oben) {
    // oberste Karte aufgedeckt daneben: bestimmt den Trumpf
    const t = K.karte(p.oben);
    t.position.set(0, 0.004, -CARD_H * 1.12);   // hinter dem Stapel Richtung Tischmitte (vorne liegt die eigene Stichreihe)
    t.rotation.set(0, -0.08, 0);
    deckGroup.add(t);
  }
}

// ===== Aufbau =====
function mount(cv) {
  canvas = cv;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(48, 1, 0.05, 30);
  scene.add(camera);
  T.ambiente(scene, renderer, { tischY: TABLE_TOP_Y });
  tableGroup = new THREE.Group();
  tableGroup.add(T.tisch({ rx: TABLE_RX, rz: TABLE_RZ, topY: TABLE_TOP_Y }));
  scene.add(tableGroup);
  trickGroup = new THREE.Group(); tableGroup.add(trickGroup);
  deckGroup = new THREE.Group(); deckStelle(4); deckGroup.scale.setScalar(MITTE_SCALE); tableGroup.add(deckGroup);
  new ResizeObserver(onResize).observe(canvas.parentElement);
  onResize();
  attachPointer();
  t0 = performance.now();
  tick();
}
function onResize() {
  const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 64 : 48;   // hochkant weiter weg, damit der ganze Tisch passt
  camera.updateProjectionMatrix();
  // Hochkant reicht der Blickwinkel nicht für die Tischbreite: Kamera weiter zurück
  // (nur solange niemand selbst gezoomt hat).
  const std = w < h ? Math.min(ORBIT_RADIUS_MAX, ORBIT_RADIUS_DEFAULT * Math.min(1.5, 0.95 * h / w)) : ORBIT_RADIUS_DEFAULT;
  if (!zoomed) { orbitTR = std; }
}
function updateCamera() {
  const horiz = orbitR * Math.cos(orbitEl);
  camera.position.set(horiz * Math.sin(orbitAz), ORBIT_TARGET.y + orbitR * Math.sin(orbitEl), ORBIT_TARGET.z + horiz * Math.cos(orbitAz));
  camera.lookAt(ORBIT_TARGET);
}
function attachPointer() {
  canvas.addEventListener("pointerdown", e => {
    pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.size === 2) { const [a, b] = [...pinch.values()]; pinchDist = Math.hypot(a.x - b.x, a.y - b.y); dragging = false; return; }
    dragging = true; lastX = e.clientX; lastY = e.clientY;
  });
  window.addEventListener("pointermove", e => {
    if (pinch.has(e.pointerId)) pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.size === 2) {
      const [a, b] = [...pinch.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomed = true; orbitTR = THREE.MathUtils.clamp(orbitTR - (d - pinchDist) * 0.01, ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX);
      pinchDist = d;
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    orbitTAz = THREE.MathUtils.clamp(orbitTAz - dx * 0.0055, -ORBIT_AZ_MAX, ORBIT_AZ_MAX);
    orbitTEl = THREE.MathUtils.clamp(orbitTEl + dy * 0.0045, ORBIT_ELEV_MIN, ORBIT_ELEV_MAX);
  });
  const up = e => { pinch.delete(e.pointerId); dragging = false; };
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    zoomed = true; orbitTR = THREE.MathUtils.clamp(orbitTR + e.deltaY * 0.0018, ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX);
  }, { passive: false });
}

// ===== sync =====
// payload: { seats:[{name, sub, fig, stuhl, count, isMe, aktiv, stiche, geber}], myIndex,
//            stich:[{sitz, karte}], stichGewinner, letzter:{nr, gewinner}, stapel, oben }
function sync(p) {
  if (!scene) return;
  const n = Math.max(1, p.seats.length);
  ensureSeats(n);
  const my = p.myIndex || 0;
  p.seats.forEach((s, idx) => {
    const li = (idx - my + n) % n, seat = seats[li];
    seat.group.visible = true;
    setLabel(seat, s.name + (s.isMe ? " •" : ""), s.sub || "", !!s.aktiv);
    seat.nameSprite.visible = li !== 0;   // eigenes Schild stünde direkt vor der Kamera über der Hand
    T.figurSetzen(seat, s.fig, s.stuhl);
    K.faecherVerdeckt(seat.fan, s.isMe ? 0 : s.count || 0, { max: 14, spreizung: 0.2, breite: 1.4 });
    seat.glow.material.opacity = s.aktiv ? 0.8 : s.geber ? 0.25 : 0;
    seat.glow.material.color.setHex(s.aktiv ? 0xffd166 : seat.hex);
    buildPile(seat, s.stiche || 0);
  });
  buildTrick(p);
  buildDeck(p);
}

const _q = new THREE.Quaternion(), _axis = new THREE.Vector3(0, 1, 0);
function tick() {
  requestAnimationFrame(tick);
  clockNow = (performance.now() - t0) / 1000;
  seats.forEach((s, i) => {
    if (i === 0 || !s.baseQuat) return;
    s.group.position.y = Math.sin(clockNow * 0.9 + s.seed) * 0.01;
    _q.setFromAxisAngle(_axis, Math.sin(clockNow * 0.6 + s.seed) * 0.02);
    s.group.quaternion.copy(s.baseQuat).multiply(_q);
  });
  orbitAz += (orbitTAz - orbitAz) * ORBIT_EASE;
  orbitEl += (orbitTEl - orbitEl) * ORBIT_EASE;
  orbitR += (orbitTR - orbitR) * ORBIT_EASE;
  updateCamera();
  A.tick();
  if (document.body.classList.contains("bfa-tisch") || !document.hidden) renderer.render(scene, camera);
}

let mounted = false;
// Figurenbilder fürs Menü. Ältere Bibliotheksstände (live bis zum nächsten
// Site-Deploy) kennen T.figurenBilder noch nicht → selbst rendern, wie Durak.
function figurenBilder(o) {
  o = o || {};
  if (T.figurenBilder) return T.figurenBilder(o);
  const size = o.groesse || 192;
  const off = document.createElement("canvas"); off.width = size; off.height = size;
  const r = new THREE.WebGLRenderer({ canvas: off, antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(size, size, false);
  const sc = new THREE.Scene();
  T.vorschauLicht(sc);
  const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 10);
  cam.position.set(0, 0.62, 1.45);
  cam.lookAt(0, 0.42, 0);
  const out = {};
  let kette = Promise.resolve();
  window.BFTisch3D.figuren.filter(id => (o.ohne || []).indexOf(id) < 0).forEach(id => {
    kette = kette.then(() => T.stehend(id)).then(fig => {
      sc.add(fig); r.render(sc, cam); sc.remove(fig);
      out[id] = off.toDataURL("image/png");
    }).catch(() => {});
  });
  return kette.then(() => { r.dispose(); return out; });
}
function boot() {
  const cv = document.getElementById("table3d");
  if (!cv || mounted) return;
  try { mount(cv); mounted = true; }
  catch (e) { console.warn("[augur] 3D nicht verfügbar:", e); return; }
  window.Augur3D = { ready: true, sync, seatScreen, stapelScreen, figurenBilder };
  window.dispatchEvent(new CustomEvent("augur3d-ready"));
}
boot();
})();
