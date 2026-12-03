/* 3D-Studio von brettspiele.fun — ein bewusst einfacher Modell-Baukasten.
 *
 * Ein Modell besteht aus Grundformen ("Teilen"), die man verschiebt, dreht,
 * skaliert und einfärbt. Gespeichert wird es als .glb im Ordner models/ des
 * gewählten Spiels (Testumgebung); die Bearbeitungsdaten stecken als "extras"
 * in derselben Datei, damit das Studio sie wieder öffnen kann.
 *
 * Dazu kommen hochgeladene Modelle (.glb, z.B. aus Blender) als eigene Teile
 * und "Bewegungen": einfache Schleifen (drehen, hüpfen, wackeln …), die als
 * glTF-Animationen mitgespeichert werden und im Spiel abspielbar sind.
 *
 * three.js liegt selbst gehostet im Repo (MIT, r164) — kein CDN-Abruf. */
import * as THREE from "../../assets/vendor/three/three.module.min-0.164.1.js";
import { OrbitControls } from "../../assets/vendor/three/OrbitControls-0.164.1.js";
import { TransformControls } from "../../assets/vendor/three/TransformControls-0.164.1.js";
import { GLTFExporter } from "../../assets/vendor/three/GLTFExporter-0.164.1.js";
import { GLTFLoader } from "../../assets/vendor/three/GLTFLoader-0.164.1.js";
import { simplify, traceMask } from "../kontur.js?v=20261006";
import { RoomEnvironment } from "../../assets/vendor/three/RoomEnvironment-0.164.1.js";

const SOURCE_KEY = "brettspieleStudio";   // muss zu MODEL_SOURCE_KEY in codeterm.py passen
const MAX_PARTS = 200;
const MAX_MOTIONS = 120;          // Bewegungen je Modell (Charaktere mit Gewandzipfeln brauchen >50; 2026-11-29)
const MIN_SCALE = 0.05;
const SNAP = { move: 0.25, rotate: 15, scale: 0.25 };
const HOME_VIEW = { pos: [4, 3.2, 5], target: [0, 0.6, 0] };

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const GAME = (query.get("game") || "").toLowerCase();
/* Ohne ?game= arbeitet das Studio in der gemeinsamen Modell-Sammlung
   (modelle/<name>.glb) — der normale Fall. Mit ?game= geht es wie früher um
   die Modelle im Ordner eines einzelnen Spiels. */
/* Alte Adressen (?game=<spiel>&model=<name>, aus Lesezeichen und offenen
   Tabs) führen in die Sammlung — dorthin sind die Modelle umgezogen. Der
   Editor am Spielordner bleibt nur mit ?ordner=1 erreichbar. */
const FOLDER_MODE = !!GAME && query.get("ordner") === "1";
const LIB = !GAME;
/* ?von=<spiel>: aus dem Terminal dieses Spiels gekommen — „Terminal" führt dorthin zurück. */
const FROM = /^[a-z0-9_-]{1,64}$/.test(query.get("von") || "") ? query.get("von") : "";
const SCOPE = LIB ? "lib=1" : "game=" + encodeURIComponent(GAME);
const FOLDER = LIB ? "modelle/" : "models/";
const NO_GROUP = "Ohne Gruppe";

function toast(msg, ms) {      // ms: Anzeigedauer; true = ein längerer Hinweis
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.className = "toast"; }, ms === true ? 6000 : ms > 0 ? ms : 2600);
}
function uid() { return Math.random().toString(36).slice(2, 9); }
function round(v, digits) { const f = Math.pow(10, digits); return Math.round(v * f) / f || 0; }
function clamp(v, fallback, min, max) {
  v = Number(v);
  if (!isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

/* ── Formen ──
   Jede Form ist um den Ursprung zentriert und etwa eine Einheit groß; die
   Größe eines Teils ist damit direkt sein Maß in Spielfeldern. */
const SHAPES = {
  box:      { label: "Würfel",   icon: '<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/>',
              make: () => new THREE.BoxGeometry(1, 1, 1) },
  sphere:   { label: "Kugel",    icon: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3.2"/>',
              make: () => new THREE.SphereGeometry(0.5, 24, 16) },
  cylinder: { label: "Zylinder", icon: '<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6"/>',
              make: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 24) },
  cone:     { label: "Kegel",    icon: '<path d="M12 3L5 18c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8z"/>',
              make: () => new THREE.ConeGeometry(0.5, 1, 24) },
  pyramid:  { label: "Pyramide", icon: '<path d="M12 3L3 17l9 4 9-4zM12 3v18"/>',
              make: () => {
                // Vier Segmente ergeben die Pyramide; ohne eigene Normalen je
                // Fläche sähe sie rundgelutscht aus.
                const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).toNonIndexed();
                g.rotateY(Math.PI / 4);
                g.computeVertexNormals();
                return g;
              } },
  roof:     { label: "Dach",     icon: '<path d="M3 17l5-10 13-2-5 10zM3 17l13-2M8 7l8 8"/><path d="M16 15l5-10"/>',
              make: () => {
                const tri = new THREE.Shape();
                tri.moveTo(-0.5, -0.5); tri.lineTo(0.5, -0.5); tri.lineTo(0, 0.5); tri.closePath();
                const g = new THREE.ExtrudeGeometry(tri, { depth: 1, bevelEnabled: false });
                g.translate(0, 0, -0.5);
                return g;
              } },
  torus:    { label: "Ring",     icon: '<ellipse cx="12" cy="12" rx="9" ry="5"/><ellipse cx="12" cy="11.4" rx="4" ry="1.6"/>',
              make: () => new THREE.TorusGeometry(0.38, 0.12, 12, 28).rotateX(Math.PI / 2) },
  capsule:  { label: "Kapsel",   icon: '<rect x="7" y="3" width="10" height="18" rx="5"/>',
              make: () => new THREE.CapsuleGeometry(0.3, 0.4, 5, 16) },
  disc:     { label: "Scheibe",  icon: '<ellipse cx="12" cy="10" rx="9" ry="3.6"/><path d="M3 10v3c0 2 4 3.6 9 3.6s9-1.6 9-3.6v-3"/>',
              make: () => new THREE.CylinderGeometry(0.5, 0.5, 0.15, 24) },
  // Kein Bauteil, sondern eine benannte Stelle am Modell: in der Datei ein
  // leerer Knoten mit diesem Namen, an den das Spiel etwas hängen kann (das
  // Schwert in die Hand, den Hut auf den Kopf). Im Studio eine rosa Marke.
  point:    { label: "Befestigungspunkt", marker: true, icon: '<path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
              make: () => new THREE.OctahedronGeometry(0.11, 0) },
};
const geometryCache = {};
/* `anchor`: Ankerpunkt des Teils in dessen eigenen Maßen. Die Form wird so
   verschoben, dass der Ankerpunkt im Ursprung liegt — um ihn dreht und
   skaliert sich das Teil dann von selbst, im Studio wie später im Spiel. */
function geometry(shape, anchor) {
  const moved = anchor && (anchor[0] || anchor[1] || anchor[2]);
  const key = moved ? shape + "|" + anchor.join(",") : shape;
  if (!geometryCache[key]) {
    const g = moved ? geometry(shape).clone().translate(-anchor[0], -anchor[1], -anchor[2]) : SHAPES[shape].make();
    g.computeBoundingBox();
    geometryCache[key] = g;
  }
  return geometryCache[key];
}

const FINISH = {
  matt:   { roughness: 0.9,  metalness: 0 },
  glanz:  { roughness: 0.25, metalness: 0 },
  metall: { roughness: 0.3,  metalness: 1 },
};
const SWATCHES = ["#d94a3d", "#e8892b", "#e9c53a", "#4caf50", "#2f8fd8", "#6a4fc9", "#d95fa5",
                  "#8a5a36", "#f2ead8", "#9aa3ad", "#2b2f36", "#d4a84f"];

/* ── Fertige Bausteine: mehrere Teile auf einmal ── */
const PRESETS = [
  { label: "♟ Spielfigur", parts: [
    { name: "Fuß",    shape: "cylinder", color: "#d94a3d", finish: "glanz", pos: [0, 0.06, 0], scale: [0.7, 0.12, 0.7] },
    { name: "Körper", shape: "cone",     color: "#d94a3d", finish: "glanz", pos: [0, 0.57, 0], scale: [0.6, 0.9, 0.6] },
    { name: "Kopf",   shape: "sphere",   color: "#d94a3d", finish: "glanz", pos: [0, 1.0, 0],  scale: [0.42, 0.42, 0.42] } ] },
  { label: "🪙 Münze", parts: [
    { name: "Münze",  shape: "cylinder", color: "#d4a84f", finish: "metall", pos: [0, 0.04, 0], scale: [0.6, 0.08, 0.6] } ] },
  { label: "🌲 Baum", parts: [
    { name: "Stamm",       shape: "cylinder", color: "#8a5a36", finish: "matt", pos: [0, 0.25, 0], scale: [0.18, 0.5, 0.18] },
    { name: "Krone unten", shape: "cone",     color: "#3f8f46", finish: "matt", pos: [0, 0.9, 0],  scale: [0.85, 0.8, 0.85] },
    { name: "Krone oben",  shape: "cone",     color: "#4caf50", finish: "matt", pos: [0, 1.35, 0], scale: [0.6, 0.6, 0.6] } ] },
  { label: "🏠 Haus", parts: [
    { name: "Wände", shape: "box",  color: "#f2ead8", finish: "matt", pos: [0, 0.35, 0], scale: [1, 0.7, 1] },
    { name: "Dach",  shape: "roof", color: "#b5443a", finish: "matt", pos: [0, 0.95, 0], scale: [1.15, 0.5, 1.15] } ] },
  { label: "🏰 Turm", parts: [
    { name: "Turm",    shape: "cylinder", color: "#9aa3ad", finish: "matt", pos: [0, 0.6, 0],     scale: [0.7, 1.2, 0.7] },
    { name: "Kranz",   shape: "cylinder", color: "#858e98", finish: "matt", pos: [0, 1.3, 0],     scale: [0.9, 0.2, 0.9] },
    { name: "Zinne 1", shape: "box",      color: "#9aa3ad", finish: "matt", pos: [0.3, 1.5, 0],   scale: [0.2, 0.2, 0.2] },
    { name: "Zinne 2", shape: "box",      color: "#9aa3ad", finish: "matt", pos: [-0.3, 1.5, 0],  scale: [0.2, 0.2, 0.2] },
    { name: "Zinne 3", shape: "box",      color: "#9aa3ad", finish: "matt", pos: [0, 1.5, 0.3],   scale: [0.2, 0.2, 0.2] },
    { name: "Zinne 4", shape: "box",      color: "#9aa3ad", finish: "matt", pos: [0, 1.5, -0.3],  scale: [0.2, 0.2, 0.2] } ] },
  // Arme und Beine hängen mit ihrem Ankerpunkt an Schulter bzw. Hüfte. Die
  // vier Bewegungen namens "Gehen" bilden zusammen EINEN Ablauf.
  { label: "🧍 Figur mit Gelenken", parts: [
    { name: "Körper",      shape: "box",     color: "#2f8fd8", finish: "matt", pos: [0, 0.9, 0],      scale: [0.5, 0.6, 0.3] },
    { name: "Kopf",        shape: "sphere",  color: "#f2c9a0", finish: "matt", pos: [0, 1.4, 0],      scale: [0.36, 0.36, 0.36], anchor: [0, -0.5, 0] },
    { name: "Arm links",   shape: "capsule", color: "#f2c9a0", finish: "matt", pos: [-0.33, 1.15, 0], scale: [0.22, 0.55, 0.22], anchor: [0, 0.5, 0] },
    { name: "Arm rechts",  shape: "capsule", color: "#f2c9a0", finish: "matt", pos: [0.33, 1.15, 0],  scale: [0.22, 0.55, 0.22], anchor: [0, 0.5, 0] },
    { name: "Bein links",  shape: "capsule", color: "#2b2f36", finish: "matt", pos: [-0.13, 0.62, 0], scale: [0.26, 0.62, 0.26], anchor: [0, 0.5, 0] },
    { name: "Bein rechts", shape: "capsule", color: "#2b2f36", finish: "matt", pos: [0.13, 0.62, 0],  scale: [0.26, 0.62, 0.26], anchor: [0, 0.5, 0] } ],
    motions: [
      { type: "rock",  part: "Arm links",   name: "Gehen", axis: "x", amount: 30, duration: 1 },
      { type: "rock",  part: "Arm rechts",  name: "Gehen", axis: "x", amount: 30, duration: 1, reverse: true },
      { type: "rock",  part: "Bein links",  name: "Gehen", axis: "x", amount: 28, duration: 1, reverse: true },
      { type: "rock",  part: "Bein rechts", name: "Gehen", axis: "x", amount: 28, duration: 1 },
      { type: "swing", part: "Arm rechts",  name: "Winken", axis: "z", amount: 140, duration: 1.2 },
      { type: "rock",  part: "Kopf",        name: "Nicken", axis: "x", amount: 12, duration: 1.4 } ] },
  // Türblatt mit Ankerpunkt an der Angel-Kante: es schwingt um diese Kante.
  { label: "🚪 Tür", parts: [
    { name: "Pfosten links",  shape: "box", color: "#8a5a36", finish: "matt", pos: [-0.45, 0.75, 0], scale: [0.1, 1.5, 0.14] },
    { name: "Pfosten rechts", shape: "box", color: "#8a5a36", finish: "matt", pos: [0.45, 0.75, 0],  scale: [0.1, 1.5, 0.14] },
    { name: "Sturz",          shape: "box", color: "#8a5a36", finish: "matt", pos: [0, 1.55, 0],     scale: [1, 0.1, 0.14] },
    { name: "Türblatt",       shape: "box", color: "#b5443a", finish: "glanz", pos: [-0.4, 0.75, 0], scale: [0.8, 1.5, 0.06], anchor: [-0.5, 0, 0] } ],
    motions: [{ type: "swing", part: "Türblatt", name: "Tür schwingt", amount: 100 }] },
  { label: "▦ Spielbrett", parts: [
    { name: "Brett", shape: "box", color: "#2f6b4f", finish: "matt", pos: [0, 0.05, 0], scale: [4, 0.1, 4] } ] },
];

/* ── Bewegungen: fertige Schleifen statt Zeitleiste ──
   Jede Bewegung wird beim Speichern zu EINER glTF-Animation mit ihrem Namen;
   das Spiel spielt sie einzeln oder zusammen ab. */
/* reverse: lässt sich in die andere Richtung drehen/schieben.
   once: läuft einmal und bleibt in der Endstellung stehen (im Spiel mit
   LoopOnce + clampWhenFinished abspielen); die Vorschau hält kurz an und
   beginnt dann von vorn. */
const MOTIONS = {
  spin:   { label: "Drehen (rundherum)",      kind: "Drehen",      axis: "y", duration: 4,   amount: null, reverse: true },
  rock:   { label: "Wackeln (hin und her)",   kind: "Drehen",      axis: "z", duration: 1.2, amount: { label: "Winkel (Grad)", def: 15, min: 1, max: 180, step: 1 }, reverse: true },
  swing:  { label: "Schwingen (auf und zu)",  kind: "Drehen",      axis: "y", duration: 2.4, amount: { label: "Winkel (Grad)", def: 90, min: 1, max: 360, step: 1 }, reverse: true },
  open:   { label: "Aufgehen (einmal)",       kind: "Drehen",      axis: "y", duration: 1.2, amount: { label: "Winkel (Grad)", def: 90, min: 1, max: 360, step: 1 }, reverse: true, once: true },
  move:   { label: "Hin und her",             kind: "Verschieben", axis: "y", duration: 2,   amount: { label: "Weite", def: 0.3, min: 0.01, max: 20, step: 0.05 }, reverse: true },
  slide:  { label: "Schieben (raus und rein)", kind: "Verschieben", axis: "x", duration: 2,  amount: { label: "Weite", def: 0.5, min: 0.01, max: 20, step: 0.05 }, reverse: true },
  bounce: { label: "Hüpfen",                  kind: "Verschieben", axis: null, duration: 0.8, amount: { label: "Höhe", def: 0.4, min: 0.01, max: 20, step: 0.05 } },
  orbit:  { label: "Kreisen",                 kind: "Verschieben", axis: "y", duration: 3,   amount: { label: "Radius", def: 0.3, min: 0.01, max: 20, step: 0.05 }, reverse: true },
  shake:  { label: "Zittern",                 kind: "Verschieben", axis: null, duration: 0.5, amount: { label: "Stärke", def: 0.04, min: 0.005, max: 2, step: 0.005 } },
  pulse:  { label: "Pulsieren",               kind: "Größe",       axis: null, duration: 1.2, amount: { label: "Stärke (%)", def: 15, min: 1, max: 90, step: 1 } },
  grow:   { label: "Erscheinen (einmal)",     kind: "Größe",       axis: null, duration: 0.8, amount: null, once: true },
};
const MOTION_HOLD = 0.8;             // Pause der Vorschau nach einer einmaligen Bewegung
/* Auswahlliste der Bewegungsarten, nach Wirkung gruppiert. */
function motionTypeSelect(value) {
  const sel = document.createElement("select");
  const kinds = [];
  Object.keys(MOTIONS).forEach((k) => { if (!kinds.includes(MOTIONS[k].kind)) kinds.push(MOTIONS[k].kind); });
  kinds.forEach((kind) => {
    const group = document.createElement("optgroup");
    group.label = kind;
    Object.keys(MOTIONS).forEach((k) => {
      if (MOTIONS[k].kind !== kind) return;
      const o = document.createElement("option");
      o.value = k;
      o.textContent = MOTIONS[k].label;
      group.appendChild(o);
    });
    sel.appendChild(group);
  });
  if (value) sel.value = value;
  return sel;
}
const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const AXIS_LABELS = [["x", "X (quer)"], ["y", "Y (senkrecht)"], ["z", "Z (längs)"]];

/* ── Zustand ── */
let renderer, scene, camera, orbit, gizmo, grid, pivot, root;
let parts = [];          // Objekt je Teil (Mesh oder hochgeladenes Modell), in Anlege-Reihenfolge
// Ziel einer Bewegung: "model" | Teil-ID | "g:<Einzelteil-ID>" | "<Teil-ID>#<Knotenpfad>" (Einzelteil eines Uploads)
let motions = [];        // { id, name, type, target, axis, amount, duration }
// Einzelteile aus mehreren Teilen ("Arm" = Oberarm + Unterarm + Hand). Im
// Studio bleiben die Teile nebeneinander liegen; erst für Vorschau und Datei
// entsteht daraus ein eigener Knoten am Ankerpunkt, an dem die Mitglieder hängen.
let groups = [];         // { id, name, members: [Teil-IDs], anchor: [x, y, z] }
const nodeOrigin = new WeakMap();   // Knoten eines Uploads → wie weit sein Ankerpunkt versetzt wurde
let anchorMark = null;   // sichtbare Marke am Ankerpunkt
let anchorHandle = null; // unsichtbarer Griff, an dem der Ankerpunkt gezogen wird
const pivotStart = new THREE.Matrix4();
let groupNodes = null;   // nur während der Vorschau: Einzelteil-ID → Knoten
let rootPoses = [];
// Hochgeladene Modelle sind keine Daten, die sich in den Verlauf schreiben
// lassen — die Objekte bleiben hier liegen, Rückgängig hängt sie nur wieder ein.
const imports = new Map();       // Teil-ID → Objekt
const importClips = new Map();   // Teil-ID → mitgebrachte Animationen
// Einzelteile hochgeladener Modelle lassen sich umfärben, ausblenden und
// verschieben. Der Verlauf merkt sich dafür nur die ABWEICHUNG vom
// Ausgangszustand ("edits"), nicht das Modell selbst.
const nodeBase = new WeakMap();  // Knoten → Ausgangszustand { c, v, t }
const touched = new Map();       // Teil-ID → Set der Knoten, die abweichen könnten
let subNode = null;              // angewähltes Einzelteil im ausgewählten Upload
let cut = null;                  // läuft "Stück abtrennen": { node, topo, tris: Set, overlay }
let foreignName = "";            // geöffnete Datei, die nicht aus dem Studio stammt
let mixer = null;        // läuft nur während der Vorschau
let playKeys = new Set();
let baseState = [];
const clock = new THREE.Clock();
let maxBytes = 0;
let gameBase = "";       // Adresse des Spiels in der Testumgebung
let grabThree = null;    // three.js des laufenden Spiels (anderes Fenster, andere Fassung)
let grabTimer = null;
let grabTries = 0;
let selected = [];       // Teilmenge von parts
let helpers = [];        // Auswahlrahmen
let tool = "translate";
let snapOn = true;
let multiOn = false;
let lastColor = "#d4a84f";
let models = [];         // Liste vom Server
let currentName = "";    // Dateiname (ohne .glb) des geladenen Modells, "" = neu
let savedState = "";     // Vergleichsstand für "ungespeicherte Änderungen"
let history = [];
let historyAt = -1;
let renderQueued = false;
let pivotScaleStart = 1;
let busy = false;

/* ── Server ── */
async function api(path, opts) {
  const r = await fetch(path, Object.assign({ credentials: "same-origin", cache: "no-store" }, opts));
  let d = {};
  try { d = await r.json(); } catch (e) { /* kein JSON (z.B. nginx-Fehlerseite) */ }
  if (!r.ok) throw Object.assign(new Error(d.error || ("http_" + r.status)), { status: r.status, data: d });
  return d;
}
function putModel(name, kind, body, isNew) {
  const q = SCOPE + "&name=" + encodeURIComponent(name) + "&kind=" + kind + (isNew ? "&new=1" : "")
    + (LIB && kind === "glb" ? "&group=" + encodeURIComponent(groupField()) : "");
  return api("/ws/terminal/model/save?" + q, {
    method: "POST", headers: { "Content-Type": "application/octet-stream" }, body,
  });
}
const ERRORS = {
  not_authorized: "Du bist nicht mehr angemeldet – bitte neu einloggen.",
  twofa_required: "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten.",
  game_denied: "Für dieses Spiel hast du keine Rechte.",
  model_denied: "Dieses Modell hat jemand anderes angelegt – du kannst es benutzen, aber nicht ändern. Gib ihm zum Speichern einen eigenen Namen.",
  game_archived: "Das Spiel ist archiviert.",
  busy: "Gerade läuft schon ein Deploy – bitte gleich noch einmal versuchen.",
  deploy_failed: "Live stellen hat nicht geklappt – die Live-Fassung ist unverändert.",
  game_missing: "Das Spiel gibt es nicht (mehr).",
  too_many_models: LIB ? "Die Sammlung ist voll – bitte ein Modell löschen." : "Dieses Spiel hat schon die Höchstzahl an Modellen – bitte eines löschen.",
  too_large: "Das Modell ist zu groß.",
  no_space: "Auf dem Server ist kein Platz mehr.",
  http_413: "Das Modell ist zu groß.",
};
function errorText(e) { return ERRORS[e && e.message] || "Hat nicht geklappt (" + ((e && e.message) || "Fehler") + ")"; }

/* ── Dokument ⇄ Szene ── */
function slugify(text) {
  return String(text || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}
const isImport = (m) => m.userData.shape === "import";
const isPoint = (m) => !!(SHAPES[m.userData.shape] && SHAPES[m.userData.shape].marker);
/* "Fest verbunden mit": Kennung eines anderen Teils oder "<Teil>#<Knotenpfad>"
   (Einzelteil oder Knochen in einem hochgeladenen Modell). Ob es das Ziel gibt,
   zeigt sich erst, wenn alle Teile da sind (followInfo). */
function cleanFollow(raw) { return /^[a-z0-9]{1,16}(#\d+(\/\d+)*)?$/.test(raw || "") ? raw : ""; }
function cleanPart(raw) {
  if (!raw) return null;
  const vec = (v, fallback, min, max) => [0, 1, 2].map((i) => clamp(Array.isArray(v) ? v[i] : NaN, fallback, min, max));
  if (raw.shape === "import") {
    if (!imports.has(raw.id)) return null;      // Objekt fehlt (z.B. beschädigte Datei)
    return {
      id: raw.id, name: String(raw.name || "Modell").slice(0, 40), shape: "import",
      pos: vec(raw.pos, 0, -100000, 100000), rot: vec(raw.rot, 0, -360, 360),
      scale: vec(raw.scale, 1, 0.0001, 100000), hidden: !!raw.hidden, edits: cleanEdits(raw.edits), follow: cleanFollow(raw.follow),
    };
  }
  if (!SHAPES[raw.shape]) return null;
  return {
    follow: cleanFollow(raw.follow),
    id: /^[a-z0-9]{1,16}$/.test(raw.id || "") ? raw.id : uid(),
    name: String(raw.name || SHAPES[raw.shape].label).slice(0, 40),
    shape: raw.shape,
    color: /^#[0-9a-f]{6}$/i.test(raw.color || "") ? raw.color.toLowerCase() : "#d4a84f",
    finish: FINISH[raw.finish] ? raw.finish : "matt",
    pos: vec(raw.pos, 0, -100, 100),
    rot: vec(raw.rot, 0, -360, 360),
    scale: SHAPES[raw.shape].marker ? [1, 1, 1] : vec(raw.scale, 1, MIN_SCALE, 100),
    hidden: !!raw.hidden,
    anchor: vec(raw.anchor, 0, -50, 50).map((v) => round(v, 4)),
  };
}
function makePart(p) {
  let m;
  if (p.shape === "import") {
    m = imports.get(p.id);
    applyEdits(m, p.edits);
  } else {
    const marker = SHAPES[p.shape].marker;
    const mat = marker
      ? new THREE.MeshBasicMaterial({ color: 0xff4fa3, depthTest: false, transparent: true, opacity: 0.9 })   // immer sichtbar, auch im Modell
      : new THREE.MeshStandardMaterial({ color: p.color });
    if (!marker) Object.assign(mat, FINISH[p.finish]);
    m = new THREE.Mesh(geometry(p.shape, p.anchor), mat);
    if (marker) m.renderOrder = 5;
    m.userData = { id: p.id, shape: p.shape, finish: p.finish, anchor: p.anchor };
  }
  m.userData.follow = p.follow || "";
  m.name = p.name;
  m.position.fromArray(p.pos);
  m.rotation.set(...p.rot.map(THREE.MathUtils.degToRad));
  m.scale.fromArray(p.scale);
  m.visible = !p.hidden;
  return m;
}
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
/* Immer über die Welt-Matrix: bei einer Mehrfachauswahl hängen die Teile
   vorübergehend an einem gemeinsamen Griffpunkt (pivot). */
function partData(m) {
  m.updateWorldMatrix(true, false);
  m.matrixWorld.decompose(_p, _q, _s);
  _e.setFromQuaternion(_q, "XYZ");
  const out = {
    id: m.userData.id, name: m.name, shape: m.userData.shape,
    pos: [round(_p.x, 3), round(_p.y, 3), round(_p.z, 3)],
    rot: [_e.x, _e.y, _e.z].map((r) => round(THREE.MathUtils.radToDeg(r), 2)),
    scale: [round(_s.x, 3), round(_s.y, 3), round(_s.z, 3)],
  };
  if (m.userData.follow) out.follow = m.userData.follow;
  if (!isImport(m)) {
    if (!isPoint(m)) {
      out.color = "#" + m.material.color.getHexString();
      out.finish = m.userData.finish;
    }
    const a = m.userData.anchor;
    if (a && (a[0] || a[1] || a[2])) out.anchor = a;
  } else {
    const edits = importEdits(m);
    if (edits) out.edits = edits;
  }
  if (!m.visible) out.hidden = true;
  return out;
}
function serializeParts() { return parts.map(partData); }

/* ── Einzelteile hochgeladener Modelle ── */
function materialsOf(n) { return n.isMesh ? (Array.isArray(n.material) ? n.material : [n.material]) : []; }
function colorsOf(n) { return materialsOf(n).map((m) => (m && m.color ? "#" + m.color.getHexString() : "")); }
function poseOf(n) { return n.position.toArray().concat(n.quaternion.toArray(), n.scale.toArray()).map((v) => round(v, 5)); }
function setPose(n, t) { n.position.fromArray(t, 0); n.quaternion.fromArray(t, 3); n.scale.fromArray(t, 7); }
/* Nimmt ein hochgeladenes Modell in die Verwaltung: jedes Netz bekommt sein
   eigenes Material (sonst färbt man beim Umfärben eines Teils alle mit, die
   sich das Material teilen), und der jetzige Zustand gilt als Ausgangszustand. */
function registerImport(id, w) {
  w.userData = { id, shape: "import", studioPart: id };
  imports.set(id, w);
  touched.set(id, new Set());
  w.traverse((n) => {
    if (n === w) return;
    if (n.isMesh) n.material = Array.isArray(n.material) ? n.material.map((m) => m.clone()) : n.material.clone();
    nodeBase.set(n, { c: colorsOf(n), v: n.visible, t: poseOf(n), g: n.isMesh ? n.geometry : null });
  });
}
function nodeKey(w, n) {
  const path = [];
  for (let o = n; o && o !== w; o = o.parent) path.unshift(o.parent.children.indexOf(o));
  return path.join("/");
}
function nodeByKey(w, key) {
  let o = w;
  for (const i of key.split("/")) { o = o.children[+i]; if (!o) return null; }
  return o;
}
function resetNode(n) {
  const b = nodeBase.get(n);
  if (!b) return;
  materialsOf(n).forEach((m, i) => { if (m && m.color && b.c[i]) m.color.set(b.c[i]); });
  n.visible = b.v;
  setPose(n, b.t);
  if (b.g && n.geometry !== b.g) { n.geometry.dispose(); n.geometry = b.g; }
  nodeOrigin.delete(n);
}
function cleanEdits(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  Object.keys(raw).slice(0, 2000).forEach((key) => {
    if (!/^\d+(\/\d+)*$/.test(key)) return;
    const e = raw[key] || {}, c = {};
    if (/^#[0-9a-f]{6}$/i.test(e.c || "")) c.c = e.c;
    if ("h" in e) c.h = !!e.h;
    if (Array.isArray(e.t) && e.t.length === 10 && e.t.every(Number.isFinite)) c.t = e.t;
    if (Array.isArray(e.o) && e.o.length === 3 && e.o.every(Number.isFinite)) c.o = e.o;
    out[key] = c;
  });
  return out;
}
function importEdits(w) {
  const out = {};
  (touched.get(w.userData.id) || []).forEach((n) => {
    const b = nodeBase.get(n);
    if (!b || !isInside(n, w)) return;
    const e = {};
    if (colorsOf(n).join() !== b.c.join()) e.c = colorsOf(n)[0];
    if (n.visible !== b.v) e.h = !n.visible;
    const t = poseOf(n);
    if (t.join() !== b.t.join()) e.t = t;
    const o = nodeOrigin.get(n);
    if (o && o.lengthSq() > 1e-10) e.o = o.toArray().map((v) => round(v, 5));
    if (Object.keys(e).length) out[nodeKey(w, n)] = e;
  });
  return Object.keys(out).length ? out : null;
}
function applyEdits(w, edits) {
  const set = touched.get(w.userData.id);
  set.forEach(resetNode);
  set.clear();
  Object.keys(edits || {}).forEach((key) => {
    const n = nodeByKey(w, key), e = edits[key];
    if (!n || !nodeBase.has(n)) return;
    if (e.c) materialsOf(n).forEach((m) => { if (m && m.color) m.color.set(e.c); });
    if ("h" in e) n.visible = !e.h;
    if (e.t) setPose(n, e.t);
    if (e.o && nodeBase.get(n).g) {
      n.geometry = nodeBase.get(n).g.clone().translate(-e.o[0], -e.o[1], -e.o[2]);
      nodeOrigin.set(n, new THREE.Vector3().fromArray(e.o));
    }
    set.add(n);
  });
}
function selectSub(n) {
  if (cut && cut.node !== n) cutEnd();
  subNode = n;
  touched.get(selected[0].userData.id).add(n);
  attachGizmo();
  refresh();
}

/* ── Stück aus einem Einzelteil herauslösen ──
   In vielen Modellen ist alles ein einziges Netz: der Hut gehört zum Kopf, das
   Schwert zur Hand. Hier lässt sich ein Stück davon anklicken und abtrennen —
   danach ist es ein Einzelteil wie jedes andere (umfärben, ausblenden,
   verschieben, eigener Ankerpunkt, eigene Bewegung). Markiert wird, was mit
   dem angeklickten Dreieck zusammenhängt; mit einer Kanten-Grenze endet die
   Markierung an Knicken, auch wenn das Netz dort durchgeht. */
const CUT_MAX_TRIANGLES = 600000;
function triangleIndex(geo) {
  if (geo.index) return geo.index.array;
  const n = geo.attributes.position.count, a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[i] = i;
  return a;
}
function meshTopology(geo) {
  const pos = geo.attributes.position, index = triangleIndex(geo), triCount = Math.floor(index.length / 3);
  // Ecken, die am selben Ort liegen, gelten als eine — Netze sind an Kanten
  // mit eigener Normale oder eigenem Bildausschnitt fast immer aufgetrennt.
  if (!geo.boundingBox) geo.computeBoundingBox();
  const size = geo.boundingBox.getSize(new THREE.Vector3());
  const eps = Math.max(size.x, size.y, size.z, 1e-9) * 1e-5;
  const ids = new Map(), weld = new Uint32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const key = Math.round(pos.getX(i) / eps) + "," + Math.round(pos.getY(i) / eps) + "," + Math.round(pos.getZ(i) / eps);
    let id = ids.get(key);
    if (id === undefined) { id = ids.size; ids.set(key, id); }
    weld[i] = id;
  }
  const normals = new Float32Array(triCount * 3), near = new Array(triCount), edges = new Map(), span = ids.size;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < triCount; t++) {
    near[t] = [];
    const v = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
    a.fromBufferAttribute(pos, v[0]); b.fromBufferAttribute(pos, v[1]); c.fromBufferAttribute(pos, v[2]);
    b.sub(a); c.sub(a); b.cross(c).normalize();
    normals[t * 3] = b.x; normals[t * 3 + 1] = b.y; normals[t * 3 + 2] = b.z;
    for (let e = 0; e < 3; e++) {
      const p = weld[v[e]], q = weld[v[(e + 1) % 3]];
      if (p === q) continue;
      const key = p < q ? p * span + q : q * span + p, others = edges.get(key);
      if (!others) { edges.set(key, [t]); continue; }
      others.forEach((o) => { near[o].push(t); near[t].push(o); });
      others.push(t);
    }
  }
  return { triCount, near, normals };
}
/* Alle Dreiecke, die mit `seed` zusammenhängen. Unter 180° endet die
   Ausbreitung an jeder Kante, die schärfer geknickt ist als `limit` Grad. */
function growRegion(topo, seed, limit) {
  const cos = limit >= 180 ? -2 : Math.cos(THREE.MathUtils.degToRad(limit)), n = topo.normals;
  const seen = new Set([seed]), stack = [seed];
  while (stack.length) {
    const t = stack.pop();
    for (const o of topo.near[t]) {
      if (seen.has(o)) continue;
      if (n[t * 3] * n[o * 3] + n[t * 3 + 1] * n[o * 3 + 1] + n[t * 3 + 2] * n[o * 3 + 2] < cos) continue;
      seen.add(o);
      stack.push(o);
    }
  }
  return seen;
}
/* Neue Form nur aus den Dreiecken `tris` — mit allem, was an ihren Ecken
   hängt (Normalen, Bildausschnitt, Farben, Skelett-Gewichte, Verformungen). */
function subGeometry(geo, tris) {
  const index = triangleIndex(geo), map = new Map(), verts = [], out = new Uint32Array(tris.length * 3);
  tris.forEach((t, k) => {
    for (let c = 0; c < 3; c++) {
      const v = index[t * 3 + c];
      let n = map.get(v);
      if (n === undefined) { n = verts.length; map.set(v, n); verts.push(v); }
      out[k * 3 + c] = n;
    }
  });
  const take = (attr) => {
    const packed = attr.isInterleavedBufferAttribute, src = packed ? attr.data.array : attr.array, size = attr.itemSize;
    const data = new src.constructor(verts.length * size);
    for (let i = 0; i < verts.length; i++) {
      const from = packed ? verts[i] * attr.data.stride + attr.offset : verts[i] * size;
      for (let c = 0; c < size; c++) data[i * size + c] = src[from + c];
    }
    return new THREE.BufferAttribute(data, size, attr.normalized);
  };
  const g = new THREE.BufferGeometry();
  Object.keys(geo.attributes).forEach((name) => g.setAttribute(name, take(geo.attributes[name])));
  Object.keys(geo.morphAttributes).forEach((name) => { g.morphAttributes[name] = geo.morphAttributes[name].map(take); });
  g.morphTargetsRelative = geo.morphTargetsRelative;
  g.setIndex(new THREE.BufferAttribute(verts.length > 65535 ? out : new Uint16Array(out), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
/* Ein Netz derselben Art wie `n` (mit Skelett, mit Verformungen) aus anderer Form. */
function meshLike(n, geo, material) {
  let m;
  if (n.isSkinnedMesh) {
    m = new THREE.SkinnedMesh(geo, material);
    m.bindMode = n.bindMode;
    m.bind(n.skeleton, n.bindMatrix);
  } else m = new THREE.Mesh(geo, material);
  if (n.morphTargetInfluences && m.morphTargetInfluences) n.morphTargetInfluences.forEach((v, i) => { m.morphTargetInfluences[i] = v; });
  return m;
}
function cutShow() {
  if (cut.overlay) { scene.remove(cut.overlay); cut.overlay.geometry.dispose(); cut.overlay = null; }
  if (cut.tris.size) {
    const o = meshLike(cut.node, subGeometry(cut.node.geometry, Array.from(cut.tris)),
      new THREE.MeshBasicMaterial({ color: 0xff4fa3, transparent: true, opacity: 0.72, depthTest: false }));
    o.renderOrder = 6;
    o.raycast = () => {};
    cut.node.updateWorldMatrix(true, false);
    o.matrixAutoUpdate = false;
    o.matrix.copy(cut.node.matrixWorld);
    scene.add(o);
    cut.overlay = o;
  }
  const share = Math.round(cut.tris.size / cut.topo.triCount * 100);
  $("cutCount").textContent = cut.tris.size ? cut.tris.size + " von " + cut.topo.triCount + " Flächen markiert (" + share + " %)" : "noch nichts markiert";
  $("btnCutApply").disabled = !cut.tris.size || cut.tris.size >= cut.topo.triCount;
  updateMarkInfo();
  requestRender();
}
function cutStart() {
  const n = subNode;
  if (!n || !n.isMesh || mixer) return;
  if (Array.isArray(n.material) && n.material.length > 1) { toast("Dieses Einzelteil hat mehrere Materialien – bitte das Modell erst speichern und wieder öffnen, dann ist es je Material ein eigenes Einzelteil", true); return; }
  if (Math.floor(triangleIndex(n.geometry).length / 3) > CUT_MAX_TRIANGLES) { toast("Dieses Einzelteil ist dafür zu fein aufgelöst", true); return; }
  cut = { node: n, topo: meshTopology(n.geometry), tris: new Set(), overlay: null };
  attachGizmo();
  refresh();
  cutShow();
}
function cutEnd() {
  knifeEnd();
  if (!cut) return;
  if (cut.overlay) { scene.remove(cut.overlay); cut.overlay.geometry.dispose(); }
  cut = null;
}
/* Klick auf Dreieck `face`: sein Stück dazunehmen — oder wieder herausnehmen,
   wenn es schon markiert ist. */
function cutToggle(face) {
  if (!cut || face == null || face >= cut.topo.triCount) return;
  const region = growRegion(cut.topo, face, +$("cutAngle").value);
  const drop = cut.tris.has(face);
  region.forEach((t) => { if (drop) cut.tris.delete(t); else cut.tris.add(t); });
  if (!drop && region.size >= cut.topo.triCount) toast("Hier hängt alles zusammen – stelle „Endet an Kanten“ kleiner, dann hört die Markierung an Knicken auf", true);
  cutShow();
}
function cutApply() {
  if (!cut || !cut.tris.size || cut.tris.size >= cut.topo.triCount) return;
  const n = cut.node, w = selected[0], geo = n.geometry, base = nodeBase.get(n);
  const inside = Array.from(cut.tris).sort((x, y) => x - y), rest = [];
  for (let t = 0; t < cut.topo.triCount; t++) if (!cut.tris.has(t)) rest.push(t);
  const material = Array.isArray(n.material) ? n.material[0] : n.material;
  const piece = meshLike(n, subGeometry(geo, inside), material.clone());
  const names = new Set(n.parent.children.map((c) => c.name));
  let name = (n.name || "Einzelteil") + " – Stück";
  for (let i = 2; names.has(name) && i < 999; i++) name = (n.name || "Einzelteil") + " – Stück " + i;
  piece.name = name.slice(0, 60);
  piece.position.copy(n.position); piece.quaternion.copy(n.quaternion); piece.scale.copy(n.scale);
  piece.castShadow = n.castShadow; piece.receiveShadow = n.receiveShadow; piece.frustumCulled = n.frustumCulled;
  n.parent.add(piece);               // hinten angehängt: die Pfade aller anderen Einzelteile bleiben gültig
  // Der jetzige Stand ist ab hier der Ausgangszustand beider Hälften.
  n.geometry = subGeometry(geo, rest);
  if (base) {
    if (base.g && base.g !== geo) base.g.dispose();
    base.g = n.geometry;
  }
  geo.dispose();
  nodeOrigin.delete(n);
  nodeBase.set(piece, { c: colorsOf(piece), v: true, t: poseOf(piece), g: piece.geometry });
  cutEnd();
  selectSub(piece);
  // Die Form selbst steht nicht im Verlauf — er beginnt hier neu, sonst ließe
  // sich auf einen Stand zurückgehen, zu dem das Modell nicht mehr passt.
  resetHistory();
  savedState = "";
  refresh();
  toast("Abgetrennt: „" + piece.name + "“ ist jetzt ein eigenes Einzelteil (Rückgängig beginnt hier neu)", true);
}

/* ── Einzelteil als eigenes Teil herauslösen ──
   Ein Einzelteil (ein Torflügel, ein Arm, ein abgetrenntes Stück) verlässt
   das hochgeladene Modell und steht danach als eigenes Teil in der Liste —
   frei verschiebbar, löschbar, woanders festzumachen. Im Raum bleibt es, wo
   es war. */
function detachSub() {
  const n = subNode, w = selected[0];
  if (!n || !w || !isImport(w) || mixer) return;
  if (!roomFor(1)) return;
  let bones = false, inside = 0, total = 0;
  n.traverse((o) => { bones = bones || !!o.isSkinnedMesh || !!o.isBone; if (o.isMesh) inside++; });
  w.traverse((o) => { if (o.isMesh) total++; });
  if (bones) { toast("Teile mit Skelett lassen sich nicht herauslösen – sie hängen an den Knochen des Modells", true); return; }
  if (inside >= total) { toast("Das ist schon das ganze Modell – da gibt es nichts herauszulösen"); return; }
  cutEnd();
  // Bewegungen und Verbindungen, die auf Einzelteile dieses Modells zeigen,
  // merken sich einen Pfad — der stimmt gleich nicht mehr.
  const refs = [];
  const note = (target, set) => { const info = targetInfo(target); if (info && info.kind === "node" && info.part === w) refs.push({ node: info.node, set }); };
  motions.forEach((mo) => note(mo.target, (v) => { mo.target = v; }));
  parts.forEach((m) => { if (m.userData.follow) note(m.userData.follow, (v) => { m.userData.follow = v; }); });
  const id = uid(), wrapper = new THREE.Group();
  n.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(n);
  root.add(wrapper);
  if (!box.isEmpty()) wrapper.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);   // Ursprung unten in der Mitte, wie bei jedem Upload
  wrapper.updateMatrixWorld(true);
  const gone = new Set();
  n.traverse((o) => { gone.add(o); nodeOrigin.delete(o); });
  const set = touched.get(w.userData.id);
  gone.forEach((o) => set.delete(o));
  wrapper.attach(n);                       // behält die Lage im Raum
  wrapper.name = uniqueName(n.name || "Einzelteil");
  registerImport(id, wrapper);             // der jetzige Stand ist sein Ausgangszustand
  importClips.set(id, []);
  parts.push(wrapper);
  refs.forEach((r) => r.set(gone.has(r.node) ? id + "#" + nodeKey(wrapper, r.node) : w.userData.id + "#" + nodeKey(w, r.node)));
  pruneGroups();
  select([wrapper]);
  resetHistory();                          // die Pfade früherer Stände passen nicht mehr zum Modell
  savedState = "";
  refresh();
  toast("Herausgelöst: „" + wrapper.name + "“ ist jetzt ein eigenes Teil (Rückgängig beginnt hier neu)", true);
}

/* ── Einzelteile aus mehreren Teilen ── */
/* Solange eine Mehrfachauswahl am Griffpunkt hängt, hat sie sich gegenüber dem
   Moment des Auswählens um diese Abbildung bewegt. */
function pivotDelta() {
  if (!pivot.children.length) return null;
  pivot.updateMatrix();
  return new THREE.Matrix4().copy(pivot.matrix).multiply(new THREE.Matrix4().copy(pivotStart).invert());
}
const inPivot = (g) => g.members.every((id) => pivot.children.some((c) => c.userData.id === id));
/* Ankerpunkt eines Einzelteils, wie er JETZT liegt: wird das ganze Einzelteil
   gerade verschoben, wandert er mit. */
function groupAnchor(g) {
  const d = inPivot(g) ? pivotDelta() : null;
  const v = new THREE.Vector3().fromArray(g.anchor);
  return (d ? v.applyMatrix4(d) : v).toArray().map((x) => round(x, 3));
}
function setGroupAnchor(g, point) {
  const d = inPivot(g) ? pivotDelta() : null;
  g.anchor = (d ? point.clone().applyMatrix4(d.invert()) : point).toArray().map((x) => round(x, 4));
}
function serializeGroups() {
  return groups.map((g) => ({ id: g.id, name: g.name, members: g.members.slice(), anchor: groupAnchor(g) }));
}
function activeGroup() {
  if (selected.length < 2) return null;
  const ids = selected.map((m) => m.userData.id);
  return groups.find((g) => g.members.length === ids.length && g.members.every((id) => ids.includes(id))) || null;
}
const groupOf = (m) => groups.find((g) => g.members.includes(m.userData.id)) || null;
/* ── Fest verbunden ──
   Ein Teil kann an einem anderen Teil hängen oder an einem Einzelteil bzw.
   Knochen eines hochgeladenen Modells: der Hut am Kopf, das Schwert in der
   Hand. Im Studio bleiben alle Teile nebeneinander liegen (wie bei den
   Einzelteilen); erst für Vorschau und Datei wird das Teil unter sein Ziel
   gehängt — und macht dann jede Bewegung des Ziels mit. */
function followInfo(m) {
  if (!m.userData.follow) return null;
  const info = targetInfo(m.userData.follow);
  if (!info || (info.kind !== "part" && info.kind !== "node") || info.part === m) return null;
  // Keine Kreise: A hängt an B, B an A.
  const seen = new Set([m]);
  for (let p = info.part; p;) {
    if (seen.has(p)) return null;
    seen.add(p);
    const next = p.userData.follow ? targetInfo(p.userData.follow) : null;
    p = next && (next.kind === "part" || next.kind === "node") ? next.part : null;
  }
  return info;
}
function pruneFollows() {
  parts.forEach((m) => { if (m.userData.follow && !followInfo(m)) m.userData.follow = ""; });
}
/* Mögliche Ziele für `m`: jedes andere Teil, bei hochgeladenen Modellen auch
   deren benannte Einzelteile und Knochen. */
function followOptions(m) {
  const out = [["", "– nichts, steht für sich –"]];
  const keep = m.userData.follow;
  parts.forEach((p) => {
    if (p === m || isPoint(p)) return;
    m.userData.follow = p.userData.id;                 // probeweise: ergäbe das einen Kreis?
    if (!followInfo(m)) return;
    out.push([p.userData.id, p.name]);
    if (!isImport(p)) return;
    const nodes = [];
    p.traverse((n) => { if (n !== p && (n.isMesh || n.isBone) && n.name) nodes.push(n); });
    nodes.slice(0, 80).forEach((n) => out.push([p.userData.id + "#" + nodeKey(p, n), "  ↳ " + p.name + " › " + n.name + (n.isBone ? " (Knochen)" : "")]));
  });
  m.userData.follow = keep;
  if (keep && !out.some((o) => o[0] === keep)) { const info = followInfo(m); if (info) out.push([keep, "  ↳ " + info.label]); }
  return out;
}
function setFollow(m, target) {
  m.userData.follow = cleanFollow(target);
  if (m.userData.follow && !followInfo(m)) m.userData.follow = "";
  // Entweder Mitglied eines Einzelteils oder an etwas festgemacht — nicht beides.
  if (m.userData.follow) groups.forEach((g) => { g.members = g.members.filter((id) => id !== m.userData.id); });
  pruneGroups();
  commit();
}
/* Für Vorschau und Datei: jedes fest verbundene Teil unter sein Ziel hängen.
   `nodeFor(teil)` und `targetFor(info)` liefern die Knoten, die dort gelten
   (null = gibt es dort nicht, z.B. ausgeblendet). Die Lage im Raum bleibt. */
function hangFollowers(nodeFor, targetFor) {
  const hung = [];
  parts.forEach((m) => {
    const info = followInfo(m), node = info && nodeFor(m), target = info && node && targetFor(info);
    if (!target || target === node) return;
    target.attach(node);
    hung.push({ m, node, info });
  });
  return hung;
}
/* Nach jedem Löschen/Umordnen: verwaiste Mitglieder, zu kleine Einzelteile
   und Bewegungen ohne Ziel aufräumen. */
function pruneGroups() {
  pruneFollows();
  const ids = new Set(parts.map((m) => m.userData.id));
  groups.forEach((g) => { g.members = g.members.filter((id) => ids.has(id)); });
  groups = groups.filter((g) => g.members.length >= 2);
  motions = motions.filter((mo) => targetInfo(mo.target));
}
function cleanGroup(raw) {
  if (!raw || !Array.isArray(raw.members)) return null;
  const ids = new Set(parts.map((m) => m.userData.id));
  const taken = new Set(groups.flatMap((g) => g.members));
  const members = Array.from(new Set(raw.members.filter((id) => ids.has(id) && !taken.has(id))));
  if (members.length < 2) return null;
  return {
    id: /^[a-z0-9]{1,16}$/.test(raw.id || "") ? raw.id : uid(),
    name: String(raw.name || "Einzelteil").slice(0, 40),
    members,
    anchor: [0, 1, 2].map((i) => clamp(Array.isArray(raw.anchor) ? raw.anchor[i] : NaN, 0, -100000, 100000)),
  };
}
function makeGroup() {
  if (selected.length < 2) return;
  const ids = selected.map((m) => m.userData.id);
  groups.forEach((g) => { g.members = g.members.filter((id) => !ids.includes(id)); });   // jedes Teil gehört zu höchstens einem
  const box = unionBox(selected);
  const g = { id: uid(), name: uniqueName("Einzelteil"), members: ids, anchor: [0, 0, 0] };
  groups.push(g);
  setGroupAnchor(g, new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2));
  pruneGroups();
  commit();
  toast("Zusammengefasst – das Einzelteil lässt sich als Ganzes bewegen und bekommt einen eigenen Ankerpunkt");
}
function dissolveGroup(g) {
  groups = groups.filter((x) => x !== g);
  pruneGroups();
  commit();
}

/* ── Ankerpunkte ──
   Der Ankerpunkt ist der Punkt, um den sich etwas dreht und von dem aus es
   wächst: die Schulter eines Arms, das Scharnier einer Tür, die Radnabe. */
function anchorTarget() {
  if (subNode) return { obj: subNode };
  const g = activeGroup();
  if (g) return { group: g };
  if (selected.length === 1) return { obj: selected[0] };
  return null;
}
function anchorWorld(t, out) {
  if (t.group) return out.fromArray(groupAnchor(t.group));
  t.obj.updateWorldMatrix(true, false);
  return out.setFromMatrixPosition(t.obj.matrixWorld);
}
/* Ursprung von `obj` um `delta` (in dessen eigenen Maßen) versetzen, ohne dass
   sich am Aussehen etwas ändert: die Form rückt um -delta, das Objekt um +delta. */
function shiftOrigin(obj, delta) {
  if (delta.lengthSq() < 1e-10) return true;
  let bones = !!obj.isSkinnedMesh || !!obj.isBone;
  obj.children.forEach((c) => { bones = bones || !!c.isBone; });
  if (bones) { toast("Bei Teilen mit Skelett lässt sich der Ankerpunkt nicht versetzen"); return false; }
  if (parts.includes(obj) && !isImport(obj)) {
    const a = obj.userData.anchor || [0, 0, 0];
    obj.userData.anchor = [round(a[0] + delta.x, 4), round(a[1] + delta.y, 4), round(a[2] + delta.z, 4)];
    obj.geometry = geometry(obj.userData.shape, obj.userData.anchor);
  } else {
    const owner = parts.includes(obj) ? obj : parts.find((m) => isInside(obj, m));
    const set = touched.get(owner.userData.id);
    const base = nodeBase.get(obj);
    if (obj.isMesh && base && base.g) {
      const o = (nodeOrigin.get(obj) || new THREE.Vector3()).clone().add(delta);
      if (obj.geometry !== base.g) obj.geometry.dispose();
      obj.geometry = base.g.clone().translate(-o.x, -o.y, -o.z);
      nodeOrigin.set(obj, o);
    }
    obj.children.forEach((c) => { c.position.sub(delta); if (nodeBase.has(c)) set.add(c); });
    if (obj !== owner) set.add(obj);
  }
  obj.position.add(delta.clone().multiply(obj.scale).applyQuaternion(obj.quaternion));
  return true;
}
function setAnchorWorld(point) {
  const t = anchorTarget();
  if (!t) return;
  if (t.group) {
    setGroupAnchor(t.group, point);
  } else {
    t.obj.updateWorldMatrix(true, false);
    if (!shiftOrigin(t.obj, t.obj.worldToLocal(point.clone()))) { attachGizmo(); return; }
  }
  commit();
  attachGizmo();
}
function anchorPreset(where) {
  const t = anchorTarget();
  if (!t) return;
  const box = t.group ? unionBox(selected) : new THREE.Box3().setFromObject(t.obj);
  if (box.isEmpty()) return;
  const p = box.getCenter(new THREE.Vector3());
  if (where === "bottom") p.y = box.min.y;
  if (where === "top") p.y = box.max.y;
  setAnchorWorld(p);
}
/* Ausdehnung von `obj` in dessen EIGENEN Achsen — bei einer schräg stehenden
   Tür ist "links" die Kante der Tür, nicht die des Raums. */
function localBox(obj) {
  obj.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert(), box = new THREE.Box3();
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  obj.traverse((n) => {
    if (!n.isMesh || !n.visible || !n.geometry) return;
    if (!n.geometry.boundingBox) n.geometry.computeBoundingBox();
    const b = n.geometry.boundingBox;
    m.multiplyMatrices(inv, n.matrixWorld);
    for (let i = 0; i < 8; i++) box.expandByPoint(v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m));
  });
  return box;
}
const boxAt = (box, axis, at) => (at === "min" ? box.min[axis] : at === "max" ? box.max[axis] : (box.min[axis] + box.max[axis]) / 2);
/* Ankerpunkt entlang EINER Achse an den Rand oder in die Mitte legen. Drei
   Achsen mit je drei Stellungen ergeben jede Seite, Kante und Ecke: für eine
   Tür etwa "quer: links" — dann liegt er auf der Angel-Kante. */
function anchorAlong(axis, at) {
  const t = anchorTarget();
  if (!t) return;
  if (t.group) {
    const box = unionBox(selected), p = new THREE.Vector3().fromArray(groupAnchor(t.group));
    p[axis] = boxAt(box, axis, at);
    setAnchorWorld(p);
    return;
  }
  const box = localBox(t.obj);
  if (box.isEmpty()) return;
  const p = new THREE.Vector3();
  p[axis] = boxAt(box, axis, at);            // der Ursprung ist (0,0,0): nur diese Achse rückt
  setAnchorWorld(t.obj.localToWorld(p));
}
/* Wo liegt der Ankerpunkt gerade? Für die Markierung in der Auswahl. */
function anchorPlace(axis) {
  const t = anchorTarget();
  if (!t) return "";
  const box = t.group ? unionBox(selected) : localBox(t.obj);
  if (box.isEmpty()) return "";
  const now = t.group ? groupAnchor(t.group)["xyz".indexOf(axis)] : 0;
  const slack = Math.max(1e-3, (box.max[axis] - box.min[axis]) * 0.01);
  return ["min", "mid", "max"].find((at) => Math.abs(boxAt(box, axis, at) - now) < slack) || "";
}
function updateAnchorMark() {
  const t = mixer ? null : anchorTarget();
  anchorMark.visible = !!t;
  if (t) anchorWorld(t, anchorMark.position);
}
/* Woran hängt der Griff? Im Werkzeug "Ankerpunkt" am Ankerpunkt selbst, sonst
   am Einzelteil, am Teil oder an der Mehrfachauswahl. */
function attachGizmo() {
  if (cut || ["mark", "knife", "joint", "skeleton"].includes(tool) || HINT_TOOLS.includes(tool)) { gizmo.detach(); return; }       // beim Markieren stünde der Griff nur im Weg
  if (tool === "anchor") {
    const t = anchorTarget();
    if (!t) { gizmo.detach(); return; }
    anchorWorld(t, anchorHandle.position);
    gizmo.attach(anchorHandle);
  } else if (subNode) gizmo.attach(subNode);
  else if (selected.length === 1) gizmo.attach(selected[0]);
  else if (selected.length > 1) gizmo.attach(pivot);
  else gizmo.detach();
}
function snapshot() { return JSON.stringify({ parts: serializeParts(), groups: serializeGroups(), motions }); }
function stateKey() { return $("modelTitle").value.trim() + "\n" + snapshot(); }
function isDirty() { return stateKey() !== savedState; }

function dropPart(m) {
  root.remove(m);
  if (!isImport(m)) m.material.dispose();
}
function setParts(list, motionList, groupList) {
  stopPlayback();
  releasePivot();
  selected = [];
  gizmo.detach();
  parts.forEach(dropPart);
  parts = [];
  (list || []).slice(0, MAX_PARTS).forEach((raw) => {
    const p = cleanPart(raw);
    if (!p) return;
    const m = makePart(p);
    root.add(m);
    parts.push(m);
  });
  groups = [];
  (groupList || []).slice(0, 60).forEach((raw) => { const g = cleanGroup(raw); if (g) groups.push(g); });
  motions = (motionList || []).slice(0, MAX_MOTIONS).map(cleanMotion).filter(Boolean);
  pruneFollows();
}

/* ── Verlauf (Rückgängig) ── */
function commit() {
  const snap = snapshot();
  if (history[historyAt] !== snap) {
    history = history.slice(0, historyAt + 1);
    history.push(snap);
    if (history.length > 100) history.shift();
    historyAt = history.length - 1;
  }
  refresh();
}
function resetHistory() {
  history = [snapshot()];
  historyAt = 0;
}
function travel(step) {
  const at = historyAt + step;
  if (at < 0 || at >= history.length) return;
  historyAt = at;
  const ids = selected.map((m) => m.userData.id);
  const state = JSON.parse(history[at]);
  setParts(state.parts, state.motions, state.groups);
  select(parts.filter((m) => ids.includes(m.userData.id)));
}

/* ── Auswahl ── */
function unionBox(list) {
  const box = new THREE.Box3();
  list.forEach((m) => { m.updateWorldMatrix(true, false); box.expandByObject(m); });
  return box;
}
function releasePivot() {
  // Wurde ein ganzes Einzelteil bewegt, zieht sein Ankerpunkt jetzt endgültig mit.
  groups.forEach((g) => { if (inPivot(g)) g.anchor = groupAnchor(g); });
  pivot.children.slice().forEach((c) => root.attach(c));
  pivot.position.set(0, 0, 0);
  pivot.rotation.set(0, 0, 0);
  pivot.scale.set(1, 1, 1);
  pivot.updateMatrixWorld(true);
}
function select(list) {
  stopPlayback();
  cutEnd();
  subNode = null;
  releasePivot();
  selected = (list || []).filter((m) => parts.includes(m));
  if (selected.length > 1) {
    // Griffpunkt unten in der Mitte: beim Vergrößern bleibt die Gruppe auf
    // dem Boden stehen. Ein Einzelteil dreht und wächst um seinen Ankerpunkt.
    const whole = activeGroup();
    if (whole) {
      pivot.position.fromArray(whole.anchor);
    } else {
      const box = unionBox(selected);
      box.getCenter(pivot.position);
      pivot.position.y = box.min.y;
    }
    pivot.updateMatrixWorld(true);
    pivot.updateMatrix();
    pivotStart.copy(pivot.matrix);
    selected.forEach((m) => pivot.attach(m));
  }
  attachGizmo();
  refresh();
}
function rebuildHelpers() {
  helpers.forEach((h) => { scene.remove(h); h.dispose(); });
  helpers = (subNode ? [subNode] : selected).map((m) => {
    const h = new THREE.BoxHelper(m, 0xd4a84f);
    scene.add(h);
    return h;
  });
}

/* ── Teile anlegen / ändern ── */
function uniqueName(base) {
  const names = new Set(parts.map((m) => m.name).concat(groups.map((g) => g.name)));
  if (!names.has(base)) return base;
  for (let i = 2; i < 999; i++) if (!names.has(base + " " + i)) return base + " " + i;
  return base;
}
/* Freier Platz neben dem Vorhandenen, damit Neues nicht im Alten steckt. */
function freeSlot() {
  const taken = parts.map((m) => { m.getWorldPosition(_p); return [_p.x, _p.z]; });
  const steps = [0, 1.5, -1.5, 3, -3];
  for (const z of steps) {
    for (const x of steps) {
      if (!taken.some(([tx, tz]) => Math.abs(tx - x) < 0.7 && Math.abs(tz - z) < 0.7)) return [x, z];
    }
  }
  return [0, 0];
}
function roomFor(count) {
  if (parts.length + count > MAX_PARTS) {
    toast("Mehr als " + MAX_PARTS + " Teile gehen nicht in ein Modell");
    return false;
  }
  return true;
}
function addShape(shape) {
  if (!roomFor(1)) return;
  releasePivot();
  const p = cleanPart({ shape, name: uniqueName(SHAPES[shape].label), color: lastColor });
  const [x, z] = freeSlot();
  p.pos = [x, 0, z];
  const m = makePart(p);
  m.position.y = -geometry(shape).boundingBox.min.y;   // Unterkante auf den Boden
  root.add(m);
  parts.push(m);
  select([m]);
  commit();
}
function addPreset(preset) {
  if (!roomFor(preset.parts.length)) return;
  releasePivot();
  const [x, z] = freeSlot();
  const byName = {}, presetNames = {};
  (preset.motions || []).forEach((raw) => { if (!presetNames[raw.name]) presetNames[raw.name] = uniqueClipName(raw.name); });
  const added = preset.parts.map((raw) => {
    const p = cleanPart(Object.assign({}, raw, { id: uid(), name: uniqueName(raw.name) }));
    p.pos[0] += x;
    p.pos[2] += z;
    const m = makePart(p);
    root.add(m);
    parts.push(m);
    byName[raw.name] = m;
    return m;
  });
  (preset.motions || []).forEach((raw) => {
    // Gleiche Namen bleiben gleich (ein Ablauf); nur gegenüber Vorhandenem wird ausgewichen.
    const mo = byName[raw.part] && cleanMotion(Object.assign({}, raw, { target: byName[raw.part].userData.id, name: presetNames[raw.name] }));
    if (mo) motions.push(mo);
  });
  select(added);
  commit();
}
function duplicateSelected() {
  if (!selected.length || !roomFor(selected.length)) return;
  const skinned = selected.some((m) => { let found = false; m.traverse((o) => { found = found || !!o.isSkinnedMesh; }); return found; });
  if (skinned) { toast("Modelle mit Skelett lassen sich nicht duplizieren – bitte noch einmal hochladen"); return; }
  const copies = selected.map(partData);
  const sources = selected.slice();
  releasePivot();
  const added = copies.map((d, i) => {
    const id = uid();
    if (d.shape === "import") {
      registerImport(id, sources[i].clone(true));   // Kopie startet mit dem jetzigen Aussehen als Ausgangszustand
      delete d.edits;
    }
    const p = cleanPart(Object.assign(d, { id, name: uniqueName(d.name) }));
    p.pos[0] += 0.5;
    p.pos[2] += 0.5;
    const m = makePart(p);
    root.add(m);
    parts.push(m);
    return m;
  });
  select(added);
  commit();
}
function deleteSelected() {
  if (!selected.length) return;
  if (subNode) {                     // im Upload: nur das Einzelteil ausblenden
    subNode.visible = false;
    select([selected[0]]);
    commit();
    return;
  }
  const gone = selected.slice();
  select([]);
  gone.forEach(dropPart);
  parts = parts.filter((m) => !gone.includes(m));
  pruneGroups();
  commit();
}
function groundSelected() {
  if (!selected.length) return;
  const minY = unionBox(selected).min.y;
  (selected.length > 1 ? pivot : selected[0]).position.y -= minY;
  commit();
}
function setColor(hex, final) {
  lastColor = hex;
  selected.forEach((m) => { if (!isImport(m) && !isPoint(m)) m.material.color.set(hex); });
  if (final) commit(); else requestRender();
}
function setFinish(name) {
  selected.forEach((m) => { if (!isImport(m) && !isPoint(m)) { m.userData.finish = name; Object.assign(m.material, FINISH[name]); } });
  commit();
}

/* ── Darstellung der Seitenleisten ── */
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function partRow(m, inGroup) {
  const row = el("div", "part" + (inGroup ? " in" : "") + (selected.includes(m) ? " sel" : "") + (m.visible ? "" : " off"));
  const dot = el("i");
  dot.style.background = isImport(m)
    ? "conic-gradient(#d94a3d,#e9c53a,#4caf50,#2f8fd8,#d94a3d)"
    : "#" + m.material.color.getHexString();
  row.appendChild(dot);
  row.appendChild(el("span", null, m.name));
  if (followInfo(m)) { const link = el("em", "link", "🔗"); link.title = "Fest verbunden mit: " + followInfo(m).label; row.appendChild(link); }
  const eye = el("button", null, m.visible ? "👁" : "🚫");
  eye.type = "button";
  eye.title = m.visible ? "Ausblenden (fehlt dann auch im gespeicherten Modell)" : "Einblenden";
  eye.addEventListener("click", (ev) => { ev.stopPropagation(); m.visible = !m.visible; commit(); });
  row.appendChild(eye);
  row.addEventListener("click", (ev) => pick(m, ev.shiftKey));
  return row;
}
function renderParts() {
  const box = $("parts");
  box.textContent = "";
  const now = activeGroup();
  // Erst die Einzelteile mit ihren Mitgliedern, dann alles Übrige.
  groups.forEach((g) => {
    const head = el("div", "part group" + (g === now ? " sel" : ""));
    head.dataset.group = g.id;
    head.appendChild(el("span", null, "▾ " + g.name));
    const off = el("button", null, "✕");
    off.type = "button";
    off.title = "Einzelteil auflösen (die Teile bleiben)";
    off.addEventListener("click", (ev) => { ev.stopPropagation(); dissolveGroup(g); });
    head.appendChild(off);
    head.addEventListener("click", () => select(parts.filter((m) => g.members.includes(m.userData.id))));
    box.appendChild(head);
    parts.forEach((m) => { if (g.members.includes(m.userData.id)) box.appendChild(partRow(m, true)); });
  });
  parts.forEach((m) => { if (!groupOf(m)) box.appendChild(partRow(m, false)); });
  $("partCount").textContent = parts.length ? "(" + parts.length + ")" : "";
  $("btnAll").disabled = !parts.length;
  $("empty").hidden = parts.length > 0;
}
function renderProps() {
  const n = selected.length;
  $("props").hidden = n === 0;
  $("noSel").hidden = n !== 0;
  if (!n) return;
  const first = selected[0];
  const whole = activeGroup();
  $("propsTitle").textContent = whole ? "Einzelteil aus " + n + " Teilen" : n === 1 ? "Ausgewähltes Teil" : n + " Teile ausgewählt";
  $("groupBox").hidden = !whole;
  if (whole && document.activeElement !== $("gName")) $("gName").value = whole.name;
  $("btnGroup").hidden = n < 2 || !!whole;
  $("anchorBox").hidden = !anchorTarget();
  if (anchorTarget()) {
    document.querySelectorAll("[data-ax]").forEach((b) => b.classList.toggle("on", anchorPlace(b.dataset.ax) === b.dataset.at));
    const w = anchorWorld(anchorTarget(), new THREE.Vector3());
    ["ancX", "ancY", "ancZ"].forEach((id, i) => { if (document.activeElement !== $(id)) $(id).value = round(w.getComponent(i), 3); });
  }
  $("anchorWhat").textContent = subNode ? "des Einzelteils „" + (subNode.name || "ohne Namen") + "“" : whole ? "des Einzelteils „" + whole.name + "“" : "dieses Teils";
  $("fName").hidden = n !== 1;
  $("xform").hidden = n !== 1;
  // Farbe und Oberfläche gibt es nur für die eigenen Grundformen — ein
  // hochgeladenes Modell bringt sein Aussehen mit.
  const plain = selected.find((m) => !isImport(m) && !isPoint(m));
  $("fLook").hidden = !plain;
  if (plain) {
    $("pColor").value = "#" + plain.material.color.getHexString();
    $("pFinish").value = plain.userData.finish;
  }
  $("subParts").hidden = !(n === 1 && isImport(first));
  $("followBox").hidden = !(n === 1 && !subNode && parts.length > 1);
  $("cutBox").hidden = !(subNode && subNode.isMesh);
  $("cutPanel").hidden = !cut;
  $("btnCut").hidden = !!cut;
  $("btnDetach").hidden = !!cut;
  if (n !== 1) return;
  if (!$("followBox").hidden && document.activeElement !== $("pFollow")) {
    const sel = $("pFollow");
    sel.textContent = "";
    followOptions(first).forEach(([value, label]) => sel.appendChild(new Option(label, value)));
    sel.value = first.userData.follow || "";
  }
  if (isImport(first)) renderSubParts(first);
  if (document.activeElement !== $("pName")) $("pName").value = first.name;
  const d = partData(first);
  document.querySelectorAll("[data-xyz] input").forEach((inp) => {
    if (document.activeElement === inp) return;
    inp.value = d[inp.dataset.kind][+inp.dataset.axis];
  });
}
function renderSubParts(w) {
  const box = $("subList");
  box.textContent = "";
  const meshes = [];
  w.traverse((n) => { if (n.isMesh) meshes.push(n); });
  meshes.slice(0, 80).forEach((n, i) => {
    const row = el("div", "part" + (n === subNode ? " sel" : "") + (n.visible ? "" : " off"));
    const color = el("input");
    color.type = "color";
    color.value = colorsOf(n)[0] || "#ffffff";
    color.title = "Farbe dieses Einzelteils";
    color.addEventListener("click", (ev) => ev.stopPropagation());
    color.addEventListener("input", () => {
      touched.get(w.userData.id).add(n);
      materialsOf(n).forEach((m) => { if (m && m.color) m.color.set(color.value); });
      requestRender();
    });
    color.addEventListener("change", commit);
    row.appendChild(color);
    row.appendChild(el("span", null, n.name || "Einzelteil " + (i + 1)));
    const eye = el("button", null, n.visible ? "👁" : "🚫");
    eye.type = "button";
    eye.title = n.visible ? "Ausblenden (fehlt dann im gespeicherten Modell)" : "Einblenden";
    eye.addEventListener("click", (ev) => {
      ev.stopPropagation();
      touched.get(w.userData.id).add(n);
      n.visible = !n.visible;
      if (n === subNode) select([w]);
      commit();
    });
    row.appendChild(eye);
    row.addEventListener("click", () => { if (n === subNode) select([w]); else if (n.visible) selectSub(n); });
    box.appendChild(row);
  });
  $("subHint").textContent = meshes.length > 80
    ? "Gezeigt werden die ersten 80 von " + meshes.length + " Einzelteilen – weitere erreichst du per Klick im Bild."
    : "Einzelteil anklicken (hier oder ein zweites Mal im Bild), um es zu verschieben, zu drehen oder zu skalieren.";
}
function refresh() {
  updateMarkInfo();
  rebuildHelpers();
  updateAnchorMark();
  renderParts();
  renderProps();
  renderMotions();
  $("btnUndo").disabled = historyAt <= 0;
  $("btnRedo").disabled = historyAt >= history.length - 1;
  const slug = slugify($("modelTitle").value);
  $("fileHint").textContent = slug ? FOLDER + slug + ".glb" : "";
  requestRender();
}
const modelSize = (mo) => Math.max(1, Math.round(mo.size / 1024)) + " KB";
function modelThumb(mo, parent) {
  if (mo.thumb) {
    const img = el("img");
    img.alt = "";
    img.loading = "lazy";
    img.src = mo.thumb + "?t=" + mo.mtime;
    parent.appendChild(img);
  } else {
    parent.appendChild(el("span", "ph", "📦"));
  }
}
/* In der Seitenleiste steht nur das geöffnete Modell; die Auswahl aller
   Modelle ist ein eigenes Fenster (siehe unten). */
function renderModels() {
  const box = $("models");
  box.textContent = "";
  const mo = models.find((x) => x.name === currentName);
  if (mo) {
    const row = el("div", "model current");
    const open = el("button", "open");
    open.type = "button";
    modelThumb(mo, open);
    const n = el("span", "n");
    n.appendChild(el("b", null, mo.name));
    n.appendChild(el("span", null, "geöffnet · " + modelSize(mo)));
    open.appendChild(n);
    open.title = "Anderes Modell öffnen";
    open.addEventListener("click", () => openLibrary("open"));
    row.appendChild(open);
    box.appendChild(row);
  }
  $("btnModels").textContent = "📂 Modell öffnen …" + (models.length ? " (" + models.length + ")" : "");
  $("btnModels").disabled = !models.length;
  $("modelsHint").textContent = LIB
    ? "Die Sammlung gehört keinem einzelnen Spiel: ein Spiel bindet ein Modell von dort ein (das macht Claude im Terminal) und zeigt spätere Änderungen von selbst. Live gehen sie mit dem nächsten Veröffentlichen des Spiels – oder sofort einzeln über „🚀 Live stellen“."
    : models.length
      ? "Gespeichert im Ordner models/ des Spiels – dort findet sie auch Claude im Terminal."
      : "Noch keine Modelle. Gespeicherte landen im Ordner models/ des Spiels.";
  renderGroupField();
  renderLiveBtn();
  renderLibrary();
}
/* Gruppe des geöffneten Modells (nur Sammlung): ein Etikett zum Sortieren. Es
   steckt nicht im Dateinamen — umsortieren bricht also kein Spiel. */
function groupNames() {
  return Array.from(new Set(models.map((m) => m.group).filter(Boolean))).sort((a, b) => a.localeCompare(b, "de"));
}
function groupField() { return LIB ? $("modelGroup").value.replace(/\s+/g, " ").trim().slice(0, 40) : ""; }
function renderGroupField() {
  if (!LIB) return;
  const list = $("libGroupNames");
  list.textContent = "";
  groupNames().forEach((g) => { const o = el("option"); o.value = g; list.appendChild(o); });
  const mo = models.find((x) => x.name === currentName);
  if (mo && document.activeElement !== $("modelGroup")) $("modelGroup").value = mo.group || "";
  $("modelGroup").disabled = !!mo && !mo.mine;
}
/* ── Live stellen (nur Sammlung) ──
   Ein Modell geht sonst erst mit dem nächsten Deploy eines Spiels live, das es
   benutzt. „🚀 Live stellen“ bringt genau dieses eine Modell sofort auf
   brettspiele.fun — für ALLE Spiele, die es einbinden. Darf, wer es ändern darf
   (Besitzer, Seiten-Recht, Admin); der Server prüft das noch einmal. */
const LIVE_TEXT = { neu: "noch nicht live", geaendert: "live ist eine ältere Fassung", aktuell: "live" };
function renderLiveBtn() {
  const b = $("btnLive");
  const mo = LIB && models.find((x) => x.name === currentName);
  b.hidden = !(mo && mo.mine && mo.live);
  if (b.hidden) return;
  const aktuell = mo.live === "aktuell";
  b.textContent = aktuell ? "✔ Live" : "🚀 Live stellen";
  b.disabled = aktuell;
  b.title = aktuell ? "Diese Fassung ist schon auf brettspiele.fun live."
    : "Genau dieses Modell jetzt auf brettspiele.fun live stellen (" + LIVE_TEXT[mo.live] + ") – alle Spiele, die es benutzen, zeigen dann diese Fassung.";
}
async function goLive(name) {
  if (busy) return;
  if (name === currentName && savedState !== stateKey()) { toast("Erst speichern – live geht die gespeicherte Fassung."); return; }
  if (!confirm("„" + name + "“ jetzt auf brettspiele.fun live stellen?\n\nAlle Spiele, die dieses Modell benutzen, zeigen dann sofort diese Fassung.")) return;
  busy = true;
  $("btnLive").disabled = true;
  try {
    await api("/ws/terminal/model/live?lib=1&name=" + encodeURIComponent(name), { method: "POST" });
    toast("Live: " + name);
  } catch (e) { toast(errorText(e), true); }
  finally { busy = false; await reloadModels(); }
}
async function setGroup(name, group) {
  try {
    await api("/ws/terminal/model/group?lib=1&name=" + encodeURIComponent(name) + "&group=" + encodeURIComponent(group), { method: "POST" });
    return true;
  } catch (e) { toast(errorText(e)); return false; }
}
async function askGroup(mo) {
  const known = groupNames();
  const answer = prompt("Gruppe für „" + mo.name + "“" + (known.length ? "\n\nVorhanden: " + known.join(", ") : "") + "\n\n(leer lassen = ohne Gruppe)", mo.group || "");
  if (answer === null) return;
  if (await setGroup(mo.name, answer.replace(/\s+/g, " ").trim().slice(0, 40))) { await reloadModels(); toast("Gruppe geändert"); }
}

/* ── Modell-Auswahl ──
   Ein Fenster mit Vorschaubildern und Suchfeld: die Modelle dieses Spiels und
   die der anderen Spiele, an denen man arbeiten darf. Es hat zwei Aufgaben —
   ein Modell ÖFFNEN (nur aus diesem Spiel) oder eines als Teil ins aktuelle
   Modell EINFÜGEN (aus allen Spielen). Die Listen der anderen Spiele kommen
   erst, wenn man sie braucht. */
const LIBRARY_MAX_ROWS = 120;
const searchText = (text) => String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[-_.]+/g, " ");
const searchWords = (text) => searchText(text).split(/\s+/).filter(Boolean);
const matchesWords = (hay, words) => words.every((w) => hay.includes(w));
let library = { games: [], loaded: false, loading: false, failed: 0, scope: "all", mode: "insert", active: 0, rows: [], from: null };
/* Ein Eintrag gehört unter eine Überschrift (head): in der Sammlung ist das
   seine Gruppe, bei den Spielordnern das Spiel. `at` ordnet die Überschriften. */
const libHeads = {};
function libHead(key, text, at) { return libHeads[key] || (libHeads[key] = { key, text, at }); }
function libraryItems() {
  const title = $("gameTitle").textContent.replace(/^🎨\s*/, "") || GAME;
  const out = [];
  if (LIB) {
    const order = groupNames();
    models.slice().sort((a, b) => a.name.localeCompare(b.name, "de")).forEach((mo) => {
      const at = mo.group ? order.indexOf(mo.group) : order.length;
      const head = libHead("g:" + (mo.group || ""), mo.group || NO_GROUP, 0);
      head.at = at;
      out.push({ game: { id: "", title }, head, at, own: true, mo, hay: searchText(mo.name + " " + (mo.group || "")) });
    });
  } else {
    const head = libHead("own", "Dieses Spiel · " + title, 0);
    models.forEach((mo) => out.push({ game: { id: GAME, title }, head, at: 0, own: true, mo, hay: searchText(mo.name + " " + title + " " + GAME) }));
  }
  library.games.forEach((g, i) => {
    const at = 1000 + i, head = libHead("s:" + g.id, (LIB ? "Spielordner · " : "") + g.title, at);
    g.models.forEach((mo) => out.push({ game: g, head, at, own: false, mo, hay: searchText(mo.name + " " + g.title + " " + g.id) }));
  });
  // Die fertigen Bausteine stehen mit in der Auswahl, wenn etwas eingefügt wird.
  if (library.mode === "insert") {
    const head = libHead("kits", "Fertige Bausteine", 5000);
    PRESETS.forEach((preset) => out.push({ game: { id: "", title: head.text }, head, at: 5000, own: false, preset,
      mo: { name: preset.label.replace(/^\S+\s+/, ""), size: 0, mtime: 0, thumb: "", icon: preset.label.split(" ")[0] }, hay: searchText(preset.label + " baustein") }));
  }
  return out;
}
async function loadLibrary() {
  if (library.loaded || library.loading) return;
  library.loading = true;
  renderLibrary();
  try {
    const d = await api("/ws/terminal/games");
    const others = (d.games || []).filter((g) => g && (LIB || g.id !== GAME) && !g.archived);
    library.failed = 0;
    const found = [];
    // Wenige Anfragen gleichzeitig — bei vielen Spielen sonst ein Schwall.
    let next = 0;
    const worker = async () => {
      while (next < others.length) {
        const g = others[next++];
        try {
          const list = await api("/ws/terminal/models?game=" + encodeURIComponent(g.id));
          if ((list.models || []).length) {
            found.push({ id: g.id, title: g.title || g.id, models: list.models });
            library.games = found.slice().sort((a, b) => a.title.localeCompare(b.title, "de"));
            renderLibrary();
          }
        } catch (e) { library.failed++; }
      }
    };
    await Promise.all([0, 1, 2, 3].map(worker));
    library.loaded = true;
  } catch (e) {
    library.failed = -1;            // nicht einmal die Spielliste kam — beim nächsten Öffnen neu versuchen
  }
  library.loading = false;
  renderLibrary();
}
function setLibraryScope(scope) {
  library.scope = scope;
  library.active = 0;
  if (scope === "all") loadLibrary();
  renderLibrary();
  $("libList").scrollTop = 0;
}
/* mode "open": ein Modell dieses Spiels öffnen · "insert": eines als Teil einfügen */
function openLibrary(mode) {
  stopPlayback();
  library.mode = mode === "open" ? "open" : "insert";
  library.from = document.activeElement;
  library.active = 0;
  $("libSearch").value = "";
  $("library").hidden = false;
  $("btnLibrary").setAttribute("aria-expanded", "true");
  setLibraryScope(library.mode === "open" ? "own" : "all");
  // Auf dem Handy würde der Fokus sofort die Tastatur über die Bilder schieben.
  if (!window.matchMedia("(pointer: coarse)").matches) $("libSearch").focus();
}
function closeLibrary() {
  if ($("library").hidden) return;
  $("library").hidden = true;
  $("btnLibrary").setAttribute("aria-expanded", "false");
  if (library.from && document.contains(library.from) && library.from.focus) library.from.focus();
  library.from = null;
}
function markedName(name, words) {
  // Den ersten Treffer im Namen hervorheben (Vergleich ohne Groß/Klein).
  const b = el("b"), low = name.toLowerCase();
  const word = words.map((w) => [low.indexOf(w), w]).filter((x) => x[0] >= 0).sort((x, y) => x[0] - y[0])[0];
  if (!word) { b.textContent = name; return b; }
  b.append(name.slice(0, word[0]), el("mark", null, name.slice(word[0], word[0] + word[1].length)), name.slice(word[0] + word[1].length));
  return b;
}
function markActive() {
  library.rows.forEach((r, i) => { r.tile.classList.toggle("active", i === library.active); r.row.setAttribute("aria-selected", i === library.active ? "true" : "false"); });
}
/* Was ein Klick auf das Bild tut: im eigenen Spiel öffnen (wenn gerade
   geöffnet werden soll), sonst einfügen — fremde Spiele kann man nur einfügen. */
const libraryOpens = (item) => library.mode === "open" && item.own;
/* Ändern darf man in der Sammlung nur eigene Modelle; fremde lassen sich
   einfügen oder als Kopie unter neuem Namen öffnen. */
const libraryMine = (item) => item.own && (!LIB || item.mo.mine);
function renderLibrary() {
  const panel = $("library");
  if (panel.hidden) return;
  const opening = library.mode === "open";
  $("libTitle").textContent = opening ? "📂 Modell öffnen" : "📚 Modell einfügen";
  const words = searchWords($("libSearch").value);
  const all = libraryItems();
  $("libOwn").classList.toggle("on", library.scope === "own");
  $("libAll").classList.toggle("on", library.scope === "all");
  $("libOwn").textContent = (LIB ? "Sammlung" : "Dieses Spiel") + (models.length ? " (" + models.length + ")" : "");
  $("libAll").textContent = LIB ? "Auch Spielordner" : "Alle Spiele";
  $("libAll").title = LIB ? "Auch Modelle, die noch im Ordner eines Spiels liegen – sie lassen sich als Teil einfügen" : "Auch die Modelle deiner anderen Spiele – sie lassen sich als Teil einfügen";
  // Gruppen-Auswahl (nur Sammlung): eine Gruppe allein zeigen.
  const groupSel = $("libGroup");
  groupSel.hidden = !LIB;
  if (LIB) {
    const want = ["", ...groupNames(), "\u0000"], have = Array.from(groupSel.options).map((o) => o.value);
    if (want.join("\u0001") !== have.join("\u0001")) {
      const keep = groupSel.value;
      groupSel.textContent = "";
      want.forEach((g) => { const o = el("option", null, g === "" ? "Alle Gruppen" : g === "\u0000" ? NO_GROUP : g); o.value = g; groupSel.appendChild(o); });
      groupSel.value = want.includes(keep) ? keep : "";
    }
  }
  const onlyGroup = LIB ? groupSel.value : "";
  const inGroup = (i) => !onlyGroup || (i.own && (onlyGroup === "\u0000" ? !i.mo.group : i.mo.group === onlyGroup));
  const hits = all.filter((i) => (library.scope === "all" || i.own || i.preset) && inGroup(i) && matchesWords(i.hay, words));
  // Erst nach Überschrift (eigene vor den anderen), darin Treffer am Namensanfang zuerst.
  const rank = (i) => i.at * 2 + (words.length && !searchText(i.mo.name).startsWith(words[0]) ? 1 : 0);
  hits.sort((a, b) => rank(a) - rank(b));
  const list = $("libList"), scroll = list.scrollTop;
  list.textContent = "";
  library.rows = [];
  let lastHead = null;
  hits.slice(0, LIBRARY_MAX_ROWS).forEach((item) => {
    if (item.head !== lastHead) {
      lastHead = item.head;
      const head = el("div", "lib-game", item.head.text);
      head.appendChild(el("span", null, String(hits.filter((h) => h.head === item.head).length)));
      list.appendChild(head);
    }
    const mo = item.mo, current = item.own && mo.name === currentName, opens = libraryOpens(item), mine = libraryMine(item);
    const tile = el("div", "lib-tile" + (current ? " current" : ""));
    const row = el("button", "lib-item");
    row.type = "button";
    row.setAttribute("role", "option");
    if (item.preset) row.appendChild(el("span", "ph", mo.icon)); else modelThumb(mo, row);
    const n = el("span", "n");
    n.appendChild(markedName(mo.name, words));
    n.appendChild(el("span", null, item.preset ? item.preset.parts.length + " Formen"
      : (current ? "geöffnet · " : "") + modelSize(mo) + (item.own ? (mo.editable ? "" : " · fremde Datei") + (LIB && !mo.mine ? " · nicht deins" : "") + (LIB && mo.live ? " · " + LIVE_TEXT[mo.live] : "") : " · " + item.game.title)));
    row.appendChild(n);
    row.title = item.preset ? "Baustein „" + mo.name + "“ ins aktuelle Modell einfügen"
      : opens ? "„" + mo.name + "“ öffnen" + (mine ? (mo.editable ? "" : " (nicht im Studio gebaut)") : " – als Kopie, das Original gehört jemand anderem")
      : "„" + mo.name + "“ als Teil ins aktuelle Modell einfügen";
    row.addEventListener("click", () => pickLibrary(item));
    tile.appendChild(row);
    const acts = el("div", "lib-acts");
    const act = (cls, text, title, run) => {
      const b = el("button", "btn small " + cls, text);
      b.type = "button";
      b.title = title;
      b.addEventListener("click", run);
      acts.appendChild(b);
    };
    // Der Knopf für das, was auch der Klick aufs Bild tut, steht vorn und ausgeschrieben.
    const openBtn = () => { if (item.own) act("open" + (opens ? " primary" : ""), opens ? (mine ? "📂 Öffnen" : "📄 Kopie") : "📂", mine ? "Dieses Modell zum Bearbeiten öffnen" : "Als Kopie öffnen – das Original gehört jemand anderem und bleibt, wie es ist", () => pickLibrary(item, "open")); };
    if (opens) openBtn();
    act("add" + (opens ? "" : " primary"), opens ? "＋" : "＋ Einfügen", "Als Teil ins aktuelle Modell einfügen", () => pickLibrary(item, "insert"));
    if (!opens) openBtn();
    if (LIB && mine) act("grp", "🏷", "Gruppe ändern" + (mo.group ? " (jetzt: " + mo.group + ")" : ""), () => askGroup(mo));
    if (LIB && mine && mo.live && mo.live !== "aktuell") act("live", "🚀", "Jetzt live stellen (" + LIVE_TEXT[mo.live] + ")", () => goLive(mo.name));
    if (mine) act("del danger", "🗑", "Modell löschen", () => removeModel(mo.name));
    tile.appendChild(acts);
    list.appendChild(tile);
    library.rows.push({ row, tile, item });
  });
  list.scrollTop = scroll;
  library.active = Math.max(0, Math.min(library.active, library.rows.length - 1));
  markActive();
  const more = hits.length - library.rows.length, query = $("libSearch").value.trim();
  $("libHint").textContent = library.failed < 0 && library.scope === "all" ? "Die Modelle der anderen Spiele ließen sich nicht laden – bitte noch einmal öffnen."
    : !hits.length ? (library.loading ? "Suche in den anderen Spielen …" : query ? "Kein Modell passt zu „" + query + "“." : library.scope === "own" ? (LIB ? "Hier gibt es noch keine Modelle." : "Dieses Spiel hat noch keine Modelle.") : "Es gibt noch keine Modelle.")
    : (hits.length === 1 ? "1 Modell" : hits.length + " Modelle") + (more > 0 ? " – die ersten " + library.rows.length + " werden gezeigt, tippe weiter, um einzugrenzen" : "")
      + (library.loading ? " · weitere Spiele werden geladen …" : "")
      + (opening ? (library.scope === "all" ? " · Klick öffnet (dieses Spiel) oder fügt ein (andere Spiele)" : " · Klick öffnet · ＋ fügt als Teil ein") : " · Klick fügt als Teil ein");
}
async function pickLibrary(item, how) {
  if (item.preset) { closeLibrary(); addPreset(item.preset); return; }
  const opens = how ? how === "open" : libraryOpens(item);
  if (opens) {
    if (!confirmDiscard()) return;
    closeLibrary();
    if (item.mo.editable) await openModel(item.mo.name, true); else await openForeign(item.mo, true);
    if (!libraryMine(item) && (currentName === item.mo.name || foreignName === item.mo.name)) {
      // Fremdes Modell: als neues, noch ungespeichertes Dokument weiterführen.
      currentName = "";
      foreignName = "";
      savedState = "";
      $("modelTitle").value = (item.mo.name + "-kopie").slice(0, 40);
      setUrl();
      refresh();
      renderModels();
      toast("Als Kopie geöffnet – das Original bleibt unverändert. Beim Speichern entsteht ein eigenes Modell.", true);
    }
    return;
  }
  closeLibrary();
  toast("Lade „" + item.mo.name + "“ …");
  await insertModelFile(item.mo);
}
function libraryKey(ev) {
  if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeLibrary(); return; }
  const arrows = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  if (arrows[ev.key] && (ev.target === $("libSearch") ? arrows[ev.key][1] : true)) {
    // Im Suchfeld gehören Links/Rechts dem Text; Hoch/Runter wandern durch die Bilder.
    ev.preventDefault();
    if (!library.rows.length) return;
    const [dx, dy] = arrows[ev.key];
    let next = library.active;
    if (dx) next = Math.max(0, Math.min(library.rows.length - 1, library.active + dx));
    else {
      // Die Zeile darüber/darunter: das Bild, das dort am nächsten liegt.
      const here = library.rows[library.active].tile.getBoundingClientRect();
      let best = null;
      library.rows.forEach((r, i) => {
        const box = r.tile.getBoundingClientRect(), gap = (box.top - here.top) * dy;
        if (gap < 4) return;
        const score = gap * 10 + Math.abs(box.left - here.left);
        if (!best || score < best.score) best = { i, score };
      });
      if (best) next = best.i;
    }
    library.active = next;
    markActive();
    library.rows[next].tile.scrollIntoView({ block: "nearest" });
    if (ev.target !== $("libSearch")) library.rows[next].row.focus();
  } else if (ev.key === "Enter" && ev.target === $("libSearch")) {
    ev.preventDefault();
    if (library.rows[library.active]) pickLibrary(library.rows[library.active].item);
  }
}

/* ── Laden / Speichern ── */
function sourceFromGlb(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) return null;       // "glTF"
  const len = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + len > buffer.byteLength) return null; // "JSON"
  let doc;
  try { doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, len))); } catch (e) { return null; }
  for (const key of ["scenes", "nodes"]) {
    for (const item of doc[key] || []) {
      if (item && item.extras && item.extras[SOURCE_KEY]) return item.extras[SOURCE_KEY];
    }
  }
  return null;
}
function confirmDiscard() {
  return !isDirty() || confirm("Ungespeicherte Änderungen am aktuellen Modell verwerfen?");
}
function setUrl() {
  const q = [LIB ? "" : "ordner=1&game=" + encodeURIComponent(GAME), FROM ? "von=" + FROM : "", currentName ? "model=" + encodeURIComponent(currentName) : ""].filter(Boolean).join("&");
  window.history.replaceState(null, "", location.pathname + (q ? "?" + q : ""));
}
function startDocument(title, list, name, motionList, groupList) {
  foreignName = "";
  if (hintGroup) { clearHints(); if (refImage) URL.revokeObjectURL(refImage.url); refImage = null; renderHints(); }
  $("modelTitle").value = title || "";
  setParts(list, motionList, groupList);
  currentName = name || "";
  resetHistory();
  savedState = stateKey();
  select([]);
  setUrl();
  renderModels();
}
function newModel() {
  if (!confirmDiscard()) return;
  startDocument("", [], "");
  setView("home");
}
async function openModel(name, quiet) {
  if (!quiet && !confirmDiscard()) return;
  const mo = models.find((x) => x.name === name);
  if (!mo || !mo.editable) { toast("Dieses Modell lässt sich nicht öffnen"); return; }
  try {
    const r = await fetch(mo.url + "?t=" + mo.mtime, { cache: "no-store" });
    if (!r.ok) throw new Error("http_" + r.status);
    const buffer = await r.arrayBuffer();
    const src = sourceFromGlb(buffer);
    if (!src || !Array.isArray(src.parts)) throw new Error("ohne Bearbeitungsdaten");
    if (src.parts.some((p) => p && p.shape === "import")) await adoptImports(buffer, src.motions);
    startDocument(String(src.title || name).slice(0, 40), src.parts, name, src.motions, src.groups);
    frameAll();
    closeDrawers();
  } catch (e) {
    toast("Laden fehlgeschlagen (" + e.message + ")");
  }
}
async function reloadModels() {
  try {
    const d = await api("/ws/terminal/models?" + SCOPE);
    models = d.models || [];
  } catch (e) { /* Liste bleibt, wie sie war */ }
  renderModels();
}
async function removeModel(name) {
  if (!confirm("Modell „" + name + "“ wirklich löschen? Ein Spiel, das es benutzt, findet es dann nicht mehr.")) return;
  try {
    await api("/ws/terminal/model/delete?" + SCOPE + "&name=" + encodeURIComponent(name), { method: "POST" });
    if (name === currentName) { currentName = ""; savedState = ""; setUrl(); }
    toast("Gelöscht");
  } catch (e) { toast(errorText(e)); }
  reloadModels();
}

/* Aufbau der Datei: Szene (trägt die Bearbeitungsdaten) → eine Gruppe mit dem
   Modellnamen → die Teile. Bewegungen fürs ganze Modell greifen an der Gruppe
   an, Bewegungen einzelner Teile am Teil. */
/* Pfad eines Knotens, wie er in der gespeicherten Datei lauten wird: dort
   fehlt alles Ausgeblendete, die Geschwister rücken also auf. */
function savedKey(w, n) {
  const path = [];
  for (let o = n; o && o !== w; o = o.parent) {
    if (!o.visible) return null;
    path.unshift(o.parent.children.filter((c) => c.visible).indexOf(o));
  }
  return path.join("/");
}
async function exportGlb(name) {
  const keep = selected.map((m) => m.userData.id);
  select([]);                        // löst den Griffpunkt und beendet die Vorschau
  const out = new THREE.Scene();      // bewusst namenlos: der Name gehört der Modell-Gruppe
  // Änderungen an Einzelteilen stecken nach dem Speichern im Modell selbst —
  // beim nächsten Öffnen ist dieser Stand der Ausgangszustand.
  const partList = serializeParts().map((p) => { const copy = Object.assign({}, p); delete copy.edits; return copy; });
  const group = new THREE.Group();
  group.name = name || "modell";
  out.add(group);
  const nodeOf = new Map();
  const borrowed = [];
  const guests = [];                  // Kopien, die für den Export in einem hochgeladenen Modell hängen
  const hungIds = new Set();
  const clips = [];
  const savedMotions = [];
  const runs = new Map();
  try {
    parts.forEach((m) => {
      if (!m.visible) return;
      if (isImport(m)) {
        // Das Original wandert für den Export hinüber (ein Skelett lässt sich
        // nicht einfach kopieren) und danach zurück.
        borrowed.push({ m, t: [m.position.clone(), m.quaternion.clone(), m.scale.clone()] });
        group.add(m);
        nodeOf.set(m.userData.id, m);
        (importClips.get(m.userData.id) || []).forEach((clip) => clips.push(clip));
        return;
      }
      const copy = isPoint(m) ? new THREE.Object3D() : new THREE.Mesh(m.geometry, m.material);
      if (isPoint(m)) copy.userData.studioPoint = true;
      copy.name = m.name;
      copy.position.copy(m.position);
      copy.quaternion.copy(m.quaternion);
      copy.scale.copy(m.scale);
      group.add(copy);
      nodeOf.set(m.userData.id, copy);
    });
    // Einzelteile: ein Knoten am Ankerpunkt, die Mitglieder hängen daran.
    const groupNode = new Map();
    groups.forEach((g) => {
      const node = new THREE.Group();
      node.name = g.name;
      node.position.fromArray(g.anchor);
      group.add(node);
      g.members.forEach((id) => { if (nodeOf.get(id)) node.attach(nodeOf.get(id)); });
      groupNode.set(g.id, node);
    });
    // Fest verbundene Teile hängen in der Datei unter ihrem Ziel. Kopien eigener
    // Formen bekommen eine Marke: steckt das Ziel in einem hochgeladenen Modell,
    // gehören sie beim Wieder-Öffnen nicht zu dessen Inhalt.
    hangFollowers(
      (m) => nodeOf.get(m.userData.id) || null,
      (info) => (info.kind === "part" ? nodeOf.get(info.part.userData.id) || null
        : nodeOf.get(info.part.userData.id) && savedKey(info.part, info.node) !== null ? info.node : null),
    ).forEach((h) => {
      if (!isImport(h.m)) { h.node.userData.studioFollower = true; guests.push(h.node); }
      const saved = partList.find((p) => p.id === h.m.userData.id);
      if (saved && h.info.kind === "node") saved.follow = h.info.part.userData.id + "#" + savedKey(h.info.part, h.info.node);
      hungIds.add(h.m.userData.id);
    });
    partList.forEach((p) => { if (p.follow && !hungIds.has(p.id)) delete p.follow; });   // Ziel ausgeblendet: in der Datei steht das Teil frei
    motions.forEach((mo) => {
      const info = targetInfo(mo.target);
      let target = null, saved = mo.target;
      if (!info) return;
      if (info.kind === "model") target = group;
      else if (info.kind === "group") target = groupNode.get(info.group.id);
      else if (info.kind === "part") target = nodeOf.get(info.part.userData.id);
      else if (nodeOf.get(info.part.userData.id)) {
        const key = savedKey(info.part, info.node);
        if (key !== null) { target = info.node; saved = info.part.userData.id + "#" + key; }
      }
      if (!target) return;                 // Ziel ist ausgeblendet: die Bewegung fehlt in der Datei
      // Gleicher Name = ein Ablauf = EINE Animation mit mehreren Spuren.
      const clip = buildClip(mo, target), track = clip.tracks[0];
      const run = runs.get(mo.name) || { tracks: [], seen: new Set(), duration: 0 };
      if (!run.seen.has(track.name)) {             // zwei Spuren auf dieselbe Eigenschaft kennt glTF nicht
        run.seen.add(track.name);
        run.tracks.push(track);
        run.duration = Math.max(run.duration, clip.duration);
      }
      runs.set(mo.name, run);
      savedMotions.push(Object.assign({}, mo, { target: saved }));
    });
    runs.forEach((run, title) => clips.push(new THREE.AnimationClip(title, run.duration, run.tracks)));
    out.userData[SOURCE_KEY] = { version: 1, title: $("modelTitle").value.trim(), parts: partList, groups: serializeGroups(), motions: savedMotions };
    return await new GLTFExporter().parseAsync(out, { binary: true, animations: clips });
  } finally {
    guests.forEach((node) => node.removeFromParent());
    borrowed.forEach((b) => { root.add(b.m); b.m.position.copy(b.t[0]); b.m.quaternion.copy(b.t[1]); b.m.scale.copy(b.t[2]); });
    select(parts.filter((m) => keep.includes(m.userData.id)));
  }
}
/* Vorschaubild mit durchsichtigem Hintergrund — für die Modell-Liste und
   damit Claude im Terminal sehen kann, wie das Modell aussieht. */
/* Das Modell freigestellt aus einer Richtung zeichnen und das Ergebnis an
   `use(canvas)` reichen — danach steht die Ansicht des Editors wieder. */
function shoot(px, dir, use, withHints) {
  const visible = parts.filter((m) => m.visible);
  if (!visible.length) return null;
  const sphere = unionBox(visible).getBoundingSphere(new THREE.Sphere());
  const dist = Math.max(sphere.radius, 0.2) / Math.sin(THREE.MathUtils.degToRad(16)) * 1.08;
  const cam = new THREE.PerspectiveCamera(32, 1, Math.max(0.01, dist / 500), dist * 4 + 10);
  cam.position.copy(sphere.center).add(new THREE.Vector3(...dir).normalize().multiplyScalar(dist));
  if (!dir[0] && !dir[2]) cam.up.set(0, 0, -1);        // Blick von oben: "oben" im Bild ist hinten
  cam.lookAt(sphere.center);
  const extras = [grid, gizmo, anchorMark].concat(helpers, parts.filter(isPoint))   // Befestigungspunkte sind keine Ansicht des Modells
    .concat([ghostGizmo, knife && knife.lines, withHints ? null : hintGroup].filter(Boolean));   // Hinweise nie ins Vorschaubild
  const shown = extras.map((o) => o.visible);
  const background = scene.background;
  const size = renderer.getSize(new THREE.Vector2());
  const ratio = renderer.getPixelRatio();
  try {
    extras.forEach((o) => { o.visible = false; });
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(px, px, false);
    renderer.render(scene, cam);
    return use(renderer.domElement);
  } finally {
    extras.forEach((o, i) => { o.visible = shown[i]; });
    scene.background = background;
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    renderer.render(scene, camera);
  }
}
function pngBytes(canvas) {
  // Kein fetch(dataURL): die CSP (connect-src 'self') lässt data:-URLs nicht zu.
  const bin = atob(canvas.toDataURL("image/png").split(",")[1] || "");
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.length ? bytes : null;
}
function makeThumbnail() { return shoot(256, [1, 0.75, 1.2], pngBytes); }
/* Vier Ansichten auf einem Blatt — damit sich ein Modell auch ohne
   drehbare 3D-Ansicht beurteilen lässt (Claude im Terminal sieht nur Bilder). */
function makeViewSheet(withHints) {
  const views = [["schräg", [1, 0.75, 1.2]], ["von vorne", [0, 0, 1]], ["von rechts", [1, 0, 0]], ["von oben", [0, 1, 0]]];
  const cell = 384, sheet = document.createElement("canvas");
  sheet.width = sheet.height = cell * 2;
  const g = sheet.getContext("2d");
  g.fillStyle = "#39414f"; g.fillRect(0, 0, sheet.width, sheet.height);
  g.font = "600 16px system-ui, sans-serif"; g.textBaseline = "top";
  let drawn = 0;
  views.forEach(([label, dir], i) => {
    const x = (i % 2) * cell, y = Math.floor(i / 2) * cell;
    if (shoot(cell, dir, (canvas) => { g.drawImage(canvas, x, y); return true; }, withHints)) drawn++;
    g.fillStyle = "#ffffff"; g.fillText(label, x + 10, y + 8);
    g.strokeStyle = "rgba(255,255,255,.25)"; g.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
  });
  return drawn ? pngBytes(sheet) : null;
}
async function save() {
  if (busy) return;
  stopPlayback();
  if (!parts.some((m) => m.visible)) { toast("Füge zuerst eine Form hinzu"); return; }
  const name = slugify($("modelTitle").value);
  if (!name) { toast("Gib dem Modell zuerst einen Namen"); $("modelTitle").focus(); return; }
  if (foreignName && foreignName === name && !confirm("„" + name + ".glb“ stammt nicht aus dem Studio und wird beim Speichern ersetzt. "
      + "Die bisherige Datei bleibt als Sicherung im Ordner .uploads/ erhalten. Fortfahren?")) return;
  busy = true;
  $("btnSave").disabled = true;
  try {
    const glb = await exportGlb(name);
    if (maxBytes && glb.byteLength > maxBytes) {
      toast("Das Modell ist zu groß (" + (glb.byteLength / 1048576).toFixed(1) + " MB) – auf dem Server ist gerade nur Platz für " + Math.floor(maxBytes / 1048576) + " MB. Kleinere Bilder (Einstellung „Große Bilder verkleinern“) machen es leichter.", true);
      return;
    }
    try {
      await putModel(name, "glb", glb, name !== currentName);
    } catch (e) {
      if (e.message !== "model_exists") throw e;
      if (!confirm("Es gibt schon ein Modell „" + name + "“. Überschreiben?")) return;
      await putModel(name, "glb", glb, false);
    }
    const thumb = makeThumbnail();
    if (thumb) { try { await putModel(name, "png", thumb, false); } catch (e) { /* Bild ist nur Beiwerk */ } }
    // Gruppe eines schon vorhandenen Modells: nur schicken, wenn sie sich geändert hat.
    const before = models.find((x) => x.name === name);
    if (LIB && before && (before.group || "") !== groupField()) await setGroup(name, groupField());
    currentName = name;
    foreignName = "";
    savedState = stateKey();
    setUrl();
    await reloadModels();
    toast("Gespeichert: " + FOLDER + name + ".glb");
  } catch (e) {
    toast(errorText(e));
  } finally {
    busy = false;
    $("btnSave").disabled = false;
  }
}
async function download() {
  if (!parts.some((m) => m.visible)) { toast("Füge zuerst eine Form hinzu"); return; }
  const name = slugify($("modelTitle").value) || "modell";
  try {
    const glb = await exportGlb(name);
    const a = el("a");
    a.href = URL.createObjectURL(new Blob([glb], { type: "model/gltf-binary" }));
    a.download = name + ".glb";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) { toast("Export fehlgeschlagen"); }
}

/* ── Hochgeladene Modelle ── */
/* Animationen aus einer Datei hängen an Knoten-NAMEN. Zwei Uploads derselben
   Datei oder ein Teil gleichen Namens würden sich in die Quere kommen — darum
   werden die Spuren auf die eindeutige Kennung des Knotens umgeschrieben. */
function bindClips(clips, searchRoot) {
  const out = [];
  (clips || []).forEach((clip) => {
    const tracks = [];
    let first = null;
    clip.tracks.forEach((t) => {
      let b;
      try { b = THREE.PropertyBinding.parseTrackName(t.name); } catch (e) { return; }
      // Manche Formate hängen Spuren an "….bones[Name].eigenschaft" statt an den Knoten selbst.
      const node = b.objectName === "bones" && b.objectIndex !== undefined ? searchRoot.getObjectByName(String(b.objectIndex))
        : b.objectName ? null : THREE.PropertyBinding.findNode(searchRoot, b.nodeName);
      if (!node) return;
      const copy = t.clone();
      copy.name = node.uuid + "." + b.propertyName + (b.propertyIndex !== undefined ? "[" + b.propertyIndex + "]" : "");
      tracks.push(copy);
      first = first || node;
    });
    if (tracks.length) out.push({ clip: new THREE.AnimationClip(clip.name || "Bewegung", clip.duration, tracks), node: first });
  });
  return out;
}
function isInside(node, ancestor) {
  for (let o = node.parent; o; o = o.parent) if (o === ancestor) return true;
  return false;
}
/* Ältere glTF-Dateien (viele Downloads aus Modell-Sammlungen) beschreiben ihr
   Material als "Specular/Glossiness". three.js liest das nicht mehr — übrig
   bliebe ein dunkles Metall ohne Farbe und Bild. Hier werden wenigstens
   Grundfarbe, Farbbild und Glanz ins Standardmaterial übernommen. */
const SPEC_GLOSS = "KHR_materials_pbrSpecularGlossiness";
function gltfLoader(manager) {
  const loader = new GLTFLoader(manager);
  loader.register((parser) => ({
    name: SPEC_GLOSS,
    extendMaterialParams(index, params) {
      const def = parser.json.materials[index] || {}, ext = def.extensions && def.extensions[SPEC_GLOSS];
      if (!ext) return Promise.resolve();
      const f = ext.diffuseFactor;
      if (Array.isArray(f) && f.length >= 3) {
        params.color = new THREE.Color().setRGB(f[0], f[1], f[2], THREE.LinearSRGBColorSpace);
        if (typeof f[3] === "number") params.opacity = f[3];
      }
      params.metalness = 0;
      params.roughness = Math.min(1, Math.max(0.3, 1 - (typeof ext.glossinessFactor === "number" ? ext.glossinessFactor : 1)));
      return ext.diffuseTexture ? parser.assignTexture(params, "map", ext.diffuseTexture, THREE.SRGBColorSpace) : Promise.resolve();
    },
  }));
  return loader;
}
/* Beim Wieder-Öffnen: die hochgeladenen Teile stecken in der gespeicherten
   Datei selbst und werden dort an ihrer Kennung wiedergefunden. */
async function adoptImports(buffer, ownMotions) {
  const gltf = await new GLTFLoader().parseAsync(buffer, "");
  // Im Studio angelegte Bewegungen stecken ebenfalls als Animation in der
  // Datei — auch solche, die ein Einzelteil IM Upload bewegen. Sie entstehen
  // aus den Bearbeitungsdaten neu und zählen nicht zu "aus der Datei".
  const own = new Set((ownMotions || []).map((mo) => mo && mo.name));
  const found = [], guests = [];
  gltf.scene.traverse((o) => {
    if (o.userData && o.userData.studioPart) found.push(o);
    else if (o.userData && o.userData.studioFollower) guests.push(o);
  });
  const bound = bindClips(gltf.animations, gltf.scene);
  // Ein fest verbundener Upload steckt in der Datei im Inneren eines anderen:
  // eine Bewegung gehört dem innersten Upload, in dem ihr Knoten liegt.
  const ownerOf = (node) => { for (let o = node.parent; o; o = o.parent) if (found.includes(o)) return o; return null; };
  found.forEach((w) => importClips.set(String(w.userData.studioPart), []));
  bound.forEach((b) => {
    const w = ownerOf(b.node);
    if (w && !own.has(b.clip.name)) importClips.get(String(w.userData.studioPart)).push(b.clip);
  });
  // Erst alles auseinandernehmen, dann aufnehmen — sonst zählte ein fest
  // verbundenes Teil zum Inhalt des Modells, an dem es hängt.
  guests.forEach((o) => o.removeFromParent());
  found.forEach((w) => w.removeFromParent());
  found.forEach((w) => registerImport(String(w.userData.studioPart), w));
}
/* asDocument: die Datei wird nicht als Teil eingefügt, sondern selbst zum
   Modell — unverändert in Lage und Größe, damit ein Spiel, das sie schon
   benutzt, nach dem Speichern dasselbe Modell an derselben Stelle bekommt. */
async function importBuffer(buffer, label, asDocument) {
  if (!asDocument && !roomFor(1)) return false;
  let gltf;
  try {
    gltf = await gltfLoader().parseAsync(buffer, "");
  } catch (e) {
    toast("Die Datei lässt sich nicht lesen – bitte als glTF-Binärdatei (.glb) exportieren");
    return false;
  }
  const content = gltf.scene;
  const extra = [];
  let meshes = 0;
  content.traverse((o) => { if (o.isMesh) meshes++; if (o.isLight || o.isCamera) extra.push(o); });
  if (!meshes) { toast("In der Datei steckt kein Modell"); return false; }
  extra.forEach((o) => o.removeFromParent());   // Lampen und Kameras gehören der Szene des Spiels
  return addContent(content, bindClips(gltf.animations, content), label, asDocument);
}
/* Fertigen Inhalt (aus einer Datei oder aus dem laufenden Spiel) als Teil
   aufnehmen. */
function addContent(content, bound, label, asDocument, quiet) {
  if (!asDocument && !roomFor(1)) return false;
  const title = String(label || "Modell").slice(0, 40);
  if (asDocument) startDocument(title, [], slugify(title));

  const id = uid();
  const wrapper = new THREE.Group();
  if (asDocument) {
    wrapper.add(content);
  } else {
    // Auf den Boden und in die Mitte stellen; nur völlig aus dem Rahmen
    // fallende Größen (Millimeter- oder Kilometer-Modelle) werden angepasst.
    content.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(content);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const largest = Math.max(size.x, size.y, size.z) || 1;
    const fit = (largest > 6 || largest < 0.2) ? 1.5 / largest : 1;
    const inner = new THREE.Group();
    inner.name = "Inhalt";
    inner.scale.setScalar(fit);
    inner.position.set(-center.x * fit, -box.min.y * fit, -center.z * fit);
    inner.add(content);
    wrapper.add(inner);
    const [x, z] = freeSlot();
    wrapper.position.set(x, 0, z);
  }
  releasePivot();
  wrapper.name = uniqueName(title);
  registerImport(id, wrapper);
  importClips.set(id, []);
  root.add(wrapper);
  parts.push(wrapper);
  bound.forEach((b) => {
    b.clip.name = asDocument ? b.clip.name : uniqueClipName(b.clip.name);
    importClips.get(id).push(b.clip);
  });
  if (asDocument) {
    resetHistory();
    savedState = stateKey();
    select([wrapper]);
  } else {
    select([wrapper]);
    commit();
  }
  frameAll();
  if (!asDocument && !quiet) toast(bound.length ? "Eingefügt – mit " + bound.length + " Bewegung" + (bound.length > 1 ? "en" : "") + " aus der Datei" : "Eingefügt");
  return wrapper;
}
/* Eine Datei bearbeiten, die nicht aus dem Studio stammt (z.B. ein von Claude
   ins Spiel kopierter Blender-Export). */
async function openForeign(mo, quiet) {
  if (!quiet && !confirmDiscard()) return;
  try {
    const r = await fetch(mo.url + "?t=" + mo.mtime, { cache: "no-store" });
    if (!r.ok) throw new Error("http_" + r.status);
    if (!await importBuffer(await r.arrayBuffer(), mo.name, true)) return;
    foreignName = mo.name;
    closeDrawers();
  } catch (e) { toast("Laden fehlgeschlagen (" + e.message + ")"); }
}
/* ── Hochladen in beliebigen 3D-Formaten ──
   Ein Modell besteht oft aus mehreren Dateien (.gltf + .bin + Bilder, .obj +
   .mtl + Bilder) und kommt dann als ZIP oder als Mehrfachauswahl. Alle Dateien
   landen in einer Tabelle; fragt ein Lader nach "textur.png", bekommt er die
   Datei dieses Namens aus der Tabelle statt einer Adresse auf dem Server. */
const VENDOR = "../../assets/vendor/three/";
const MODEL_EXT = ["glb", "gltf", "fbx", "obj", "dae", "usdz", "usd", "usda", "usdc", "3mf", "stl", "ply"];
const UPLOAD_LIMIT = 400 * 1024 * 1024;
/* Platzhalter für ein Bild, das nicht mitgeschickt wurde: weiß (ein
   durchsichtiges würde das ganze Modell schwarz färben) und 3 × 5 Punkte groß —
   an dieser Größe wird es nach dem Laden wiedererkannt und entfernt. */
const BLANK_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAAFCAIAAAAPE8H1AAAADklEQVR42mP4DwMMRLIAYQks1OXGpboAAAAASUVORK5CYII=";
const TEXTURE_SLOTS = ["map", "normalMap", "emissiveMap", "roughnessMap", "metalnessMap", "aoMap", "alphaMap", "bumpMap", "specularMap", "lightMap", "displacementMap"];
const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name) || [0, ""])[1].toLowerCase();
const fileOf = (path) => String(path).split(/[\\/]/).pop();
const IMAGE_EXT = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tga"];
const IMAGE_MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp" };
const dirOf = (path) => String(path).replace(/\\/g, "/").split("/").slice(0, -1).join("/");
/* Namen vergleichbar machen: "Holz Textur_01.PNG" und "holz-textur 01" meinen
   dieselbe Datei — Modelle und Archive schreiben das selten gleich. */
const plainName = (name) => fileOf(name).replace(/\.[^.]+$/, "").normalize("NFD").replace(/[^a-z0-9]+/gi, "").toLowerCase();
async function gatherFiles(list) {
  const files = new Map();          // Pfad → Uint8Array
  let total = 0, unzip = null;
  // Sammlungen packen oft ein Archiv ins Archiv (source/modell.zip neben
  // textures/) — auch dessen Inhalt gehört dazu.
  const unpack = async (bytes, prefix, depth) => {
    if (!unzip) unzip = (await import(VENDOR + "fflate.module-0.164.1.js")).unzipSync;
    const entries = unzip(bytes);
    for (const raw of Object.keys(entries)) {
      const path = raw.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
      if (path.endsWith("/") || /(^|\/)(__MACOSX\/|\.)/.test(path)) continue;   // Ordner, Mac-Beiwerk, Verstecktes
      total += entries[raw].length;
      if (total > UPLOAD_LIMIT) throw new Error("too_big");
      if (extOf(path) === "zip" && depth < 2) {
        try { await unpack(entries[raw], prefix + path.replace(/\.zip$/i, "") + "/", depth + 1); } catch (e) { if (e.message === "too_big") throw e; }
      } else {
        files.set(prefix + path, entries[raw]);
      }
    }
  };
  for (const file of Array.from(list || [])) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (extOf(file.name) === "zip") {
      await unpack(bytes, "", 0);
    } else {
      total += bytes.length;
      files.set(file.name, bytes);
    }
    if (total > UPLOAD_LIMIT) throw new Error("too_big");
  }
  return files;
}
function fileTable(files) {
  // Jede Datei bekommt eine Adresse im Browser — mit Dateityp, sonst erkennen
  // manche Browser ein Bild darin nicht.
  const entries = [];
  files.forEach((data, path) => {
    const ext = extOf(path);
    entries.push({ path: path.replace(/\\/g, "/"), name: fileOf(path).toLowerCase(), plain: plainName(path), ext, data,
      url: URL.createObjectURL(new Blob([data], IMAGE_MIME[ext] ? { type: IMAGE_MIME[ext] } : undefined)) });
  });
  const manager = new THREE.LoadingManager();
  const missing = new Set(), referenced = new Set();
  let pending = 0, base = "";
  const start = manager.itemStart, end = manager.itemEnd, error = manager.itemError;
  manager.itemStart = (url) => { pending++; start(url); };
  manager.itemEnd = (url) => { pending--; end(url); };
  manager.itemError = (url) => { error(url); };
  // Gibt es denselben Namen in mehreren Ordnern, gilt die Datei, die dem
  // gerade gelesenen Modell am nächsten liegt.
  const near = (list) => {
    if (list.length < 2) return list[0] || null;
    const here = base ? base.split("/") : [];
    const shared = (e) => { const d = dirOf(e.path).split("/"); let n = 0; while (n < here.length && n < d.length && here[n] === d[n]) n++; return n * 100 - d.length; };
    return list.slice().sort((x, y) => shared(y) - shared(x))[0];
  };
  const isImage = (e) => IMAGE_EXT.includes(e.ext);
  const lookup = (wanted) => {
    let name = String(wanted).split(/[?#]/)[0];
    try { name = decodeURIComponent(name); } catch (e) { /* Name bleibt, wie er ist */ }
    const rel = name.replace(/\\/g, "/").replace(/^(\.\/)+/, "").toLowerCase();
    const short = fileOf(name).toLowerCase();
    // 1. derselbe Pfad vom Modell aus, 2. derselbe Dateiname irgendwo im Archiv
    let hit = entries.find((e) => e.path.toLowerCase() === (base ? base.toLowerCase() + "/" : "") + rel) || near(entries.filter((e) => e.name === short));
    if ((!hit || !isImage(hit)) && /\.(png|jpe?g|webp|gif|bmp|tga|tiff?|dds|psd|exr|hdr|ktx2?)$/i.test(short)) {
      // 3. dasselbe Bild in anderer Schreibweise oder einem anderen Format:
      // Modelle nennen oft "Holz Textur.tga", mitgeliefert wird holz_textur.png.
      const plain = plainName(short);
      const same = entries.filter((e) => isImage(e) && e.plain === plain);
      hit = near(same.filter((e) => e.ext !== "tga")) || near(same) || null;   // ein Bild, das der Browser nicht lesen kann, zählt als fehlend
    }
    return { hit: hit || null, name: fileOf(name) };
  };
  manager.setURLModifier((url) => {
    if (/^(blob:|data:)/.test(url)) return url;
    // Fehlt eine Datei (typisch: eine Textur wurde nicht mitgeschickt), gibt es
    // den Platzhalter statt einer Anfrage ins Leere.
    const found = lookup(url);
    if (!found.hit) { missing.add(found.name); return BLANK_PNG; }
    referenced.add(found.hit);
    return found.hit.url;
  });
  return {
    manager, missing, entries, referenced, lookup,
    setBase: (path) => { base = dirOf(path); },
    find: (name) => { const found = lookup(name).hit; return found ? found.data : null; },
    // Texturen laden nach — erst wenn alles da ist, stimmt Bild und Export.
    settle: async () => { for (let i = 0; i < 200 && pending > 0; i++) await new Promise((r) => setTimeout(r, 100)); },
    dispose: () => entries.forEach((e) => URL.revokeObjectURL(e.url)),
  };
}
/* Targa- und DDS-Bilder kann der Browser nicht selbst lesen; die Lader fragen
   dafür nach einem eigenen Lader. Der hier schaut zuerst in die Tabelle: liegt
   das Bild als .png/.jpg bei, wird das genommen. */
function tgaHandler(table, TGALoader) {
  return {
    setPath() { return this; },
    load(url, onLoad, onProgress, onError) {
      const found = table.lookup(url);
      if (!found.hit) table.missing.add(found.name);
      else table.referenced.add(found.hit);
      if (found.hit && found.hit.ext === "tga" && TGALoader) return new TGALoader(table.manager).load(found.hit.url, onLoad, onProgress, onError);
      if (found.hit && found.hit.ext === "tga") table.missing.add(found.name);
      return new THREE.TextureLoader(table.manager).load(found.hit && found.hit.ext !== "tga" ? found.hit.url : BLANK_PNG, onLoad, onProgress, onError);
    },
  };
}
/* ── Bilder, die niemand nennt ──
   Viele Archive enthalten die Bilder, aber das Modell verweist nicht (richtig)
   darauf: der Export hat die Verknüpfung verloren, sie zeigt auf eine .psd,
   oder es gibt gar keine .mtl. Dann werden die Dateien durchsucht und nach
   Namen zugeordnet — Bild ↔ Material, Bild ↔ Netz, Bild ↔ Modelldatei. Passt
   kein Name und liegt genau ein Farbbild bei, bekommt es das ganze Modell
   (so arbeiten Sammlungen mit einer gemeinsamen Farbpalette). */
const IMAGE_KINDS = [
  ["normal", /^(normal|normals|nrm|nor|norm)(gl|dx|opengl|directx)?$/],
  ["rough", /^(rough|roughness)$/],
  ["metal", /^(metal|metallic|metalness)$/],
  ["emissive", /^(emissive|emission|emit|glow)$/],
  ["other", /^(bump|height|disp|displacement|ao|occlusion|ambientocclusion|orm|arm|rma|mra|pbr|mr|metallicroughness|roughnessmetallic|mask|spec|specular|gloss|glossiness|opacity|alpha|transparency|lightmap)(gl|dx|opengl|directx)?$/],
  ["base", /^(basecolor|basecolour|base|albedo|diffuse|diff|color|colour|col|alb|tex|texture|dif|d|c)$/],
];
const NOT_A_TEXTURE = /(^|[^a-z])(preview|thumb|thumbnail|screenshot|screen|render|cover|icon|logo|license|licence|readme|promo|banner)([^a-z]|$)/i;
/* "Ritter_BaseColor_2k.png" → Farbbild, Kern "ritter"; "Ritter_Normal.png" →
   Art "normal", derselbe Kern: so finden die Bilder eines Satzes zueinander.
   `sure`: der Name sagt ausdrücklich, dass es das Farbbild ist. `bare`: die
   Datei heißt nur nach ihrer Aufgabe ("diffuse.png", "normal.png"). */
function imageRole(entry) {
  const file = fileOf(entry.path).replace(/\.[^.]+$/, "");
  const words = file.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    .filter((w) => !/^(\d+k|\d{3,4}|[1248]k|png|jpg|tga|low|high|lod\d*)$/.test(w));
  const kindOf = (w) => (IMAGE_KINDS.find((r) => r[1].test(w)) || [""])[0];
  let kind = "", bare = false;
  while (words.length > 1) {
    const found = kindOf(words[words.length - 1]);
    if (!found) break;
    words.pop();
    if (!kind || kind === "base") kind = found;
  }
  if (!kind && words.length === 1 && kindOf(words[0])) { kind = kindOf(words[0]); bare = true; }
  return { role: kind && kind !== "base" ? "skip" : "base", kind, sure: kind === "base", bare, core: words.join(""), dx: /(^|[^a-z])(dx|directx)([^a-z]|$)|(dx|directx)$/i.test(file) };
}
async function adoptLooseImages(object, table, modelPath) {
  const roles = table.entries.filter((e) => IMAGE_EXT.includes(e.ext) && !NOT_A_TEXTURE.test(fileOf(e.path))).map((e) => Object.assign({ entry: e }, imageRole(e)));
  const images = roles.filter((i) => i.role === "base");
  const none = { used: [], left: 0 };
  if (!images.length) return none;
  // Materialien ohne Bild, deren Netz Bildkoordinaten hat (ohne die ließe sich nichts auflegen).
  const bare = new Map();            // Material → Namen der Netze, die es tragen
  let withMap = 0;
  object.traverse((o) => materialsOf(o).forEach((m) => {
    if (!m) return;
    if (m.map) { withMap++; return; }
    if (!o.geometry || !o.geometry.attributes.uv) return;
    if (!bare.has(m)) bare.set(m, []);
    bare.get(m).push(plainName(o.name || ""));
  }));
  if (!bare.size) return none;
  const model = plainName(modelPath), here = dirOf(modelPath);
  const closeness = (i) => { const a = here.split("/"), b = dirOf(i.entry.path).split("/"); let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
  const alike = (a, b) => a && b && (a === b ? 3 : (a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a))) ? 2 : 0);
  const picks = new Map();
  bare.forEach((meshes, m) => {
    const name = plainName(m.name || "");
    let best = null;
    images.forEach((i) => {
      const score = Math.max(alike(i.core, name) * 10, ...meshes.map((n) => alike(i.core, n) * 6), 0);
      if (score && (!best || score > best.score || (score === best.score && closeness(i) > closeness(best.i)))) best = { i, score };
    });
    if (best) picks.set(m, best.i);
  });
  // Kein Name passt: ein Bild, das wie die Modelldatei heißt — oder das einzige
  // Farbbild, das kein anderes Material schon benutzt.
  const rest = Array.from(bare.keys()).filter((m) => !picks.has(m));
  if (rest.length) {
    const free = images.filter((i) => !table.referenced.has(i.entry) && !Array.from(picks.values()).includes(i));
    const named = free.filter((i) => alike(i.core, model)).sort((x, y) => alike(y.core, model) - alike(x.core, model) || closeness(y) - closeness(x));
    // Liegen mehrere Bilder bei, zählt das, das sich selbst Farbbild nennt
    // (texture_diffuse.png neben shaded.png und texture_pbr.png).
    const sure = free.filter((i) => i.sure), pool = sure.length ? sure : free;
    const only = named[0] || (pool.length === 1 && (!withMap && !picks.size || rest.length === 1) ? pool[0] : null);
    if (only) rest.forEach((m) => picks.set(m, only));
  }
  if (!picks.size) return none;
  const flip = !["glb", "gltf"].includes(extOf(modelPath));    // glTF zählt die Bildzeilen von oben
  const loaded = new Map();
  let TGALoader = null;
  const load = async (i, colour) => {
    if (loaded.has(i)) return loaded.get(i);
    let tex = null;
    try {
      if (i.entry.ext === "tga" && !TGALoader) TGALoader = (await import(VENDOR + "TGALoader-0.164.1.js")).TGALoader;
      tex = await (i.entry.ext === "tga" ? new TGALoader(table.manager) : new THREE.TextureLoader(table.manager)).loadAsync(i.entry.url);
      tex.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.flipY = flip;
      tex.name = fileOf(i.entry.path);
    } catch (e) { tex = null; }           // nicht lesbar: das Material behält seine Grundfarbe
    loaded.set(i, tex);
    return tex;
  };
  // Rauheit und Metall stehen in glTF gemeinsam in einem Bild (Grün und Blau).
  const packs = new Map();
  const pack = async (rough, metal) => {
    const key = (rough ? rough.entry.path : "") + "\n" + (metal ? metal.entry.path : "");
    if (packs.has(key)) return packs.get(key);
    const a = rough && await load(rough, false), b = metal && await load(metal, false);
    let tex = null;
    const first = (a && a.image) || (b && b.image);
    if (first && first.width) {
      const f = Math.min(1, textureMax() / Math.max(first.width, first.height)), w = Math.max(1, Math.round(first.width * f)), h = Math.max(1, Math.round(first.height * f));
      const read = (t) => {
        if (!t || !t.image || !t.image.width) return null;
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const g = c.getContext("2d");
        try { g.drawImage(t.image, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; } catch (e) { return null; }
      };
      const ra = read(a), mb = read(b), canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const g = canvas.getContext("2d"), out = g.createImageData(w, h), d = out.data;
      for (let p = 0; p < d.length; p += 4) { d[p] = 255; d[p + 1] = ra ? ra[p] : 255; d[p + 2] = mb ? mb[p] : 255; d[p + 3] = 255; }
      g.putImageData(out, 0, 0);
      tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.NoColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.flipY = flip;
      tex.name = "metallicRoughness";
      tex.userData.mimeType = "image/jpeg";
      fitted.add(tex);
    }
    packs.set(key, tex);
    return tex;
  };
  const used = new Set();
  for (const [m, i] of picks) {
    const tex = await load(i, true);
    if (!tex) continue;
    m.map = tex;
    // Ohne Bild stand hier nur eine Ersatzfarbe (meist Grau oder Schwarz) —
    // sie würde das Bild abdunkeln.
    if (m.color) { const c = m.color, spread = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b); if (spread < 0.04) c.set(0xffffff); }
    m.needsUpdate = true;
    used.add(tex.name);
    if (!m.isMeshStandardMaterial) continue;
    // Was zum selben Satz gehört: Oberfläche (Normalen), Rauheit, Metall, Leuchten.
    const here = dirOf(i.entry.path);
    const mate = (kind) => roles.find((o) => o.kind === kind && o !== i && dirOf(o.entry.path) === here && (o.bare ? i.bare : o.core === i.core));
    const normal = mate("normal"), rough = mate("rough"), metal = mate("metal"), glow = mate("emissive");
    if (normal && !m.normalMap) {
      const t = await load(normal, false);
      if (t) { m.normalMap = t; if (normal.dx) m.normalScale.set(1, -1); used.add(t.name); }
    }
    if ((rough || metal) && !m.roughnessMap && !m.metalnessMap) {
      const t = await pack(rough, metal);
      if (t) {
        m.roughnessMap = m.metalnessMap = t;
        if (rough) m.roughness = 1;
        m.metalness = metal ? 1 : 0;
        [rough, metal].forEach((o) => { if (o && loaded.get(o)) used.add(loaded.get(o).name); });
      }
    }
    if (glow && !m.emissiveMap) {
      const t = await load(glow, true);
      if (t) { m.emissiveMap = t; m.emissive.set(0xffffff); used.add(t.name); }
    }
  }
  return { used: Array.from(used), left: Array.from(bare.keys()).filter((m) => !m.map).length };
}
/* ── Große .obj-Dateien ──
   Scans und Modelle aus KI-Werkzeugen kommen als .obj mit einer halben Million
   Dreiecken und 50–100 MB Text. Der allgemeine Lader macht daraus Millionen
   kleiner Zeichenketten; hier wird stattdessen direkt in den Bytes gelesen und
   gleich verschweißt (eine Ecke je Ort + Bildausschnitt + Normale). Fehlen
   Normalen in der Datei, entstehen glatte aus den Flächen. */
const OBJ_FAST_BYTES = 3 * 1024 * 1024;
class Grow {
  constructor(Type, size) { this.Type = Type; this.a = new Type(size); this.n = 0; }
  room(k) {
    if (this.n + k <= this.a.length) return;
    const b = new this.Type(Math.max(this.a.length * 2, this.n + k));
    b.set(this.a.subarray(0, this.n));
    this.a = b;
  }
}
const linear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));   // Farben in .obj sind sRGB
const POW10 = Array.from({ length: 40 }, (x, i) => Math.pow(10, i));
function parseObjFast(b) {
  const n = b.length, decoder = new TextDecoder();
  const P = new Grow(Float32Array, 1 << 16), T = new Grow(Float32Array, 1 << 16), N = new Grow(Float32Array, 1 << 12);
  let C = null, i = 0, mtllib = "", material = "", pending = "", cur = null;
  const objects = [], corner = new Int32Array(3 * 256);
  const blank = (c) => c === 32 || c === 9;
  const num = () => {
    while (i < n && blank(b[i])) i++;
    const start = i;
    let neg = false, mant = 0, digits = 0, dec = 0, any = 0, c = b[i];
    if (c === 45) { neg = true; c = b[++i]; } else if (c === 43) c = b[++i];
    while (c >= 48 && c <= 57) { any++; if (digits < 17) { mant = mant * 10 + (c - 48); digits++; } else dec--; c = b[++i]; }
    if (c === 46) {
      c = b[++i];
      while (c >= 48 && c <= 57) { any++; if (digits < 17) { mant = mant * 10 + (c - 48); digits++; dec++; } c = b[++i]; }
    }
    if (!any) { i = start; return NaN; }
    if (c === 101 || c === 69) {
      const mark = i;
      let eneg = false, e = 0, ed = 0;
      c = b[++i];
      if (c === 45) { eneg = true; c = b[++i]; } else if (c === 43) c = b[++i];
      while (c >= 48 && c <= 57) { e = e * 10 + (c - 48); ed++; c = b[++i]; }
      if (ed) dec += eneg ? e : -e; else i = mark;
    }
    const v = dec > 0 ? (dec < 40 ? mant / POW10[dec] : 0) : dec < 0 ? (dec > -40 ? mant * POW10[-dec] : Infinity) : mant;
    return neg ? -v : v;
  };
  const int = () => {
    let neg = false, v = 0, c = b[i];
    if (c === 45) { neg = true; c = b[++i]; }
    while (c >= 48 && c <= 57) { v = v * 10 + (c - 48); c = b[++i]; }
    return neg ? -v : v;
  };
  const rest = () => {
    let s = i;
    while (i < n && b[i] !== 10) i++;
    let e = i;
    while (s < e && blank(b[s])) s++;
    while (e > s && (blank(b[e - 1]) || b[e - 1] === 13)) e--;
    return decoder.decode(b.subarray(s, e));
  };
  while (i < n) {
    let c0 = b[i];
    while (i < n && (blank(c0) || c0 === 13 || c0 === 10)) c0 = b[++i];
    if (i >= n) break;
    const c1 = b[i + 1];
    if (c0 === 118 && blank(c1)) {                       // v x y z [r g b]
      i += 2;
      const x = num(), y = num(), z = num(), r = num(), g = r === r ? num() : NaN, bl = g === g ? num() : NaN;
      P.room(3);
      P.a[P.n] = x || 0; P.a[P.n + 1] = y || 0; P.a[P.n + 2] = z || 0;
      const has = bl === bl;                             // "v x y z w" ist keine Farbe
      if (C || has) {
        const at = P.n;
        if (!C) { C = new Grow(Float32Array, Math.max(P.a.length, 1 << 16)); C.a.fill(1, 0, at); C.n = at; }
        C.room(3);
        C.a[at] = has ? linear(r) : 1; C.a[at + 1] = has ? linear(g) : 1; C.a[at + 2] = has ? linear(bl) : 1;
        C.n = at + 3;
      }
      P.n += 3;
    } else if (c0 === 118 && c1 === 116) {               // vt u v
      i += 2;
      const u = num(), v = num();
      T.room(2);
      T.a[T.n++] = u || 0; T.a[T.n++] = v || 0;
    } else if (c0 === 118 && c1 === 110) {               // vn x y z
      i += 2;
      const x = num(), y = num(), z = num();
      N.room(3);
      N.a[N.n++] = x || 0; N.a[N.n++] = y || 0; N.a[N.n++] = z || 0;
    } else if (c0 === 102 && blank(c1)) {                // f v/vt/vn …
      i += 2;
      const nP = P.n / 3, nT = T.n / 2, nN = N.n / 3;
      let k = 0, good = true;
      for (;;) {
        while (i < n && blank(b[i])) i++;
        const c = b[i];
        if (!(c === 45 || (c >= 48 && c <= 57)) || k >= 256) break;
        let v = int(), t = 0, nn = 0;
        if (b[i] === 47) { i++; if (b[i] !== 47) t = int(); if (b[i] === 47) { i++; nn = int(); } }
        v = v < 0 ? nP + v : v - 1; t = t < 0 ? nT + t : t - 1; nn = nn < 0 ? nN + nn : nn - 1;
        if (v < 0 || v >= nP) good = false;
        corner[k * 3] = v; corner[k * 3 + 1] = t >= nT ? -1 : t; corner[k * 3 + 2] = nn >= nN ? -1 : nn;
        k++;
      }
      if (good && k >= 3) {
        if (!cur || pending !== null) { cur = { name: pending || "", F: new Grow(Int32Array, 1 << 12), groups: [], uv: false, normal: false }; objects.push(cur); pending = null; }
        const F = cur.F, last = cur.groups[cur.groups.length - 1];
        if (!last || last.material !== material) cur.groups.push({ material, start: F.n / 9 });
        F.room((k - 2) * 9);
        for (let j = 2; j < k; j++) {
          for (const at of [0, j - 1, j]) {
            F.a[F.n++] = corner[at * 3]; F.a[F.n++] = corner[at * 3 + 1]; F.a[F.n++] = corner[at * 3 + 2];
            if (corner[at * 3 + 1] >= 0) cur.uv = true;
            if (corner[at * 3 + 2] >= 0) cur.normal = true;
          }
        }
      }
    } else if ((c0 === 111 || c0 === 103) && blank(c1)) { // o Name / g Name
      i += 2;
      pending = rest();
    } else if (c0 === 117 && c1 === 115 && b[i + 5] === 108 && blank(b[i + 6])) {   // usemtl
      i += 7;
      material = rest();
    } else if (c0 === 109 && c1 === 116 && b[i + 5] === 98 && blank(b[i + 6])) {    // mtllib
      i += 7;
      mtllib = mtllib || rest();
    }
    while (i < n && b[i] !== 10) i++;
  }
  // Ein sehr feines Modell wird gleich vereinfacht. Eigene Normalen je Ecke
  // (Blender schreibt sie so) trennen das Netz dabei an jeder Kante auf und
  // lassen kaum etwas wegfallen — bei solchen Modellen gelten deshalb glatte.
  if (objects.reduce((sum, o) => sum + o.F.n / 9, 0) > HEAVY_TRIANGLES) {
    objects.forEach((o) => { for (let k = 2; k < o.F.n; k += 3) o.F.a[k] = -1; o.normal = false; });
  }
  // Glatte Normalen für alles, was keine mitbringt: je Ort, nach Fläche gewichtet.
  let smooth = null;
  if (objects.some((o) => !o.normal)) {
    smooth = new Float32Array(P.n);
    const p = P.a;
    objects.forEach((o) => {
      if (o.normal) return;
      const F = o.F.a;
      for (let t = 0; t < o.F.n; t += 9) {
        const a = F[t] * 3, c = F[t + 3] * 3, d = F[t + 6] * 3;
        const ux = p[c] - p[a], uy = p[c + 1] - p[a + 1], uz = p[c + 2] - p[a + 2];
        const vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2];
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        smooth[a] += x; smooth[a + 1] += y; smooth[a + 2] += z;
        smooth[c] += x; smooth[c + 1] += y; smooth[c + 2] += z;
        smooth[d] += x; smooth[d + 1] += y; smooth[d + 2] += z;
      }
    });
  }
  const out = [];
  objects.forEach((o) => {
    const F = o.F.a, corners = o.F.n / 3;
    let size = 1024;
    while (size < corners * 2) size *= 2;
    const table = new Int32Array(size), mask = size - 1, key = new Int32Array(corners), index = new Uint32Array(corners);
    let count = 0;
    for (let c = 0; c < corners; c++) {
      const v = F[c * 3], t = F[c * 3 + 1], nn = F[c * 3 + 2];
      let h = (Math.imul(v, 73856093) ^ Math.imul(t + 1, 19349663) ^ Math.imul(nn + 1, 83492791)) & mask;
      for (;;) {
        const id = table[h] - 1;
        if (id < 0) { table[h] = count + 1; key[count] = c; index[c] = count++; break; }
        const k = key[id] * 3;
        if (F[k] === v && F[k + 1] === t && F[k + 2] === nn) { index[c] = id; break; }
        h = (h + 1) & mask;
      }
    }
    const position = new Float32Array(count * 3), normal = new Float32Array(count * 3);
    const uv = o.uv ? new Float32Array(count * 2) : null, color = C ? new Float32Array(count * 3) : null;
    for (let id = 0; id < count; id++) {
      const k = key[id] * 3, v = F[k] * 3, t = F[k + 1] * 2, nn = F[k + 2] * 3;
      position[id * 3] = P.a[v]; position[id * 3 + 1] = P.a[v + 1]; position[id * 3 + 2] = P.a[v + 2];
      if (uv && t >= 0) { uv[id * 2] = T.a[t]; uv[id * 2 + 1] = T.a[t + 1]; }
      const src = o.normal && nn >= 0 ? N.a : smooth, at = o.normal && nn >= 0 ? nn : v;
      let x = src ? src[at] : 0, y = src ? src[at + 1] : 1, z = src ? src[at + 2] : 0;
      const len = Math.hypot(x, y, z) || 1;
      normal[id * 3] = x / len; normal[id * 3 + 1] = y / len; normal[id * 3 + 2] = z / len;
      if (color) { color[id * 3] = C.a[v]; color[id * 3 + 1] = C.a[v + 1]; color[id * 3 + 2] = C.a[v + 2]; }
    }
    // Dreiecke nach Material ordnen: eine Gruppe je Material.
    const names = [];
    o.groups.forEach((g) => { if (!names.includes(g.material)) names.push(g.material); });
    let sorted = index;
    const groups = [];
    if (names.length > 1) {
      sorted = new Uint32Array(corners);
      let at = 0;
      names.forEach((name, mi) => {
        const start = at;
        o.groups.forEach((g, gi) => {
          if (g.material !== name) return;
          const from = g.start * 3, to = gi + 1 < o.groups.length ? o.groups[gi + 1].start * 3 : corners;
          sorted.set(index.subarray(from, to), at);
          at += to - from;
        });
        groups.push({ start, count: at - start, materialIndex: mi });
      });
    }
    out.push({ name: o.name, position, normal, uv, color, index: sorted, groups, materials: names });
  });
  return { objects: out, mtllib, triangles: out.reduce((sum, o) => sum + o.index.length / 3, 0) };
}
function objectFromObj(parsed, creator, label) {
  const made = new Map();
  const material = (name, colored) => {
    const key = name + (colored ? "\u0001" : "");
    if (!made.has(key)) {
      let m = creator && name ? creator.create(name) : null;
      if (!m) m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
      if (colored) { m = m.clone(); m.vertexColors = true; }
      m.name = name;
      made.set(key, m);
    }
    return made.get(key);
  };
  const group = new THREE.Group();
  parsed.objects.forEach((o) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(o.position, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(o.normal, 3));
    if (o.uv) geo.setAttribute("uv", new THREE.BufferAttribute(o.uv, 2));
    if (o.color) geo.setAttribute("color", new THREE.BufferAttribute(o.color, 3));
    geo.setIndex(new THREE.BufferAttribute(o.index, 1));
    o.groups.forEach((g) => geo.addGroup(g.start, g.count, g.materialIndex));
    const mats = o.materials.map((name) => material(name, !!o.color));
    const mesh = new THREE.Mesh(geo, mats.length > 1 ? mats : mats[0] || material("", !!o.color));
    mesh.name = o.name || label;
    group.add(mesh);
  });
  return group;
}

/* ── Schwere Modelle leichter machen ──
   Ein Modell mit einer halben Million Dreiecken ist für ein Spiel im Browser
   zu schwer und als Datei zu groß. Beim Hochladen wird es deshalb auf eine
   brauchbare Zahl vereinfacht (meshoptimizer, MIT): die Form bleibt, die
   Bildausschnitte bleiben, es fallen nur Ecken weg. */
const HEAVY_TRIANGLES = 60000;
const LIGHT_TRIANGLES = 40000;
const trianglesOf = (geo) => Math.floor((geo.index ? geo.index.count : geo.attributes.position.count) / 3);
function simplifyGeometry(tool, geo, target, weld) {
  if (!geo.index) geo = weld(geo);
  const pos = geo.attributes.position, count = pos.count;
  let points = pos.array;
  if (pos.isInterleavedBufferAttribute || !(points instanceof Float32Array) || pos.normalized || pos.itemSize !== 3) {
    points = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { points[i * 3] = pos.getX(i); points[i * 3 + 1] = pos.getY(i); points[i * 3 + 2] = pos.getZ(i); }
  }
  const all = geo.index.array, total = Math.floor(all.length / 3);
  const spans = geo.groups.length > 1 ? geo.groups.map((g) => ({ start: g.start, count: Math.min(g.count, all.length - g.start), materialIndex: g.materialIndex })) : [{ start: 0, count: total * 3 }];
  const pieces = [], groups = [];
  let length = 0;
  spans.forEach((s) => {
    const part = new Uint32Array(all.subarray(s.start, s.start + Math.floor(s.count / 3) * 3));
    const want = Math.max(1, Math.ceil(part.length / 3 * target / total)) * 3;
    // Mehrere Materialien: die Nähte zwischen ihnen bleiben stehen, sonst klaffen Lücken.
    const got = want < part.length ? tool.simplify(part, points, 3, want, 0.05, spans.length > 1 ? ["LockBorder"] : [])[0] : part;
    if (spans.length > 1) groups.push({ start: length, count: got.length, materialIndex: s.materialIndex });
    pieces.push(got);
    length += got.length;
  });
  const index = new Uint32Array(length);
  let at = 0;
  pieces.forEach((p) => { index.set(p, at); at += p.length; });
  const light = subGeometry({ attributes: geo.attributes, morphAttributes: geo.morphAttributes, morphTargetsRelative: geo.morphTargetsRelative, index: { array: index } },
    Array.from({ length: length / 3 }, (x, i) => i));
  groups.forEach((g) => light.addGroup(g.start, g.count, g.materialIndex));
  light.name = geo.name;
  light.userData = geo.userData;
  return light;
}
async function lighten(object) {
  const meshes = [];
  let total = 0;
  object.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    meshes.push(o);
    total += trianglesOf(o.geometry);
  });
  if (total <= HEAVY_TRIANGLES) return null;
  let tool, weld;
  try {
    tool = (await import(VENDOR + "meshopt_simplifier-1.3.0.js")).MeshoptSimplifier;
    if (!tool.supported) throw new Error("wasm");
    await tool.ready;
    weld = (await import(VENDOR + "BufferGeometryUtils-0.164.1.js")).mergeVertices;
  } catch (e) {
    return { from: total, to: total };
  }
  const done = new Map();
  let after = 0;
  for (const o of meshes) {
    const geo = o.geometry, have = trianglesOf(geo);
    if (!done.has(geo)) {
      let light = geo;
      const target = Math.max(Math.ceil(have * LIGHT_TRIANGLES / total), Math.min(have, 200));
      if (target < have) { try { light = simplifyGeometry(tool, geo, target, weld); } catch (e) { light = geo; } }
      done.set(geo, light);
      await new Promise((r) => setTimeout(r, 0));
    }
    o.geometry = done.get(geo);
    after += trianglesOf(o.geometry);
  }
  return { from: total, to: after };
}

/* ── Bilder passend machen ──
   Bilder mit 2048 oder 4096 Punkten Kantenlänge machen ein Modell viele MB
   schwer, ohne dass man es auf einer Spielfigur sieht. Große Bilder werden auf
   die eingestellte Größe verkleinert (Auswahl „Große Bilder beim Hochladen
   verkleinern“, bleibt im Browser gespeichert) und – wenn nichts durchsichtig ist – als JPEG
   gespeichert. Kleine Bilder (Farbpaletten, Pixelgrafik) bleiben unberührt. */
const TEXTURE_SIZES = [512, 1024, 2048, 4096, 0];   // 0 = Bilder bleiben, wie sie sind
const TEXTURE_KEY = "brettspiele.studio.bildgroesse";
let textureLimit = 1024;
try { const v = Number(localStorage.getItem(TEXTURE_KEY)); if (TEXTURE_SIZES.includes(v) && localStorage.getItem(TEXTURE_KEY) !== null) textureLimit = v; } catch (e) { /* Vorgabe bleibt */ }
const textureMax = () => textureLimit || Infinity;
const TEXTURE_JPEG_FROM = 512;
const fitted = new WeakSet();
function fitTexture(tex, slot) {
  const img = tex && tex.image;
  if (!img || !img.width || !img.height || tex.isCompressedTexture || tex.isDataTexture || fitted.has(tex)) return false;
  fitted.add(tex);
  const big = Math.max(img.width, img.height);
  if (big <= TEXTURE_JPEG_FROM) return false;
  const f = Math.min(1, textureMax() / big), w = Math.max(1, Math.round(img.width * f)), h = Math.max(1, Math.round(img.height * f));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d");
  try { g.drawImage(img, 0, 0, w, h); } catch (e) { return false; }
  let opaque = true;
  if (slot === "map") {
    try {
      const data = g.getImageData(0, 0, w, h).data;
      for (let i = 3; i < data.length; i += 4) if (data[i] < 250) { opaque = false; break; }
    } catch (e) { opaque = false; }
  }
  if (opaque) tex.userData.mimeType = "image/jpeg";
  if (f === 1) return false;
  tex.image = canvas;
  tex.needsUpdate = true;
  return true;
}
function fitTextures(object) {
  const seen = new Set();
  let shrunk = 0;
  object.traverse((o) => materialsOf(o).forEach((m) => {
    if (!m) return;
    TEXTURE_SLOTS.forEach((slot) => {
      const t = m[slot];
      if (!t || seen.has(t)) return;
      seen.add(t);
      if (fitTexture(t, slot)) shrunk++;
    });
  }));
  return shrunk;
}
async function loadModelFile(path, data, table) {
  const ext = extOf(path), manager = table.manager;
  table.setBase(path);
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  const asText = (bytes) => new TextDecoder().decode(bytes);
  if (ext === "glb" || ext === "gltf") {
    const gltf = await gltfLoader(manager).parseAsync(ext === "gltf" ? asText(data) : buffer, "");
    return { object: gltf.scene, animations: gltf.animations };
  }
  if (ext === "obj") {
    // Große Dateien liest der eigene, sparsame Leser — der allgemeine Lader
    // bräuchte für 50 MB Text ein Vielfaches an Speicher.
    const fast = data.length > OBJ_FAST_BYTES ? parseObjFast(data) : null;
    const source = fast ? "" : asText(data);
    const lib = fast ? fast.mtllib : (/^mtllib\s+(.+)$/m.exec(source) || [])[1];
    let mtl = lib && table.find(lib.trim());
    if (!mtl) {
      // Die genannte .mtl fehlt (oder es ist keine genannt): die mit demselben
      // Namen wie das Modell nehmen, sonst die, die am nächsten liegt.
      const all = table.entries.filter((e) => e.ext === "mtl");
      const pick = all.find((e) => e.plain === plainName(path) && dirOf(e.path) === dirOf(path)) || all.find((e) => e.plain === plainName(path))
        || all.find((e) => dirOf(e.path) === dirOf(path)) || all[0];
      if (pick) mtl = pick.data;
    }
    if (lib && !mtl) table.missing.add(fileOf(lib.trim()));     // ohne sie gibt es keine Farben
    let materials = null;
    if (mtl) {
      const { MTLLoader } = await import(VENDOR + "MTLLoader-0.164.1.js");
      materials = new MTLLoader(manager).parse(asText(mtl), "");
      materials.preload();
    }
    if (fast) {
      if (!fast.triangles) throw new Error("leer");
      return { object: objectFromObj(fast, materials, fileOf(path).replace(/\.[^.]+$/, "")), animations: [] };
    }
    const { OBJLoader } = await import(VENDOR + "OBJLoader-0.164.1.js");
    const loader = new OBJLoader(manager);
    if (materials) loader.setMaterials(materials);
    return { object: loader.parse(source), animations: [] };
  }
  if (ext === "fbx") {
    const { FBXLoader } = await import(VENDOR + "FBXLoader-0.164.1.js");
    const object = new FBXLoader(manager).parse(buffer, "");
    return { object, animations: object.animations || [] };
  }
  if (ext === "usdz" || ext === "usd" || ext === "usda" || ext === "usdc") {
    // Der Lader stammt aus three 0.186 – der aus 0.164 kann kein binäres USD
    // (.usdc), und genau das steckt in fast jeder .usdz. Die Bilder lädt er
    // nach; erst wenn sie da sind, geht es weiter.
    const { USDLoader } = await import(VENDOR + "USDLoader-0.186.1.js");
    const object = await new Promise((resolve, reject) => new USDLoader(manager).parse(ext === "usda" ? asText(data) : buffer, "", resolve, reject));
    return { object, animations: object.animations || [] };
  }
  if (ext === "dae") {
    const { ColladaLoader } = await import(VENDOR + "ColladaLoader-0.164.1.js");
    const scene = new ColladaLoader(manager).parse(asText(data), "").scene;
    return { object: scene, animations: scene.animations || [] };
  }
  if (ext === "3mf") {
    const { ThreeMFLoader } = await import(VENDOR + "3MFLoader-0.164.1.js");
    return { object: new ThreeMFLoader(manager).parse(buffer), animations: [] };
  }
  // STL und PLY enthalten nur die Form — Farbe gibt es höchstens je Ecke.
  const module = await import(VENDOR + (ext === "stl" ? "STLLoader-0.164.1.js" : "PLYLoader-0.164.1.js"));
  const geo = ext === "stl" ? new module.STLLoader().parse(buffer) : new module.PLYLoader().parse(buffer);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: geo.attributes.color ? 0xffffff : 0xb9bec6, vertexColors: !!geo.attributes.color, roughness: 0.8 }));
  mesh.name = fileOf(path).replace(/\.[^.]+$/, "");
  return { object: mesh, animations: [] };
}
/* Ältere Formate bringen Materialien mit, die glTF nicht kennt. Vor dem
   Übernehmen werden sie auf das Standardmaterial umgestellt — Farbe, Bild und
   Durchsichtigkeit bleiben. */
/* Bilder, die fehlen oder die der Browser nicht lesen kann (.dds, .psd, .tif …),
   würden das Modell schwarz färben. Ohne sie zeigt das Material seine
   Grundfarbe. Rückgabe: wie viele Bilder entfernt wurden. */
function dropBrokenTextures(object) {
  const seen = new Set();
  object.traverse((o) => materialsOf(o).forEach((m) => {
    if (!m) return;
    TEXTURE_SLOTS.forEach((slot) => {
      const t = m[slot], img = t && t.image;
      if (!t || (img && img.width && !(img.width === 3 && img.height === 5))) return;
      seen.add(t);
      m[slot] = null;
      m.needsUpdate = true;
    });
  }));
  return seen.size;
}
/* Was bringt die Datei an Aussehen mit? Für den Hinweis nach dem Hochladen —
   damit klar ist, ob Farben fehlen, weil die Datei keine enthält. */
function lookOf(object) {
  const colors = new Set();
  let images = 0, painted = false;
  object.traverse((o) => materialsOf(o).forEach((m) => {
    if (!m) return;
    if (m.map) images++;
    if (m.vertexColors && o.geometry && o.geometry.attributes.color) painted = true;
    if (m.color) colors.add(m.color.getHexString());
  }));
  const plain = Array.from(colors).filter((c) => { const v = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) < 10; }).length === colors.size;
  return { colors: colors.size, images, painted, none: !images && !painted && plain };
}
function standardize(object) {
  const cache = new Map(), drop = [];
  const convert = (m) => {
    if (!m || m.isMeshStandardMaterial || m.isMeshBasicMaterial) return m;
    if (cache.has(m)) return cache.get(m);
    const n = new THREE.MeshStandardMaterial({
      color: m.color ? m.color.clone() : 0xb9bec6, map: m.map || null, normalMap: m.normalMap || null,
      transparent: !!m.transparent, opacity: typeof m.opacity === "number" ? m.opacity : 1, alphaTest: m.alphaTest || 0,
      alphaMap: m.alphaMap || null, side: m.side, vertexColors: !!m.vertexColors, flatShading: !!m.flatShading, metalness: 0,
      roughness: typeof m.shininess === "number" ? Math.max(0.25, 1 - Math.min(m.shininess, 100) / 130) : 0.85,
    });
    if (m.emissive) { n.emissive.copy(m.emissive); n.emissiveMap = m.emissiveMap || null; }
    n.name = m.name || "";
    cache.set(m, n);
    return n;
  };
  object.traverse((o) => {
    if (o.isLight || o.isCamera) drop.push(o);
    else if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
  });
  // Manche Programme schreiben zu einem Bild die Grundfarbe Schwarz — Bild mal
  // Schwarz ergäbe ein schwarzes Modell. Gemeint ist: nur das Bild.
  object.traverse((o) => materialsOf(o).forEach((m) => { if (m && m.map && m.color && m.color.getHex() === 0) m.color.set(0xffffff); }));
  drop.forEach((o) => o.removeFromParent());
}
async function importFiles(list) {
  if (!list || !list.length) return;
  // Große Dateien brauchen ein paar Sekunden — der Hinweis muss vorher zu sehen sein.
  const big = Array.from(list).reduce((sum, f) => sum + (f.size || 0), 0) > 8 * 1024 * 1024;
  const pause = () => new Promise((r) => setTimeout(r, 60));
  if (big) { toast(Array.from(list).some((f) => extOf(f.name) === "zip") ? "Entpacke …" : "Lese …", 60000); await pause(); }
  let files;
  try {
    files = await gatherFiles(list);
  } catch (e) {
    toast(e.message === "too_big" ? "Das ist zu viel auf einmal (mehr als 400 MB)" : "Das Archiv lässt sich nicht entpacken");
    return;
  }
  const paths = Array.from(files.keys());
  const mains = paths.filter((p) => MODEL_EXT.includes(extOf(p)))
    .sort((a, b) => MODEL_EXT.indexOf(extOf(a)) - MODEL_EXT.indexOf(extOf(b)) || a.localeCompare(b)).slice(0, 12);
  if (!mains.length) {
    toast(paths.some((p) => /^blend\d*$/.test(extOf(p)))
      ? "Blender-Dateien (.blend) kann der Browser nicht lesen – bitte in Blender exportieren: Datei › Exportieren › glTF 2.0 (.glb)"
      : "Darin ist keine 3D-Datei. Es gehen: " + MODEL_EXT.map((e) => "." + e).join(", ") + " – auch zusammen mit Texturen als ZIP.", true);
    return;
  }
  const table = fileTable(files);
  {
    // Targa-Bilder kann der Browser nicht von sich aus — den Lader dafür gibt
    // es nur, wenn wirklich welche dabei sind.
    const TGALoader = paths.some((p) => extOf(p) === "tga") ? (await import(VENDOR + "TGALoader-0.164.1.js")).TGALoader : null;
    table.manager.addHandler(/\.(tga|dds)$/i, tgaHandler(table, TGALoader));
  }
  let done = 0, moves = 0, lostImages = 0, bareLeft = 0, shrunk = 0;
  const heavy = { from: 0, to: 0 };
  const failed = [], added = [], loose = [], looks = [], plainFiles = [], matched = new Set();
  toast("Lese " + (mains.length === 1 ? fileOf(mains[0]) : mains.length + " Modelle") + " …", big ? 60000 : 0);
  if (big) await pause();
  // Ein ZIP mit genau einem Modell: das Archiv heißt meist treffender als die
  // Datei darin ("Ritter.zip" mit "base.obj").
  const archive = list.length === 1 && mains.length === 1 && extOf(list[0].name) === "zip" && /^(base|model|mesh|scene|object|untitled|export|output|default|source|file|\d+)$/i.test(fileOf(mains[0]).replace(/\.[^.]+$/, ""))
    ? list[0].name.replace(/\.[^.]+$/, "").trim() : "";
  const fresh = !parts.length && !currentName && !$("modelTitle").value.trim();
  for (const path of mains) {
    const label = archive || fileOf(path).replace(/\.[^.]+$/, "");
    try {
      const loaded = await loadModelFile(path, files.get(path), table);
      await table.settle();
      lostImages += dropBrokenTextures(loaded.object);
      standardize(loaded.object);
      // Bilder, die beiliegen, aber vom Modell nicht (richtig) genannt werden.
      if (["obj", "fbx", "dae"].includes(extOf(path))) {
        const got = await adoptLooseImages(loaded.object, table, path);
        got.used.forEach((n) => matched.add(n));
        bareLeft += got.left;
        await table.settle();
      }
      // Sehr feine Modelle vereinfachen, große Bilder verkleinern — sonst ist
      // die Datei für ein Spiel zu schwer und zum Speichern zu groß.
      const slim = await lighten(loaded.object);
      if (slim) { heavy.from += slim.from; heavy.to += slim.to; }
      shrunk += fitTextures(loaded.object);
      let meshes = 0;
      loaded.object.traverse((o) => { if (o.isMesh) meshes++; });
      if (!meshes) {
        // Eine Datei nur mit Bewegungen (so liefern viele Sammlungen ihre
        // Animationen): sie gehört zu einem Modell mit demselben Skelett.
        if (!(loaded.animations || []).length) throw new Error("leer");
        loose.push({ label, clips: loaded.animations });
        continue;
      }
      const bound = bindClips(loaded.animations, loaded.object);
      const look = lookOf(loaded.object);
      const wrapper = addContent(loaded.object, bound, label, false, true);
      if (!wrapper) break;
      if (look.none) plainFiles.push(fileOf(path));
      else looks.push(look);
      added.push(wrapper);
      done++;
      moves += bound.length;
    } catch (e) {
      failed.push(fileOf(path));
    }
  }
  table.dispose();
  // Lose Bewegungen dem Modell geben, auf dessen Knoten die meisten Spuren passen:
  // zuerst den gerade hochgeladenen, sonst den ausgewählten, sonst allen Uploads.
  let adopted = 0;
  for (const item of loose) {
    const pools = [added, selected.filter(isImport), parts.filter(isImport)];
    let best = null;
    for (const pool of pools) {
      for (const w of pool) {
        const bound = bindClips(item.clips, w), score = bound.reduce((n, b) => n + b.clip.tracks.length, 0);
        if (score && (!best || score > best.score)) best = { w, bound, score };
      }
      if (best) break;
    }
    if (!best) { failed.push(item.label + " (Bewegung ohne passendes Modell)"); continue; }
    best.bound.forEach((b) => {
      // Sammlungen nennen jede Bewegung gleich ("mixamo.com", "Take 001") — der Dateiname sagt mehr.
      b.clip.name = uniqueClipName(best.bound.length === 1 ? item.label : b.clip.name);
      importClips.get(best.w.userData.id).push(b.clip);
    });
    adopted += best.bound.length;
    savedState = "";                // gehört gespeichert, steht aber nicht im Verlauf
    select([best.w]);
  }
  moves += adopted;
  // Was fehlt wirklich? Ein Bild, das unter anderem Namen zugeordnet wurde, nicht mehr.
  const lost = Array.from(table.missing).filter((n) => !MODEL_EXT.includes(extOf(n)) && !(matched.size && !bareLeft && /\.(png|jpe?g|webp|gif|bmp|tga|tiff?|dds|psd|exr|hdr|ktx2?)$/i.test(n)));
  const spare = table.entries.filter((e) => IMAGE_EXT.includes(e.ext) && !table.referenced.has(e) && !matched.has(fileOf(e.path)) && !NOT_A_TEXTURE.test(fileOf(e.path)) && imageRole(e).role === "base");
  closeDrawers();
  // In ein leeres, unbenanntes Modell hochgeladen: der Name der Datei ist ein guter Vorschlag.
  if (fresh && done === 1 && added[0]) { $("modelTitle").value = added[0].name.slice(0, 40); refresh(); }
  const notes = [];
  if (looks.length) {
    const images = looks.reduce((n, l) => n + l.images, 0), colors = looks.reduce((n, l) => n + l.colors, 0);
    notes.push(images ? "mit " + images + " Bild" + (images > 1 ? "ern" : "") : looks.some((l) => l.painted) ? "mit aufgemalten Farben" : "mit " + colors + " Farbe" + (colors > 1 ? "n" : ""));
  }
  if (matched.size) notes.push((matched.size > 2 ? matched.size + " Bilder" : (matched.size > 1 ? "die Bilder " : "das Bild ") + Array.from(matched).join(" und ")) + " nach Dateinamen zugeordnet");
  if (moves) notes.push("mit " + moves + " Bewegung" + (moves > 1 ? "en" : "") + " aus der Datei");
  const count = (n) => n.toLocaleString("de-DE");
  if (heavy.from && heavy.to < heavy.from) notes.push("von " + count(heavy.from) + " auf " + count(heavy.to) + " Dreiecke vereinfacht");
  else if (heavy.from) notes.push(count(heavy.from) + " Dreiecke sind für ein Spiel sehr viel – vereinfachen ließ es sich in diesem Browser nicht");
  if (shrunk) notes.push((shrunk > 1 ? shrunk + " Bilder" : "das Bild") + " auf " + textureLimit + " Punkte verkleinert");
  if (plainFiles.length && spare.length > 1) {
    // Bilder liegen bei, aber keines ließ sich einem Material zuordnen.
    notes.push(spare.length + " Bilder liegen bei, passen dem Namen nach aber zu keinem Material (" + spare.slice(0, 3).map((e) => fileOf(e.path)).join(", ") + (spare.length > 3 ? " …" : "")
      + ") – am besten heißt das Bild wie das Material oder wie die Modelldatei");
  } else if (plainFiles.length && !lost.length) {
    const kinds = new Set(plainFiles.map(extOf));
    notes.push((plainFiles.length > 1 ? "diese Dateien enthalten" : plainFiles[0] + " enthält") + " selbst keine Farben"
      + (kinds.has("obj") ? " – bei .obj stehen sie in der .mtl-Datei daneben, bitte beide zusammen hochladen"
        : kinds.has("stl") ? " – .stl kennt nur die Form"
        : kinds.has("fbx") || kinds.has("dae") || kinds.has("gltf") ? " – die Bilder liegen meist in einem Ordner daneben, bitte alles zusammen als ZIP hochladen" : ""));
  }
  if (lost.length) notes.push("es fehl" + (lost.length > 1 ? "en" : "t") + ": " + lost.slice(0, 4).join(", ") + (lost.length > 4 ? " …" : "") + " – am besten alles zusammen als ZIP hochladen");
  else if (lostImages && !(matched.size && !bareLeft)) notes.push(lostImages + " Bild" + (lostImages > 1 ? "er" : "") + " nicht lesbar – dort gilt die Grundfarbe");
  if (failed.length) notes.push("nicht lesbar: " + failed.join(", "));
  if (!done && !adopted) toast(failed.length ? "Lässt sich nicht lesen: " + failed.join(", ") : "Darin ist kein Modell");
  else toast((done > 1 ? done + " Modelle eingefügt" : done ? "Eingefügt" : "Bewegung übernommen") + (notes.length ? " – " + notes.join(" · ") : ""), lost.length || plainFiles.length || failed.length ? 9000 : notes.length > 1 ? 6000 : 0);
}
async function insertModelFile(mo) {
  try {
    const r = await fetch(mo.url + "?t=" + mo.mtime, { cache: "no-store" });
    if (!r.ok) throw new Error("http_" + r.status);
    await importBuffer(await r.arrayBuffer(), mo.name);
    closeDrawers();
  } catch (e) { toast("Laden fehlgeschlagen (" + e.message + ")"); }
}

/* ── Modell aus dem laufenden Spiel holen ──
   Viele Figuren gibt es nicht als Datei: das Spiel setzt sie per Code aus
   three.js-Formen zusammen. Um sie trotzdem zu bekommen, läuft das Spiel hier
   in einem Rahmen; das Studio schaut seinem three.js beim Zeichnen zu, findet
   per Klick das getroffene Objekt und baut es mit dem eigenen three.js nach.
   Das Spiel selbst wird dabei nicht verändert. */
function grabStatus(text) { $("grabStatus").textContent = text; }
function openGrab() {
  stopPlayback();
  closeDrawers();
  $("grab").hidden = false;
  $("grabList").textContent = "";
  $("grabPick").disabled = true;
  $("grabAll").disabled = true;
  $("grabShield").hidden = true;
  grabThree = null;
  grabTries = 0;
  grabStatus("Spiel lädt …");
  $("grabFrame").src = gameBase;
  clearInterval(grabTimer);
  grabTimer = setInterval(probeGame, 600);
}
function closeGrab() {
  clearInterval(grabTimer);
  grabThree = null;
  $("grab").hidden = true;
  $("grabFrame").src = "about:blank";
}
/* Das three.js des Spiels zeichnet über renderer.render(scene, camera); dabei
   ruft es updateMatrixWorld der Szene und der Kamera auf. Genau dort lässt
   sich mitlesen, welche Szenen und Kameras es gibt — der Renderer selbst ist
   von außen nicht erreichbar. */
function hookThree(T, win) {
  const seen = win.__studioSeen = { scenes: [], cameras: [] };
  const note = (list, o) => { if (list.indexOf(o) < 0) { list.push(o); if (list.length > 40) list.shift(); } };
  const objectUpdate = T.Object3D.prototype.updateMatrixWorld;
  const cameraUpdate = T.Camera.prototype.updateMatrixWorld;
  T.Scene.prototype.updateMatrixWorld = function (force) { note(seen.scenes, this); return objectUpdate.call(this, force); };
  T.Camera.prototype.updateMatrixWorld = function (force) { note(seen.cameras, this); return cameraUpdate.call(this, force); };
}
/* Das Spiel und alle Rahmen darin: viele Spiele zeigen erst ein Menü und
   lassen die eigentliche Partie in einem eingebetteten Rahmen laufen — dort
   liegt dann auch ihr three.js. dx/dy = Lage des Rahmens im Fenster des Spiels. */
function gameWindows(win, dx, dy, out) {
  out = out || [];
  try {
    if (!win || win.location.href === "about:blank" || out.length > 12) return out;
    out.push({ win, dx: dx || 0, dy: dy || 0 });
    Array.from(win.document.querySelectorAll("iframe")).forEach((f) => {
      const r = f.getBoundingClientRect();
      if (r.width > 20 && r.height > 20) gameWindows(f.contentWindow, (dx || 0) + r.left, (dy || 0) + r.top, out);
    });
  } catch (e) { /* fremde Herkunft: dort ist nichts zu holen */ }
  return out;
}
const threeOf = (win) => { try { return (win.THREE && win.THREE.Scene) ? win.THREE : win.__studioThree || null; } catch (e) { return null; } };
/* Das Fenster, in dem die 3D-Welt läuft (samt seiner Lage) — oder null. */
function grabTarget() {
  const all = gameWindows($("grabFrame").contentWindow).filter((e) => threeOf(e.win));
  return all.find((e) => e.win.__studioSeen && e.win.__studioSeen.scenes.length && e.win.__studioSeen.cameras.length) || all[0] || null;
}
function probeGame() {
  const all = gameWindows($("grabFrame").contentWindow);
  if (!all.length) return;
  all.forEach(({ win }) => {
    const T = threeOf(win);
    if (T) { if (!win.__studioSeen) hookThree(T, win); return; }
    // Spiele mit three.js als ES-Modul haben kein globales THREE. Dasselbe
    // Modul noch einmal zu importieren liefert dieselbe Instanz — die Adresse
    // steht in der Liste der geladenen Dateien.
    try {
      if (win.document.readyState === "complete" && !win.__studioAsked) {
        win.__studioAsked = true;
        win.performance.getEntriesByType("resource").map((e) => e.name)
          .filter((u) => /three[^/]*\.m?js(\?|$)/i.test(u)).forEach((u) => {
            const sc = win.document.createElement("script");
            sc.type = "module";
            sc.textContent = "import * as T from " + JSON.stringify(u) + "; if (T.Scene && T.Camera && !window.__studioThree) window.__studioThree = T;";
            win.document.head.appendChild(sc);
          });
      }
    } catch (e) { /* Rahmen gerade im Umbau */ }
  });
  const target = grabTarget();
  if (!target) {
    if (++grabTries > 25 && $("grabShield").hidden) grabStatus("Noch ist keine 3D-Ansicht zu finden. Starte im Spiel eine Partie – sobald die 3D-Welt läuft, geht es hier weiter.");
    return;
  }
  grabThree = threeOf(target.win);
  const seen = target.win.__studioSeen;
  const ready = !!seen && seen.scenes.length > 0 && seen.cameras.length > 0;
  $("grabPick").disabled = !ready;
  $("grabAll").disabled = !ready;
  if ($("grabShield").hidden && !$("grabList").querySelector(".grab-item.thumb")) {
    grabStatus(ready ? "Spiele, bis das Modell zu sehen ist – dann „Alle Modelle“ für eine Liste zum Aussuchen, oder „Anklicken“ und im Spiel darauf zeigen."
      : "Warte auf die 3D-Ansicht des Spiels …");
  }
}
function grabPickAt(x, y) {
  const target = grabTarget();
  if (!target || !target.win.__studioSeen) { toast("Dort ist keine 3D-Ansicht"); return; }
  const win = target.win, T = threeOf(win), seen = win.__studioSeen;
  x -= target.dx; y -= target.dy;             // die 3D-Welt läuft womöglich in einem Rahmen im Spiel
  const canvas = Array.from(win.document.querySelectorAll("canvas"))
    .map((c) => ({ c, r: c.getBoundingClientRect() }))
    .filter((e) => e.r.width > 50 && x >= e.r.left && x <= e.r.right && y >= e.r.top && y <= e.r.bottom)
    .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0];
  if (!canvas) { toast("Dort ist keine 3D-Ansicht"); return; }
  const r = canvas.r, aspect = r.width / r.height;
  const point = new T.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  // Auch Schattenkameras laufen durch den Mitleser; die Bildkamera erkennt man
  // am Seitenverhältnis der Zeichenfläche.
  const cameras = seen.cameras.filter((c) => {
    const a = c.isPerspectiveCamera ? c.aspect : c.isOrthographicCamera ? (c.right - c.left) / (c.top - c.bottom) : 0;
    return a && Math.abs(a - aspect) / aspect < 0.03;
  });
  const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  let best = null;
  seen.scenes.forEach((scene) => cameras.forEach((cam) => {
    let hits = [];
    try {
      const ray = new T.Raycaster();
      ray.setFromCamera(point, cam);
      hits = ray.intersectObject(scene, true);
    } catch (e) { /* Szene mit Objekten, die sich nicht treffen lassen */ }
    const hit = hits.find((h) => h.object.isMesh && shown(h.object));
    if (hit && (!best || hit.distance < best.distance)) best = { distance: hit.distance, object: hit.object, scene };
  }));
  const list = $("grabList");
  list.textContent = "";
  if (!best) { list.appendChild(el("p", "hint", "Dort wurde nichts getroffen. Noch einmal „Anklicken“ drücken und genauer zielen – oder „Alle Modelle“ für eine Liste.")); return; }
  // Vom getroffenen Einzelteil nach außen: je Ebene ein Vorschlag.
  let last = 0;
  for (let o = best.object; o && o !== best.scene; o = o.parent) {
    let meshes = 0;                                 // Verstecktes wird nicht mitgenommen, also auch nicht gezählt
    const count = (n, top) => { if (!n.visible && !top) return; if (n.isMesh) meshes++; (n.children || []).forEach((c) => count(c, false)); };
    count(o, true);
    if (meshes === last) continue;                 // reine Hülle ohne zusätzlichen Inhalt
    last = meshes;
    const row = el("button", "grab-item");
    row.type = "button";
    row.appendChild(el("b", null, o.name || (meshes === 1 ? "Einzelteil" : "Gruppe")));
    row.appendChild(el("span", null, meshes === 1 ? "1 Form" : meshes + " Formen"));
    if (meshes > 1500) { row.disabled = true; row.title = "Zu groß – das ist vermutlich die ganze Spielwelt."; }
    const source = o;
    row.addEventListener("click", () => grabTake(source));
    list.appendChild(row);
  }
  grabStatus("Getroffen. Rechts auswählen, wie viel davon du übernehmen möchtest.");
}
/* Objekt aus dem three.js des Spiels mit dem eigenen three.js nachbauen. Die
   beiden Fassungen können weit auseinanderliegen (r128 ↔ r164), deshalb wird
   nichts weitergereicht außer Zahlen und Bildern. */
function rebuildForeign(source) {
  const geos = new Map(), mats = new Map(), texs = new Map();
  let budget = 3000000;                             // Eckpunkte insgesamt
  const TYPES = { Float32Array, Uint32Array, Uint16Array, Uint8Array, Int16Array, Int8Array, Int32Array, Float64Array };
  const attribute = (a) => {
    const out = new (TYPES[a.array && a.array.constructor.name] || Float32Array)(a.count * a.itemSize);
    const get = ["getX", "getY", "getZ", "getW"];
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a[get[k]](i);
    return new THREE.BufferAttribute(out, a.itemSize, !!a.normalized);
  };
  const geometry = (g) => {
    if (!g || !g.attributes || !g.attributes.position) return null;
    if (geos.has(g)) return geos.get(g);
    budget -= g.attributes.position.count;
    if (budget < 0) throw new Error("too_big");
    const n = new THREE.BufferGeometry();
    ["position", "normal", "uv", "color"].forEach((name) => { if (g.attributes[name]) n.setAttribute(name, attribute(g.attributes[name])); });
    if (g.index) n.setIndex(new THREE.BufferAttribute(Uint32Array.from(g.index.array), 1));
    (g.groups || []).forEach((gr) => n.addGroup(gr.start, gr.count, gr.materialIndex));
    if (!n.attributes.normal) n.computeVertexNormals();
    geos.set(g, n);
    return n;
  };
  const texture = (t) => {
    if (!t || !t.image || !t.image.width || t.image.data) return null;
    if (texs.has(t)) return texs.get(t);
    let n = null;
    try {
      // Auf eine eigene Zeichenfläche kopieren: das Bild gehört dem Fenster
      // des Spiels, und das wird gleich geschlossen.
      const scale = Math.min(1, 2048 / Math.max(t.image.width, t.image.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(t.image.width * scale));
      c.height = Math.max(1, Math.round(t.image.height * scale));
      c.getContext("2d").drawImage(t.image, 0, 0, c.width, c.height);
      n = new THREE.CanvasTexture(c);
      n.flipY = t.flipY;
      n.wrapS = t.wrapS;
      n.wrapT = t.wrapT;
      n.repeat.set(t.repeat.x, t.repeat.y);
      n.offset.set(t.offset.x, t.offset.y);
      n.colorSpace = THREE.SRGBColorSpace;
    } catch (e) { n = null; }
    texs.set(t, n);
    return n;
  };
  const material = (m) => {
    if (!m) return new THREE.MeshStandardMaterial({ color: 0x999999 });
    if (mats.has(m)) return mats.get(m);
    const n = m.isMeshBasicMaterial ? new THREE.MeshBasicMaterial() : new THREE.MeshStandardMaterial();
    if (m.color && m.color.getHexString) n.color.set("#" + m.color.getHexString());
    n.map = texture(m.map);
    if (!m.isMeshBasicMaterial) {
      n.roughness = typeof m.roughness === "number" ? m.roughness : (m.isMeshPhongMaterial ? 0.45 : 0.85);
      n.metalness = typeof m.metalness === "number" ? m.metalness : 0;
      if (m.emissive && m.emissive.getHexString) { n.emissive.set("#" + m.emissive.getHexString()); n.emissiveIntensity = typeof m.emissiveIntensity === "number" ? m.emissiveIntensity : 1; }
      n.flatShading = !!m.flatShading;
    }
    n.transparent = !!m.transparent;
    n.opacity = typeof m.opacity === "number" ? m.opacity : 1;
    n.alphaTest = m.alphaTest || 0;
    n.side = m.side === 1 ? THREE.BackSide : m.side === 2 ? THREE.DoubleSide : THREE.FrontSide;
    n.vertexColors = !!m.vertexColors;
    n.name = m.name || "";
    mats.set(m, n);
    return n;
  };
  const meshOf = (o) => {
    const g = geometry(o.geometry);
    return g ? new THREE.Mesh(g, Array.isArray(o.material) ? o.material.map(material) : material(o.material)) : null;
  };
  const node = (o, isRoot) => {
    if (!o.visible && !isRoot) return null;
    let n = null;
    if (o.isInstancedMesh && o.instanceMatrix) {
      // Jede Kopie wird ein eigenes Netz (gedeckelt — ein ganzer Wald soll nicht mit).
      n = new THREE.Group();
      const count = Math.min(o.count, 300), m4 = new THREE.Matrix4();
      for (let i = 0; i < count; i++) {
        const copy = meshOf(o);
        if (!copy) break;
        m4.fromArray(o.instanceMatrix.array, i * 16);
        m4.decompose(copy.position, copy.quaternion, copy.scale);
        n.add(copy);
      }
    } else if (o.isMesh) {
      n = meshOf(o);
    }
    n = n || new THREE.Group();
    n.name = o.name || "";
    if (!isRoot) n.position.set(o.position.x, o.position.y, o.position.z);
    n.quaternion.set(o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w);
    n.scale.set(o.scale.x, o.scale.y, o.scale.z);
    (o.children || []).forEach((c) => { const k = node(c, false); if (k) n.add(k); });
    return (n.isMesh || n.children.length) ? n : null;
  };
  return node(source, true);
}
/* Ein beliebiges Objekt freigestellt zeichnen (für die Liste der Modelle des Spiels). */
function snapshotObject(obj, px) {
  const hidden = [root, grid, gizmo, anchorMark].concat(helpers), shown = hidden.map((o) => o.visible);
  const background = scene.background, size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return "";
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const dist = Math.max(sphere.radius, 1e-4) / Math.sin(THREE.MathUtils.degToRad(16)) * 1.08;
  const cam = new THREE.PerspectiveCamera(32, 1, dist / 500, dist * 4);
  cam.position.copy(sphere.center).add(new THREE.Vector3(1, 0.75, 1.2).normalize().multiplyScalar(dist));
  cam.lookAt(sphere.center);
  try {
    hidden.forEach((o) => { o.visible = false; });
    scene.add(obj);
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(px, px, false);
    renderer.render(scene, cam);
    return renderer.domElement.toDataURL("image/png");
  } finally {
    scene.remove(obj);
    hidden.forEach((o, i) => { o.visible = shown[i]; });
    scene.background = background;
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    requestRender();                 // der Editor liegt gerade verdeckt: ein Bild am Ende genügt
  }
}
/* Alle Modelle, die das Spiel gerade in seiner 3D-Welt hat: was direkt in der
   Szene liegt (und eine Ebene darunter) sowie alles, was einen Namen trägt.
   Gleich Aussehendes (fünfzig gleiche Grabsteine) erscheint nur einmal. */
function grabCandidates() {
  const target = grabTarget(), seen = target && target.win.__studioSeen;
  if (!seen) return [];
  const counted = new Map();
  const count = (o) => {                      // sichtbare Netze, Eckpunkte, Farben — je Knoten nur einmal gezählt
    if (counted.has(o)) return counted.get(o);
    const out = { meshes: 0, verts: 0, colors: new Set() };
    if (o.isMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) {
      out.meshes++;
      out.verts += o.geometry.attributes.position.count;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m && m.color && m.color.getHexString) out.colors.add(m.color.getHexString()); });
    }
    (o.children || []).forEach((c) => {
      if (!c.visible) return;
      const k = count(c);
      out.meshes += k.meshes; out.verts += k.verts; k.colors.forEach((x) => out.colors.add(x));
    });
    counted.set(o, out);
    return out;
  };
  const found = new Map();
  const visit = (o, depth, parentMeshes) => {
    if (!o.visible) return;
    const c = count(o);
    if (!c.meshes) return;
    const helper = o.isLine || o.isPoints || o.isSprite || /Helper$/.test(o.type || "");
    // Knochen einer Figur tragen Namen (spine, head …), sind aber keine eigenen Modelle.
    if (!helper && !o.isBone && c.meshes <= 1500 && c.meshes !== parentMeshes && (depth <= 2 || o.name)) {
      const key = c.meshes + "/" + c.verts + "/" + Array.from(c.colors).sort().join(",");
      const had = found.get(key);
      if (had) had.times++;
      else found.set(key, { source: o, name: o.name || "", meshes: c.meshes, times: 1 });
    }
    if (depth < 6) (o.children || []).forEach((k) => visit(k, depth + 1, c.meshes));
  };
  seen.scenes.forEach((sc) => (sc.children || []).forEach((k) => visit(k, 1, -1)));
  // Erst, was aus vielen Formen besteht (Figuren, Gebäude), dann der Kleinkram.
  return Array.from(found.values()).sort((a, b) => b.meshes - a.meshes).slice(0, 40);
}
function grabShowAll() {
  const list = $("grabList");
  list.textContent = "";
  const all = grabCandidates(), jobs = [];
  if (!all.length) { list.appendChild(el("p", "hint", "Noch ist nichts zu sehen. Spiele, bis die 3D-Welt erscheint, und drücke dann noch einmal „Alle Modelle“.")); return; }
  all.forEach((c, i) => {
    const row = el("button", "grab-item thumb");
    row.type = "button";
    const img = el("img");
    img.alt = "";
    row.appendChild(img);
    const text = el("span", "grab-text");
    text.appendChild(el("b", null, c.name || (c.meshes === 1 ? "Einzelne Form" : "Modell " + (i + 1))));
    text.appendChild(el("span", null, (c.meshes === 1 ? "1 Form" : c.meshes + " Formen") + (c.times > 1 ? " · " + c.times + "× im Spiel" : "")));
    row.appendChild(text);
    row.addEventListener("click", () => grabTake(c.source));
    list.appendChild(row);
    jobs.push(() => {
      if ($("grab").hidden || !row.isConnected) return false;
      try {
        c.source.updateMatrixWorld(true);
        const copy = rebuildForeign(c.source);
        if (!copy) return true;
        img.src = snapshotObject(copy, 96);
        copy.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); materialsOf(o).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); } });
      } catch (e) { /* ohne Bild bleibt der Eintrag wählbar */ }
      return true;
    });
  });
  // Vorschaubilder eines nach dem anderen und mit Luft dazwischen: die Liste ist
  // sofort bedienbar, das Spiel im Rahmen läuft weiter.
  const next = () => { const job = jobs.shift(); if (job && job() !== false) setTimeout(next, 60); };
  setTimeout(next, 60);
  grabStatus(all.length + " Modelle gefunden – eines anklicken, um es zu übernehmen. Fehlt etwas, weiterspielen und „Alle Modelle“ noch einmal drücken.");
}
function grabTake(source) {
  if (!roomFor(1)) return;
  let content = null;
  try {
    source.updateMatrixWorld(true);
    content = rebuildForeign(source);
  } catch (e) {
    toast(e.message === "too_big" ? "Das ist zu viel auf einmal – bitte eine kleinere Auswahl nehmen" : "Das Objekt lässt sich nicht übernehmen");
    return;
  }
  if (!content) { toast("Darin steckt nichts Sichtbares"); return; }
  const label = source.name || "Spielmodell";
  closeGrab();
  addContent(content, [], label, false);
}

/* ── Modell aus einem Bild ──
   Vier Wege vom Bild zum Modell:
   - Aufsteller: das Motiv wird entlang seines Umrisses ausgeschnitten und
     bekommt eine Dicke (wie eine Pappfigur), das Bild sitzt vorn und hinten.
   - Plättchen/Karte: das ganze Bild auf einer flachen Scheibe.
   - Relief: helle Stellen hoch, dunkle tief (Gelände, Münzen, Siegel).
   - KI: Claude sieht das Bild und baut das Motiv aus Grundformen nach —
     das Ergebnis sind normale, einzeln bearbeitbare Teile. */
let picture = null;      // { canvas, w, h, alpha, name }
let pictureMask = null;  // zuletzt berechneter Ausschnitt (Vorschau = Ergebnis)
let aiState = null;      // { allowed, linked } aus /api/me
const IMG_KINDS = ["cutout", "tile", "relief", "ai"];
function loadPicture(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let clear = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
      resolve({ canvas: c, w: c.width, h: c.height, alpha: clear > d.length / 4 * 0.005, name: file.name.replace(/\.[^.]+$/, "") });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("kein Bild")); };
    img.src = url;
  });
}
/* Was gehört zum Motiv? Bei Bildern mit durchsichtigem Hintergrund alles
   Deckende; sonst alles, was nicht vom Rand her in Hintergrundfarbe (Farbe
   der Bildecken) erreichbar ist. Übrig bleibt die größte zusammenhängende
   Fläche. Gerechnet wird auf höchstens 512 Punkten Kantenlänge. */
function cutMask(tolerance) {
  const scale = Math.min(1, 512 / Math.max(picture.w, picture.h));
  const w = Math.max(2, Math.round(picture.w * scale)), h = Math.max(2, Math.round(picture.h * scale));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(picture.canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data, n = w * h;
  const mask = new Uint8Array(n).fill(1);
  if (picture.alpha) {
    for (let i = 0; i < n; i++) if (d[i * 4 + 3] < 128) mask[i] = 0;
  } else {
    const corners = [0, w - 1, n - w, n - 1];
    const ref = [0, 1, 2].map((k) => corners.reduce((sum, i) => sum + d[i * 4 + k], 0) / 4);
    const like = (i) => Math.abs(d[i * 4] - ref[0]) <= tolerance && Math.abs(d[i * 4 + 1] - ref[1]) <= tolerance && Math.abs(d[i * 4 + 2] - ref[2]) <= tolerance;
    const stack = [];
    const seed = (i) => { if (mask[i] && like(i)) { mask[i] = 0; stack.push(i); } };
    for (let x = 0; x < w; x++) { seed(x); seed(n - w + x); }
    for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (stack.length) {
      const i = stack.pop(), x = i % w;
      if (x > 0) seed(i - 1);
      if (x < w - 1) seed(i + 1);
      if (i >= w) seed(i - w);
      if (i < n - w) seed(i + w);
    }
  }
  // größte zusammenhängende Fläche behalten
  const label = new Int32Array(n);
  let best = 0, bestSize = 0, next = 0;
  for (let s0 = 0; s0 < n; s0++) {
    if (!mask[s0] || label[s0]) continue;
    const id = ++next, stack = [s0];
    let size = 0;
    label[s0] = id;
    while (stack.length) {
      const i = stack.pop(), x = i % w;
      size++;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < n && mask[j] && !label[j]) { label[j] = id; stack.push(j); }
      }
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  for (let i = 0; i < n; i++) mask[i] = label[i] === best && best ? 1 : 0;
  return { mask, w, h, share: bestSize / n };
}
function averageColor() {
  const ctx = picture.canvas.getContext("2d", { willReadFrequently: true });
  const d = ctx.getImageData(0, 0, picture.w, picture.h).data;
  let r = 0, g = 0, b = 0, count = 0;
  for (let i = 0; i < d.length; i += 4 * 7) if (d[i + 3] > 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; count++; }
  const f = 0.6 / Math.max(1, count);              // etwas dunkler als das Bild: so setzt sich der Rand ab
  return new THREE.Color().setRGB((r * f) / 255, (g * f) / 255, (b * f) / 255, THREE.SRGBColorSpace);
}
function pictureTexture() {
  const tex = new THREE.CanvasTexture(picture.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
/* Umriss (in Bildkoordinaten 0..1, y nach oben) zu einer Scheibe ziehen. Die
   Deckflächen bekommen von ExtrudeGeometry ihre x/y-Lage als Bildkoordinate —
   bei einem Umriss in 0..1 liegt das Bild damit von selbst richtig. */
function extrudedPiece(ring, size, depth, lay) {
  const shape = new THREE.Shape(ring.map((p) => new THREE.Vector2(p[0], p[1])));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 });
  const aspect = picture.w / picture.h;
  geo.scale(aspect >= 1 ? size : size * aspect, aspect >= 1 ? size / aspect : size, depth);
  if (lay) geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  geo.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  const face = new THREE.MeshStandardMaterial({ map: pictureTexture(), roughness: 0.8, alphaTest: picture.alpha ? 0.5 : 0 });
  const edge = new THREE.MeshStandardMaterial({ color: averageColor(), roughness: 0.85 });
  const mesh = new THREE.Mesh(geo, [face, edge]);      // Gruppe 0 = Deckflächen, 1 = Rand
  mesh.name = "Bild";
  return mesh;
}
function cutoutRing() {
  const m = pictureMask || cutMask(Number($("imgTol").value));
  const ring = simplify(traceMask(m.mask, m.w, m.h), 0.75).map((p) => [(p[0] + 0.5) / m.w, 1 - (p[1] + 0.5) / m.h]);
  return ring.length >= 3 ? ring : null;
}
function tileRing(round) {
  if (!round) return [[0, 0], [1, 0], [1, 1], [0, 1]];
  // Kreis in Bildkoordinaten so stauchen, dass er nach dem Skalieren rund ist.
  const aspect = picture.w / picture.h, ru = 0.5 * Math.min(1, 1 / aspect), rv = 0.5 * Math.min(1, aspect), ring = [];
  for (let k = 0; k < 64; k++) { const a = (k / 64) * Math.PI * 2; ring.push([0.5 + ru * Math.cos(a), 0.5 + rv * Math.sin(a)]); }
  return ring;
}
/* Relief: ein Gitter über das Bild, Höhe aus der Helligkeit; ringsum und unten
   geschlossen, damit ein Körper daraus wird. */
function reliefPiece(size, height, cells, invert, useImage) {
  const aspect = picture.w / picture.h;
  const nx = aspect >= 1 ? cells : Math.max(2, Math.round(cells * aspect)), nz = aspect >= 1 ? Math.max(2, Math.round(cells / aspect)) : cells;
  const W = aspect >= 1 ? size : size * aspect, D = aspect >= 1 ? size / aspect : size, base = 0.06;
  const c = document.createElement("canvas");
  c.width = nx + 1; c.height = nz + 1;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(picture.canvas, 0, 0, nx + 1, nz + 1);             // verkleinern glättet zugleich
  const d = ctx.getImageData(0, 0, nx + 1, nz + 1).data;
  const pos = [], uv = [], idx = [];
  const at = (i, j) => j * (nx + 1) + i;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const o = at(i, j) * 4;
    let luma = ((0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) / 255) * (d[o + 3] / 255);
    if (invert) luma = 1 - luma;
    pos.push((i / nx - 0.5) * W, base + height * luma, (j / nz - 0.5) * D);
    uv.push(i / nx, 1 - j / nz);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) idx.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  const top = idx.length;
  // Rand: jede Außenkante bekommt eine Wand bis zum Boden (eigene Eckpunkte,
  // damit die Kante scharf bleibt), dazu der Boden.
  const wall = (a, b) => {
    const n0 = pos.length / 3;
    [a, b].forEach((v) => { pos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); uv.push(0, 0); });
    [a, b].forEach((v) => { pos.push(pos[v * 3], 0, pos[v * 3 + 2]); uv.push(0, 0); });
    idx.push(n0, n0 + 1, n0 + 2, n0 + 1, n0 + 3, n0 + 2);
  };
  for (let i = 0; i < nx; i++) { wall(at(i, 0), at(i + 1, 0)); wall(at(i + 1, nz), at(i, nz)); }
  for (let j = 0; j < nz; j++) { wall(at(0, j + 1), at(0, j)); wall(at(nx, j), at(nx, j + 1)); }
  const f = pos.length / 3;
  [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2]].forEach(([x, z]) => { pos.push(x, 0, z); uv.push(0, 0); });
  idx.push(f, f + 1, f + 2, f + 1, f + 3, f + 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.addGroup(0, top, 0);
  geo.addGroup(top, idx.length - top, 1);
  geo.computeVertexNormals();
  const surface = useImage ? new THREE.MeshStandardMaterial({ map: pictureTexture(), roughness: 0.85 })
    : new THREE.MeshStandardMaterial({ color: lastColor, roughness: 0.85 });
  const side = new THREE.MeshStandardMaterial({ color: useImage ? averageColor() : lastColor, roughness: 0.85, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, [surface, side]);
  mesh.name = "Relief";
  return mesh;
}
function drawPicturePreview() {
  const c = $("imgPreview"), ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  pictureMask = null;
  if (!picture) return;
  const scale = Math.min(c.width / picture.w, c.height / picture.h);
  const w = picture.w * scale, h = picture.h * scale, x = (c.width - w) / 2, y = (c.height - h) / 2;
  const kind = $("imgKind").value;
  if (kind !== "cutout") { ctx.drawImage(picture.canvas, x, y, w, h); return; }
  // Aufsteller: zeigen, was stehen bleibt — der Rest verblasst.
  pictureMask = cutMask(Number($("imgTol").value));
  ctx.globalAlpha = 0.18;
  ctx.drawImage(picture.canvas, x, y, w, h);
  ctx.globalAlpha = 1;
  const m = pictureMask, cut = document.createElement("canvas");
  cut.width = m.w; cut.height = m.h;
  const cctx = cut.getContext("2d");
  cctx.drawImage(picture.canvas, 0, 0, m.w, m.h);
  const data = cctx.getImageData(0, 0, m.w, m.h);
  for (let i = 0; i < m.mask.length; i++) if (!m.mask[i]) data.data[i * 4 + 3] = 0;
  cctx.putImageData(data, 0, 0);
  ctx.drawImage(cut, x, y, w, h);
  $("imgNote").textContent = m.share > 0.97 && !picture.alpha
    ? "Es wurde kaum Hintergrund gefunden – das Bild bleibt fast ganz. Hilft ein Bild mit einfarbigem oder durchsichtigem Hintergrund."
    : m.share < 0.02 ? "Vom Motiv bleibt fast nichts übrig – die Toleranz kleiner stellen." : "";
}
function updatePictureForm() {
  const kind = $("imgKind").value;
  document.querySelectorAll("#imgDlg [data-for]").forEach((n) => { n.hidden = !n.dataset.for.split(" ").includes(kind); });
  $("imgNote").textContent = "";
  if (kind === "ai") {
    $("imgNote").textContent = !aiState ? "" : !aiState.allowed ? "Dafür braucht dein Konto das KI-Recht (vergibt ein Admin)."
      : !aiState.linked ? "Dafür muss dein Claude-Schlüssel verknüpft sein – das geht im Spieltisch-Editor des Studios unter „Mit KI erstellen“." : "";
  }
  $("imgCreate").disabled = !picture || (kind === "ai" && !(aiState && aiState.allowed && aiState.linked));
  drawPicturePreview();
}
async function openPictureDialog() {
  stopPlayback();
  closeDrawers();
  $("imgDlg").hidden = false;
  updatePictureForm();
  if (!aiState) {
    try {
      const me = await api("/api/me");
      const u = me.user || {};
      aiState = { allowed: !!(u.isAdmin || (u.caps && u.caps.ai)) && !u.twofaRequired, linked: !!u.aiLinked };
    } catch (e) { aiState = { allowed: false, linked: false }; }
    updatePictureForm();
  }
}
async function createFromPicture() {
  if (!picture) return;
  const kind = $("imgKind").value, size = clamp($("imgSize").value, 1.5, 0.2, 20), depth = Number($("imgDepth").value);
  const title = picture.name.slice(0, 40) || "Bild";
  if (kind === "ai") { await createWithAi(title); return; }
  let mesh = null;
  if (kind === "cutout") {
    const ring = cutoutRing();
    if (!ring) { toast("Aus diesem Bild lässt sich kein Umriss gewinnen"); return; }
    mesh = extrudedPiece(ring, size, depth, false);
  } else if (kind === "tile") {
    mesh = extrudedPiece(tileRing($("imgRound").value === "round"), size, depth, $("imgLay").value === "lay");
  } else {
    mesh = reliefPiece(size, Number($("imgHeight").value), Number($("imgCells").value), $("imgInvert").checked, $("imgUse").checked);
  }
  mesh.name = title;
  const wrapper = addContent(mesh, [], title, false, true);
  if (!wrapper) return;
  if (kind === "cutout" && $("imgBase").checked && roomFor(1)) {
    // Standfuß als gewöhnliches Teil — lässt sich umfärben oder wieder löschen.
    const width = new THREE.Box3().setFromObject(wrapper).getSize(new THREE.Vector3()).x;
    releasePivot();
    const foot = makePart(cleanPart({ shape: "cylinder", name: uniqueName("Standfuß"), color: "#2b2f36", finish: "glanz",
      pos: [wrapper.position.x, 0.03, wrapper.position.z], scale: [Math.max(0.5, width * 0.75), 0.06, Math.max(0.35, width * 0.4)] }));
    root.add(foot);
    parts.push(foot);
    wrapper.position.y = 0.06;
    select([wrapper, foot]);
    commit();
  }
  $("imgDlg").hidden = true;
  frameAll();
  toast("Aus dem Bild erstellt – das Modell lässt sich wie jedes andere drehen, skalieren und kombinieren");
}
async function createWithAi(title) {
  // Für Claude reicht ein kleines Bild; durchsichtige Stellen werden weiß.
  const scale = Math.min(1, 640 / Math.max(picture.w, picture.h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(picture.w * scale));
  c.height = Math.max(1, Math.round(picture.h * scale));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(picture.canvas, 0, 0, c.width, c.height);
  const image = c.toDataURL("image/jpeg", 0.85).split(",")[1];
  $("imgCreate").disabled = true;
  $("imgNote").textContent = "Claude sieht sich das Bild an und baut das Modell … das kann bis zu zwei Minuten dauern.";
  try {
    const res = await api("/api/ai/generate-model", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, mediaType: "image/jpeg", hint: $("imgHint").value.trim() }) });
    const list = ((res.model && res.model.parts) || []).slice(0, MAX_PARTS - parts.length);
    if (!list.length) throw new Error("ai_bad_output");
    releasePivot();
    const [x, z] = freeSlot();
    const added = [];
    list.forEach((raw) => {
      const p = cleanPart(Object.assign({}, raw, { id: uid(), name: uniqueName(String(raw.name || "Teil")) }));
      if (!p) return;
      p.pos[0] += x;
      p.pos[2] += z;
      const m = makePart(p);
      root.add(m);
      parts.push(m);
      added.push(m);
    });
    if (!$("modelTitle").value.trim()) $("modelTitle").value = String(res.model.name || title).slice(0, 40);
    select(added);
    commit();
    $("imgDlg").hidden = true;
    frameAll();
    toast("Claude hat das Motiv aus " + added.length + " Formen nachgebaut – jedes Teil lässt sich einzeln ändern", true);
  } catch (e) {
    const texts = {
      forbidden: "Dafür fehlt deinem Konto das KI-Recht.", ai_not_linked: "Bitte zuerst deinen Claude-Schlüssel verknüpfen.",
      ai_request_failed: "Der Aufruf bei Claude ist fehlgeschlagen – Schlüssel und Guthaben prüfen.",
      ai_bad_output: "Die Antwort war nicht brauchbar – bitte noch einmal versuchen.",
      ai_refused: "Claude hat dieses Bild abgelehnt.", missing_image: "Das Bild kam nicht an.", http_413: "Das Bild ist zu groß.",
      http_504: "Das hat zu lange gedauert – bitte noch einmal versuchen.",
    };
    $("imgNote").textContent = texts[e.message] || "Hat nicht geklappt (" + e.message + ").";
  } finally {
    $("imgCreate").disabled = false;
  }
}

/* ── Bewegungen ── */
function importedClips() {
  const out = [];
  parts.forEach((m) => {
    if (!isImport(m)) return;
    (importClips.get(m.userData.id) || []).forEach((clip, i) => out.push({ key: "i:" + m.userData.id + ":" + i, clip, part: m }));
  });
  return out;
}
function uniqueClipName(base, exceptId) {
  const names = new Set(motions.filter((mo) => mo.id !== exceptId).map((mo) => mo.name));
  importedClips().forEach((c) => names.add(c.clip.name));
  if (!names.has(base)) return base;
  for (let i = 2; i < 999; i++) if (!names.has(base + " " + i)) return base + " " + i;
  return base;
}
/* Was bewegt sich? Liefert zu einem Ziel, was es ist und wie es heißt —
   oder null, wenn es das Ziel nicht (mehr) gibt. */
function targetInfo(target) {
  if (target === "model") return { kind: "model", label: "Ganzes Modell" };
  const t = String(target || "");
  if (t.startsWith("g:")) {
    const g = groups.find((x) => x.id === t.slice(2));
    return g ? { kind: "group", group: g, label: "Einzelteil: " + g.name } : null;
  }
  const [pid, key] = t.split("#");
  const part = parts.find((m) => m.userData.id === pid);
  if (!part) return null;
  if (key === undefined) return { kind: "part", part, label: part.name };
  if (!isImport(part) || !/^\d+(\/\d+)*$/.test(key)) return null;
  const node = nodeByKey(part, key);
  return node ? { kind: "node", part, node, label: part.name + " › " + (node.name || (node.isBone ? "Knochen" : "Einzelteil")) } : null;
}
function targetObject(info) {
  if (info.kind === "model") return root;
  if (info.kind === "group") return groupNodes ? groupNodes.get(info.group.id) : null;
  return info.kind === "part" ? info.part : info.node;
}
function targetOptions(current) {
  const out = [["model", "Ganzes Modell"]];
  groups.forEach((g) => out.push(["g:" + g.id, "Einzelteil: " + g.name]));
  parts.forEach((m) => {
    out.push([m.userData.id, m.name]);
    if (!isImport(m)) return;
    const meshes = [], bones = [];
    m.traverse((n) => { if (n.isMesh && n !== m) meshes.push(n); else if (n.isBone) bones.push(n); });
    if (meshes.length > 1 && meshes.length <= 30) meshes.forEach((n, i) => out.push([m.userData.id + "#" + nodeKey(m, n), "  ↳ " + m.name + " › " + (n.name || "Einzelteil " + (i + 1))]));
    // Knochen eines Skeletts (hochgeladen oder mit 🦴 Skelett angelegt)
    bones.slice(0, 80).forEach((n, i) => out.push([m.userData.id + "#" + nodeKey(m, n), "  🦴 " + m.name + " › " + (n.name || "Knochen " + (i + 1))]));
  });
  if (!out.some((o) => o[0] === current)) { const info = targetInfo(current); if (info) out.push([current, "  ↳ " + info.label]); }
  return out;
}
function cleanMotion(raw) {
  const def = raw && MOTIONS[raw.type];
  if (!def) return null;
  if (!targetInfo(raw.target)) return null;
  return {
    id: /^[a-z0-9]{1,16}$/.test(raw.id || "") ? raw.id : uid(),
    name: String(raw.name || def.label).slice(0, 40),
    type: raw.type,
    target: raw.target,
    axis: AXES[raw.axis] ? raw.axis : (def.axis || "y"),
    amount: def.amount ? clamp(raw.amount, def.amount.def, def.amount.min, def.amount.max) : 0,
    duration: clamp(raw.duration, def.duration, 0.2, 60),
    reverse: !!(def.reverse && raw.reverse),
  };
}
/* Eine Bewegung als Animation für `obj`, ausgehend von dessen jetziger Lage.
   Dieselbe Funktion speist Vorschau und gespeicherte Datei — was man sieht,
   ist was das Spiel bekommt. */
function buildClip(mo, obj, hold) {
  const def = MOTIONS[mo.type], axis = AXES[mo.axis] || AXES.y, sign = mo.reverse ? -1 : 1;
  const times = [], values = [];
  const q = new THREE.Quaternion(), v = new THREE.Vector3();
  const turning = def.kind === "Drehen", sizing = def.kind === "Größe";
  // Kreisen: zwei Richtungen quer zur Achse
  const e1 = mo.axis === "x" ? AXES.y : AXES.x, e2 = mo.axis === "z" ? AXES.y : AXES.z;
  const steps = mo.type === "spin" ? 4 : mo.type === "shake" ? 48 : 24;      // Vierteldrehungen bzw. feine Welle
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, turn = 2 * Math.PI * u;
    const wave = Math.sin(turn);                  // hin und zurück um die Mitte
    const arc = Math.pow(Math.sin(Math.PI * u), 2); // weich hinaus und wieder zurück
    const ease = u * u * (3 - 2 * u);             // weich von 0 nach 1
    times.push(mo.duration * u);
    if (turning) {
      const full = THREE.MathUtils.degToRad(mo.amount);
      const angle = mo.type === "spin" ? sign * turn : mo.type === "rock" ? sign * full * wave : sign * full * (mo.type === "swing" ? arc : ease);
      q.setFromAxisAngle(axis, angle).multiply(obj.quaternion);
      values.push(q.x, q.y, q.z, q.w);
    } else if (sizing) {
      v.copy(obj.scale).multiplyScalar(mo.type === "pulse" ? 1 + (mo.amount / 100) * wave : Math.max(0.001, ease));
      values.push(v.x, v.y, v.z);
    } else {
      v.copy(obj.position);
      if (mo.type === "move") v.addScaledVector(axis, sign * mo.amount * wave);
      else if (mo.type === "slide") v.addScaledVector(axis, sign * mo.amount * arc);
      else if (mo.type === "bounce") v.y += mo.amount * 4 * u * (1 - u);
      else if (mo.type === "orbit") v.addScaledVector(e1, mo.amount * (Math.cos(turn) - 1)).addScaledVector(e2, sign * mo.amount * Math.sin(turn));
      else v.x += mo.amount * Math.sin(turn * 5), v.y += mo.amount * 0.6 * Math.sin(turn * 7), v.z += mo.amount * Math.sin(turn * 3);   // Zittern
      values.push(v.x, v.y, v.z);
    }
  }
  let length = mo.duration;
  if (hold && def.once) {                         // nur in der Vorschau: Endstellung kurz stehen lassen
    length += hold;
    times.push(length);
    values.push(...values.slice(turning ? -4 : -3));
  }
  const track = turning
    ? new THREE.QuaternionKeyframeTrack(obj.uuid + ".quaternion", times, values)
    : new THREE.VectorKeyframeTrack(obj.uuid + (sizing ? ".scale" : ".position"), times, values);
  return new THREE.AnimationClip(mo.name, length, [track]);
}
function clipKeys() {
  return motions.filter((mo) => targetInfo(mo.target)).map((mo) => "m:" + mo.id).concat(importedClips().map((c) => c.key));
}
function startPlayback(keys) {
  select([]);                        // löst den Griffpunkt, beendet eine laufende Vorschau
  if (!motions.some((mo) => keys.has("m:" + mo.id)) && !importedClips().some((c) => keys.has(c.key))) return;
  // Für die Vorschau entsteht derselbe Aufbau wie in der Datei: je Einzelteil
  // ein Knoten am Ankerpunkt mit seinen Mitgliedern.
  rootPoses = parts.map((m) => ({ m, t: [m.position.clone(), m.quaternion.clone(), m.scale.clone()] }));
  groupNodes = new Map();
  groups.forEach((g) => {
    const node = new THREE.Group();
    node.position.fromArray(g.anchor);
    root.add(node);
    parts.forEach((m) => { if (g.members.includes(m.userData.id)) node.attach(m); });
    groupNodes.set(g.id, node);
  });
  hangFollowers((m) => m, (info) => (info.kind === "part" ? info.part : info.node));
  const clips = [];
  const moving = [root].concat(Array.from(groupNodes.values()), parts);
  motions.forEach((mo) => {
    if (!keys.has("m:" + mo.id)) return;
    const info = targetInfo(mo.target), target = info && targetObject(info);
    if (!target) return;
    if (!moving.includes(target)) moving.push(target);
    clips.push({ key: "m:" + mo.id, clip: buildClip(mo, target, MOTION_HOLD) });
  });
  importedClips().forEach((c) => { if (keys.has(c.key)) clips.push(c); });
  baseState = moving.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }));
  mixer = new THREE.AnimationMixer(root);
  clips.forEach((c) => mixer.clipAction(c.clip).play());
  playKeys = new Set(clips.map((c) => c.key));
  clock.start();
  updateAnchorMark();
  renderMotions();
  requestAnimationFrame(tick);
}
function tick() {
  if (!mixer) return;
  mixer.update(Math.min(clock.getDelta(), 0.1));
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
/* Nach der Vorschau steht alles wieder in der Grundstellung — gespeichert und
   bearbeitet wird nie ein Zwischenbild. */
function stopPlayback() {
  if (!mixer) return;
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  mixer = null;
  baseState.forEach((b) => { b.o.position.copy(b.p); b.o.quaternion.copy(b.q); b.o.scale.copy(b.s); });
  baseState = [];
  // Teile zurück unter die Wurzel, genau in ihrer Lage von vorher.
  rootPoses.forEach((b) => { root.add(b.m); b.m.position.copy(b.t[0]); b.m.quaternion.copy(b.t[1]); b.m.scale.copy(b.t[2]); });
  rootPoses = [];
  if (groupNodes) groupNodes.forEach((node) => root.remove(node));
  groupNodes = null;
  playKeys = new Set();
  updateAnchorMark();
  renderMotions();
  requestRender();
}
/* Bewegungen mit demselben Namen bilden einen Ablauf ("Gehen" aus zwei Armen
   und zwei Beinen): sie starten und stoppen gemeinsam. */
function sameRun(key) {
  const mo = motions.find((x) => "m:" + x.id === key);
  return mo ? motions.filter((x) => x.name === mo.name).map((x) => "m:" + x.id) : [key];
}
function togglePlay(key) {
  const keys = new Set(playKeys);
  const run = sameRun(key);
  if (keys.has(key)) run.forEach((k) => keys.delete(k)); else run.forEach((k) => keys.add(k));
  if (keys.size) startPlayback(keys); else stopPlayback();
}
function togglePlayAll() {
  if (mixer) { stopPlayback(); return; }
  startPlayback(new Set(clipKeys()));
}
function editMotions(change) {
  const keys = new Set(playKeys);
  stopPlayback();
  change(keys);
  commit();
  if (keys.size) startPlayback(keys);
}
function addMotion(type) {
  if (!parts.length) { toast("Füge zuerst eine Form hinzu"); return; }
  if (motions.length >= MAX_MOTIONS) { toast("Mehr als " + MAX_MOTIONS + " Bewegungen gehen nicht in ein Modell"); return; }
  // Es bewegt sich, was gerade angewählt ist: ein Einzelteil im Upload, ein
  // zusammengefasstes Einzelteil, ein Teil — sonst das ganze Modell.
  const whole = activeGroup();
  const target = subNode ? selected[0].userData.id + "#" + nodeKey(selected[0], subNode)
    : whole ? "g:" + whole.id : selected.length === 1 ? selected[0].userData.id : "model";
  const mo = cleanMotion({ type, target, name: uniqueClipName(MOTIONS[type].label.replace(/ \(.*\)$/, "")) });
  // Gleich abspielen: so sieht man sofort, was die Bewegung tut.
  editMotions((keys) => { motions.push(mo); keys.add("m:" + mo.id); });
}
function field(label, control) {
  const wrap = el("label");
  wrap.appendChild(el("span", null, label));
  wrap.appendChild(control);
  return wrap;
}
function choice(options, value, onChange) {
  const sel = el("select");
  options.forEach(([v, text]) => {
    const o = el("option", null, text);
    o.value = v;
    sel.appendChild(o);
  });
  sel.value = value;
  sel.addEventListener("change", () => onChange(sel.value));
  return sel;
}
function playButton(key, label) {
  const on = playKeys.has(key);
  const b = el("button", "mini" + (on ? " on" : ""), on ? "⏹" : "▶");
  b.type = "button";
  b.title = (on ? "Anhalten: " : "Abspielen: ") + label;
  b.setAttribute("aria-label", b.title);
  b.addEventListener("click", () => togglePlay(key));
  return b;
}
function renderMotions() {
  const box = $("motions");
  box.textContent = "";
  motions.forEach((mo) => {
    const def = MOTIONS[mo.type];
    const card = el("div", "motion" + (playKeys.has("m:" + mo.id) ? " playing" : ""));
    card.dataset.motion = mo.id;
    const head = el("div", "mhead");
    head.appendChild(playButton("m:" + mo.id, mo.name));
    const name = el("input");
    name.type = "text";
    name.maxLength = 40;
    name.value = mo.name;
    name.setAttribute("aria-label", "Name der Bewegung");
    name.addEventListener("change", () => editMotions((keys) => {
      // Derselbe Name wie eine andere eigene Bewegung ist erlaubt und gewollt:
      // beide gehören dann zu einem Ablauf. Nur mit Bewegungen aus einer
      // hochgeladenen Datei darf sich der Name nicht überschneiden.
      let wanted = name.value.trim().slice(0, 40) || def.label.replace(/ \(.*\)$/, "");
      if (importedClips().some((c) => c.clip.name === wanted)) wanted = uniqueClipName(wanted, mo.id);
      mo.name = wanted;
      if (keys.has("m:" + mo.id)) motions.forEach((x) => { if (x.name === wanted) keys.add("m:" + x.id); });
    }));
    head.appendChild(name);
    const del = el("button", "mini", "🗑");
    del.type = "button";
    del.title = "Bewegung entfernen";
    del.addEventListener("click", () => editMotions((keys) => { motions = motions.filter((x) => x !== mo); keys.delete("m:" + mo.id); }));
    head.appendChild(del);
    card.appendChild(head);

    const grid = el("div", "mgrid");
    const set = (patch) => editMotions(() => { Object.assign(mo, cleanMotion(Object.assign({}, mo, patch))); });
    const kind = motionTypeSelect(mo.type);
    kind.addEventListener("change", () => set({ type: kind.value, axis: null, amount: NaN, duration: MOTIONS[kind.value].duration, reverse: false }));   // Werte der neuen Art
    grid.appendChild(field("Art", kind));
    grid.appendChild(field("Was bewegt sich", choice(targetOptions(mo.target), mo.target,
      (v) => set({ target: v }))));
    if (def.axis) grid.appendChild(field(def.kind === "Verschieben" && mo.type !== "orbit" ? "Richtung" : "Achse", choice(AXIS_LABELS, mo.axis, (v) => set({ axis: v }))));
    if (def.amount) {
      const amount = el("input");
      amount.type = "number";
      amount.min = def.amount.min; amount.max = def.amount.max; amount.step = def.amount.step;
      amount.value = mo.amount;
      amount.dataset.field = "amount";
      amount.addEventListener("change", () => set({ amount: amount.value }));
      grid.appendChild(field(def.amount.label, amount));
    }
    const dur = el("input");
    dur.type = "number";
    dur.min = 0.2; dur.max = 60; dur.step = 0.1;
    dur.value = mo.duration;
    dur.dataset.field = "duration";
    dur.addEventListener("change", () => set({ duration: dur.value }));
    grid.appendChild(field("Dauer (Sek.)", dur));
    if (def.reverse) {
      const back = el("input");
      back.type = "checkbox";
      back.checked = !!mo.reverse;
      back.dataset.field = "reverse";
      back.addEventListener("change", () => set({ reverse: back.checked }));
      const wrap = el("label", "mcheck");
      wrap.appendChild(back);
      wrap.appendChild(el("span", null, "andere Richtung"));
      grid.appendChild(wrap);
    }
    card.appendChild(grid);
    if (def.once) card.appendChild(el("p", "hint", "Läuft einmal und bleibt in der Endstellung stehen – die Vorschau beginnt nach kurzer Pause von vorn."));
    box.appendChild(card);
  });
  const fromFiles = importedClips();
  fromFiles.forEach((c) => {
    const card = el("div", "motion file" + (playKeys.has(c.key) ? " playing" : ""));
    const head = el("div", "mhead");
    head.appendChild(playButton(c.key, c.clip.name));
    const text = el("span", "mname");
    text.appendChild(el("b", null, c.clip.name));
    text.appendChild(el("span", null, "aus „" + c.part.name + "“ · " + round(c.clip.duration, 1) + " s"));
    head.appendChild(text);
    card.appendChild(head);
    box.appendChild(card);
  });
  // Zusammengehöriges kenntlich machen
  const counts = {};
  motions.forEach((mo) => { counts[mo.name] = (counts[mo.name] || 0) + 1; });
  box.querySelectorAll(".motion[data-motion]").forEach((card) => {
    const mo = motions.find((x) => x.id === card.dataset.motion);
    if (mo && counts[mo.name] > 1) card.insertBefore(el("div", "mrun", "Ablauf „" + mo.name + "“ · " + counts[mo.name] + " Bewegungen laufen zusammen"), card.children[1]);
  });
  const total = motions.length + fromFiles.length;
  $("motionHint").hidden = total > 0;
  $("motionCount").textContent = total ? "(" + total + ")" : "";
  const play = $("btnPlay");
  play.disabled = !total;
  play.textContent = mixer ? "⏹ Stopp" : "▶ Abspielen";
  play.classList.toggle("on", !!mixer);
}

/* ── Szene ── */
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (anchorMark.visible) anchorMark.scale.setScalar(camera.position.distanceTo(anchorMark.position) * 0.011);
    renderer.render(scene, camera);
  });
}
function setView(name) {
  const t = orbit.target;
  const d = Math.max(camera.position.distanceTo(t), 3);
  if (name === "home") {
    t.fromArray(HOME_VIEW.target);
    camera.position.fromArray(HOME_VIEW.pos);
  } else if (name === "front") camera.position.set(t.x, t.y, t.z + d);
  else if (name === "side") camera.position.set(t.x + d, t.y, t.z);
  else if (name === "top") camera.position.set(t.x, t.y + d, t.z + 0.001);
  orbit.update();
  requestRender();
}
function frameAll() {
  const visible = parts.filter((m) => m.visible);
  if (!visible.length) { setView("home"); return; }
  const sphere = unionBox(visible).getBoundingSphere(new THREE.Sphere());
  const dir = new THREE.Vector3().fromArray(HOME_VIEW.pos).normalize();
  orbit.target.copy(sphere.center);
  camera.position.copy(sphere.center).add(dir.multiplyScalar(Math.max(sphere.radius * 3.2, 3)));
  orbit.update();
  requestRender();
}
function applySnap() {
  gizmo.setTranslationSnap(snapOn ? SNAP.move : null);
  gizmo.setRotationSnap(snapOn ? THREE.MathUtils.degToRad(SNAP.rotate) : null);
  gizmo.setScaleSnap(snapOn ? SNAP.scale : null);
  $("btnSnap").classList.toggle("on", snapOn);
}
function setTool(name) {
  tool = name;
  // Markier-Werkzeug: die linke Taste (ein Finger) zieht einen Rahmen statt die
  // Ansicht zu drehen; gedreht wird solange mit der rechten Taste.
  markOn = name === "mark";
  // Hinweis-Werkzeuge und Messer zeigen ebenfalls mit der linken Taste.
  const pointing = markOn || ["knife", "joint", "skeleton"].includes(name) || HINT_TOOLS.includes(name);
  orbit.mouseButtons.LEFT = pointing ? -1 : THREE.MOUSE.ROTATE;
  orbit.mouseButtons.RIGHT = pointing ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  orbit.touches.ONE = pointing ? -1 : THREE.TOUCH.ROTATE;
  $("stage").classList.toggle("marking", pointing);
  if (name !== "ghost" && ghostSel) selectGhost(null);
  if (name !== "measure" && measureFrom) { measureFrom = null; if (hintGroup) hintGroup.children.filter((o) => o.userData.pending).forEach((o) => { hintGroup.remove(o); disposeTree(o); }); }
  if (name !== "knife") knifeEnd();
  if (name !== "joint") jointReset();
  if (name !== "skeleton" && skel) skelEnd();
  if (name === "joint") toast("🔗 Gelenk: erst die Gelenkstelle am beweglichen Teil anklicken, dann das Teil, an dem es hängen soll", true);
  if (name === "skeleton" && !skel && skelPart()) setTimeout(() => toast("🦴 Skelett: jetzt Gelenke in das Modell klicken – zuerst die Wurzel (z.B. Hüfte)", true), 0);
  if (name === "knife" && !cut) toast("✂ Messer: erst das Modell anklicken, das zerschnitten werden soll – dann Schnittlinien ziehen und das Stück anklicken", true);
  $("claudeMark").classList.toggle("on", markOn);
  // Der Ankerpunkt wird mit demselben Griff verschoben wie ein Teil.
  gizmo.setMode(name === "anchor" || pointing ? "translate" : name);
  // Verschieben entlang der Raumachsen ist am leichtesten zu verstehen;
  // gedreht und skaliert wird am Teil selbst.
  gizmo.setSpace(name === "translate" || name === "anchor" ? "world" : "local");
  attachGizmo();
  if (name === "anchor" && !anchorTarget()) toast("Erst ein Teil oder ein Einzelteil auswählen – dann lässt sich sein Ankerpunkt verschieben");
  document.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === name));
  updateMarkInfo();
  renderHints();
  renderSkel();
  requestRender();
}
function pick(mesh, additive) {
  if (!mesh) { select([]); return; }
  if (additive || multiOn) {
    select(selected.includes(mesh) ? selected.filter((m) => m !== mesh) : selected.concat(mesh));
  } else {
    select([mesh]);
  }
}
function closeDrawers() {
  $("left").classList.remove("open");
  $("right").classList.remove("open");
}

function setupScene() {
  const canvas = $("view");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const light = document.documentElement.dataset.theme === "light";
  scene = new THREE.Scene();
  scene.background = new THREE.Color(light ? 0xdde3ec : 0x1b2334);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(renderer), 0.04).texture;
  scene.environmentIntensity = 0.7;
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(4, 8, 5);
  scene.add(sun);
  grid = new THREE.GridHelper(10, 20, light ? 0x8792a2 : 0x5b6a82, light ? 0xc3cad6 : 0x2c3850);
  scene.add(grid);
  pivot = new THREE.Group();
  scene.add(pivot);
  root = new THREE.Group();          // entspricht der Modell-Gruppe in der gespeicherten Datei
  scene.add(root);
  anchorHandle = new THREE.Object3D();
  scene.add(anchorHandle);
  // Die Marke bleibt auch durch das Modell hindurch sichtbar und auf dem
  // Bildschirm immer gleich groß (siehe requestRender).
  anchorMark = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff2d95, depthTest: false, transparent: true }));
  anchorMark.renderOrder = 999;
  anchorMark.visible = false;
  scene.add(anchorMark);

  camera = new THREE.PerspectiveCamera(45, 1, 0.05, 20000);   // weit genug für unverändert geöffnete fremde Modelle
  orbit = new OrbitControls(camera, canvas);
  orbit.minDistance = 1;
  orbit.maxDistance = 5000;
  orbit.addEventListener("change", requestRender);

  gizmo = new TransformControls(camera, canvas);
  gizmo.setSize(0.9);
  gizmo.addEventListener("change", requestRender);
  gizmo.addEventListener("dragging-changed", (ev) => {
    orbit.enabled = !ev.value;
    if (ev.value) pivotScaleStart = pivot.scale.x;
    else if (gizmo.object === anchorHandle) setAnchorWorld(anchorHandle.position.clone());
    else commit();
  });
  gizmo.addEventListener("objectChange", () => {
    const o = gizmo.object;
    if (o === anchorHandle) { anchorMark.position.copy(anchorHandle.position); return; }
    if (o === pivot) {
      // Eine Gruppe wächst nur gleichmäßig — sonst würden gedrehte Teile
      // darin verzerrt, und das lässt sich nicht als Größe speichern.
      const s = [o.scale.x, o.scale.y, o.scale.z];
      const changed = s.reduce((a, b) => (Math.abs(b - pivotScaleStart) > Math.abs(a - pivotScaleStart) ? b : a));
      o.scale.setScalar(Math.max(MIN_SCALE, changed));
    } else if (o && o !== subNode) {
      o.scale.set(Math.max(MIN_SCALE, Math.abs(o.scale.x)), Math.max(MIN_SCALE, Math.abs(o.scale.y)), Math.max(MIN_SCALE, Math.abs(o.scale.z)));
    }
    helpers.forEach((h) => h.update());
    updateAnchorMark();
    renderProps();
  });
  scene.add(gizmo);
  setupHintScene();
  setupSkel();
  applySnap();
  setTool("translate");
  setView("home");

  // Auswahl per Klick/Tipp. Erst NACH dem Gizmo registriert: dessen eigener
  // pointerdown hat dann schon entschieden, ob ein Griff getroffen wurde.
  const ray = new THREE.Raycaster();
  let down = null;
  canvas.addEventListener("pointerdown", (ev) => {
    closeDrawers();
    down = (ev.button === 0 && !gizmo.axis && !(ghostGizmo && ghostGizmo.axis)) ? { x: ev.clientX, y: ev.clientY, shift: ev.shiftKey } : null;
  });
  // Markier-Werkzeug: beim Ziehen einen Rahmen zeigen.
  const frame = $("markRect");
  canvas.addEventListener("pointermove", (ev) => {
    if ((tool === "arrow" || tool === "knife") && down && (ev.buttons & 1)) { previewLine(down, ev); return; }
    if (!markOn || !down || !(ev.buttons & 1)) return;
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) <= 6) return;
    const r = $("stage").getBoundingClientRect();
    frame.hidden = false;
    frame.style.left = Math.min(ev.clientX, down.x) - r.left + "px";
    frame.style.top = Math.min(ev.clientY, down.y) - r.top + "px";
    frame.style.width = Math.abs(ev.clientX - down.x) + "px";
    frame.style.height = Math.abs(ev.clientY - down.y) + "px";
  });
  canvas.addEventListener("pointercancel", () => { frame.hidden = true; previewLine(null); down = null; });
  canvas.addEventListener("pointerup", (ev) => {
    frame.hidden = true;
    previewLine(null);
    if (!down || gizmo.dragging || (ghostGizmo && ghostGizmo.dragging)) { down = null; return; }
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
    const shift = down.shift, from = down;
    down = null;
    if (HINT_TOOLS.includes(tool)) { hintPointer(from, ev, moved); return; }
    if (tool === "knife") { if (moved > 10) knifeCut(from, ev); else knifeClick(ev); return; }
    if (tool === "joint") { if (moved <= 6) jointClick(ev); return; }
    if (tool === "skeleton") { if (moved <= 6) skelClick(ev); return; }
    if (markOn && moved > 6) { markRect(from.x, from.y, ev.clientX, ev.clientY); return; }
    if (moved > 6) return;                       // das war Ansicht drehen, kein Klick
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
    // „Stelle markieren" (Claude-Fenster): ein Klick auf ein hochgeladenes
    // Modell markiert dort gleich die zusammenhängende Stelle.
    if (markOn && markClick(ray)) return;
    // Stück abtrennen: jeder Klick markiert auf dem Einzelteil, sonst nichts.
    if (cut) { const on = ray.intersectObject(cut.node, false)[0]; if (on) cutToggle(on.faceIndex); return; }
    const hit = ray.intersectObjects(parts.filter((m) => m.visible), true)[0];
    let target = hit && hit.object;
    while (target && !parts.includes(target)) target = target.parent;   // Treffer tief im hochgeladenen Modell
    // Werkzeug Ankerpunkt: ein Klick auf das Modell legt den Ankerpunkt genau
    // dorthin, wo geklickt wurde.
    if (tool === "anchor" && anchorTarget()) { if (hit) setAnchorWorld(hit.point.clone()); return; }
    // Zweiter Klick auf ein schon ausgewähltes hochgeladenes Modell greift das
    // getroffene Einzelteil.
    if (target && !shift && !multiOn && selected.length === 1 && selected[0] === target && isImport(target) && hit.object !== subNode) selectSub(hit.object);
    else if (target) pick(target, shift);
    else if (!shift && !multiOn && selected.length) select([]);          // ein Klick ins Leere hält die Vorschau nicht an
  });

  const stage = $("stage");
  const resize = () => {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  };
  new ResizeObserver(resize).observe(stage);
  resize();
}

function setupUi() {
  const shapes = $("shapes");
  Object.keys(SHAPES).forEach((key) => {
    const b = el("button", "shape");
    b.type = "button";
    b.dataset.shape = key;
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + SHAPES[key].icon + "</svg>";
    b.appendChild(el("span", null, SHAPES[key].label));
    b.addEventListener("click", () => { addShape(key); closeDrawers(); });
    shapes.appendChild(b);
  });
  const presets = $("presets");
  PRESETS.forEach((p) => {
    const b = el("button", "btn small", p.label);
    b.type = "button";
    b.addEventListener("click", () => { addPreset(p); closeDrawers(); });
    presets.appendChild(b);
  });
  const swatches = $("swatches");
  SWATCHES.forEach((hex) => {
    const b = el("button");
    b.type = "button";
    b.style.background = hex;
    b.title = hex;
    b.addEventListener("click", () => { $("pColor").value = hex; setColor(hex, true); });
    swatches.insertBefore(b, $("pColor"));
  });
  $("pColor").addEventListener("input", (ev) => setColor(ev.target.value, false));
  $("pColor").addEventListener("change", (ev) => setColor(ev.target.value, true));
  $("pFinish").addEventListener("change", (ev) => setFinish(ev.target.value));
  $("pName").addEventListener("change", (ev) => {
    if (selected.length !== 1) return;
    selected[0].name = ev.target.value.trim().slice(0, 40) || (SHAPES[selected[0].userData.shape] || { label: "Modell" }).label;
    commit();
  });

  const steps = { pos: "0.25", rot: "15", scale: "0.25" };
  document.querySelectorAll("[data-xyz]").forEach((box) => {
    const kind = box.dataset.xyz;
    ["X", "Y", "Z"].forEach((axis, i) => {
      const label = el("label");
      label.appendChild(el("b", null, axis));
      const inp = el("input");
      inp.type = "number";
      inp.step = steps[kind];
      if (kind === "scale") inp.min = String(MIN_SCALE);
      inp.dataset.kind = kind;
      inp.dataset.axis = String(i);
      inp.setAttribute("aria-label", axis);
      inp.addEventListener("change", () => applyField(kind, i, inp.value));
      label.appendChild(inp);
      box.appendChild(label);
    });
  });

  document.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $("btnSnap").addEventListener("click", () => { snapOn = !snapOn; applySnap(); });
  $("btnMulti").addEventListener("click", () => { multiOn = !multiOn; $("btnMulti").classList.toggle("on", multiOn); });
  $("btnAll").addEventListener("click", () => select(parts.filter((m) => m.visible)));
  $("btnDup").addEventListener("click", duplicateSelected);
  $("btnGroup").addEventListener("click", makeGroup);
  $("pFollow").addEventListener("change", (ev) => { if (selected.length === 1) setFollow(selected[0], ev.target.value); });
  $("btnCut").addEventListener("click", cutStart);
  $("btnDetach").addEventListener("click", detachSub);
  $("btnCutCancel").addEventListener("click", () => { cutEnd(); attachGizmo(); refresh(); });
  $("btnCutApply").addEventListener("click", cutApply);
  $("cutAngle").addEventListener("input", (ev) => { $("cutAngleText").textContent = +ev.target.value >= 180 ? "nie" : ev.target.value + "°"; });
  $("btnUngroup").addEventListener("click", () => { const g = activeGroup(); if (g) dissolveGroup(g); });
  $("gName").addEventListener("change", (ev) => {
    const g = activeGroup();
    if (!g) return;
    const name = ev.target.value.trim().slice(0, 40);
    if (name && name !== g.name) { g.name = ""; g.name = uniqueName(name); }
    commit();
  });
  document.querySelectorAll("[data-anchor]").forEach((b) => b.addEventListener("click", () => anchorPreset(b.dataset.anchor)));
  document.querySelectorAll("[data-ax]").forEach((b) => b.addEventListener("click", () => anchorAlong(b.dataset.ax, b.dataset.at)));
  ["ancX", "ancY", "ancZ"].forEach((id) => $(id).addEventListener("change", () => {
    const v = ["ancX", "ancY", "ancZ"].map((k) => Number($(k).value));
    if (v.every(Number.isFinite)) setAnchorWorld(new THREE.Vector3(v[0], v[1], v[2]));
  }));
  $("btnGround").addEventListener("click", groundSelected);
  $("btnDel").addEventListener("click", deleteSelected);
  $("btnUndo").addEventListener("click", () => travel(-1));
  $("btnRedo").addEventListener("click", () => travel(1));
  $("btnSave").addEventListener("click", save);
  $("btnLive").addEventListener("click", () => goLive(currentName));
  $("btnDownload").addEventListener("click", download);
  $("btnNew").addEventListener("click", newModel);
  $("btnUpload").addEventListener("click", () => $("fileImport").click());
  $("texMax").value = String(textureLimit);
  $("texMax").addEventListener("change", () => {
    const v = Number($("texMax").value);
    textureLimit = TEXTURE_SIZES.includes(v) ? v : 1024;
    try { localStorage.setItem(TEXTURE_KEY, String(textureLimit)); } catch (e) { /* gilt dann nur für diesen Besuch */ }
    toast(textureLimit ? "Große Bilder werden ab jetzt beim Hochladen auf " + textureLimit + " Punkte verkleinert" : "Bilder bleiben ab jetzt beim Hochladen in voller Größe");
  });
  $("btnLibrary").addEventListener("click", () => openLibrary("insert"));
  $("btnModels").addEventListener("click", () => openLibrary("open"));
  $("btnOpen").addEventListener("click", () => openLibrary("open"));
  $("libClose").addEventListener("click", closeLibrary);
  $("libSearch").addEventListener("input", () => { library.active = 0; renderLibrary(); $("libList").scrollTop = 0; });
  $("library").addEventListener("keydown", libraryKey);
  $("libAll").addEventListener("click", () => setLibraryScope("all"));
  $("libOwn").addEventListener("click", () => setLibraryScope("own"));
  // Klick neben das Fenster schließt es.
  $("library").addEventListener("pointerdown", (ev) => { if (ev.target === $("library")) closeLibrary(); });
  $("btnGrab").addEventListener("click", openGrab);
  $("btnPicture").addEventListener("click", openPictureDialog);
  $("imgPick").addEventListener("click", () => $("imgFile").click());
  $("imgFile").addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    try { picture = await loadPicture(file); } catch (e) { toast("Das ist kein Bild, das der Browser lesen kann"); return; }
    $("imgPick").textContent = "🖼 " + file.name.slice(0, 28);
    updatePictureForm();
  });
  ["imgKind", "imgTol"].forEach((id) => $(id).addEventListener("input", updatePictureForm));
  $("imgCancel").addEventListener("click", () => { $("imgDlg").hidden = true; });
  $("imgCreate").addEventListener("click", createFromPicture);
  $("grabClose").addEventListener("click", closeGrab);
  $("grabAll").addEventListener("click", grabShowAll);
  $("grabPick").addEventListener("click", () => {
    $("grabShield").hidden = false;
    grabStatus("Jetzt im Spiel auf das Modell klicken.");
  });
  $("grabShield").addEventListener("click", (ev) => {
    const r = $("grabFrame").getBoundingClientRect();
    $("grabShield").hidden = true;
    grabPickAt(ev.clientX - r.left, ev.clientY - r.top);
  });
  $("fileImport").addEventListener("change", async (ev) => {
    const picked = Array.from(ev.target.files);
    ev.target.value = "";            // dieselbe Datei soll sich noch einmal wählen lassen
    await importFiles(picked);
  });
  const stage = $("stage");
  stage.addEventListener("dragover", (ev) => { ev.preventDefault(); stage.classList.add("dropping"); });
  stage.addEventListener("dragleave", () => stage.classList.remove("dropping"));
  stage.addEventListener("drop", (ev) => {
    ev.preventDefault();
    stage.classList.remove("dropping");
    importFiles(ev.dataTransfer && Array.from(ev.dataTransfer.files));
  });
  const types = $("motionType");
  types.replaceChildren(...Array.from(motionTypeSelect().children));
  $("btnAddMotion").addEventListener("click", () => addMotion(types.value));
  $("btnPlay").addEventListener("click", togglePlayAll);
  $("modelTitle").addEventListener("input", refresh);
  $("btnLeft").addEventListener("click", () => { $("right").classList.remove("open"); $("left").classList.toggle("open"); });
  $("btnRight").addEventListener("click", () => { $("left").classList.remove("open"); $("right").classList.toggle("open"); });

  document.addEventListener("keydown", (ev) => {
    if (!$("grab").hidden) { if (ev.key === "Escape") closeGrab(); return; }   // Tasten gehören dem Spiel im Rahmen
    if (!$("imgDlg").hidden) { if (ev.key === "Escape") $("imgDlg").hidden = true; return; }
    if (!$("library").hidden) { if (ev.key === "Escape") closeLibrary(); return; }
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || "");
    const mod = ev.ctrlKey || ev.metaKey;
    const key = ev.key.toLowerCase();
    if (mod && key === "s") { ev.preventDefault(); save(); return; }
    if (typing) return;
    if (mod && key === "z") { ev.preventDefault(); travel(ev.shiftKey ? 1 : -1); }
    else if (mod && key === "y") { ev.preventDefault(); travel(1); }
    else if (mod && key === "d") { ev.preventDefault(); duplicateSelected(); }
    else if (mod && key === "a") { ev.preventDefault(); select(parts.filter((m) => m.visible)); }
    else if (mod) return;
    else if (key === "w") setTool("translate");
    else if (key === "e") setTool("rotate");
    else if (key === "r") setTool("scale");
    else if (key === "a") setTool("anchor");
    else if (key === "m" && LIB) setMark(!markOn);
    else if (key === "g" && selected.length > 1 && !activeGroup()) makeGroup();
    else if ((key === "delete" || key === "backspace") && ghostSel) { ev.preventDefault(); removeHint(ghostSel); }
    else if (key === "delete" || key === "backspace") { ev.preventDefault(); deleteSelected(); }
    else if (key === " ") {
      // Auf einem Knopf gehört die Leertaste dem Knopf.
      if ((document.activeElement || {}).tagName !== "BUTTON") { ev.preventDefault(); togglePlayAll(); }
    }
    else if (key === "escape" && ghostSel) selectGhost(null);
    else if (key === "escape") select([]);
  });
  window.addEventListener("beforeunload", (ev) => {
    if (isDirty()) { ev.preventDefault(); ev.returnValue = ""; }
  });
}
/* Zahlenfeld → Teil (nur bei Einzelauswahl; dann gilt lokal = Welt). */
function applyField(kind, axis, raw) {
  if (selected.length !== 1) return;
  const m = selected[0];
  const key = "xyz"[axis];
  if (kind === "pos") {
    m.position[key] = clamp(raw, 0, -100, 100);
  } else if (kind === "rot") {
    m.rotation[key] = THREE.MathUtils.degToRad(clamp(raw, 0, -360, 360));
  } else {
    const value = clamp(raw, 1, MIN_SCALE, 100);
    if ($("pUniform").checked) {
      const f = value / m.scale[key];
      m.scale.set(clamp(m.scale.x * f, 1, MIN_SCALE, 100), clamp(m.scale.y * f, 1, MIN_SCALE, 100), clamp(m.scale.z * f, 1, MIN_SCALE, 100));
    } else {
      m.scale[key] = value;
    }
  }
  commit();
}

function showGate(title, html) {
  $("gateTitle").textContent = title;
  $("gateMsg").innerHTML = html;
  $("gate").hidden = false;
}

/* ── Claude im Studio ──
   Ein Terminal neben dem Modell: dieselbe Art Claude-Code-Sitzung wie unter
   /code, aber als „Modell-Werkstatt" (Ziel „modelle"). Das Studio schickt den
   Auftrag samt Modellname und Markierung hinein; was Claude abliefert, holt
   der Server in die Sammlung, und das Studio lädt das Modell neu. */
const CLAUDE_KEY = "brettspiele.studio.claude";
const claude = { ws: null, term: null, fit: null, attach: "", ready: false, lastOut: 0, readyAt: 0, poll: null, ping: null, retry: null, closed: true, busy: false };
let markOn = false;
function claudeStatus(text) { $("claudeStatus").textContent = text; }
function loadScript(src) {
  return new Promise((ok, bad) => { const sc = el("script"); sc.src = src; sc.onload = ok; sc.onerror = () => bad(new Error("Skript")); document.head.appendChild(sc); });
}
async function claudeTerminal() {
  if (claude.term) return;
  const css = el("link");
  css.rel = "stylesheet";
  css.href = "/assets/vendor/xterm/xterm.css?v=20260722-xterm";
  document.head.appendChild(css);
  await loadScript("/assets/vendor/xterm/xterm.js?v=20260722-xterm");
  await loadScript("/assets/vendor/xterm/addon-fit.js?v=20260722-xterm");
  claude.term = new window.Terminal({ fontSize: 12, cursorBlink: true, scrollback: 3000, theme: { background: "#161b22" } });
  claude.fit = new window.FitAddon.FitAddon();
  claude.term.loadAddon(claude.fit);
  claude.term.open($("claudeTerm"));
  claude.term.onData((d) => claudeSend({ t: "input", d }));
  new ResizeObserver(() => claudeFit()).observe($("claudeTerm"));
}
function claudeSend(obj) { if (claude.ws && claude.ws.readyState === WebSocket.OPEN) claude.ws.send(JSON.stringify(obj)); }
function claudeFit() {
  if (!claude.term || !claudeOpen()) return;
  try { claude.fit.fit(); } catch (e) { return; }
  claudeSend({ t: "resize", cols: claude.term.cols, rows: claude.term.rows });
}
const CLAUDE_DENIED = {
  not_authorized: "Kein Zugriff – bitte neu anmelden.",
  twofa_required: "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten.",
  busy: "Du hast schon die Höchstzahl an Terminal-Sitzungen offen. Schließe eine unter /code/ und verbinde dann neu.",
  claude_missing: "Claude Code ist auf dem Server gerade nicht verfügbar.",
};
function claudeConnect(fresh) {
  if (claude.ws && claude.ws.readyState <= WebSocket.OPEN) return;
  clearTimeout(claude.retry);
  let attach = "";
  try { attach = fresh ? "" : sessionStorage.getItem(CLAUDE_KEY) || ""; } catch (e) { /* ohne Speicher eben frisch */ }
  claude.ready = false;
  $("claudeRestart").hidden = true;
  claudeStatus(attach ? "docke an die laufende Sitzung an …" : "starte Claude …");
  const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/terminal?" + (attach ? "attach=" + encodeURIComponent(attach) : "game=modelle"));
  ws.binaryType = "arraybuffer";
  claude.ws = ws;
  let over = false;                     // der Server hat das Ende angesagt — nicht neu verbinden
  ws.onopen = () => claudeFit();
  ws.onmessage = (ev) => {
    if (typeof ev.data !== "string") { claude.lastOut = Date.now(); claude.term.write(new Uint8Array(ev.data)); return; }
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.t === "ready") {
      claude.attach = msg.attach || "";
      try { sessionStorage.setItem(CLAUDE_KEY, claude.attach); } catch (e) { /* egal */ }
      claude.ready = true;
      claude.readyAt = Date.now();
      // Eine frisch gestartete Sitzung braucht ein paar Sekunden, bis Claude Eingaben annimmt.
      claude.lastOut = msg.resumed ? Date.now() - 1300 : Date.now() + 2500;
      claudeStatus("verbunden");
      claudeFit();
    } else if (msg.t === "denied") {
      over = true;
      try { sessionStorage.removeItem(CLAUDE_KEY); } catch (e) { /* egal */ }
      if (msg.reason === "attach_gone") { claude.ws = null; claudeConnect(true); return; }
      claudeStatus(CLAUDE_DENIED[msg.reason] || "Verbindung abgelehnt (" + msg.reason + ")");
      $("claudeRestart").hidden = false;
    } else if (msg.t === "exit") {
      over = true;
      try { sessionStorage.removeItem(CLAUDE_KEY); } catch (e) { /* egal */ }
      claudeStatus("Sitzung beendet");
      $("claudeRestart").hidden = false;
    }
  };
  ws.onclose = () => {
    claude.ready = false;
    if (claude.ws === ws) claude.ws = null;
    if (over || claude.closed) return;
    claudeStatus("Verbindung verloren – verbinde neu …");
    claude.retry = setTimeout(() => claudeConnect(false), 2500);
  };
}
/* Das Claude-Fenster klappt erst über den Knopf „💬 Claude" in der Kopfzeile
   auf (Nutzerwunsch: keine dauerhafte Leiste unter dem Modell). */
const claudeOpen = () => !$("claude").hidden;
async function openClaude() {
  closeDrawers();
  $("claude").hidden = false;
  $("btnClaude").classList.add("on");
  claude.closed = false;
  try { await claudeTerminal(); } catch (e) { claudeStatus("Das Terminal ließ sich nicht laden."); return; }
  claudeFit();
  claudeConnect(false);
  clearInterval(claude.poll);
  claude.poll = setInterval(claudeAdopt, 5000);
  clearInterval(claude.ping);
  claude.ping = setInterval(() => claudeSend({ t: "ping" }), 30000);
  if (!window.matchMedia("(pointer: coarse)").matches) $("claudeText").focus();
}
/* Schließen blendet nur aus: die Sitzung läuft auf dem Server weiter und ist
   beim nächsten Öffnen (oder unter /code/) wieder da. */
function closeClaude() {
  $("claude").hidden = true;
  $("btnClaude").classList.remove("on");
  claude.closed = true;
  clearInterval(claude.poll);
  clearInterval(claude.ping);
  clearTimeout(claude.retry);
  if (claude.ws) { try { claude.ws.close(); } catch (e) { /* schon zu */ } claude.ws = null; }
}
/* ── Hinweise für Claude ──
   Nadeln mit Notiz, Messungen, Richtungspfeile und Platzhalter-Formen: eine
   eigene Ebene über dem Modell, die nie gespeichert oder exportiert wird. Mit
   dem nächsten Auftrag gehen sie an Claude — in Worten mit Koordinaten (wie in
   der Datei: y = Höhe, +z = vorne, +x = rechts) und eingezeichnet im Bild.
   Dazu auf Wunsch vier Ansichten und ein Vorbild-Foto. */
const HINT_TOOLS = ["pin", "measure", "arrow", "ghost"];
const HINT_COLOR = { pin: 0xff8a00, measure: 0x34c3ff, arrow: 0x7cdc3a, ghost: 0x9a7cff };
const GHOST_KINDS = { box: "Kiste", sphere: "Kugel", cylinder: "Zylinder" };
let hints = [];              // { id, n, kind, note, … je Art }
let hintGroup = null;        // Ebene in der Szene (nicht unter root → nie in der Datei)
let hintNo = 0;
let ghostGizmo = null;
let ghostSel = null;         // gewählter Platzhalter
let measureFrom = null;      // erster Punkt einer Messung
let ghostKind = "box";
let refImage = null;         // { png, url, name, path }
let sendViews = false;
try { sendViews = localStorage.getItem("brettspiele.studio.ansichten") === "1"; } catch (e) { /* ohne Speicher eben aus */ }
const fmt = (v) => String(round(v, 3)).replace(".", ",");
const pt = (v) => "(x " + fmt(v.x) + ", y " + fmt(v.y) + ", z " + fmt(v.z) + ")";
function modelScale() {
  const vis = parts.filter((m) => m.visible);
  if (!vis.length) return 1;
  const s = unionBox(vis).getSize(new THREE.Vector3());
  return Math.max(s.x, s.y, s.z, 0.05);
}
/* Wohin eine Fläche zeigt, in Worten */
function facing(n) {
  const a = [["rechts", n.x], ["links", -n.x], ["oben", n.y], ["unten", -n.y], ["vorne", n.z], ["hinten", -n.z]];
  a.sort((p, q) => q[1] - p[1]);
  return a[0][0];
}
/* Wer getroffen wurde, in Worten: Teil und ggf. Einzelteil */
function hitName(hit) {
  let target = hit.object;
  while (target && !parts.includes(target)) target = target.parent;
  if (!target) return "";
  const named = (o) => "„" + (o.name || "ohne Namen") + "“";
  return isImport(target) && hit.object !== target ? "auf dem Einzelteil " + named(hit.object) + " im Teil " + named(target) : "auf dem Teil " + named(target);
}
function badge(text, hex) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  g.font = "700 30px system-ui, sans-serif";
  const w = Math.max(48, Math.ceil(g.measureText(text).width) + 24);
  c.width = w; c.height = 46;
  g.font = "700 30px system-ui, sans-serif";
  g.fillStyle = "#" + new THREE.Color(hex).getHexString();
  g.beginPath();
  if (g.roundRect) g.roundRect(1, 1, w - 2, 44, 14); else g.rect(1, 1, w - 2, 44);
  g.fill();
  g.lineWidth = 3; g.strokeStyle = "#ffffff"; g.stroke();
  g.fillStyle = "#ffffff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, w / 2, 24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false }));
  s.scale.set(0.045 * w / 46, 0.045, 1);
  s.renderOrder = 1001;
  return s;
}
const onTop = (mat) => { mat.depthTest = false; mat.transparent = true; return mat; };
function disposeTree(o) {
  o.traverse((x) => {
    if (x.geometry) x.geometry.dispose();
    const mats = x.material ? (Array.isArray(x.material) ? x.material : [x.material]) : [];
    mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
  });
}
/* 3D-Darstellung eines Hinweises neu bauen */
function drawHint(h) {
  if (h.obj) { hintGroup.remove(h.obj); disposeTree(h.obj); }
  const g = new THREE.Group(), col = HINT_COLOR[h.kind], s = modelScale();
  if (h.kind === "pin") {
    const tip = h.at.clone().add(h.normal.clone().multiplyScalar(s * 0.12));
    const dot = new THREE.Mesh(new THREE.SphereGeometry(s * 0.012, 12, 8), onTop(new THREE.MeshBasicMaterial({ color: col })));
    dot.position.copy(h.at);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([h.at, tip]), onTop(new THREE.LineBasicMaterial({ color: col })));
    const b = badge("📍" + h.n, col);
    b.position.copy(tip);
    g.add(dot, line, b);
  } else if (h.kind === "measure") {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([h.a, h.b]), onTop(new THREE.LineBasicMaterial({ color: col })));
    [h.a, h.b].forEach((p) => { const d = new THREE.Mesh(new THREE.SphereGeometry(s * 0.01, 10, 8), onTop(new THREE.MeshBasicMaterial({ color: col }))); d.position.copy(p); g.add(d); });
    const b = badge(h.n + ": " + fmt(h.a.distanceTo(h.b)), col);
    b.position.copy(h.a).lerp(h.b, 0.5);
    g.add(line, b);
  } else if (h.kind === "arrow") {
    const dir = h.b.clone().sub(h.a), len = dir.length() || 1e-6;
    const ar = new THREE.ArrowHelper(dir.normalize(), h.a, len, col, Math.min(len * 0.3, s * 0.08), Math.min(len * 0.15, s * 0.04));
    ar.line.material = onTop(ar.line.material); ar.cone.material = onTop(ar.cone.material);
    ar.renderOrder = 1000;
    const b = badge("➡" + h.n, col);
    b.position.copy(h.b);
    g.add(ar, b);
  } else if (h.kind === "ghost") {
    const geo = h.shape === "sphere" ? new THREE.SphereGeometry(0.5, 24, 16) : h.shape === "cylinder" ? new THREE.CylinderGeometry(0.5, 0.5, 1, 24) : new THREE.BoxGeometry(1, 1, 1);
    const body = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false }));
    body.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: h === ghostSel ? 0xffffff : col })));
    body.userData.hint = h;
    h.body = body;
    body.position.copy(h.at); body.scale.copy(h.size); body.rotation.y = THREE.MathUtils.degToRad(h.rot || 0);
    const b = badge("👻" + h.n, col);
    b.position.set(0, 0.5, 0);
    b.userData.ghostLabel = true;
    body.add(b);
    g.add(body);
  }
  hintGroup.add(g);
  h.obj = g;
  if (h.kind === "ghost") fixGhostLabel(h);
}
/* Das Etikett eines Platzhalters soll nicht mitskaliert werden */
function fixGhostLabel(h) {
  const b = h.body && h.body.children.find((c) => c.userData.ghostLabel);
  if (b) { const base = b.material.map.image; b.scale.set(0.045 * base.width / 46, 0.045, 1); }
}
function addHint(h) {
  h.id = uid(); h.n = ++hintNo; h.note = h.note || "";
  hints.push(h);
  drawHint(h);
  renderHints();
  requestRender();
  // Gleich die Notiz anbieten
  const i = document.querySelector('#hintList [data-hint="' + h.id + '"] input.note');
  if (i) i.focus();
  return h;
}
function removeHint(h) {
  if (h === ghostSel) selectGhost(null);
  if (h.obj) { hintGroup.remove(h.obj); disposeTree(h.obj); }
  hints = hints.filter((x) => x !== h);
  if (!hints.length) hintNo = 0;
  renderHints();
  requestRender();
}
function clearHints() {
  selectGhost(null);
  hints.forEach((h) => { if (h.obj) { hintGroup.remove(h.obj); disposeTree(h.obj); } });
  hints = []; hintNo = 0; measureFrom = null;
  if (hintGroup) hintGroup.children.slice().forEach((o) => { hintGroup.remove(o); disposeTree(o); });
  renderHints();
  requestRender();
}
function selectGhost(h) {
  const prev = ghostSel;
  ghostSel = h;
  if (prev && prev.obj) drawHint(prev);
  if (h) { drawHint(h); ghostGizmo.attach(h.body); } else if (ghostGizmo) ghostGizmo.detach();
  renderHints();
  requestRender();
}
/* Ein Platzhalter wurde mit dem Griff bewegt/gedreht/skaliert */
function ghostChanged() {
  const h = ghostSel;
  if (!h || !h.body) return;
  h.at.copy(h.body.position);
  h.size.copy(h.body.scale).max(new THREE.Vector3(0.001, 0.001, 0.001));
  h.rot = round(THREE.MathUtils.radToDeg(h.body.rotation.y), 1);
  fixGhostLabel(h);
  renderHintFields(h);
}
/* Klick bzw. Ziehen mit einem Hinweis-Werkzeug */
function hintRay(cx, cy) {
  const r = renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
  return ray;
}
function surfaceAt(cx, cy) {
  const ray = hintRay(cx, cy), hit = ray.intersectObjects(parts.filter((m) => m.visible && !isPoint(m)), true)[0];
  if (hit) {
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    if (n.dot(ray.ray.direction) > 0) n.negate();
    return { point: hit.point.clone(), normal: n, where: hitName(hit), ray };
  }
  // Daneben: auf die Ebene durch die Modellmitte, quer zur Blickrichtung
  const vis = parts.filter((m) => m.visible), c = vis.length ? unionBox(vis).getCenter(new THREE.Vector3()) : new THREE.Vector3();
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), c);
  const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
  return p ? { point: p, normal: plane.normal.clone(), where: "", ray } : null;
}
function hintPointer(from, ev, moved) {
  if (tool === "arrow") {
    const a = surfaceAt(from.x, from.y);
    if (!a) return;
    let b;
    if (moved > 6) {
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), a.point);
      b = hintRay(ev.clientX, ev.clientY).ray.intersectPlane(plane, new THREE.Vector3());
    }
    if (!b) { toast("Ziehe den Pfeil: auf der Stelle drücken und in die gewünschte Richtung ziehen"); return; }
    addHint({ kind: "arrow", a: a.point, b, where: a.where });
    return;
  }
  if (moved > 6) return;                                    // das war Ansicht drehen
  const s = surfaceAt(ev.clientX, ev.clientY);
  if (tool === "ghost") {
    const hitGhost = hintRay(ev.clientX, ev.clientY).intersectObjects(hints.filter((h) => h.body).map((h) => h.body), false)[0];
    if (hitGhost) { selectGhost(hitGhost.object.userData.hint); return; }
    if (!s) return;
    const size = modelScale() * 0.3;
    const h = addHint({ kind: "ghost", shape: ghostKind, at: s.point.clone(), size: new THREE.Vector3(size, size, size), rot: 0 });
    selectGhost(h);
    return;
  }
  if (!s) return;
  if (tool === "pin") {
    if (!s.where) { toast("Setze die Nadel direkt auf das Modell"); return; }
    addHint({ kind: "pin", at: s.point, normal: s.normal, where: s.where });
  } else if (tool === "measure") {
    if (!measureFrom) {
      measureFrom = s;
      const d = new THREE.Mesh(new THREE.SphereGeometry(modelScale() * 0.01, 10, 8), onTop(new THREE.MeshBasicMaterial({ color: HINT_COLOR.measure })));
      d.position.copy(s.point); d.userData.pending = true;
      hintGroup.add(d);
      toast("Jetzt den zweiten Punkt anklicken");
      requestRender();
    } else {
      hintGroup.children.filter((o) => o.userData.pending).forEach((o) => { hintGroup.remove(o); disposeTree(o); });
      addHint({ kind: "measure", a: measureFrom.point, b: s.point, whereA: measureFrom.where, whereB: s.where });
      measureFrom = null;
    }
  }
}
/* Vorschau-Linie beim Ziehen (Pfeil, Messer) */
function previewLine(from, ev) {
  const svg = $("hintDraw"), r = $("stage").getBoundingClientRect(), line = svg.firstElementChild;
  svg.hidden = !from;
  if (!from) return;
  line.setAttribute("x1", from.x - r.left); line.setAttribute("y1", from.y - r.top);
  line.setAttribute("x2", ev.clientX - r.left); line.setAttribute("y2", ev.clientY - r.top);
  line.setAttribute("stroke", tool === "knife" ? "#ff3b3b" : "#7cdc3a");
}
/* Die Hinweise in Worten für den Auftrag an Claude */
function hintLines() {
  return hints.map((h) => {
    const note = h.note.trim() ? ": " + h.note.trim() : "";
    if (h.kind === "pin") return "📍 Nadel " + h.n + " bei " + pt(h.at) + " " + h.where + " (die Fläche zeigt nach " + facing(h.normal) + ")" + note;
    if (h.kind === "measure") return "📏 Messung " + h.n + " von " + pt(h.a) + (h.whereA ? " " + h.whereA : "") + " bis " + pt(h.b) + (h.whereB ? " " + h.whereB : "") + " – Abstand " + fmt(h.a.distanceTo(h.b)) + note;
    if (h.kind === "arrow") {
      const d = h.b.clone().sub(h.a);
      const u = d.clone().normalize();
      return "➡ Pfeil " + h.n + " von " + pt(h.a) + (h.where ? " " + h.where : "") + " nach " + pt(h.b) + " (Richtung " + fmt(u.x) + " / " + fmt(u.y) + " / " + fmt(u.z) + ", vor allem nach " + facing(d) + ", Länge " + fmt(d.length()) + ")" + note;
    }
    return "👻 Platzhalter " + h.n + ": " + GHOST_KINDS[h.shape] + ", Mitte " + pt(h.at) + ", Größe " + fmt(h.size.x) + " breit × " + fmt(h.size.y) + " hoch × " + fmt(h.size.z) + " tief" + (h.rot ? ", um " + fmt(h.rot) + "° gedreht" : "") + note + " (nur eine Skizze, gehört NICHT zum Modell)";
  });
}
/* Liste der Hinweise unten links */
function renderHints() {
  const box = $("hints");
  if (!box) return;
  const tools = HINT_TOOLS.includes(tool);
  box.hidden = !tools && !hints.length && !refImage;
  $("hintCount").textContent = hints.length ? "(" + hints.length + ")" : "";
  $("ghostKind").hidden = tool !== "ghost";
  const tips = { pin: "Auf das Modell klicken: Nadel setzen, dann eine Notiz dazuschreiben.", measure: "Zwei Punkte anklicken: der Abstand wird gemessen.", arrow: "Auf einer Stelle drücken und in eine Richtung ziehen.", ghost: "Klick setzt einen Platzhalter, Klick auf einen Platzhalter wählt ihn – dann mit dem Griff verschieben." };
  $("hintTip").textContent = tools ? tips[tool] + " Ansicht drehen: rechte Maustaste." : "";
  const list = $("hintList");
  list.textContent = "";
  hints.forEach((h) => {
    const row = el("div", "hint-row" + (h === ghostSel ? " on" : ""));
    row.dataset.hint = h.id;
    const ico = { pin: "📍", measure: "📏", arrow: "➡", ghost: "👻" }[h.kind];
    const tag = el("button", "hint-tag", ico + h.n);
    tag.type = "button"; tag.title = h.kind === "ghost" ? "Platzhalter wählen" : "";
    tag.style.background = "#" + new THREE.Color(HINT_COLOR[h.kind]).getHexString();
    if (h.kind === "ghost") tag.addEventListener("click", () => selectGhost(h === ghostSel ? null : h));
    const note = el("input", "note");
    note.type = "text"; note.maxLength = 160; note.value = h.note;
    note.placeholder = { pin: "z.B. hier ein Auge", measure: "z.B. soll doppelt so lang sein", arrow: "z.B. in diese Richtung verlängern", ghost: "z.B. hier ein Schild" }[h.kind];
    note.addEventListener("input", () => { h.note = note.value; });
    note.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") note.blur(); });
    const del = el("button", "hint-del", "✕");
    del.type = "button"; del.title = "Hinweis entfernen";
    del.addEventListener("click", () => removeHint(h));
    row.append(tag, note, del);
    if (h.kind === "measure") row.appendChild(el("span", "hint-val", "= " + fmt(h.a.distanceTo(h.b))));
    list.appendChild(row);
    if (h === ghostSel) { const f = el("div", "hint-fields"); f.dataset.fields = h.id; list.appendChild(f); renderHintFields(h); }
  });
  $("hintViews").checked = sendViews;
  $("hintRefBox").hidden = !refImage;
  if (refImage) { $("hintRefImg").src = refImage.url; $("hintRefName").textContent = refImage.name; }
  $("hintClear").disabled = !hints.length && !refImage;
}
/* Felder des gewählten Platzhalters: Form, Lage, Größe, Drehung */
function renderHintFields(h) {
  const f = document.querySelector('[data-fields="' + h.id + '"]');
  if (!f) return;
  f.textContent = "";
  const kind = el("select");
  Object.entries(GHOST_KINDS).forEach(([k, v]) => kind.appendChild(new Option(v, k)));
  kind.value = h.shape;
  kind.addEventListener("change", () => { h.shape = kind.value; drawHint(h); ghostGizmo.attach(h.body); requestRender(); });
  f.appendChild(kind);
  const num = (label, get, set, step) => {
    const l = el("label", null, label), i = el("input");
    i.type = "number"; i.step = step || "any"; i.value = round(get(), 3);
    i.addEventListener("change", () => { const v = parseFloat(i.value); if (isFinite(v)) { set(v); h.body.position.copy(h.at); h.body.scale.copy(h.size); h.body.rotation.y = THREE.MathUtils.degToRad(h.rot); fixGhostLabel(h); requestRender(); } });
    i.addEventListener("keydown", (e) => e.stopPropagation());
    l.appendChild(i);
    f.appendChild(l);
  };
  num("x", () => h.at.x, (v) => { h.at.x = v; });
  num("y", () => h.at.y, (v) => { h.at.y = v; });
  num("z", () => h.at.z, (v) => { h.at.z = v; });
  num("Breite", () => h.size.x, (v) => { h.size.x = Math.max(0.001, v); });
  num("Höhe", () => h.size.y, (v) => { h.size.y = Math.max(0.001, v); });
  num("Tiefe", () => h.size.z, (v) => { h.size.z = Math.max(0.001, v); });
  num("Drehung °", () => h.rot, (v) => { h.rot = v; }, 5);
  const modes = el("div", "row");
  [["translate", "✥"], ["scale", "⤢"], ["rotate", "⟳"]].forEach(([m, t]) => {
    const b = el("button", "btn small" + (ghostGizmo.mode === m ? " on" : ""), t);
    b.type = "button"; b.title = { translate: "Mit dem Griff verschieben", scale: "Mit dem Griff vergrößern", rotate: "Mit dem Griff drehen" }[m];
    b.addEventListener("click", () => { ghostGizmo.setMode(m); renderHintFields(h); });
    modes.appendChild(b);
  });
  f.appendChild(modes);
}
/* Vorbild-Foto: verkleinert als PNG im Speicher, bis es mit einem Auftrag hochgeladen ist */
function loadRefImage(file) {
  if (!file || !/^image\//.test(file.type)) { toast("Bitte ein Bild wählen (PNG, JPEG, WebP …)"); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    const k = Math.min(1, 1600 / Math.max(img.width, img.height, 1)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    if (refImage) URL.revokeObjectURL(refImage.url);
    refImage = { png: pngBytes(c), url, name: file.name, path: "" };
    renderHints();
    toast("Vorbild angehängt – es geht mit dem nächsten Auftrag an Claude");
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast("Das Bild ließ sich nicht öffnen"); };
  img.src = url;
}
/* Bild in die Werkstatt laden (dieselbe Ablage wie das Markierungsbild) */
async function uploadShot(png, suffix) {
  const stem = ((currentName || "modell").slice(0, 39 - suffix.length) + "-" + suffix).replace(/-+/g, "-");
  const d = await api("/ws/terminal/model/mark?lib=1&name=" + encodeURIComponent(stem), { method: "POST", headers: { "Content-Type": "image/png" }, body: png });
  return d.path;
}
/* Szene-Teile der Hinweise (mit der Szene angelegt) */
function setupHintScene() {
  hintGroup = new THREE.Group();
  hintGroup.name = "hinweise";
  scene.add(hintGroup);
  ghostGizmo = new TransformControls(camera, renderer.domElement);
  ghostGizmo.setSize(0.8);
  ghostGizmo.addEventListener("change", requestRender);
  ghostGizmo.addEventListener("objectChange", ghostChanged);
  ghostGizmo.addEventListener("dragging-changed", (e) => { orbit.enabled = !e.value; });
  scene.add(ghostGizmo);
}
/* Knöpfe und Liste – nur, wo es Claude gibt */
function setupHints() {
  ["btnPin", "btnMeasure", "btnArrow", "btnGhost"].forEach((id) => { $(id).hidden = false; });
  $("ghostKind").addEventListener("change", (e) => { ghostKind = e.target.value; });
  $("hintViews").addEventListener("change", (e) => { sendViews = e.target.checked; try { localStorage.setItem("brettspiele.studio.ansichten", sendViews ? "1" : "0"); } catch (x) { /* egal */ } });
  $("hintRefBtn").addEventListener("click", () => $("hintRefFile").click());
  $("hintRefFile").addEventListener("change", (e) => { loadRefImage(e.target.files[0]); e.target.value = ""; });
  $("hintRefDel").addEventListener("click", () => { if (refImage) URL.revokeObjectURL(refImage.url); refImage = null; renderHints(); });
  $("hintClear").addEventListener("click", () => { if (refImage) URL.revokeObjectURL(refImage.url); refImage = null; clearHints(); });
  $("hintFold").addEventListener("click", () => $("hints").classList.toggle("folded"));
  renderHints();
}

/* ── Messer ──
   Für Stellen, an denen zwei Dinge zu EINEM Netz verschweißt sind (die Hand
   um das Lenkrad): Schnittlinien quer über die Verbindung ziehen, dann das
   gewünschte Stück anklicken. Die Markierung breitet sich nur bis zu den
   Schnitten aus und lässt sich danach wie gewohnt abtrennen.
   Ein Schnitt ist die Ebene durch das Auge und die gezogene Linie; getrennt
   wird nur in einem Streifen um die Linie, damit nicht auch weit entfernte
   Stellen derselben Ebene auseinanderfallen. */
let knife = null;            // { node, cent: Float32Array, cuts: [{ side, band }], lines: Group }
function knifeCentroids(node) {
  const geo = node.geometry, index = triangleIndex(geo), n = Math.floor(index.length / 3), out = new Float32Array(n * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  node.updateWorldMatrix(true, false);
  for (let t = 0; t < n; t++) {
    node.getVertexPosition(index[t * 3], a); node.getVertexPosition(index[t * 3 + 1], b); node.getVertexPosition(index[t * 3 + 2], c);
    a.add(b).add(c).multiplyScalar(1 / 3).applyMatrix4(node.matrixWorld);
    out[t * 3] = a.x; out[t * 3 + 1] = a.y; out[t * 3 + 2] = a.z;
  }
  return out;
}
function knifeEnd() {
  if (!knife) return;
  scene.remove(knife.lines);
  disposeTree(knife.lines);
  knife = null;
  requestRender();
}
/* Messer an das Netz der laufenden Stellen-Markierung anlegen */
function knifeReady() {
  if (!cut) return false;
  if (!knife || knife.node !== cut.node) {
    knifeEnd();
    knife = { node: cut.node, cent: knifeCentroids(cut.node), cuts: [], lines: new THREE.Group() };
    scene.add(knife.lines);
  }
  return true;
}
function knifeCut(from, ev) {
  if (!knifeReady()) return;
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = (x, y) => new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  const A = ndc(from.x, from.y), B = ndc(ev.clientX, ev.clientY);
  // Ebene durch das Auge und beide Strahlen
  const eye = camera.position.clone();
  const pa = new THREE.Vector3(A.x, A.y, 0.5).unproject(camera), pb = new THREE.Vector3(B.x, B.y, 0.5).unproject(camera);
  const normal = pa.clone().sub(eye).cross(pb.clone().sub(eye)).normalize();
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, eye);
  // Streifen um die Linie auf dem Bildschirm (in Pixeln)
  const tol = 22, ax = (A.x + 1) / 2 * r.width, ay = (1 - A.y) / 2 * r.height, bx = (B.x + 1) / 2 * r.width, by = (1 - B.y) / 2 * r.height;
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
  const n = knife.cent.length / 3, side = new Int8Array(n), band = new Uint8Array(n), v = new THREE.Vector3();
  for (let t = 0; t < n; t++) {
    v.set(knife.cent[t * 3], knife.cent[t * 3 + 1], knife.cent[t * 3 + 2]);
    side[t] = plane.distanceToPoint(v) >= 0 ? 1 : -1;
    v.project(camera);
    if (v.z > 1) continue;
    const px = (v.x + 1) / 2 * r.width, py = (1 - v.y) / 2 * r.height;
    const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
    if (Math.hypot(px - ax - u * dx, py - ay - u * dy) <= tol) band[t] = 1;
  }
  knife.cuts.push({ side, band });
  // Sichtbare Schnittlinie auf Höhe der Modellmitte
  const vis = parts.filter((m) => m.visible), c = unionBox(vis).getCenter(new THREE.Vector3()).project(camera);
  const p1 = new THREE.Vector3(A.x, A.y, c.z).unproject(camera), p2 = new THREE.Vector3(B.x, B.y, c.z).unproject(camera);
  knife.lines.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([p1, p2]), onTop(new THREE.LineBasicMaterial({ color: 0xff3b3b }))));
  knife.lines.renderOrder = 1002;
  toast("Schnitt " + knife.cuts.length + " gesetzt – jetzt das Stück anklicken, das du abtrennen willst (oder weitere Schnitte ziehen)", true);
  updateMarkInfo();
  requestRender();
}
/* Zusammenhängendes Stück ab `seed`, ohne über einen Schnitt zu wachsen */
function knifeRegion(seed) {
  const near = cut.topo.near, cuts = knife ? knife.cuts : [];
  const blocked = (t, o) => cuts.some((c) => (c.band[t] || c.band[o]) && c.side[t] !== c.side[o]);
  const seen = new Set([seed]), stack = [seed];
  while (stack.length) {
    const t = stack.pop();
    for (const o of near[t]) {
      if (seen.has(o) || blocked(t, o)) continue;
      seen.add(o);
      stack.push(o);
    }
  }
  return seen;
}
/* Klick mit dem Messer: erst das Netz wählen, danach Stücke an-/abwählen */
function knifeClick(ev) {
  const ray = hintRay(ev.clientX, ev.clientY);
  if (cut) {
    const on = ray.intersectObject(cut.node, false)[0];
    if (!on) return;
    knifeReady();
    const region = knifeRegion(on.faceIndex), drop = cut.tris.has(on.faceIndex);
    region.forEach((t) => { if (drop) cut.tris.delete(t); else cut.tris.add(t); });
    if (!drop && region.size >= cut.topo.triCount) toast(knife.cuts.length ? "Die Schnitte trennen hier noch nicht ganz – zieh einen weiteren Schnitt quer über die Verbindung" : "Ziehe erst eine Schnittlinie quer über die Stelle, an der die Teile zusammenhängen", true);
    cutShow();
    return;
  }
  const hit = ray.intersectObjects(parts.filter((m) => m.visible), true)[0];
  if (!hit || !hit.object.isMesh) return;
  let target = hit.object;
  while (target && !parts.includes(target)) target = target.parent;
  if (!target || !isImport(target)) { toast("Das Messer schneidet hochgeladene Modelle – eigene Formen sind schon einzelne Teile", true); return; }
  stopPlayback();
  if (selected.length !== 1 || selected[0] !== target) select([target]);
  selectSub(hit.object);
  cutStart();
  if (cut) { knifeReady(); toast("Jetzt eine Schnittlinie quer über die Verbindung ziehen (z.B. zwischen Hand und Lenkrad)", true); }
  updateMarkInfo();
}

/* ── Gelenk ──
   Zwei Klicks verbinden Teile für Bewegungen: erst die Gelenkstelle am
   beweglichen Teil (der Arm an der Schulter), dann das Teil, an dem es hängt.
   Das bewegliche Teil folgt danach jeder Bewegung seines Ziels und dreht sich
   selbst um genau die angeklickte Stelle (sein Ankerpunkt). */
let jointFrom = null;        // { part, point, mark }
function jointReset() {
  if (jointFrom && jointFrom.mark) { scene.remove(jointFrom.mark); disposeTree(jointFrom.mark); }
  jointFrom = null;
  requestRender();
}
function jointClick(ev) {
  const hit = hintRay(ev.clientX, ev.clientY).intersectObjects(parts.filter((m) => m.visible && !isPoint(m)), true)[0];
  if (!hit) { jointReset(); return; }
  let target = hit.object;
  while (target && !parts.includes(target)) target = target.parent;
  if (!target) return;
  if (!jointFrom) {
    const mark = new THREE.Mesh(new THREE.SphereGeometry(modelScale() * 0.015, 12, 8), onTop(new THREE.MeshBasicMaterial({ color: 0xff2d95 })));
    mark.position.copy(hit.point); mark.renderOrder = 1003;
    scene.add(mark);
    jointFrom = { part: target, point: hit.point.clone(), mark };
    toast("Gelenk an „" + (target.name || "Teil") + "“ gesetzt – jetzt das Teil anklicken, an dem es hängen soll", true);
    requestRender();
    return;
  }
  const from = jointFrom;
  if (target === from.part) { toast("Wähle ein anderes Teil – eins, an dem „" + (from.part.name || "das Teil") + "“ hängen soll"); return; }
  // Bei einem hochgeladenen Modell an das getroffene Einzelteil (oder dessen nächsten Knochen) hängen
  let key = target.userData.id;
  if (isImport(target) && hit.object !== target) {
    let bone = null, best = Infinity;
    target.traverse((n) => { if (n.isBone) { const d = n.getWorldPosition(new THREE.Vector3()).distanceTo(from.point); if (d < best) { best = d; bone = n; } } });
    key += "#" + nodeKey(target, bone || hit.object);
  }
  jointReset();
  select([from.part]);
  setAnchorWorld(from.point);
  setFollow(from.part, key);
  if (!from.part.userData.follow) { toast("Das geht nicht – dann hinge etwas an sich selbst (im Kreis)", true); refresh(); return; }
  refresh();
  const info = followInfo(from.part);
  toast("🔗 „" + (from.part.name || "Teil") + "“ hängt jetzt an „" + (info ? info.label : "") + "“ und dreht sich um die Gelenkstelle. Probier es mit einer Bewegung aus.", true);
}

/* ── Skelett ──
   Für ein hochgeladenes Modell ohne Knochen: Gelenke hineinklicken (sie
   landen in der Mitte des Körperteils – zwischen Ein- und Austritt des
   Klicks), dann „Skelett anlegen". Jedes Gelenk wird ein Knochen; jede Ecke
   des Modells hängt an den Knochen, deren Strecke ihr am nächsten liegt.
   Danach stehen die Knochen als Ziel für Bewegungen bereit, und mit
   „🖍 Markieren" → „🦴 Bewegt sich nur mit …" lässt sich nachbessern. */
let skel = null;             // { part, joints: [{ pos, parent, name }], sel, vis }
function skelPart() {
  const p = selected.length === 1 && isImport(selected[0]) ? selected[0] : null;
  return p;
}
function skelEnd() {
  if (skel && skel.vis) { scene.remove(skel.vis); disposeTree(skel.vis); }
  skel = null;
  renderSkel();
  requestRender();
}
function skelDraw() {
  if (skel.vis) { scene.remove(skel.vis); disposeTree(skel.vis); }
  const g = new THREE.Group(), r = modelScale() * 0.014;
  skel.joints.forEach((j, i) => {
    const on = i === skel.sel;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(on ? r * 1.4 : r, 12, 8), onTop(new THREE.MeshBasicMaterial({ color: on ? 0xffffff : 0xffd166 })));
    ball.position.copy(j.pos); ball.userData.joint = i; ball.renderOrder = 1003;
    g.add(ball);
    if (j.parent >= 0) g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([skel.joints[j.parent].pos, j.pos]), onTop(new THREE.LineBasicMaterial({ color: 0xffd166 }))));
    const b = badge("🦴" + (i + 1), 0xc99a2e);
    b.position.copy(j.pos); b.center.set(-0.15, -0.3);
    g.add(b);
  });
  g.renderOrder = 1003;
  scene.add(g);
  skel.vis = g;
  renderSkel();
  requestRender();
}
/* Mitte des Körperteils unter dem Klick: zwischen Eintritt und Austritt des Strahls */
function innerPoint(ray, w) {
  const meshes = [], sides = [];
  w.traverse((n) => { if (n.isMesh && n.visible) meshes.push(n); });
  meshes.forEach((m) => materialsOf(m).forEach((mat) => { sides.push([mat, mat.side]); mat.side = THREE.DoubleSide; }));
  let hits;
  try { hits = ray.intersectObjects(meshes, false); } finally { sides.forEach(([mat, s]) => { mat.side = s; }); }
  if (!hits.length) return null;
  const a = hits[0].point, b = hits.find((h, i) => i > 0 && h.distance - hits[0].distance > modelScale() * 0.002);
  return b ? a.clone().lerp(b.point, 0.5) : a.clone();
}
function skelClick(ev) {
  const ray = hintRay(ev.clientX, ev.clientY);
  if (!skel) {
    const hit = ray.intersectObjects(parts.filter((m) => m.visible && isImport(m)), true)[0];
    let target = hit && hit.object;
    while (target && !parts.includes(target)) target = target.parent;
    if (!target) { toast("Klicke ein hochgeladenes Modell an – eigene Formen verbindest du mit 🔗 Gelenk"); return; }
    let rigged = false;
    target.traverse((n) => { if (n.isSkinnedMesh) rigged = true; });
    if (rigged) { toast("Dieses Modell hat schon ein Skelett – seine Knochen stehen bei den Bewegungen als Ziel bereit", true); return; }
    stopPlayback();
    select([target]);
    skel = { part: target, joints: [], sel: -1, vis: null };
    toast("Jetzt Gelenke hineinklicken: zuerst die Wurzel (z.B. Hüfte), dann Stück für Stück nach außen. Ein Klick auf ein Gelenk wählt es – das nächste hängt dann daran.", true);
  }
  // Klick auf ein vorhandenes Gelenk wählt es
  if (skel.vis) {
    const on = ray.intersectObjects(skel.vis.children.filter((c) => c.userData.joint !== undefined), false)[0];
    if (on) { skel.sel = on.object.userData.joint; skelDraw(); return; }
  }
  const p = innerPoint(ray, skel.part);
  if (!p) return;
  if (skel.joints.length >= 64) { toast("Mehr als 64 Gelenke gehen nicht"); return; }
  const i = skel.joints.length;
  skel.joints.push({ pos: p, parent: skel.sel, name: i === 0 ? "Wurzel" : "Knochen " + (i + 1) });
  skel.sel = i;
  skelDraw();
}
/* Abstand eines Punkts zur Strecke a–b */
function segDist(p, a, b) {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1e-12)));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}
function skelApply() {
  if (!skel || skel.joints.length < 2) { toast("Setze mindestens zwei Gelenke"); return; }
  const w = skel.part, J = skel.joints;
  stopPlayback();
  w.updateWorldMatrix(true, true);
  const inv = w.matrixWorld.clone().invert();
  // Knochen: Lage relativ zum Elternknochen, alles im Raum des Modells
  const bones = J.map((j) => { const b = new THREE.Bone(); b.name = j.name; return b; });
  J.forEach((j, i) => {
    const local = j.pos.clone().applyMatrix4(inv);
    if (j.parent < 0) { bones[i].position.copy(local); w.add(bones[i]); }
    else { bones[i].position.copy(local.sub(J[j.parent].pos.clone().applyMatrix4(inv))); bones[j.parent].add(bones[i]); }
  });
  w.updateWorldMatrix(true, true);
  // Einflussbereich je Knochen: Strecken zu seinen Kind-Gelenken. Ein End-Gelenk
  // (Kopf, Hand) reicht in Verlängerung seines Elternknochens nach außen – sonst
  // gewönne an der Grenze immer der Elternknochen.
  const reach = J.map((j, i) => {
    const kids = J.filter((k) => k.parent === i);
    if (kids.length) return kids.map((k) => [j.pos, k.pos]);
    if (j.parent < 0) return [[j.pos, j.pos]];
    const out = j.pos.clone().sub(J[j.parent].pos);
    return [[j.pos.clone().addScaledVector(out, 0.02), j.pos.clone().add(out)]];
  });
  const meshes = [];
  w.traverse((n) => { if (n.isMesh && !n.isSkinnedMesh && n.geometry && n.geometry.attributes.position) meshes.push(n); });
  const p = new THREE.Vector3(), blend = modelScale() * 0.05;
  meshes.forEach((m) => {
    const geo = m.geometry, pos = geo.attributes.position, count = pos.count;
    const si = new Uint16Array(count * 4), sw = new Float32Array(count * 4);
    m.updateWorldMatrix(true, false);
    const d = new Float32Array(J.length);
    for (let v = 0; v < count; v++) {
      p.fromBufferAttribute(pos, v).applyMatrix4(m.matrixWorld);
      for (let b = 0; b < J.length; b++) { let best = Infinity; for (const [a, c] of reach[b]) best = Math.min(best, segDist(p, a, c)); d[b] = best; }
      const order = Array.from(d.keys()).sort((x, y) => d[x] - d[y]).slice(0, 4);
      // Weicher Übergang nur in einem schmalen Streifen um die Grenze zweier Knochen:
      // wer mehr als `blend` weiter weg ist als der nächste Knochen, bekommt nichts.
      const near = d[order[0]];
      const wts = order.map((b) => { const over = d[b] - near; return over >= blend ? 0 : 1 - over / blend; });
      const sum = wts.reduce((s, x) => s + x, 0) || 1;
      order.forEach((b, k) => { si[v * 4 + k] = b; sw[v * 4 + k] = wts[k] / sum; });
    }
    const g2 = geo.clone();
    g2.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4));
    g2.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
    const sk = new THREE.SkinnedMesh(g2, m.material);
    sk.name = m.name;
    sk.position.copy(m.position); sk.quaternion.copy(m.quaternion); sk.scale.copy(m.scale);
    sk.castShadow = m.castShadow; sk.receiveShadow = m.receiveShadow; sk.frustumCulled = false; sk.visible = m.visible;
    // An derselben Stelle einsetzen: die Pfade aller anderen Einzelteile bleiben gültig
    const parent = m.parent, at = parent.children.indexOf(m);
    parent.children[at] = sk; sk.parent = parent; m.parent = null;
    sk.updateWorldMatrix(true, false);
    sk.bind(new THREE.Skeleton(bones), sk.matrixWorld);
    nodeBase.delete(m);
    nodeBase.set(sk, { c: colorsOf(sk), v: sk.visible, t: poseOf(sk), g: sk.geometry });
    if (subNode === m) subNode = null;
    geo.dispose();
  });
  const n = J.length;
  skelEnd();
  // Wie beim Abtrennen: die Form selbst steht nicht im Verlauf
  resetHistory();
  savedState = "";
  select([w]);
  refresh();
  toast("🦴 Skelett mit " + n + " Knochen angelegt (" + meshes.length + " Netz" + (meshes.length > 1 ? "e" : "") + "). Bei den Bewegungen stehen die Knochen jetzt als Ziel bereit – gespeichert wird mit 💾.", true);
}
function renderSkel() {
  const box = $("skelPanel");
  if (!box) return;
  box.hidden = tool !== "skeleton";
  if (box.hidden) return;
  $("skelTip").textContent = !skel ? "Klicke das hochgeladene Modell an, das ein Skelett bekommen soll." :
    "Gelenk hineinklicken (landet in der Körpermitte). Klick auf ein Gelenk wählt es – das nächste hängt dann daran. Ansicht drehen: rechte Maustaste.";
  const list = $("skelList");
  list.textContent = "";
  (skel ? skel.joints : []).forEach((j, i) => {
    const row = el("div", "hint-row" + (i === skel.sel ? " on" : ""));
    const tag = el("button", "hint-tag", "🦴" + (i + 1));
    tag.type = "button"; tag.style.background = "#c99a2e"; tag.title = "Wählen – das nächste Gelenk hängt dann hieran";
    tag.addEventListener("click", () => { skel.sel = i; skelDraw(); });
    const name = el("input", "note");
    name.type = "text"; name.maxLength = 40; name.value = j.name;
    name.addEventListener("input", () => { j.name = name.value.trim() || "Knochen " + (i + 1); });
    name.addEventListener("keydown", (e) => e.stopPropagation());
    row.append(tag, name, el("span", "hint-val", j.parent < 0 ? "Wurzel" : "an " + (j.parent + 1)));
    list.appendChild(row);
  });
  $("skelUndo").disabled = !skel || !skel.joints.length;
  $("skelApply").disabled = !skel || skel.joints.length < 2;
}
function setupSkel() {
  $("skelUndo").addEventListener("click", () => {
    if (!skel || !skel.joints.length) return;
    const last = skel.joints.length - 1;
    skel.joints.pop();
    skel.joints.forEach((j) => { if (j.parent === last) j.parent = -1; });
    skel.sel = Math.min(skel.sel, skel.joints.length - 1);
    skelDraw();
  });
  $("skelApply").addEventListener("click", skelApply);
  $("skelCancel").addEventListener("click", () => { skelEnd(); setTool("translate"); });
}

/* ── Markier-Werkzeug ──
   Zeigt Claude, was gemeint ist — unabhängig davon, ob das Claude-Fenster
   offen ist; die Markierung geht mit dem nächsten Auftrag mit.
     Klick   auf eine eigene Form: nimmt das Teil in die Markierung (oder wieder heraus)
             auf ein hochgeladenes Modell: markiert die zusammenhängende Stelle
     Rahmen  über mehrere Teile: markiert diese Teile
             über ein hochgeladenes Modell: markiert die sichtbaren Flächen im Rahmen
                                           — auch dort, wo alles ein einziges Netz ist */
function setMark(on) {
  if (on === markOn) return;
  setTool(on ? "mark" : "translate");
  if (on) toast("Klicke an, was du meinst, oder ziehe einen Rahmen darum. Ansicht drehen: rechte Maustaste.", true);
}
function clearMarks() {
  cutEnd();
  select([]);
  updateMarkInfo();
}
function updateMarkInfo() {
  const box = $("markInfo");
  if (!box) return;
  const knifing = tool === "knife";
  box.hidden = !markOn && !knifing;
  if (!markOn && !knifing) return;
  $("markAsk").hidden = $("btnClaude").hidden;
  let text = knifing ? (cut ? "✂ " + (knife ? knife.cuts.length : 0) + " Schnitt(e) – Linie quer ziehen, Stück anklicken" : "✂ Messer: erst das Modell anklicken") : "Nichts markiert – anklicken oder Rahmen ziehen";
  if (cut && cut.tris.size) text = "Markiert: eine Stelle (" + cut.tris.size + " von " + cut.topo.triCount + " Flächen)";
  else if (subNode && selected.length === 1) text = "Markiert: Einzelteil „" + (subNode.name || "ohne Namen") + "“";
  else if (selected.length === 1) text = "Markiert: „" + (selected[0].name || "Teil") + "“";
  else if (selected.length > 1) text = "Markiert: " + selected.length + " Teile";
  $("markText").textContent = text;
  $("markClear").disabled = !selected.length && !cut;
  const some = !!(cut && cut.tris.size);
  $("markCut").hidden = !cut;
  $("markCut").disabled = !some || cut.tris.size >= cut.topo.triCount;
  // Figur mit Knochen: festlegen, mit welchem Knochen sich die Stelle bewegt.
  const bones = cut && cut.node.isSkinnedMesh && cut.node.skeleton ? cut.node.skeleton.bones : null;
  const pick = $("markBone");
  pick.hidden = !bones;
  if (bones && pick.dataset.node !== cut.node.uuid) {
    pick.dataset.node = cut.node.uuid;
    pick.textContent = "";
    pick.appendChild(Object.assign(el("option", null, "🦴 Bewegt sich nur mit …"), { value: "" }));
    bones.forEach((b, i) => pick.appendChild(Object.assign(el("option", null, b.name || "Knochen " + (i + 1)), { value: String(i) })));
  }
  if (bones) { pick.value = ""; pick.disabled = !some; }
}
/* Die markierte Stelle einer Figur ganz an EINEN Knochen hängen. Hilft, wenn
   sich bei einer Bewegung mehr mitbewegt als gewollt (der Arm beim Gehen, der
   Rock mit dem Bein): die automatisch verteilten Gewichte reichen oft über das
   Körperteil hinaus. Ändert die Gewichte der Ecken, nicht die Form. */
function bindMarked(boneIndex) {
  if (!cut || !cut.tris.size || !cut.node.isSkinnedMesh) return;
  const n = cut.node, geo = n.geometry, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const bone = n.skeleton && n.skeleton.bones[boneIndex];
  if (!si || !sw || !bone) return;
  stopPlayback();
  const index = triangleIndex(geo), seen = new Set();
  cut.tris.forEach((t) => {
    for (let k = 0; k < 3; k++) {
      const v = index[t * 3 + k];
      if (seen.has(v)) continue;
      seen.add(v);
      si.setXYZW(v, boneIndex, 0, 0, 0);
      sw.setXYZW(v, 1, 0, 0, 0);
    }
  });
  si.needsUpdate = true;
  sw.needsUpdate = true;
  const base = nodeBase.get(n);
  if (base) base.g = geo;
  const name = bone.name || "Knochen " + (boneIndex + 1);
  cutEnd();
  // Wie beim Abtrennen: die Änderung steht nicht im Verlauf, er beginnt hier neu.
  resetHistory();
  savedState = "";
  attachGizmo();
  refresh();
  toast("Die markierte Stelle (" + seen.size + " Ecken) bewegt sich jetzt nur noch mit „" + name + "“. Spiel eine Bewegung ab, um es zu prüfen – gespeichert wird erst mit 💾.", true);
}
/* Rahmen in Bildschirmpunkten (clientX/Y). */
function markRect(x0, y0, x1, y1) {
  const r = renderer.domElement.getBoundingClientRect();
  const nx = (x) => ((x - r.left) / r.width) * 2 - 1, ny = (y) => -((y - r.top) / r.height) * 2 + 1;
  const a = [Math.min(nx(x0), nx(x1)), Math.min(ny(y0), ny(y1))], b = [Math.max(nx(x0), nx(x1)), Math.max(ny(y0), ny(y1))];
  const p = new THREE.Vector3();
  const inside = (v) => { p.copy(v).project(camera); return p.z < 1 && p.x >= a[0] && p.x <= b[0] && p.y >= a[1] && p.y <= b[1]; };
  // Berührt der Rahmen das Teil? (Umriss seiner Hülle auf dem Bildschirm)
  const touches = (m) => {
    const box = new THREE.Box3().setFromObject(m);
    if (box.isEmpty()) return false;
    let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], front = false;
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
      if (p.z < 1) front = true;
      lo = [Math.min(lo[0], p.x), Math.min(lo[1], p.y)]; hi = [Math.max(hi[0], p.x), Math.max(hi[1], p.y)];
    }
    return front && lo[0] <= b[0] && hi[0] >= a[0] && lo[1] <= b[1] && hi[1] >= a[1];
  };
  stopPlayback();
  const hit = parts.filter((m) => m.visible && touches(m));
  // Flächen eines Netzes, die im Rahmen liegen und dem Betrachter zugewandt sind.
  const facesIn = (node) => {
    const geo = node.geometry, index = triangleIndex(geo), out = [];
    node.updateWorldMatrix(true, false);
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), mid = new THREE.Vector3(), nrm = new THREE.Vector3(), eye = new THREE.Vector3();
    for (let t = 0, n = index.length / 3; t < n; t++) {
      // getVertexPosition rechnet Skelett und Morphs mit ein: markiert wird,
      // was man SIEHT, auch bei einer Figur mit Knochen.
      node.getVertexPosition(index[t * 3], va).applyMatrix4(node.matrixWorld);
      node.getVertexPosition(index[t * 3 + 1], vb).applyMatrix4(node.matrixWorld);
      node.getVertexPosition(index[t * 3 + 2], vc).applyMatrix4(node.matrixWorld);
      mid.copy(va).add(vb).add(vc).multiplyScalar(1 / 3);
      if (!inside(mid)) continue;
      nrm.copy(vb).sub(va).cross(vc.sub(va));
      if (nrm.dot(eye.copy(mid).sub(camera.position)) < 0) out.push(t);
    }
    return out;
  };
  // Läuft schon eine Stellen-Markierung, wächst sie im selben Netz weiter.
  if (cut) {
    const faces = facesIn(cut.node);
    faces.forEach((t) => cut.tris.add(t));
    cutShow();
    updateMarkInfo();
    if (!faces.length) toast("In diesem Rahmen liegt keine Fläche des markierten Netzes");
    return;
  }
  if (hit.length === 1 && isImport(hit[0])) {
    // Ein hochgeladenes Modell: das Netz mit den meisten Flächen im Rahmen.
    let best = null;
    hit[0].traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry || !o.geometry.attributes.position) return;
      if (Math.floor(triangleIndex(o.geometry).length / 3) > CUT_MAX_TRIANGLES) return;
      const faces = facesIn(o);
      if (faces.length && (!best || faces.length > best.faces.length)) best = { node: o, faces };
    });
    select([hit[0]]);
    if (best) {
      selectSub(best.node);
      cutStart();
      if (cut) { best.faces.forEach((t) => cut.tris.add(t)); cutShow(); }
    }
    updateMarkInfo();
    return;
  }
  // Mehrere Teile (oder eigene Formen): die Teile selbst markieren.
  if (hit.length) select(Array.from(new Set(selected.concat(hit))));
  updateMarkInfo();
}
/* Klick im Markier-Modus. Eigene Formen wählt der normale Klick aus (false);
   bei einem hochgeladenen Modell wird das getroffene Netz angewählt und die
   zusammenhängende Stelle um den Klick markiert — dieselbe Markierung wie bei
   „Stück abtrennen", nur dass hier nichts abgetrennt wird. */
function markClick(ray) {
  const hit = ray.intersectObjects(parts.filter((m) => m.visible), true)[0];
  if (!hit || !hit.object.isMesh) return true;            // Klick ins Leere lässt die Markierung stehen
  let target = hit.object;
  while (target && !parts.includes(target)) target = target.parent;
  if (!target) return true;
  if (!isImport(target)) {
    // Eigene Form: Teil dazunehmen oder wieder herausnehmen.
    if (cut) cutEnd();
    select(selected.includes(target) ? selected.filter((m) => m !== target) : selected.concat(target));
    return true;
  }
  if (cut && cut.node === hit.object) { cutToggle(hit.faceIndex); return true; }
  stopPlayback();
  if (selected.length !== 1 || selected[0] !== target) select([target]);
  selectSub(hit.object);
  cutStart();                                  // zu feine oder mehrfarbige Netze: dann gilt das ganze Einzelteil als markiert
  if (cut) cutToggle(hit.faceIndex);
  updateMarkInfo();
  return true;
}
function boxText(box) {
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const f = (v) => String(round(v, 2));
  return "Mitte bei x " + f(c.x) + ", y " + f(c.y) + " (Höhe), z " + f(c.z) + "; Ausdehnung " + f(sz.x) + " breit × " + f(sz.y) + " hoch × " + f(sz.z) + " tief";
}
/* Was gerade markiert ist, in Worten — vom Groben (Teile) zum Feinen (Stelle). */
function describeMarks() {
  const lines = [], named = (o) => "„" + (o.name || "ohne Namen") + "“";
  if (cut && cut.tris.size && selected.length === 1) {
    const g = subGeometry(cut.node.geometry, Array.from(cut.tris));
    g.computeBoundingBox();
    cut.node.updateWorldMatrix(true, false);
    lines.push("eine Stelle am Netz " + named(cut.node) + " im hochgeladenen Teil " + named(selected[0]) + " – " + cut.tris.size + " von " + cut.topo.triCount
      + " Flächen (" + Math.max(1, Math.round(cut.tris.size / cut.topo.triCount * 100)) + " %). " + boxText(g.boundingBox.clone().applyMatrix4(cut.node.matrixWorld)));
    g.dispose();
  } else if (subNode && selected.length === 1) {
    lines.push("das Einzelteil " + named(subNode) + " im hochgeladenen Teil " + named(selected[0]) + ". " + boxText(new THREE.Box3().setFromObject(subNode)));
  } else {
    selected.forEach((m) => lines.push("das Teil " + named(m) + " (" + (isImport(m) ? "hochgeladenes Modell" : "Form: " + m.userData.shape) + "). " + boxText(new THREE.Box3().setFromObject(m))));
  }
  return lines;
}
/* Bild der aktuellen Ansicht samt Auswahlrahmen und rosa Markierung. */
function markImage() {
  renderer.render(scene, camera);
  const src = renderer.domElement, k = Math.min(1, 1024 / Math.max(src.width, src.height, 1));
  const c = el("canvas");
  c.width = Math.max(1, Math.round(src.width * k));
  c.height = Math.max(1, Math.round(src.height * k));
  const g = c.getContext("2d");
  g.fillStyle = "#20242c";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0, c.width, c.height);
  return pngBytes(c);
}
/* Warten, bis Claude Eingaben annimmt: verbunden und die Ausgabe seit einem
   Moment ruhig (beim Start malt Claude erst seine Oberfläche). */
function claudeQuiet(maxMs) {
  return new Promise((done) => {
    const start = Date.now();
    const tick = () => {
      if (claude.ready && Date.now() - claude.lastOut > 1200) return done(true);
      if (Date.now() - start > maxMs) return done(claude.ready);
      setTimeout(tick, 300);
    };
    tick();
  });
}
async function claudePrompt() {
  const text = $("claudeText").value.trim();
  if (!text || claude.busy) return;
  claude.busy = true;
  $("claudeSend").disabled = true;
  try {
    if (!claudeOpen()) await openClaude();
    const hasModel = parts.some((m) => m.visible);
    // Markierung und Bild VOR dem Speichern festhalten — das Speichern räumt
    // die Markierung einer Stelle und das angewählte Einzelteil wieder ab.
    const marked = hasModel ? describeMarks() : [];
    const notes = hasModel ? hintLines() : [];
    const png = marked.length || notes.length ? markImage() : null;
    const sheet = hasModel && sendViews ? makeViewSheet(true) : null;
    if (hasModel && (!currentName || isDirty())) {
      // Claude arbeitet an der gespeicherten Datei — also erst speichern.
      if (!slugify($("modelTitle").value)) { toast("Gib dem Modell zuerst einen Namen – Claude arbeitet an der gespeicherten Datei."); $("modelTitle").focus(); return; }
      await save();
      if (!currentName || isDirty()) return;
    }
    const lines = ["[Auftrag aus dem 3D-Studio]"];
    if (hasModel && currentName) {
      const mo = models.find((x) => x.name === currentName);
      lines.push("Geöffnetes Modell: „" + ($("modelTitle").value.trim() || currentName) + "“ – Datei " + currentName + ".glb in der Modell-Sammlung"
        + (mo && !mo.editable ? " (fremde Datei, nicht im Studio gebaut)" : parts.some(isImport) ? " (enthält ein hochgeladenes Modell, ist also nicht nur aus Grundformen gebaut)" : " (im Studio aus Grundformen gebaut)") + (mo && mo.mine === false ? " (gehört jemand anderem: unter neuem Namen abliefern)" : "") + ".");
      if (marked.length) {
        lines.push("Markiert " + (marked.length > 1 ? "sind:" : "ist:"));
        marked.forEach((m) => lines.push("- " + m));
      } else lines.push("Nichts markiert – der Auftrag meint das ganze Modell" + (notes.length ? " bzw. die Stellen der Hinweise." : "."));
      if (notes.length) {
        lines.push("Hinweise des Nutzers (im Bild eingezeichnet; Koordinaten wie in der Datei, Einheiten des Modells: y = Höhe, +z = vorne, +x = rechts):");
        notes.forEach((m) => lines.push("- " + m));
      }
      if (png) {
        try {
          const d = await api("/ws/terminal/model/mark?lib=1&name=" + encodeURIComponent(currentName), { method: "POST", headers: { "Content-Type": "image/png" }, body: png });
          lines.push("Bild aus der Blickrichtung des Nutzers" + (marked.length ? " (Markierung rosa bzw. umrahmt)" : "") + (notes.length ? " mit den nummerierten Hinweisen" : "") + ": " + d.path);
        } catch (e) { /* ohne Bild geht es auch */ }
      }
      if (sheet) {
        try { lines.push("Vier Ansichten (schräg, vorne, rechts, oben" + (notes.length ? ", mit den Hinweisen" : "") + "): " + await uploadShot(sheet, "ansichten")); } catch (e) { /* ohne geht es auch */ }
      }
    } else lines.push("Es ist kein Modell geöffnet – der Auftrag meint ein neues Modell.");
    if (refImage) {
      try {
        if (!refImage.path) refImage.path = await uploadShot(refImage.png, "vorbild");
        lines.push("Vorbild vom Nutzer – so soll es aussehen (" + refImage.name + "): " + refImage.path);
      } catch (e) { /* ohne geht es auch */ }
    }
    lines.push("Auftrag: " + text);
    if (!await claudeQuiet(45000)) { toast("Claude ist noch nicht verbunden – bitte gleich noch einmal senden."); return; }
    // Als Einfügung schicken (bracketed paste): Zeilenumbrüche schicken dann nicht vorzeitig ab.
    claudeSend({ t: "input", d: "\u001b[200~" + lines.join("\n") + "\u001b[201~" });
    await new Promise((r) => setTimeout(r, 250));
    claudeSend({ t: "input", d: "\r" });
    claude.lastOut = Date.now();           // ab jetzt nach Abgeliefertem sehen
    $("claudeText").value = "";
    claudeStatus("Auftrag gesendet – Claude arbeitet …");
  } finally {
    claude.busy = false;
    $("claudeSend").disabled = false;
  }
}
/* Nachsehen, ob Claude etwas abgeliefert hat, und das geöffnete Modell neu laden. */
let adopting = false;
async function claudeAdopt() {
  if (adopting || document.hidden || busy) return;
  // Nur nachfragen, solange Claude arbeitet (Ausgabe in den letzten anderthalb
  // Minuten): jede Anfrage kostet eine Anmeldeprüfung, und die sind gedrosselt.
  if (Date.now() - claude.lastOut > 90000) return;
  adopting = true;
  try {
    const d = await api("/ws/terminal/model/adopt?lib=1", { method: "POST" });
    const got = d.adopted || [], bad = d.rejected || [];
    if (bad.length) toast("Claude wollte „" + bad[0].name + "“ abliefern – " + (ERRORS[bad[0].error] || "das ging nicht (" + bad[0].error + ")"), true);
    if (!got.length) return;
    await reloadModels();
    const mine = got.find((g) => g.name === currentName);
    const fresh = got.filter((g) => g.name !== currentName).map((g) => g.name);
    if (mine) {
      if (!isDirty() || confirm("Claude hat „" + currentName + "“ geändert. Deine ungespeicherten Änderungen verwerfen und die neue Fassung laden?")) {
        const mo = models.find((x) => x.name === currentName);
        stopPlayback();
        if (mo && mo.editable) await openModel(currentName, true); else if (mo) await openForeign(mo, true);
        // Was Claude abliefert, hat kein (aktuelles) Vorschaubild.
        if (!mine.thumb) { const thumb = makeThumbnail(); if (thumb) { try { await putModel(currentName, "png", thumb, false); await reloadModels(); } catch (e) { /* Beiwerk */ } } }
        toast("Claude hat das Modell geändert – neu geladen");
        claudeStatus("Modell neu geladen");
      }
    } else if (!parts.some((m) => m.visible) && fresh.length) {
      const mo = models.find((x) => x.name === fresh[0]);
      if (mo && mo.editable) await openModel(mo.name, true); else if (mo) await openForeign(mo, true);
      toast("Claude hat „" + fresh[0] + "“ gebaut – geöffnet");
    } else if (fresh.length) {
      toast("Neu in der Sammlung von Claude: " + fresh.join(", ") + " (📂 Modelle)", true);
    }
  } catch (e) { /* nächster Versuch in ein paar Sekunden */ }
  finally { adopting = false; }
}
function setupClaude() {
  $("btnClaude").hidden = false;
  $("btnClaude").addEventListener("click", () => { if (claudeOpen()) closeClaude(); else openClaude(); });
  $("claudeClose").addEventListener("click", closeClaude);
  $("claudeRestart").addEventListener("click", () => claudeConnect(true));
  $("claudeMark").addEventListener("click", () => setMark(!markOn));
  $("btnMarkTool").hidden = false;
  setupHints();
  $("markClear").addEventListener("click", clearMarks);
  $("markCut").addEventListener("click", cutApply);
  $("markBone").addEventListener("change", (ev) => { if (ev.target.value !== "") bindMarked(+ev.target.value); });
  $("markAsk").addEventListener("click", () => { openClaude(); });
  $("claudeSend").addEventListener("click", claudePrompt);
  $("claudeText").addEventListener("keydown", (ev) => {
    ev.stopPropagation();                      // Tastenkürzel des Editors (Entf, Strg+Z …) gelten hier nicht
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); claudePrompt(); }
  });
  $("claudeTerm").addEventListener("keydown", (ev) => ev.stopPropagation());
}

/* Was in der Sammlung anders heißt oder dazukommt. */
function setupLibraryMode() {
  $("modelsHead").textContent = "Modell-Sammlung";
  $("libGroupBox").hidden = false;
  $("backLink").textContent = "← Studio";
  $("btnOpen").title = "Ein Modell aus der Sammlung öffnen";
  $("btnSave").title = "In der Sammlung speichern (Strg+S)";
  $("btnModels").title = "Alle Modelle der Sammlung mit Vorschaubild – zum Öffnen, Einfügen, Gruppieren oder Löschen";
  $("btnLibrary").title = "Ein Modell aus der Sammlung, aus einem Spielordner oder einen fertigen Baustein suchen und als Teil einfügen";
  $("codeLink").title = FROM ? "Zurück ins Terminal von „" + FROM + "“ – dort baut Claude ein Modell ins Spiel ein" : "Zum Terminal – dort baut Claude ein Modell ins Spiel ein";
  $("libSearch").placeholder = "🔍 Modell suchen – Name oder Gruppe";
  // Die fertigen Bausteine stehen in der Sammlung nur noch in der Auswahl
  // („Modell oder Baustein einfügen"), nicht mehr als eigene Liste links.
  $("presetsBox").hidden = true;
  $("btnLibrary").textContent = "📚 Modell oder Baustein einfügen";
  $("empty").innerHTML = "<b>Noch leer</b>Wähle links eine Form, füge ein Modell oder einen fertigen Baustein ein – oder lade ein eigenes Modell hoch.";
  setupClaude();
  $("libGroup").addEventListener("change", () => { library.active = 0; renderLibrary(); $("libList").scrollTop = 0; });
  // „Aus dem Spiel holen" braucht ein Spiel: hier wählt man es aus.
  const pick = $("grabGame");
  api("/ws/terminal/games").then((d) => {
    const games = (d.games || []).filter((g) => g && !g.archived);
    if (!games.length) return;
    pick.appendChild(Object.assign(el("option", null, "🎮 Aus einem Spiel holen …"), { value: "" }));
    games.forEach((g) => pick.appendChild(Object.assign(el("option", null, g.title || g.id), { value: g.id })));
    pick.hidden = false;
    pick.addEventListener("change", () => {
      if (!pick.value) return;
      gameBase = "/testing/games/" + encodeURIComponent(pick.value) + "/";
      pick.value = "";
      openGrab();
    });
  }).catch(() => { /* ohne Spielliste gibt es den Knopf eben nicht */ });
}

async function init() {
  if (GAME && !FOLDER_MODE) {
    const model = query.get("model");
    // Das Spiel der alten Adresse bleibt als Rückweg ins Terminal erhalten.
    location.replace(location.pathname + "?von=" + encodeURIComponent(GAME) + (model ? "&model=" + encodeURIComponent(model) : ""));
    return;
  }
  if (!LIB && !/^[a-z0-9_-]{1,64}$/.test(GAME)) { location.replace("../"); return; }
  let info;
  try {
    info = await api("/ws/terminal/models?" + SCOPE);
  } catch (e) {
    if (e.message === "twofa_required") {
      showGate("🔒 Zwei-Faktor-Anmeldung nötig", 'Zum Schutz deines Kontos ist sie fürs Studio Pflicht. <a href="/account/2fa/">Jetzt einrichten</a>');
    } else if (e.status === 401) {
      showGate("🔒 Bitte einloggen", "Das Studio steht Erstellern offen. Melde dich auf der Startseite an – das Ersteller-Recht kannst du in der Studio-Auswahl beantragen.");
    } else if (ERRORS[e.message]) {
      showGate("🔒 Kein Zugriff", ERRORS[e.message]);
    } else {
      showGate("⚠ Nicht erreichbar", "Die Spieleverwaltung antwortet gerade nicht. Bitte später noch einmal versuchen.");
    }
    return;
  }
  models = info.models || [];
  maxBytes = info.maxBytes || 0;
  gameBase = info.base || "";
  $("btnGrab").hidden = !gameBase;
  $("gameTitle").textContent = "🎨 " + ((info.game && info.game.title) || GAME);
  document.title = ((info.game && info.game.title) || GAME) + " – 3D-Studio";
  $("codeLink").href = "/code/" + encodeURIComponent(GAME || FROM);
  if (LIB) setupLibraryMode();
  $("bar").hidden = false;
  $("app").hidden = false;
  try {
    setupScene();
  } catch (e) {
    $("bar").hidden = true;
    $("app").hidden = true;
    showGate("⚠ Kein 3D möglich", "Dein Browser stellt hier kein WebGL bereit. Bitte einen aktuellen Browser benutzen oder die Hardware-Beschleunigung einschalten.");
    return;
  }
  setupUi();
  startDocument("", [], "");
  const want = query.get("model");
  const wanted = want && models.find((m) => m.name === want);
  if (wanted && wanted.editable) await openModel(want, true);
  // In der Sammlung auch Modelle, die nicht im Studio gebaut wurden (umgezogene, hochgeladene).
  else if (wanted && LIB) await openForeign(wanted, true);
  window.brettspieleStudio.ready = true;
}

/* ── Bauen ohne Oberfläche ──
   Das Werkzeug `brettspiele-model` (für die Claude-Sitzungen in /code) lädt
   diese Seite in einem Browser ohne Fenster und lässt sie aus einer
   Beschreibung dasselbe bauen, was ein Mensch hier zusammenklickt: dieselben
   Formen, Einzelteile und Bewegungen, dieselbe Datei — und damit ein Modell,
   das sich danach im Studio ganz normal weiterbearbeiten lässt.
   Beschreibung: { title, parts: [{id, name, shape, color, finish, pos, rot,
   scale, anchor, hidden, follow}], groups: [{id, name, members, anchor}],
   motions: [{name, type, target, axis, amount, duration, reverse}] }. */
window.brettspieleStudio = {
  version: 1,
  ready: false,
  reference() {
    return {
      shapes: Object.fromEntries(Object.keys(SHAPES).map((k) => [k, SHAPES[k].label])),
      finishes: Object.keys(FINISH),
      motions: Object.fromEntries(Object.keys(MOTIONS).map((k) => [k, {
        label: MOTIONS[k].label, axis: MOTIONS[k].axis, duration: MOTIONS[k].duration, reverse: !!MOTIONS[k].reverse,
        amount: MOTIONS[k].amount ? { label: MOTIONS[k].amount.label, def: MOTIONS[k].amount.def, min: MOTIONS[k].amount.min, max: MOTIONS[k].amount.max } : null,
      }])),
      limits: { parts: MAX_PARTS, minScale: MIN_SCALE },
    };
  },
  /* Was liegt gerade im Editor? Teile mit Lage und Ausdehnung im Raum, bei
     hochgeladenen Modellen auch deren Einzelteile. */
  inspect() {
    const box = (o) => { const b = new THREE.Box3().setFromObject(o); return b.isEmpty() ? null : [b.min.toArray(), b.max.toArray()].map((v) => v.map((x) => round(x, 3))); };
    return parts.map((m) => {
      const out = { id: m.userData.id, name: m.name, shape: m.userData.shape, follow: m.userData.follow || "", box: box(m),
        pos: m.getWorldPosition(new THREE.Vector3()).toArray().map((x) => round(x, 3)) };
      if (isImport(m)) {
        out.nodes = [];
        m.traverse((n) => { if (n !== m && n.isMesh) out.nodes.push({ key: nodeKey(m, n), name: n.name, triangles: Math.floor(triangleIndex(n.geometry).length / 3), visible: n.visible, box: box(n) }); });
      }
      return out;
    });
  },
  /* Was liest der sparsame .obj-Leser aus einem Text? (für Tests) */
  readObj(text) {
    return parseObjFast(new TextEncoder().encode(String(text))).objects.map((o) => ({
      name: o.name, corners: o.position.length / 3, triangles: o.index.length / 3, materials: o.materials, groups: o.groups.map((g) => [g.start, g.count, g.materialIndex]),
      uv: o.uv ? Array.from(o.uv).map((v) => round(v, 3)) : null, color: o.color ? Array.from(o.color.subarray(0, 3)).map((v) => round(v, 3)) : null,
      position: Array.from(o.position).map((v) => round(v, 4)), normal: Array.from(o.normal.subarray(0, 3)).map((v) => round(v, 3)), index: Array.from(o.index),
    }));
  },
  /* Wo im Fenster liegt ein Punkt des Raums? (für automatische Bedienung) */
  screenPoint(point) {
    const v = new THREE.Vector3().fromArray(point).project(camera), r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  },
  async build(doc) {
    doc = doc && typeof doc === "object" ? doc : {};
    const list = (v) => (Array.isArray(v) ? v : []);
    const b64 = (bytes) => { let t = ""; const u = new Uint8Array(bytes); for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(t); };
    const notes = [];
    list(doc.parts).forEach((p, i) => {
      if (!p || !SHAPES[p.shape]) notes.push("Teil " + (i + 1) + (p && p.name ? " („" + p.name + "“)" : "") + ": unbekannte Form „" + (p && p.shape) + "“ – ausgelassen");
      else if (p.id !== undefined && !/^[a-z0-9]{1,16}$/.test(p.id)) notes.push("Teil " + (i + 1) + ": Kennung „" + p.id + "“ ungültig (a–z, 0–9, höchstens 16 Zeichen) – neu vergeben, Bewegungen darauf gehen verloren");
    });
    if (list(doc.parts).length > MAX_PARTS) notes.push("Mehr als " + MAX_PARTS + " Teile – der Rest wurde ausgelassen");
    startDocument(String(doc.title || "").slice(0, 40), list(doc.parts), "", list(doc.motions), list(doc.groups));
    if (groups.length < list(doc.groups).length) notes.push((list(doc.groups).length - groups.length) + " Einzelteil(e) ausgelassen – jedes braucht mindestens zwei vorhandene Teile, und ein Teil gehört nur zu einem");
    list(doc.motions).forEach((mo, i) => {
      if (!mo || !MOTIONS[mo.type]) notes.push("Bewegung " + (i + 1) + ": unbekannte Art „" + (mo && mo.type) + "“ – ausgelassen");
      else if (!targetInfo(mo.target)) notes.push("Bewegung " + (i + 1) + " („" + (mo.name || mo.type) + "“): Ziel „" + mo.target + "“ gibt es nicht – ausgelassen");
    });
    const visible = parts.filter((m) => m.visible);
    if (!visible.length) return { error: "empty", notes };
    const glb = await exportGlb(slugify(doc.title) || "modell");
    const size = unionBox(visible).getSize(new THREE.Vector3());
    return {
      glb: b64(glb), png: b64(makeThumbnail()), sheet: b64(makeViewSheet()), notes,
      parts: parts.length, groups: groups.length, motions: motions.map((mo) => mo.name),
      size: size.toArray().map((v) => round(v, 3)),
    };
  },
};
init();
