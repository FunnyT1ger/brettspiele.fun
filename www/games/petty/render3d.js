/* PETTY — 3D-Tisch (three.js r164, ES-Modul). Reine Darstellung.
   Raum, Licht, Tisch, Meeples/Stühle und Namensschilder kommen aus der
   gemeinsamen Vorlage ../../assets/tisch3d/ (window.BFTisch3D) — wie bei Hellhound,
   Durak, LevelUp, Texas Hold'em, Lacuna. Hier nur, was Petty entscheidet:
   Kartenzahl/Opfer auf den Schildern, der/die aktive Spieler, die Fragekarte in der Mitte.

   game.js ruft window.Petty3D.sync({ players, me, playing, opfer, aktiv, frageText }). */
import * as THREE from "../../assets/vendor/three/three.module.min-0.164.1.js";
import { GLTFLoader } from "../../assets/vendor/three/GLTFLoader-0.164.1.js";

const T = window.BFTisch3D.create(THREE, { GLTFLoader, anpassen: {
  filz: { farben: ["#6b2440", "#511a30", "#3c1224"], zeichen: "" }   // Petty-Weinrot
} });

const TABLE = { rx: 1.95, rz: 1.3, topY: 0.72 };
const SEAT_RX = 2.65, SEAT_RZ = 2.0;
const ORBIT_TARGET = new THREE.Vector3(0, 0.62, 0.2);
const ORBIT_R = 3.6, ORBIT_EL = THREE.MathUtils.degToRad(52), ORBIT_AZ_MAX = THREE.MathUtils.degToRad(60);
const ACCENT = "#e07aa3", OPFER = "#ff5a52", AKTIV = "#ffd166";

let renderer, scene, camera, canvas, tableGroup, frageMesh, frageCtx, frageTex, lastFrage = "";
let deckPile, discPile, lastDeckN = -1, lastDisc = "";
const C = window.PettyCards, I = window.BFI18N;
const seats = [];
let az = 0, azTarget = 0, dragX = null, t0 = performance.now();

// Handys (grob zeigend) mit höchstens 1,5× Pixeldichte: weniger GPU-Speicher, seltener Kontextverlust.
const MAX_DPR = matchMedia("(pointer: coarse)").matches ? 1.5 : 2;
function neuerRenderer(cv) {
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  r.setPixelRatio(Math.min(devicePixelRatio || 1, MAX_DPR));
  cv.addEventListener("webglcontextlost", kontextWeg);
  return r;
}
function mount(cv) {
  canvas = cv;
  renderer = neuerRenderer(canvas);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(48, 1, 0.05, 30);
  T.ambiente(scene, renderer, { tischY: TABLE.topY });
  tableGroup = new THREE.Group();
  tableGroup.add(T.tisch(TABLE));
  scene.add(tableGroup);
  frageMesh = baueFragekarte();
  frageMesh.visible = false;
  scene.add(frageMesh);
  deckPile = machePile(); deckPile.group.position.set(-0.52, TABLE.topY + 0.03, 0.55); tableGroup.add(deckPile.group);
  discPile = machePile(); discPile.group.position.set(0.52, TABLE.topY + 0.03, 0.55); discPile.group.visible = false; tableGroup.add(discPile.group);
  new ResizeObserver(onResize).observe(canvas.parentElement);
  onResize();
  canvas.addEventListener("pointerdown", ziehStart);
  window.addEventListener("pointermove", e => {
    if (dragX == null) return;
    azTarget = THREE.MathUtils.clamp(azTarget - (e.clientX - dragX) * 0.005, -ORBIT_AZ_MAX, ORBIT_AZ_MAX);
    dragX = e.clientX;
  });
  window.addEventListener("pointerup", () => { dragX = null; });
  tick();
}
function ziehStart(e) { dragX = e.clientX; }

/* ── WebGL-Kontext verloren (Android/Brave: GPU-Speicher, Hintergrund, Treiber) ──
   Chromium zeigt dann eine weiße Fläche mit Trauer-Symbol. Stattdessen: 2D-Tisch
   (Filz + Stapel als HTML) zeigen und das 3D auf einer frischen Leinwand neu
   aufbauen — Szene bleibt, der neue Renderer lädt alle Texturen selbst neu. */
