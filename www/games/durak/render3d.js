/* Durak — 3D-Tisch (three.js r164, selbst gehostet, über tisch3d/three-global.js).
   Reine Darstellung: game.js ruft window.Durak3D.sync(payload) bei jedem
   render() auf; hier wird nie Spielstand verändert. Tippt man auf eine
   Angriffskarte, kommt das Ereignis "durak3d-pick" {index} zurück.

   Übernommen und angepasst aus ../texas-hold-em/game.render3d.js (das wiederum
   von LevelUp stammt): Orbit-Kamera, Sitzring, Canvas-Kartentexturen.
   Raum, Licht, Tisch, Meeples/Stühle (+ Ersatz-Meeple) und Namensschilder
   kommen aus der gemeinsamen Vorlage ../../assets/tisch3d/ (window.BFTisch3D)
   — dort ändern, dann ändert es sich in allen Spielen. Karten (Mesh, Texturen,
   Fächer, Stapel, Ablage, Antippen) kommen aus ../../assets/tisch3d/karten.js
   (window.BFKarten), Bewegungen aus karten-anim.js. Durak-eigen:
   Kartenfächer der Mitspieler, Angriffs-/Verteidigungspaare, Stapel mit
   Trumpf, Ablage. */
// Klassisches Skript: three.js kommt als window.THREE aus ../../assets/tisch3d/three-global.js
// (lädt diese Datei per data-danach; Wächter in tisch3d.js). Ohne THREE bleibt der 2D-Tisch.
(function () {
"use strict";
if (!window.THREE || !window.THREE.GLTFLoader) { console.warn("[durak] three.js fehlt — 2D-Tisch"); return; }
const THREE = window.THREE;
const GLTFLoader = THREE.GLTFLoader;

const SEAT_COLORS = ["#5ec8a6", "#e0483a", "#2f6fd6", "#e0ac2b", "#8b5cf6", "#ff8fb3"];
const T = window.BFTisch3D.create(THREE, { GLTFLoader });

// ===== Maße =====
const CARD_W = 0.22, CARD_H = 0.305, CARD_T = 0.006;
const TABLE_RX = 1.85, TABLE_RZ = 1.15, TABLE_TOP_Y = 0.72;
const SURFACE_Y = TABLE_TOP_Y + 0.032;
const SEAT_RX = 2.55, SEAT_RZ = 1.9;
const DECK_POS = new THREE.Vector3(-1.2, SURFACE_Y, -0.25);
const DISCARD_POS = new THREE.Vector3(1.25, SURFACE_Y, -0.25);
// Karten in der Tischmitte (Angriff/Verteidigung, Stapel, Ablage) etwas größer als
// die übrigen — von den Plätzen aus sonst schwer zu lesen (Nutzerwunsch 2026-10-19).
const MITTE_SCALE = 1.3;
const PI = Math.PI;

const ORBIT_TARGET = new THREE.Vector3(0, 0.62, 0.15);
const ORBIT_RADIUS_DEFAULT = 3.15, ORBIT_RADIUS_MIN = 2.2, ORBIT_RADIUS_MAX = 4.6;
const ORBIT_ELEV_DEFAULT = THREE.MathUtils.degToRad(55), ORBIT_ELEV_MIN = THREE.MathUtils.degToRad(35), ORBIT_ELEV_MAX = THREE.MathUtils.degToRad(80);
const ORBIT_AZ_MAX = THREE.MathUtils.degToRad(70);
const ORBIT_EASE = 0.12;

let renderer, scene, camera, canvas;
let tableGroup, centerGroup, deckGroup, discardGroup;
const seats = [];
let clockNow = 0, t0 = 0;
let orbitAz = 0, orbitEl = ORBIT_ELEV_DEFAULT, orbitR = ORBIT_RADIUS_DEFAULT;
let orbitTAz = 0, orbitTEl = ORBIT_ELEV_DEFAULT, orbitTR = ORBIT_RADIUS_DEFAULT;
let dragging = false, dragMoved = 0, lastX = 0, lastY = 0, downX = 0, downY = 0;
const pinch = new Map();
let pinchDist = 0;
// Kartenanimationen: 0,28 s im Bogen (wie früher 0.06 je Frame bei 60 fps).
const A = window.BFKartenAnim.create(THREE, { dauer: 0.28, bogen: 0.18 });
let tableMeshes = [];      // [{key, mesh, pairIndex, isAttack}]
let tableSig = "", deckSig = "", discardSig = "";
let pickTargets = [];
let dragState = null;      // {targets:[pairIndex], hover:pairIndex|-1} während Drag & Drop
let lastEvId = null;

// ===== Karten (gemeinsame Bibliothek assets/tisch3d/karten.js) =====
const K = window.BFKarten.create(THREE, {
  masse: { b: CARD_W, h: CARD_H, d: CARD_T },
  vorderseite: window.BFKarten.franzoesisch,
  rueckseite: { grund: "#7d1d22", rand: "#f2d8a7", zeichen: "Д" }
});
const SUIT_SYMBOL = window.BFKarten.symbol;
const makeCanvasTexture = K.textur;
const cardMesh = card => K.karte(card);
const clearGroup = (g, dispose = true) => K.leeren(g, dispose);

const makeNameSprite = T.namensschild;

// ===== Sitzplätze =====
function buildAvatar(hex) {
  const seat = T.platz(hex);   // Meeple/Stuhl, Ersatz-Meeple, Leuchtring, Platz-Spot
  // Kartenfächer: steht vor der Figur über der Tischkante, Rückseiten zur Tischmitte.
  const fan = new THREE.Group();
  fan.position.set(0, 0.92, 0.5);
  fan.rotation.x = -0.45;
  seat.group.add(fan);
  return Object.assign(seat, { fan, nameSprite: null, nameSig: "", fanCount: -1, seed: Math.random() * 10 });
}
const setSeatCharacter = T.figurSetzen;
function seatAngle(i, n) { return PI / 2 + (i / n) * PI * 2; }
function ensureSeats(n) {
  while (seats.length < n) {
    const hex = new THREE.Color(SEAT_COLORS[seats.length % SEAT_COLORS.length]).getHex();
    const av = buildAvatar(hex);
    seats.push(av);
    tableGroup.add(av.group);
  }
  while (seats.length > n) {
    const av = seats.pop();
    tableGroup.remove(av.group);
  }
  seats.forEach((av, i) => {
    const a = seatAngle(i, n);
    const x = Math.cos(a) * SEAT_RX, z = Math.sin(a) * SEAT_RZ;
    av.group.position.set(x, 0, z);
    av.group.lookAt(0, 0, 0);
    av.baseQuat = av.group.quaternion.clone();
    av.base = { x, z };
  });
}
function buildFan(seat, count, hidden) {
  K.faecherVerdeckt(seat.fan, hidden ? 0 : count, { max: 14, spreizung: 0.22, breite: 1.4 });
}

// ===== Tisch =====
function buildTable() { return T.tisch({ rx: TABLE_RX, rz: TABLE_RZ, topY: TABLE_TOP_Y }); }

function slotPos(i, n) {
  // Bis 3 Paare in einer Reihe, darüber zwei Reihen à 3.
  const perRow = n > 3 ? 3 : n;
  const row = Math.floor(i / 3), col = i % 3;
  const inRow = n > 3 ? (row === 0 ? 3 : n - 3) : perRow;
  const x = (col - (inRow - 1) / 2) * 0.34 * MITTE_SCALE;
  const z = (n > 3 ? (row === 0 ? -0.2 : 0.22) : 0.02) * MITTE_SCALE;
  return { x, z };
}

// Kartenflüge laufen über die gemeinsame Bibliothek (assets/tisch3d/karten-anim.js).
function animateIn(mesh, to, from, delay) {
  return A.flug(mesh, to, { von: from, verzoegerung: delay || 0 });
}
// Wo kommt eine Karte her? Vom Platz des Spielers, der sie gespielt hat.
// Vorschaubilder der stehenden Figuren für die Figurenwahl im Menü
// (Technik aus ../levelup/game.render3d.js): eigener kleiner Renderer, jede
// Figur einmal rendern, als {id: dataURL} zurück, Renderer wieder freigeben.
function loadCharacterThumbnails() {
  const size = 192;
  const off = document.createElement("canvas"); off.width = size; off.height = size;
  const r = new THREE.WebGLRenderer({ canvas: off, antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(size, size, false);
  const sc = new THREE.Scene();
  T.vorschauLicht(sc);
  const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 10);
  cam.position.set(0, 0.62, 1.45);
  cam.lookAt(0, 0.42, 0);
  const out = {};
  let chain = Promise.resolve();
  T.figuren.forEach(id => {
    chain = chain.then(() => T.stehend(id)).then(fig => {
      sc.add(fig); r.render(sc, cam); sc.remove(fig);
      out[id] = off.toDataURL("image/png");
    }).catch(() => {});
  });
  return chain.then(() => { r.dispose(); return out; });
}

// Kopf-Position eines Sitzes (lokaler Index) in Bildschirmkoordinaten.
function seatScreen(localIdx) {
  const s = seats[localIdx];
  if (!s || !camera || !canvas) return null;
  const v = new THREE.Vector3(s.base.x, SURFACE_Y + 0.75, s.base.z).project(camera);
  if (v.z > 1) return null;
  const r = canvas.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}
function seatOrigin(localIdx) {
  const s = seats[localIdx];
  if (!s) return new THREE.Vector3(0, 1.2, 2);
  return new THREE.Vector3(s.base.x * 0.75, 1.05, s.base.z * 0.75);
}

function buildCenter(payload) {
  const table = payload.table || [];
  const n = payload.seats.length;
  const toLocal = idx => (idx - payload.myIndex + n) % n;
  const sig = JSON.stringify(table.map(p => [p.a, p.d]));
  if (sig !== tableSig) {
    const prev = new Map(tableMeshes.map(t => [t.key, t]));
    const next = [];
    // Alles neu aufbauen, aber bekannte Karten ohne Animation an ihren Platz.
    const leaving = tableMeshes.slice();
    tableMeshes = [];
    leaving.forEach(t => centerGroup.remove(t.mesh));
    table.forEach((p, i) => {
      const s = slotPos(i, table.length);
      const aKey = "a" + p.a.r + p.a.s;
      const aPos = new THREE.Vector3(s.x, SURFACE_Y + 0.004, s.z);
      const aRot = new THREE.Euler(0, (((p.a.r * 7 + i * 3) % 9) - 4) * 0.012, 0);
      const am = prev.has(aKey) ? prev.get(aKey).mesh : cardMesh(p.a);
      am.userData.pairIndex = i;
      centerGroup.add(am);
      if (prev.has(aKey)) { am.position.copy(aPos); am.rotation.copy(aRot); }
      else animateIn(am, { pos: aPos, rot: aRot, scale: MITTE_SCALE }, { pos: seatOrigin(toLocal(p.by != null ? p.by : payload.myIndex)), rot: new THREE.Euler(0.4, 0.8, 0.3), scale: 1 }, 0);
      next.push({ key: aKey, mesh: am, pairIndex: i, isAttack: true });
      if (p.d) {
        const dKey = "d" + p.d.r + p.d.s;
        const dPos = new THREE.Vector3(s.x + 0.035 * MITTE_SCALE, SURFACE_Y + 0.012, s.z + 0.075 * MITTE_SCALE);
        const dRot = new THREE.Euler(0, -0.22, 0);
        const dm = prev.has(dKey) ? prev.get(dKey).mesh : cardMesh(p.d);
        centerGroup.add(dm);
        if (prev.has(dKey)) { dm.position.copy(dPos); dm.rotation.copy(dRot); }
        else animateIn(dm, { pos: dPos, rot: dRot, scale: MITTE_SCALE }, { pos: seatOrigin(toLocal(payload.defenderIndex)), rot: new THREE.Euler(-0.4, -0.6, 0.2), scale: 1 }, 0);
        next.push({ key: dKey, mesh: dm, pairIndex: i, isAttack: false });
      }
    });
    // Karten, die vom Tisch verschwinden, fliegen zur Ablage oder zum Aufnehmenden.
    leaving.forEach(t => {
      if (next.some(x => x.mesh === t.mesh)) return;
      const ev = payload.ev || {};
      const toDiscard = ev.type === "beaten" || (ev.type === "over" && !ev.taken);
      const dest = toDiscard ? DISCARD_POS.clone().setY(SURFACE_Y + 0.05) : seatOrigin(toLocal(payload.prevDefender != null ? payload.prevDefender : 0));
      centerGroup.add(t.mesh);
      const rot = toDiscard ? new THREE.Euler(PI, Math.random() * PI, 0) : new THREE.Euler(0.3, 0, 0);
      animateIn(t.mesh, { pos: dest, rot, scale: toDiscard ? MITTE_SCALE : 1 }, { pos: t.mesh.position.clone(), rot: t.mesh.rotation.clone() }, 0);
      setTimeout(() => { centerGroup.remove(t.mesh); }, 700);
    });
    tableMeshes = next;
    tableSig = sig;
  }
  // Ziele für die Verteidigung hervorheben.
  pickTargets = payload.targets || [];
  applyHighlights();
}
function applyHighlights() {
  const targets = dragState ? dragState.targets : pickTargets;
  tableMeshes.forEach(t => {
    const hover = !!dragState && t.isAttack && dragState.hover === t.pairIndex;
    const hl = t.isAttack && targets.indexOf(t.pairIndex) >= 0;
    const mats = t.mesh.material;
    if (mats[2] && mats[2].emissive) {
      mats[2].emissive.setHex(hover ? 0xffc23a : hl ? 0x3a8f3a : 0x000000);
      mats[2].emissiveIntensity = hover ? 0.9 : hl ? 0.6 : 0;
    }
  });
}
function buildDeck(payload) {
  const count = payload.deckCount || 0;
  const tr = payload.trump;
  const sig = count + ":" + (tr ? tr.r + tr.s : "");
  if (sig === deckSig) return;
  deckSig = sig;
  clearGroup(deckGroup);
  if (!tr) return;
  // Offener Trumpf liegt quer unter dem Stapel (ist er gezogen, zeigt nur noch die Farbe).
  if (count > 0) {
    const t = cardMesh(tr);
    // ¾ der Kartenlänge ragen rechts unter dem Stapel (halbe Breite) hervor.
    t.position.set(CARD_W / 2 + CARD_H * 0.75 - CARD_H / 2, 0.003, 0);
    t.rotation.set(0, PI / 2, 0);
    deckGroup.add(t);
  }
  K.stapel(deckGroup, Math.max(0, count - 1), { max: 24, start: 0.01, abstand: 0.0055, wackeln: 0.01 });
  if (count === 0) {
    const mark = makeCanvasTexture((c, w, h) => {
      c.fillStyle = "rgba(255,255,255,.12)"; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 4, 0, PI * 2); c.fill();
      c.fillStyle = tr.s === "h" || tr.s === "d" ? "#e05555" : "#f2f2f2";
      c.font = "bold " + Math.round(w * 0.6) + "px Georgia,serif"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(SUIT_SYMBOL[tr.s], w / 2, h / 2 + 4);
    }, 128, 128);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.12, 32), new THREE.MeshBasicMaterial({ map: mark, transparent: true }));
    disc.rotation.x = -PI / 2; disc.position.y = 0.004;
    deckGroup.add(disc);
  }
}
function buildDiscard(payload) {
  const count = payload.discard || 0;
  const shown = Math.min(30, count);
  const sig = String(shown);
  if (sig === discardSig) return;
  discardSig = sig;
  clearGroup(discardGroup);
  K.ablage(discardGroup, shown);
}

