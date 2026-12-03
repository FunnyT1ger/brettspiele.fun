/* SKAT — 3D-Tisch (three.js r164, selbst gehostet, über ../../assets/tisch3d/three-global.js).
   Reine Darstellung: game.js ruft window.Skat3D.sync(daten) bei jedem render().
   Raum, Licht, Tisch, Meeples/Stühle und Namensschilder kommen aus der gemeinsamen
   Vorlage ../../assets/tisch3d/ (BFTisch3D), Karten aus karten.js (BFKarten),
   Bewegungen aus karten-anim.js (BFKartenAnim). Skat-eigen: grüner Filz, verdeckte
   Fächer der Mitspieler, Stich in der Mitte (1,35×, Regel 14b), Skat.

   daten = { players:[{id,name,fig,stuhl,sub,farbe}], me, playing, dran,
             stich:[{id,karte}], stichSieger, skatN, haende:{id:n}, rangText:{J,Q,K,A} } */
(function () {
"use strict";
if (!window.THREE || !window.THREE.GLTFLoader) { console.warn("[skat] three.js fehlt — 2D-Tisch"); return; }
const THREE = window.THREE;
const T = window.BFTisch3D.create(THREE, { GLTFLoader: THREE.GLTFLoader, anpassen: {
  filz: { farben: ["#1f6b4c", "#145238", "#0f4433"], zeichen: "" }
} });

const TABLE = { rx: 1.95, rz: 1.3, topY: 0.72 };
const SURFACE_Y = TABLE.topY + 0.032;
const SEAT_RX = 2.65, SEAT_RZ = 2.0;
const MITTE_SCALE = 1.35;
const ORBIT_TARGET = new THREE.Vector3(0, 0.62, 0.2);
const ORBIT_R = 3.6, ORBIT_EL = THREE.MathUtils.degToRad(52), ORBIT_AZ_MAX = THREE.MathUtils.degToRad(60);
const AKTIV = "#ffd166";
const PI = Math.PI;

// Kartengesicht: französisches Bild mit deutschen Farbnamen; Bildkarten-Buchstaben aus der Sprache.
let RANG = { J: "B", Q: "D", K: "K", A: "A" };
const SYM = { c: "♣", s: "♠", h: "♥", d: "♦" };
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function vorne(c, w, h, k) {
  const f = k.f, r = k.r, rot = f === "h" || f === "d";
  const farbe = { c: "#1c2430", s: "#1c5a3a", h: "#c33338", d: "#d9822b" }[f];   // vierfarbig wie beim Turnierblatt
  c.fillStyle = "#f7f4ec"; rr(c, 4, 4, w - 8, h - 8, 18); c.fill();
  c.strokeStyle = "rgba(0,0,0,.25)"; c.lineWidth = 3; c.stroke();
  c.fillStyle = farbe || (rot ? "#c33338" : "#1c2430");
  c.textAlign = "center"; c.textBaseline = "top";
  const txt = RANG[r] || r;
  c.font = "bold " + Math.round(h * 0.17) + "px Georgia,serif"; c.fillText(txt, w * 0.18, h * 0.05);
  c.font = Math.round(h * 0.14) + "px Georgia,serif"; c.fillText(SYM[f], w * 0.18, h * 0.22);
  c.textBaseline = "middle";
  if (RANG[r]) {
    c.font = "bold " + Math.round(h * 0.3) + "px Georgia,serif"; c.fillText(txt, w / 2, h * 0.5);
    c.font = Math.round(h * 0.16) + "px Georgia,serif"; c.fillText(SYM[f], w / 2, h * 0.73);
  } else { c.font = "bold " + Math.round(h * 0.42) + "px Georgia,serif"; c.fillText(SYM[f], w / 2, h * 0.56); }
  c.save(); c.translate(w * 0.82, h * 0.95); c.rotate(PI); c.textBaseline = "top";
  c.font = "bold " + Math.round(h * 0.17) + "px Georgia,serif"; c.fillText(txt, 0, 0); c.restore();
}
const K = window.BFKarten.create(THREE, {
  masse: { b: 0.22, h: 0.305, d: 0.006 },
  vorderseite: vorne,
  schluessel: k => k.f + k.r + RANG[k.r] ,   // Bildbuchstaben je Sprache → eigene Textur
  rueckseite: { grund: ["#1d4fa0", "#123a7a"], rand: "#e9eef9", linien: { farbe: "rgba(233,238,249,.35)", schritt: 14, breite: 3, kreuz: true, innen: true } }
});
const A = window.BFKartenAnim.create(THREE, { dauer: 0.32, bogen: 0.16 });
const info = id => ({ f: id[0], r: id.slice(1) });

let renderer, scene, camera, canvas, tableGroup, stichGroup, skatGroup;
const seats = [];
let az = 0, azTarget = 0, dragX = null, t0 = performance.now();
let stichSig = "", skatSig = "", rangSig = "";
let stichMeshes = {};   // karte → mesh
let letzteDaten = null;

function mount(cv) {
  canvas = cv;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(48, 1, 0.05, 30);
  T.ambiente(scene, renderer, { tischY: TABLE.topY });
  tableGroup = new THREE.Group();
  tableGroup.add(T.tisch(TABLE));
  scene.add(tableGroup);
  stichGroup = new THREE.Group(); stichGroup.position.set(0, SURFACE_Y, 0.05); tableGroup.add(stichGroup);
  skatGroup = new THREE.Group(); skatGroup.position.set(0, SURFACE_Y, -0.05); skatGroup.scale.setScalar(MITTE_SCALE); tableGroup.add(skatGroup);
  new ResizeObserver(onResize).observe(canvas.parentElement);
  onResize();
  canvas.addEventListener("pointerdown", e => { dragX = e.clientX; });
  window.addEventListener("pointermove", e => {
    if (dragX == null) return;
    azTarget = THREE.MathUtils.clamp(azTarget - (e.clientX - dragX) * 0.005, -ORBIT_AZ_MAX, ORBIT_AZ_MAX);
    dragX = e.clientX;
  });
  window.addEventListener("pointerup", () => { dragX = null; });
  tick();
}
function onResize() {
  const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 66 : 48;
  camera.updateProjectionMatrix();
}

function ensureSeats(n) {
  while (seats.length < n) {
    const seat = T.platz(new THREE.Color(T.platzfarben[seats.length % T.platzfarben.length]).getHex());
    seat.seed = Math.random() * 10; seat.label = null; seat.labelSig = "";
    seat.fan = new THREE.Group(); seat.fan.position.set(0, 0.92, 0.5); seat.fan.rotation.x = -0.45; seat.group.add(seat.fan);
    tableGroup.add(seat.group); seats.push(seat);
  }
  while (seats.length > n) tableGroup.remove(seats.pop().group);
  seats.forEach((seat, i) => {
    const a = T.sitzWinkel(i, n);
    seat.winkel = a;
    seat.group.position.set(Math.cos(a) * SEAT_RX, 0, Math.sin(a) * SEAT_RZ);
    seat.group.lookAt(0, 0, 0);
    seat.baseQuat = seat.group.quaternion.clone();
  });
}
function setLabel(seat, name, sub, farbe) {
  const sig = name + "|" + sub + "|" + farbe;
  if (sig === seat.labelSig) return;
  seat.labelSig = sig;
  if (seat.label) { seat.group.remove(seat.label); seat.label.material.map.dispose(); seat.label.material.dispose(); }
  seat.label = T.namensschild(name, sub, farbe);
  seat.label.position.set(0, 1.62, 0);
  seat.group.add(seat.label);
}

// Wo liegt die Karte eines Spielers im Stich? Ein Stück aus der Mitte zu seinem Platz hin.
function stichPos(seat, k) {
  const a = seat ? seat.winkel : PI / 2;
  return new THREE.Vector3(Math.cos(a) * 0.26 * MITTE_SCALE, 0.004 + k * 0.004, Math.sin(a) * 0.2 * MITTE_SCALE);
}
function seatPunkt(seat) {
  const p = seat.group.position;
  return new THREE.Vector3(p.x * 0.7, 0.35, p.z * 0.7);
}

function sync(p) {
  if (!scene) return;
  letzteDaten = p;
  if (p.rangText) { const sig = JSON.stringify(p.rangText); if (sig !== rangSig) { rangSig = sig; RANG = p.rangText; } }
  const players = p.players || [];
  const n = Math.max(2, players.length);
  ensureSeats(n);
  const meIdx = Math.max(0, players.findIndex(pl => pl.id === p.me));
  const seatVon = {};
  seats.forEach((seat, li) => {
    const pl = li < players.length ? players[(li + meIdx) % players.length] : null;
    seat.group.visible = !!pl;
    if (!pl) return;
    seatVon[pl.id] = seat;
    T.figurSetzen(seat, pl.fig, pl.stuhl);
    const farbe = pl.id === p.dran ? AKTIV : (pl.farbe || "#" + seat.hex.toString(16).padStart(6, "0"));
    setLabel(seat, pl.name + (pl.id === p.me ? " •" : ""), pl.sub || "", farbe);
    if (seat.label) seat.label.visible = pl.id !== p.me;
    const nKarten = p.playing && pl.id !== p.me ? ((p.haende || {})[pl.id] || 0) : 0;
    K.faecherVerdeckt(seat.fan, nKarten, { max: 12, spreizung: 0.16, breite: 1.1 });
  });

  // Skat (verdeckt) in der Mitte
  const skatN = p.playing ? (p.skatN || 0) : 0;
  if (String(skatN) !== skatSig) {
    skatSig = String(skatN);
    K.leeren(skatGroup);
    for (let i = 0; i < skatN; i++) {
      const m = K.karte(null);
      m.rotation.set(PI, (i - 0.5) * 0.25, 0);
      m.position.set((i - 0.5) * 0.12, 0.004 + i * 0.006, -0.02);
      skatGroup.add(m);
    }
  }
  skatGroup.visible = skatN > 0 && !(p.stich && p.stich.length);

  // Stich
  const stich = p.playing ? (p.stich || []) : [];
  const sig = stich.map(x => x.karte).join(",") + "|" + (p.stichSieger || "");
  if (sig !== stichSig) {
    const neu = {};
    stich.forEach((x, k) => {
      let m = stichMeshes[x.karte];
      const seat = seatVon[x.id];
      const ziel = { pos: stichPos(seat, k), rot: [0, (seat ? -seat.winkel + PI / 2 : 0) * 0.15 + (k - 1) * 0.08, 0], scale: MITTE_SCALE };
      if (!m) {
        m = K.karte(info(x.karte));
        stichGroup.add(m);
        const von = seat ? seatPunkt(seat) : new THREE.Vector3(0, 0.4, 1);
        A.flug(m, ziel, { von: { pos: von, rot: [0.6, 0.4, 0.2], scale: 1 } });
      } else if (!A.aktiv(m)) { m.position.copy(ziel.pos); }
      neu[x.karte] = m;
      K.leuchten(m, 0xffd166, p.stichSieger && p.stichSieger === x.id ? 0.55 : 0);
    });
    // Abgeräumt: Karten fliegen zum Gewinner
    Object.keys(stichMeshes).forEach(k => {
      if (neu[k]) return;
      const m = stichMeshes[k], seat = seatVon[(p.letzterSieger || "")];
      if (!seat) { K.entsorgen(m); stichGroup.remove(m); return; }
      const z = seatPunkt(seat); z.y = 0.05;
      A.flug(m, { pos: z, rot: [PI, 0, 0], scale: 0.6 }, { dauer: 0.4 }).then(() => { stichGroup.remove(m); K.entsorgen(m); });
    });
    stichMeshes = neu;
    stichSig = sig;
  }
}

// Bildschirmpunkt der Tischmitte (für den Einflug der Handkarten).
function mitteScreen() {
  if (!camera) return null;
  const v = new THREE.Vector3(0, SURFACE_Y, 0).project(camera), r = canvas.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}

const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
function tick() {
  requestAnimationFrame(tick);
  const t = (performance.now() - t0) / 1000;
  seats.forEach((s, i) => {
    if (i === 0 || !s.baseQuat) return;
    s.group.position.y = Math.sin(t * 0.9 + s.seed) * 0.01;
    s.group.quaternion.copy(s.baseQuat).multiply(_q.setFromAxisAngle(_up, Math.sin(t * 0.6 + s.seed) * 0.02));
  });
  az += (azTarget - az) * 0.12;
  const horiz = ORBIT_R * Math.cos(ORBIT_EL);
  camera.position.set(horiz * Math.sin(az), ORBIT_TARGET.y + ORBIT_R * Math.sin(ORBIT_EL), ORBIT_TARGET.z + horiz * Math.cos(az));
  camera.lookAt(ORBIT_TARGET);
  A.tick();
  if (canvas.offsetParent !== null) renderer.render(scene, camera);
}

const cv = document.getElementById("table3d");
if (cv) {
  try {
    mount(cv);
    window.Skat3D = { sync, mitteScreen };
    document.body.classList.add("skat-3d");
    window.dispatchEvent(new CustomEvent("skat3d-ready"));
  } catch (e) { console.warn("[skat] 3D nicht verfügbar:", e); }
}
})();