let ohne3d = false, neuT = null, neuVersuche = 0;
function setze2d(an) {
  ohne3d = an;
  const wrap = document.getElementById("table3d") && document.getElementById("table3d").parentElement;
  if (wrap) wrap.classList.toggle("no3d", an);
  if (an) zeichne2d(); else neuVersuche = 0;
}
function kontextWeg(e) {
  e.preventDefault();          // erlaubt dem Browser die Wiederherstellung
  setze2d(true);
  clearTimeout(neuT);
  neuT = setTimeout(neuAufbauen, 1500);
}
function neuAufbauen() {
  if (!ohne3d) return;
  if (document.hidden) { document.addEventListener("visibilitychange", neuAufbauen, { once: true }); return; }
  if (neuVersuche++ >= 4) return;   // GPU/Browser sperrt WebGL → beim 2D-Tisch bleiben
  try {
    if (!scene) {                     // erster Aufbau war schon gescheitert → ganz neu
      const cv = canvas.cloneNode(false);
      canvas.replaceWith(cv);
      try { mount(cv); } catch (e) { scene = null; throw e; }
      setze2d(false);
      if (letzteDaten) sync(letzteDaten);
      return;
    }
    const alt = canvas, cv = alt.cloneNode(false);
    const r = neuerRenderer(cv);
    if (!r.getContext() || r.getContext().isContextLost()) throw new Error("kein Kontext");
    alt.removeEventListener("pointerdown", ziehStart);
    alt.replaceWith(cv);
    try { renderer.dispose(); } catch (_) {}
    renderer = r; canvas = cv;
    T.ambiente(new THREE.Scene(), renderer, { tischY: TABLE.topY });   // nur Renderer-Einstellungen (Schatten …)
    canvas.addEventListener("pointerdown", ziehStart);
    onResize();
    setze2d(false);
  } catch (err) {
    console.warn("[petty] 3D-Neuaufbau fehlgeschlagen:", err);
    clearTimeout(neuT);
    neuT = setTimeout(neuAufbauen, 4000);
  }
}

/* 2D-Tisch: Nachzieh- und Ablagestapel als HTML (nur sichtbar mit .no3d). */
let letzteDaten = null;
function zeichne2d() {
  const wrap = canvas && canvas.parentElement;
  if (!wrap) return;
  let box = wrap.querySelector(".petty-t2d");
  if (!box) { box = document.createElement("div"); box.className = "petty-t2d"; wrap.insertBefore(box, canvas.nextSibling); }
  const p = letzteDaten;
  if (!ohne3d || !p || !p.playing) { box.innerHTML = ""; return; }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let html = '<div class="petty-t2d-k t2d-deck"><span class="t2d-emo">😈</span><span>' +
    esc(I ? I.t("petty.pile.draw", {}, "Ziehen") : "Ziehen") + '</span><b>' + (p.deckN || 0) + '</b></div>';
  if (p.ablageTop) {
    const lk = C.look(p.ablageTop);
    html += '<div class="petty-t2d-k" style="background:' + lk.farbe.bg + ';color:' + lk.farbe.fg + ';border-color:' + lk.farbe.fg + '">' +
      '<span class="t2d-emo">' + lk.emoji + '</span><span>' + esc(kname(p.ablageTop)) + '</span><b>' + (p.ablageN || 0) + '</b></div>';
  }
  box.innerHTML = html;
}

function onResize() {
  const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 64 : 48;
  camera.updateProjectionMatrix();
}