// ===== Aufbau =====
function mount(canvasEl) {
  canvas = canvasEl;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(48, 1, 0.05, 30);
  scene.add(camera);
  T.ambiente(scene, renderer, { tischY: TABLE_TOP_Y });

  tableGroup = new THREE.Group();
  tableGroup.add(buildTable());
  scene.add(tableGroup);
  centerGroup = new THREE.Group(); tableGroup.add(centerGroup);
  deckGroup = new THREE.Group(); deckGroup.position.copy(DECK_POS); deckGroup.scale.setScalar(MITTE_SCALE); tableGroup.add(deckGroup);
  discardGroup = new THREE.Group(); discardGroup.position.copy(DISCARD_POS); discardGroup.scale.setScalar(MITTE_SCALE); tableGroup.add(discardGroup);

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
  // Hochkant (Handy) etwas weiter weg, damit der ganze Tisch ins Bild passt.
  camera.fov = w < h ? 62 : 48;
  camera.updateProjectionMatrix();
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
    dragging = true; dragMoved = 0; lastX = downX = e.clientX; lastY = downY = e.clientY;
  });
  window.addEventListener("pointermove", e => {
    if (pinch.has(e.pointerId)) pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.size === 2) {
      const [a, b] = [...pinch.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      orbitTR = THREE.MathUtils.clamp(orbitTR - (d - pinchDist) * 0.01, ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX);
      pinchDist = d;
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    dragMoved += Math.abs(dx) + Math.abs(dy);
    orbitTAz = THREE.MathUtils.clamp(orbitTAz - dx * 0.0055, -ORBIT_AZ_MAX, ORBIT_AZ_MAX);
    orbitTEl = THREE.MathUtils.clamp(orbitTEl + dy * 0.0045, ORBIT_ELEV_MIN, ORBIT_ELEV_MAX);
  });
  const up = e => {
    const wasTap = dragging && dragMoved < 8 && pinch.size === 1;
    pinch.delete(e.pointerId);
    if (wasTap && e.type === "pointerup") pick(e.clientX, e.clientY);
    dragging = false;
  };
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    orbitTR = THREE.MathUtils.clamp(orbitTR + e.deltaY * 0.0018, ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX);
  }, { passive: false });
}
// Angriffskarte unter/nahe einem Bildschirmpunkt finden. Erst exakter Strahl,
// sonst die nächstgelegene Kandidatin im Umkreis von `radius` Pixeln (Finger am
// Handy treffen selten exakt). `only` beschränkt auf erlaubte Ziele.
function pickAt(x, y, only, radius) {
  const cand = tableMeshes.filter(t => t.isAttack && (!only || only.indexOf(t.pairIndex) >= 0));
  const i = K.treffer(x, y, camera, canvas, cand.map(t => t.mesh), { radius: radius || 0 });
  return i >= 0 ? cand[i].pairIndex : -1;
}
function setDrag(state) {
  dragState = state;
  applyHighlights();
}
function pick(x, y) {
  const cand = tableMeshes.filter(t => t.isAttack);
  const i = K.treffer(x, y, camera, canvas, cand.map(t => t.mesh));
  if (i >= 0) window.dispatchEvent(new CustomEvent("durak3d-pick", { detail: { index: cand[i].pairIndex } }));
}