// Fragekarte: hochkant stehende Karte in der Tischmitte, Text per Canvas-Textur.
function baueFragekarte() {
  const cw = 1024, ch = 640;
  const c = document.createElement("canvas"); c.width = cw; c.height = ch;
  frageCtx = c.getContext("2d");
  frageTex = new THREE.CanvasTexture(c); frageTex.colorSpace = THREE.SRGBColorSpace; frageTex.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(1.0, 0.625);
  const mat = new THREE.MeshBasicMaterial({ map: frageTex, transparent: true });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, TABLE.topY + 0.42, 0.15);
  return m;
}
function zeichneFrage(text) {
  const x = frageCtx, w = 1024, h = 640, r = 44;
  x.clearRect(0, 0, w, h);
  x.fillStyle = "#faf3ea"; roundRect(x, 8, 8, w - 16, h - 16, r); x.fill();
  x.lineWidth = 10; x.strokeStyle = ACCENT; roundRect(x, 8, 8, w - 16, h - 16, r); x.stroke();
  x.fillStyle = ACCENT; x.font = "600 40px Geist, system-ui, sans-serif"; x.textAlign = "center";
  x.fillText("PETTY", w / 2, 92);
  x.fillStyle = "#2a1620"; x.font = "600 54px Geist, system-ui, sans-serif";
  wrapText(x, text, w / 2, 210, w - 160, 70);
  frageTex.needsUpdate = true;
}
function roundRect(x, X, Y, W, H, R) { x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R); x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath(); }
function wrapText(x, text, cx, cy, maxW, lh) {
  const words = String(text).split(/\s+/); let line = "", lines = [];
  for (const wd of words) { const t = line ? line + " " + wd : wd; if (x.measureText(t).width > maxW && line) { lines.push(line); line = wd; } else line = t; }
  if (line) lines.push(line);
  lines = lines.slice(0, 5);
  lines.forEach((ln, i) => x.fillText(ln, cx, cy + i * lh));
}

// Ein flacher Kartenstapel auf dem Filz (Nachzieh- bzw. Ablagestapel).
const PILE_W = 0.5, PILE_H = 0.68;   // ~1,35× eine normale Tischkarte (Regel 14b)
function machePile() {
  const g = new THREE.Group();
  const dicke = new THREE.Mesh(new THREE.BoxGeometry(PILE_W, 0.06, PILE_H),
    new THREE.MeshStandardMaterial({ color: 0x1a0c12, roughness: .9 }));
  dicke.position.y = 0.03; dicke.castShadow = true; g.add(dicke);
  const c = document.createElement("canvas"); c.width = 384; c.height = 512;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(PILE_W, PILE_H), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  top.rotation.x = -Math.PI / 2; top.position.y = 0.061; g.add(top);
  return { group: g, ctx: c.getContext("2d"), tex: tex };
}
function kname(id) {
  if (!id) return "";
  return C && C.istDuell(id) ? (I ? I.t("petty.sym." + id, {}, id) : id) : (I ? I.t("petty.card." + id + ".name", {}, id) : id);
}
function kartenRahmen(x, w, h, bg, fg) {
  x.clearRect(0, 0, w, h);
  x.fillStyle = bg; roundRect(x, 6, 6, w - 12, h - 12, 34); x.fill();
  x.lineWidth = 7; x.strokeStyle = fg; roundRect(x, 6, 6, w - 12, h - 12, 34); x.stroke();
}
function badge(x, w, h, text) {
  x.fillStyle = "rgba(0,0,0,.45)"; roundRect(x, w / 2 - 70, h - 92, 140, 60, 30); x.fill();
  x.fillStyle = "#fff"; x.font = "700 40px Geist, system-ui, sans-serif"; x.textAlign = "center";
  x.fillText(text, w / 2, h - 50);
}
function zeichneDeck(p, n) {
  const x = p.ctx, w = 384, h = 512;
  kartenRahmen(x, w, h, "#5a1f33", "#e07aa3");
  x.fillStyle = "rgba(255,255,255,.08)";
  for (let i = -4; i < 6; i++) { x.save(); x.translate(w / 2, h / 2); x.rotate(i * 0.6); x.fillRect(-10, -h, 20, h * 2); x.restore(); }
  x.fillStyle = "#f6d8e4"; x.textAlign = "center"; x.font = "80px Geist, system-ui, sans-serif"; x.fillText("😈", w / 2, h / 2 - 20);
  x.font = "600 30px Geist, system-ui, sans-serif"; x.fillText((I ? I.t("petty.pile.draw", {}, "Ziehen") : "Ziehen"), w / 2, h / 2 + 50);
  badge(x, w, h, String(n));
  p.tex.needsUpdate = true;
}
function zeichneAblage(p, id, n) {
  const x = p.ctx, w = 384, h = 512, lk = C.look(id);
  kartenRahmen(x, w, h, lk.farbe.bg, lk.farbe.fg);
  x.fillStyle = lk.farbe.fg; x.textAlign = "center";
  x.font = "600 26px Geist, system-ui, sans-serif"; x.globalAlpha = .7;
  x.fillText((I ? I.t("petty.pile.discard", {}, "Ablage") : "Ablage"), w / 2, 60); x.globalAlpha = 1;
  x.font = "140px Geist, system-ui, sans-serif"; x.fillText(lk.emoji, w / 2, 230);
  x.font = "600 34px Geist, system-ui, sans-serif";
  wrapText(x, kname(id), w / 2, 320, w - 60, 40);
  var fl = I ? I.t("petty.card." + id + ".flavor", {}, "") : "";
  if (fl) { x.globalAlpha = .82; x.font = "italic 24px Geist, system-ui, sans-serif"; wrapText(x, fl, w / 2, 372, w - 70, 28); x.globalAlpha = 1; }
  badge(x, w, h, String(n));
  p.tex.needsUpdate = true;
}