function sync(payload) {
  if (!scene) return;
  if (payload.lobby) {
    // In der Lobby sitzen schon alle Beigetretenen am Tisch.
    const mem = payload.members || [];
    const n = Math.max(2, mem.length);
    ensureSeats(n);
    const me = Math.max(0, mem.findIndex(m => m.isMe));
    seats.forEach((seat, li) => {
      const m = mem[(li + me) % Math.max(1, mem.length)];
      const real = li < mem.length ? m : null;
      setLabel(seat, real ? real.name + (real.isMe ? " •" : "") : "…", "", false);
      seat.group.visible = !!real;
      if (real) setSeatCharacter(seat, real.character, real.chair);
      buildFan(seat, 0, true);
      seat.glow.material.opacity = 0;
    });
    tableSig = "x"; buildCenter({ table: [], seats: mem.length ? mem : [{}], myIndex: 0, targets: [] });
    deckSig = "x"; clearGroup(deckGroup); discardSig = "x"; clearGroup(discardGroup);
    return;
  }
  const n = payload.seats.length;
  ensureSeats(n);
  const myIdx = payload.myIndex || 0;
  payload.defenderIndex = payload.seats.findIndex(s => s.role === "def");
  payload.prevDefender = sync.lastDefender;
  payload.seats.forEach((p, idx) => {
    const li = (idx - myIdx + n) % n;
    const seat = seats[li];
    seat.group.visible = true;
    let sub = p.out ? "✓" : p.count + " 🂠";
    if (p.role === "att") sub = "⚔ " + sub;
    if (p.role === "def") sub = "🛡 " + sub;
    if (p.fool) sub = "🃏 Durak";
    if (p.away) sub += " · zzz";
    setLabel(seat, p.name + (p.isMe ? " •" : ""), sub, p.role === "def");
    setSeatCharacter(seat, p.character, p.chair);
    buildFan(seat, p.count, p.isMe);
    seat.glow.material.opacity = p.role === "def" ? 0.75 : p.role === "att" ? 0.4 : 0;
    seat.glow.material.color.setHex(p.role === "def" ? 0xff6b5a : p.fool ? 0xffd27a : seat.hex);
    if (p.fool) seat.glow.material.opacity = 0.8;
  });
  buildCenter(payload);
  buildDeck(payload);
  buildDiscard(payload);
  if (payload.ev && payload.ev.id !== lastEvId) lastEvId = payload.ev.id;
  // Merken, wer verteidigt hat: beim nächsten Stich fliegen die Karten dorthin.
  sync.lastDefender = payload.defenderIndex >= 0 ? payload.defenderIndex : sync.lastDefender;
}
function setLabel(seat, name, sub, hot) {
  const sig = name + "|" + sub + "|" + hot;
  if (sig === seat.nameSig) return;
  seat.nameSig = sig;
  if (seat.nameSprite) { seat.group.remove(seat.nameSprite); seat.nameSprite.material.map.dispose(); seat.nameSprite.material.dispose(); }
  const spr = makeNameSprite(name, sub, hot ? "#ff6b5a" : "#" + seat.hex.toString(16).padStart(6, "0"));
  spr.position.set(0, 1.62, 0);
  seat.nameSprite = spr;
  seat.group.add(spr);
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
  // Ziele sanft pulsieren lassen.
  const pulse = 0.35 + Math.sin(clockNow * 5) * 0.25;
  const pulseList = dragState ? dragState.targets : pickTargets;
  tableMeshes.forEach(t => {
    if (dragState && dragState.hover === t.pairIndex) return;
    if (t.isAttack && pulseList.indexOf(t.pairIndex) >= 0 && t.mesh.material[2].emissive) t.mesh.material[2].emissiveIntensity = pulse;
  });
  // Im 2D-Modus (Schalter in der Kopfzeile) nicht rendern — spart Akku.
  if (!document.body.classList.contains("view2d")) renderer.render(scene, camera);
}

let mounted = false;
function boot() {
  const cv = document.getElementById("table3d");
  if (!cv || mounted) return;
  try {
    mount(cv);
    mounted = true;
  } catch (e) {
    console.warn("[durak] 3D nicht verfügbar:", e);
    return;
  }
  window.Durak3D = { ready: true, sync, pickAt, setDrag, seatScreen, loadCharacterThumbnails };
  window.dispatchEvent(new CustomEvent("durak3d-ready"));
}
boot();
})();