function ensureSeats(n) {
  while (seats.length < n) {
    const seat = T.platz(new THREE.Color(T.platzfarben[seats.length % T.platzfarben.length]).getHex());
    seat.seed = Math.random() * 10; seat.label = null; seat.labelSig = "";
    tableGroup.add(seat.group); seats.push(seat);
  }
  while (seats.length > n) tableGroup.remove(seats.pop().group);
  seats.forEach((seat, i) => {
    const a = T.sitzWinkel(i, n);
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

function sync(p) {
  letzteDaten = p;
  if (ohne3d) zeichne2d();
  if (!scene) return;
  const players = p.players || [];
  const n = Math.max(2, players.length);
  ensureSeats(n);
  const meIdx = Math.max(0, players.findIndex(pl => pl.id === p.me));
  const aktiv = p.aktiv || [];
  seats.forEach((seat, li) => {
    const pl = li < players.length ? players[(li + meIdx) % players.length] : null;
    seat.group.visible = !!pl;
    if (!pl) return;
    T.figurSetzen(seat, pl.fig, pl.stuhl);
    const sub = pl.kartenN == null ? "" : (pl.out ? "☠" : "🂠 " + pl.kartenN);
    const farbe = pl.out ? "#777" : (pl.id === p.opfer ? OPFER : (aktiv.indexOf(pl.id) >= 0 ? AKTIV : "#" + seat.hex.toString(16).padStart(6, "0")));
    setLabel(seat, pl.name + (pl.id === p.me ? " •" : ""), sub, farbe);
    if (seat.label) seat.label.visible = pl.id !== p.me;   // eigenes Schild verdeckt sonst den Tisch
    if (seat.meepleGroup) seat.meepleGroup.traverse(o => { if (o.isMesh && o.material) { o.material.transparent = true; o.material.opacity = pl.out ? 0.35 : 1; } });
  });
  // Fragekarte
  if (p.frageText) { if (p.frageText !== lastFrage) { lastFrage = p.frageText; zeichneFrage(p.frageText); } frageMesh.visible = true; }
  else frageMesh.visible = false;
  // Nachzieh- und Ablagestapel
  const spielt = !!p.playing;
  if (spielt && p.deckN !== lastDeckN) { lastDeckN = p.deckN; zeichneDeck(deckPile, p.deckN || 0); }
  deckPile.group.visible = spielt;
  const discSig = spielt && p.ablageTop ? p.ablageTop + "#" + p.ablageN : "";
  if (discSig && discSig !== lastDisc) { lastDisc = discSig; zeichneAblage(discPile, p.ablageTop, p.ablageN || 0); }
  if (!discSig) lastDisc = "";
  discPile.group.visible = !!discSig;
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
  if (frageMesh && frageMesh.visible) { frageMesh.quaternion.copy(camera.quaternion); }   // Billboard
  if (!ohne3d && canvas.offsetParent !== null) renderer.render(scene, camera);
}

const cv = document.getElementById("table3d");
if (cv) {
  try {
    mount(cv);
  } catch (e) {
    console.warn("[petty] 3D nicht verfügbar:", e);
    canvas = canvas || cv; scene = null; setze2d(true);
    neuT = setTimeout(neuAufbauen, 3000);
  }
  // Auch ohne 3D anmelden: sync() füllt dann den 2D-Tisch.
  window.Petty3D = { sync };
  window.dispatchEvent(new CustomEvent("petty3d-ready"));
}
