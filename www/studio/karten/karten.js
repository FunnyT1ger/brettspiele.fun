/* Karten-Editor des Studios von brettspiele.fun.
 *
 * Bearbeitet Karten im Format von Warbound Atlas: eine JavaScript-Datei
 * games/<spiel>/maps/<karte>/<karte>.js, die sich in window.WB_MAPS einträgt.
 * Geändert werden Gebiete (Name, Zugehörigkeit, Umriss, Nachbarn), Reiche,
 * Burgen, Häfen und Hauptstädte.
 *
 * Die Datei ist von Hand gepflegtes JavaScript mit Kommentaren und vielen
 * weiteren Angaben, die der Editor nicht kennt. Deshalb wird sie nicht neu
 * erzeugt: gelesen wird sie, indem der Browser sie als Skript ausführt, und
 * geschrieben, indem im Originaltext NUR die geänderten Listen ersetzt
 * werden. Alles andere bleibt Zeichen für Zeichen stehen. */

import { simplify, traceMask } from "../kontur.js?v=20261006";

const KEYS = ["continents", "regions", "allTerritories", "castles", "harbors", "capitals"];
const EPS = 0.03;                 // so nah beieinander gelten zwei Ecken als dieselbe
const HISTORY_MAX = 40;

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const GAME = (query.get("game") || "").toLowerCase();
const SVG_NS = "http://www.w3.org/2000/svg";

let maps = [];
let gameBase = "";
let mapId = "";
let text = "";                    // Originaltext der Kartendatei
let baseSha = "";                 // Stand, von dem dieser Editor ausgeht
let mapObj = null;                // das ganze Kartenobjekt (nur zum Nachschlagen)
let data = null;                  // die bearbeitbaren Listen
let origJson = {};
let history = [];
let historyAt = -1;
let shapes = new Map();           // Gebiets-ID → { rings, polygonal, box }
let pathEls = new Map();
let mode = "select";
let selId = null;
let linkFrom = null;
let draft = [];
let view = { x: 0, y: 0, w: 100, h: 100 };
let full = { x: 0, y: 0, w: 100, h: 100 };
let busy = false;
let bounds = { x: 0, y: 0, w: 400, h: 270 };   // Ausdehnung der Gebiete (ohne Rand)
// Bild zum Nachzeichnen: liegt unter den Gebieten, gehört nicht zur Karte und
// wird nie ausgeliefert. { href, x, y, w, h, opacity, show, pixels }
let backdrop = null;
let metaTimer = null;

function toast(msg, long) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.className = "toast"; }, long ? 7000 : 2800);
}
function el(tag, cls, content) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (content != null) n.textContent = content;
  return n;
}
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG_NS, tag);
  Object.keys(attrs || {}).forEach((k) => n.setAttribute(k, attrs[k]));
  return n;
}
const round = (v, d) => { const f = Math.pow(10, d); return Math.round(v * f) / f || 0; };
const baseName = (name) => String(name || "").replace(/_\d+$/, "");
const regionById = (id) => data.regions.find((r) => r.id === id) || null;

async function api(path, opts) {
  const r = await fetch(path, Object.assign({ credentials: "same-origin", cache: "no-store" }, opts));
  let d = {};
  try { d = await r.json(); } catch (e) { /* kein JSON */ }
  if (!r.ok) throw Object.assign(new Error(d.error || ("http_" + r.status)), { status: r.status, data: d });
  return d;
}
const ERRORS = {
  not_authorized: "Du bist nicht mehr angemeldet – bitte neu einloggen.",
  twofa_required: "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten.",
  game_denied: "Für dieses Spiel hast du keine Rechte.",
  game_archived: "Das Spiel ist archiviert.",
  game_missing: "Das Spiel gibt es nicht (mehr).",
  map_missing: "Diese Karte gibt es nicht (mehr).",
  changed: "Die Karte wurde inzwischen an anderer Stelle geändert (z.B. im Terminal). Bitte die Seite neu laden – deine Änderungen hier gehen dabei verloren.",
  too_large: "Die Karte ist zu groß geworden.",
  not_a_map: "Das Ergebnis sieht nicht mehr nach einer Karte aus – nichts gespeichert.",
  map_exists: "Eine Karte mit diesem Namen gibt es schon.",
  too_many_maps: "Dieses Spiel hat schon die Höchstzahl an Karten.",
  no_maps_dir: "Dieses Spiel hat keinen Kartenordner.",
  not_an_image: "Das ist kein Bild, das sich verwenden lässt (PNG, JPEG oder WebP).",
  no_space: "Auf dem Server ist kein Platz mehr.",
  http_413: "Die Datei ist zu groß.",
};

/* ── Umrisse: SVG-Pfad ⇄ Ecken ── */
/* Liest einen SVG-Pfad in Ringe aus Ecken. Kurven werden in kurze Geraden
   zerlegt; `polygonal` sagt, ob der Pfad schon vorher nur aus absoluten
   Geraden bestand (dann ist die Umwandlung verlustfrei). */
function parsePath(d) {
  const tokens = String(d || "").match(/[MmLlHhVvCcSsQqTtAaZz]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g) || [];
  const rings = [];
  let ring = null, x = 0, y = 0, sx = 0, sy = 0, cmd = "", i = 0, polygonal = true;
  let lastCx = null, lastCy = null;
  const num = () => parseFloat(tokens[i++]);
  const isNum = () => i < tokens.length && !/^[A-Za-z]$/.test(tokens[i]);
  const push = (px, py) => { x = px; y = py; ring.push([px, py]); };
  const curve = (p0, p1, p2, p3) => {
    for (let s = 1; s <= 10; s++) {
      const t = s / 10, u = 1 - t;
      push(u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
           u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]);
    }
  };
  while (i < tokens.length) {
    if (!isNum()) cmd = tokens[i++];
    else if (cmd === "M") cmd = "L"; else if (cmd === "m") cmd = "l";   // weitere Zahlenpaare nach M sind Linien
    const rel = cmd === cmd.toLowerCase() && cmd !== "z";
    const C = cmd.toUpperCase();
    if (C !== "M" && C !== "L" && C !== "Z") polygonal = false;
    if (rel) polygonal = false;
    if (C === "Z") { if (ring) { x = sx; y = sy; } ring = null; lastCx = null; continue; }
    if (!isNum()) break;
    if (C === "M") {
      const px = num() + (rel ? x : 0), py = num() + (rel ? y : 0);
      ring = []; rings.push(ring); sx = px; sy = py; push(px, py);
    } else {
      if (!ring) { ring = [[x, y]]; rings.push(ring); sx = x; sy = y; }
      if (C === "L") push(num() + (rel ? x : 0), num() + (rel ? y : 0));
      else if (C === "H") push(num() + (rel ? x : 0), y);
      else if (C === "V") push(x, num() + (rel ? y : 0));
      else if (C === "C" || C === "S") {
        const p0 = [x, y], ox = rel ? x : 0, oy = rel ? y : 0;
        const p1 = C === "C" ? [num() + ox, num() + oy] : (lastCx === null ? [x, y] : [2 * x - lastCx, 2 * y - lastCy]);
        const p2 = [num() + ox, num() + oy], p3 = [num() + ox, num() + oy];
        curve(p0, p1, p2, p3);
        lastCx = p2[0]; lastCy = p2[1];
        continue;
      } else if (C === "Q" || C === "T") {
        const p0 = [x, y], ox = rel ? x : 0, oy = rel ? y : 0;
        const q = C === "Q" ? [num() + ox, num() + oy] : (lastCx === null ? [x, y] : [2 * x - lastCx, 2 * y - lastCy]);
        const p3 = [num() + ox, num() + oy];
        curve(p0, [p0[0] + 2 / 3 * (q[0] - p0[0]), p0[1] + 2 / 3 * (q[1] - p0[1])],
              [p3[0] + 2 / 3 * (q[0] - p3[0]), p3[1] + 2 / 3 * (q[1] - p3[1])], p3);
        lastCx = q[0]; lastCy = q[1];
        continue;
      } else if (C === "A") {
        i += 5;                                       // Bogen: nur der Endpunkt zählt
        push(num() + (rel ? x : 0), num() + (rel ? y : 0));
      }
    }
    lastCx = null;
  }
  const clean = rings.map((r) => {
    const out = r.filter((p, k) => k === 0 || Math.abs(p[0] - r[k - 1][0]) > 1e-9 || Math.abs(p[1] - r[k - 1][1]) > 1e-9);
    if (out.length > 1 && Math.abs(out[0][0] - out[out.length - 1][0]) < 1e-6 && Math.abs(out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop();
    return out;
  }).filter((r) => r.length >= 3);
  return { rings: clean, polygonal };
}
function ringsToD(rings) {
  return rings.map((r) => "M " + r.map((p) => round(p[0], 2).toFixed(2) + "," + round(p[1], 2).toFixed(2)).join(" L ") + " Z").join(" ");
}
function boxOf(rings) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  rings.forEach((r) => r.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function centroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let k = 0; k < ring.length; k++) {
    const p = ring[k], q = ring[(k + 1) % ring.length], f = p[0] * q[1] - q[0] * p[1];
    a += f; cx += (p[0] + q[0]) * f; cy += (p[1] + q[1]) * f;
  }
  if (Math.abs(a) < 1e-9) return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  return [cx / (3 * a), cy / (3 * a)];
}
function rebuildShapes() {
  shapes = new Map();
  data.regions.forEach((r) => {
    const parsed = parsePath(r.d);
    shapes.set(r.id, { rings: parsed.rings, polygonal: parsed.polygonal, box: parsed.rings.length ? boxOf(parsed.rings) : { x: r.cx || 0, y: r.cy || 0, w: 0, h: 0 } });
  });
}
/* Ecken eines Gebiets zurück in die Daten schreiben (regions und, falls
   vorhanden, der gleichnamige Eintrag in allTerritories für die 3D-Ansicht). */
function storeShape(id) {
  const r = regionById(id), s = shapes.get(id);
  if (!r || !s) return;
  r.d = ringsToD(s.rings);
  s.polygonal = true;
  s.box = boxOf(s.rings);
  const t = (data.allTerritories || []).find((x) => x.id === id);
  if (t) t.d = r.d;
}

/* ── Kartendatei lesen ── */
async function sha256(buffer) {
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
/* Die Datei als Skript ausführen: so liest sie der Browser selbst (die Seite
   darf aus Sicherheitsgründen keinen Text als Code auswerten). */
function runMapScript(url, id) {
  return new Promise((resolve, reject) => {
    window.WB_MAPS = {};
    const sc = document.createElement("script");
    sc.src = url + "?t=" + Date.now();
    sc.onload = () => {
      sc.remove();
      const all = window.WB_MAPS || {};
      const obj = all[id] || all[Object.keys(all)[0]];
      if (obj) resolve(obj); else reject(new Error("Die Datei trägt keine Karte ein"));
    };
    sc.onerror = () => { sc.remove(); reject(new Error("Die Datei lässt sich nicht laden")); };
    document.head.appendChild(sc);
  });
}
async function loadMap(id, keepView) {
  const info = maps.find((m) => m.id === id);
  if (!info) throw new Error("Karte nicht gefunden");
  const r = await fetch(info.url + "?t=" + Date.now(), { cache: "no-store" });
  if (!r.ok) throw new Error("http_" + r.status);
  const buffer = await r.arrayBuffer();
  const sha = await sha256(buffer);
  const source = new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer);
  const obj = await runMapScript(info.url, id);
  const fresh = {};
  KEYS.forEach((k) => { fresh[k] = obj[k] === undefined ? null : JSON.parse(JSON.stringify(obj[k])); });
  if (!Array.isArray(fresh.regions) || !Array.isArray(fresh.continents)) throw new Error("Unbekanntes Kartenformat (regions/continents fehlen)");
  if (!scanObject(source, id)) throw new Error("Die Datei hat nicht den erwarteten Aufbau (WB_MAPS[\"" + id + "\"] = { … })");
  mapId = id; text = source; baseSha = sha; mapObj = obj; data = fresh;
  KEYS.forEach((k) => { origJson[k] = JSON.stringify(data[k]); });
  history = [JSON.stringify(data)];
  historyAt = 0;
  draft = [];
  linkFrom = null;
  if (!regionById(selId)) selId = null;
  rebuildShapes();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  shapes.forEach((s) => { if (s.rings.length) { x0 = Math.min(x0, s.box.x); y0 = Math.min(y0, s.box.y); x1 = Math.max(x1, s.box.x + s.box.w); y1 = Math.max(y1, s.box.y + s.box.h); } });
  if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = 400; y1 = 270; }       // leere Karte: übliche Größe einer Warbound-Karte
  bounds = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  if (!keepView) await loadBackdrop();
  computeFull();
  if (!keepView) fitView();
  $("mapSelect").value = id;
  $("playLink").href = gameBase + "?map=" + encodeURIComponent(id);
  window.history.replaceState(null, "", location.pathname + "?game=" + encodeURIComponent(GAME) + "&map=" + encodeURIComponent(id));
  renderAll();
}

function computeFull() {
  let x0 = bounds.x, y0 = bounds.y, x1 = bounds.x + bounds.w, y1 = bounds.y + bounds.h;
  if (backdrop) { x0 = Math.min(x0, backdrop.x); y0 = Math.min(y0, backdrop.y); x1 = Math.max(x1, backdrop.x + backdrop.w); y1 = Math.max(y1, backdrop.y + backdrop.h); }
  const pad = Math.max(x1 - x0, y1 - y0) * 0.06;
  full = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}

/* ── Bild als Vorlage ── */
const backdropUrl = (kind) => "/ws/terminal/map/backdrop?game=" + encodeURIComponent(GAME) + "&map=" + encodeURIComponent(mapId) + "&kind=" + kind;
async function loadBackdrop() {
  backdrop = null;
  try {
    const meta = await api(backdropUrl("meta"));
    if (meta && meta.w > 0) backdrop = { href: backdropUrl("image") + "&t=" + Date.now(), x: meta.x, y: meta.y, w: meta.w, h: meta.h, opacity: meta.opacity, show: meta.show !== false, pixels: null };
  } catch (e) { /* keine Vorlage */ }
}
function saveBackdropMeta() {
  clearTimeout(metaTimer);
  if (!backdrop) return;
  const body = JSON.stringify({ x: backdrop.x, y: backdrop.y, w: backdrop.w, h: backdrop.h, opacity: backdrop.opacity, show: backdrop.show });
  const url = backdropUrl("meta");
  metaTimer = setTimeout(() => { api(url, { method: "POST", body }).catch(() => {}); }, 400);
}
function placeBackdrop(aspect) {
  // In die Ausdehnung der Karte einpassen, Seitenverhältnis des Bildes behalten.
  let w = bounds.w, h = w / aspect;
  if (h > bounds.h && data.regions.length) { h = bounds.h; w = h * aspect; }
  backdrop.x = round(bounds.x + (bounds.w - w) / 2, 2);
  backdrop.y = round(bounds.y + (bounds.h - h) / 2, 2);
  backdrop.w = round(w, 2);
  backdrop.h = round(h, 2);
}
function imageSize(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Bild lässt sich nicht lesen"));
    img.src = src;
  });
}
async function uploadBackdrop(file) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast(ERRORS.not_an_image); return; }
  try {
    const local = URL.createObjectURL(file);
    const img = await imageSize(local);
    URL.revokeObjectURL(local);
    await api(backdropUrl("image"), { method: "POST", body: file });
    backdrop = { href: backdropUrl("image") + "&t=" + Date.now(), x: 0, y: 0, w: 1, h: 1, opacity: 0.7, show: true, pixels: null };
    placeBackdrop(img.naturalWidth / img.naturalHeight);
    saveBackdropMeta();
    computeFull();
    fitView();
    renderAll();
    toast("Bild liegt jetzt unter der Karte. Mit „🪄 Aus Bild“ wird eine angeklickte Fläche zum Gebiet.", true);
  } catch (e) { toast(ERRORS[e.message] || "Hochladen fehlgeschlagen (" + e.message + ")", true); }
}
async function removeBackdrop() {
  if (!backdrop || !confirm("Das Vorlagen-Bild entfernen? Die Gebiete bleiben, wie sie sind.")) return;
  clearTimeout(metaTimer);
  try { await api(backdropUrl("delete"), { method: "POST" }); } catch (e) { /* liegt dann eben noch dort */ }
  backdrop = null;
  if (mode === "wand") mode = "select";
  computeFull();
  renderAll();
}
function renderBackdrop() {
  const g = $("gBack");
  g.textContent = "";
  const visible = !!backdrop && backdrop.show;
  svg.classList.toggle("tracing", visible);
  if (visible) g.appendChild(svgEl("image", { href: backdrop.href, x: backdrop.x, y: backdrop.y, width: backdrop.w, height: backdrop.h, opacity: backdrop.opacity, preserveAspectRatio: "none" }));
  $("backBox").hidden = !backdrop;
  $("btnWand").disabled = !backdrop;
  $("wandTol").hidden = mode !== "wand";
  if (backdrop) {
    $("backShow").checked = backdrop.show;
    $("backOpacity").value = Math.round(backdrop.opacity * 100);
    [["backX", "x"], ["backY", "y"], ["backW", "w"]].forEach(([id, k]) => { if (document.activeElement !== $(id)) $(id).value = backdrop[k]; });
  }
}
/* Bildpunkte der Vorlage, verkleinert — für den Zauberstab. */
async function backdropPixels() {
  if (backdrop.pixels) return backdrop.pixels;
  const img = await imageSize(backdrop.href);
  const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  backdrop.pixels = { w: c.width, h: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data };
  return backdrop.pixels;
}
/* Zauberstab: die zusammenhängende Fläche ähnlicher Farbe um den Klick wird
   zum Gebiet. Grenzlinien im Bild halten die Füllung auf. */
async function wandAt(pt) {
  let px;
  try { px = await backdropPixels(); } catch (e) { toast("Das Bild lässt sich nicht auswerten"); return; }
  const ix = Math.floor(((pt[0] - backdrop.x) / backdrop.w) * px.w), iy = Math.floor(((pt[1] - backdrop.y) / backdrop.h) * px.h);
  if (ix < 0 || iy < 0 || ix >= px.w || iy >= px.h) { toast("Bitte in das Bild klicken"); return; }
  const tol = Number($("tolerance").value) || 40, d = px.data, seed = (iy * px.w + ix) * 4;
  const r0 = d[seed], g0 = d[seed + 1], b0 = d[seed + 2];
  const mask = new Uint8Array(px.w * px.h), stack = [iy * px.w + ix];
  let area = 0;
  mask[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop(), x = i % px.w;
    area++;
    for (const j of [x > 0 ? i - 1 : -1, x < px.w - 1 ? i + 1 : -1, i - px.w, i + px.w]) {
      if (j < 0 || j >= mask.length || mask[j]) continue;
      const o = j * 4;
      if (Math.abs(d[o] - r0) > tol || Math.abs(d[o + 1] - g0) > tol || Math.abs(d[o + 2] - b0) > tol) { mask[j] = 2; continue; }
      mask[j] = 1;
      stack.push(j);
    }
  }
  if (area < 12) { toast("Dort ist nur ein Fleck – in eine größere Fläche klicken"); return; }
  if (area > mask.length * 0.6) { toast("Das wäre fast das ganze Bild – die Toleranz kleiner stellen oder ein Bild mit klaren Grenzlinien nehmen", true); return; }
  const unit = backdrop.w / px.w;
  const ring = simplify(traceMask(mask, px.w, px.h), 1.4)
    .map((p) => [round(backdrop.x + (p[0] + 0.5) * unit, 2), round(backdrop.y + (p[1] + 0.5) * (backdrop.h / px.h), 2)]);
  if (ring.length < 3) { toast("Die Fläche ist zu schmal für ein Gebiet"); return; }
  createRegion(ring, 9 * unit);
}

/* ── Neue Karte ── */
function slugify(name) {
  return String(name || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}
/* Leere Karte: übernimmt von der gerade offenen nur, was die Darstellung im
   Spiel braucht (Häuser, Figuren, Maßstäbe) — keine Gebiete und keine
   Sonderregeln, die auf Gebiete verweisen. */
function emptyMapText(id, name) {
  const lines = ["naval", "figures", "houses", "mapScale", "objectScale", "labelScale", "minimapFontScale"]
    .filter((k) => mapObj && mapObj[k] !== undefined && typeof mapObj[k] !== "function")
    .map((k) => "    " + k + ": " + inline(JSON.parse(JSON.stringify(mapObj[k]))) + ",\n");
  return "/* " + name + " — Karte, angelegt im Studio von brettspiele.fun.\n   Registriert sich in window.WB_MAPS und wird VOR game.js geladen. */\n"
    + "(function (g) {\n  g.WB_MAPS = g.WB_MAPS || {};\n  g.WB_MAPS[" + JSON.stringify(id) + "] = {\n"
    + "    id: " + JSON.stringify(id) + ",\n    name: " + JSON.stringify(name) + ",\n" + lines.join("")
    + "    continents: [],\n    regions: [],\n    castles: [],\n    harbors: [],\n    capitals: {},\n    allTerritories: []\n  };\n"
    + "})(typeof window !== \"undefined\" ? window : globalThis);\n";
}
function copyMapText(id, name) {
  const found = scanObject(text, mapId);
  const edits = [], inserts = [];
  [["id", id], ["name", name]].forEach(([k, v]) => {
    if (found.keys[k]) edits.push({ at: found.keys[k].valStart, end: found.keys[k].valEnd, value: JSON.stringify(v) });
    else inserts.push("\n    " + k + ": " + JSON.stringify(v) + ",");
  });
  let out = text;
  edits.sort((a, b) => b.at - a.at).forEach((e) => { out = out.slice(0, e.at) + e.value + out.slice(e.end); });
  const head = out.slice(0, found.open + 1)
    .replace(new RegExp("(WB_MAPS\\s*\\[\\s*)([\"'])" + mapId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\2(\\s*\\]\\s*=\\s*\\{)$"), "$1" + JSON.stringify(id) + "$3");
  return head + inserts.join("") + out.slice(found.open + 1);
}
function openNewMap() {
  if (isDirty()) { toast("Bitte erst speichern – sonst gingen die Änderungen an dieser Karte verloren"); return; }
  const now = maps.find((m) => m.id === mapId);
  $("nmCopyLabel").textContent = "Kopie von „" + ((now && now.name) || mapId) + "“ – alle Gebiete übernehmen und dann umbauen";
  $("nmName").value = "";
  $("nmEmpty").checked = true;
  $("newMap").hidden = false;
  $("nmName").focus();
}
async function createMap() {
  const name = $("nmName").value.replace(/\*\//g, "").trim().slice(0, 60);
  const id = slugify(name);
  if (!id) { toast("Gib der Karte einen Namen"); return; }
  if (maps.some((m) => m.id === id)) { toast(ERRORS.map_exists); return; }
  $("nmCreate").disabled = true;
  try {
    const body = new Blob([$("nmEmpty").checked ? emptyMapText(id, name) : copyMapText(id, name)], { type: "text/javascript" });
    const res = await api("/ws/terminal/map/create?game=" + encodeURIComponent(GAME) + "&map=" + encodeURIComponent(id), { method: "POST", body });
    $("newMap").hidden = true;
    selId = null;
    mapId = id;
    await loadMapList();
    await loadMap(id);
    toast(res.wired ? "Karte angelegt und ins Spiel eingebunden. In der Lobby des Spiels wählbar macht sie Claude im Terminal."
      : "Karte angelegt. Das Spiel lädt sie noch nicht – das Einbinden übernimmt Claude im Terminal.", true);
  } catch (e) {
    if (e.message === "syntax_error") toast("Nicht angelegt: die Datei wäre fehlerhaft (" + ((e.data && e.data.detail) || "Syntaxfehler") + ")", true);
    else toast(ERRORS[e.message] || "Anlegen fehlgeschlagen (" + e.message + ")", true);
  } finally {
    $("nmCreate").disabled = false;
  }
}

/* ── Kartendatei schreiben ── */
/* Findet im Quelltext das Objekt hinter WB_MAPS["<id>"] = { … } und darin die
   Textstellen der obersten Schlüssel. Kein vollständiger JavaScript-Parser:
   er muss nur Zeichenketten, Kommentare und Klammern richtig überspringen. */
function scanObject(src, id) {
  const m = new RegExp("WB_MAPS\\s*\\[\\s*[\"']" + id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\"']\\s*\\]\\s*=\\s*\\{").exec(src);
  if (!m) return null;
  const open = m.index + m[0].length - 1, n = src.length, keys = {};
  let depth = 1, i = open + 1, expectKey = true, pending = null, cur = null, lastSig = i, prev = "{";
  const finish = () => { if (cur) { cur.valEnd = lastSig; if (cur.valStart >= 0) keys[cur.name] = cur; cur = null; } };
  while (i < n) {
    const ch = src[i];
    if (ch === " " || ch === "\n" || ch === "\t" || ch === "\r") { i++; continue; }
    if (ch === "/" && src[i + 1] === "/") { const e = src.indexOf("\n", i); i = e < 0 ? n : e; continue; }
    if (ch === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
    if (ch === "," && depth === 1) { finish(); expectKey = true; pending = null; i++; prev = ","; continue; }
    if ((ch === "}" || ch === "]" || ch === ")") && depth === 1) { finish(); return ch === "}" ? { open, close: i, keys } : null; }
    if (cur && cur.valStart < 0) cur.valStart = i;
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < n && src[j] !== ch) { if (src[j] === "\\") j++; j++; }
      if (depth === 1 && expectKey) pending = { name: src.slice(i + 1, j), keyStart: i };
      i = j + 1; lastSig = i; prev = ch; continue;
    }
    if (ch === "/" && "(,=:[!&|?{};".includes(prev)) {            // regulärer Ausdruck
      let j = i + 1, inClass = false;
      while (j < n && src[j] !== "\n") {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === "[") inClass = true; else if (src[j] === "]") inClass = false;
        else if (src[j] === "/" && !inClass) break;
        j++;
      }
      i = j + 1; lastSig = i; prev = "/"; continue;
    }
    if (depth === 1 && expectKey && /[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[\w$]/.test(src[j])) j++;
      pending = { name: src.slice(i, j), keyStart: i };
      i = j; lastSig = i; prev = "a"; continue;
    }
    if (ch === ":" && depth === 1 && expectKey && pending) {
      cur = { name: pending.name, keyStart: pending.keyStart, valStart: -1, valEnd: -1 };
      pending = null; expectKey = false; i++; prev = ":"; continue;
    }
    if (ch === "{" || ch === "[" || ch === "(") depth++;
    else if (ch === "}" || ch === "]" || ch === ")") depth--;
    i++; lastSig = i; prev = ch;
  }
  return null;
}
/* `quoted`: Schlüssel in Anführungszeichen schreiben — so, wie die Liste im
   Original geschrieben war (die 3D-Liste ist meist reines JSON). */
function inline(v, quoted) {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return "[" + v.map((x) => inline(x, quoted)).join(", ") + "]";
  return "{" + Object.keys(v).map((k) => (!quoted && /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ":" + inline(v[k], quoted)).join(",") + "}";
}
function literal(key, v, quoted) {
  // Die großen Listen wie im Original: ein Eintrag je Zeile.
  if (Array.isArray(v) && v.length && typeof v[0] === "object" && v[0] !== null) {
    return "[\n" + v.map((item) => "  " + inline(item, quoted)).join(",\n") + "\n    ]";
  }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    return "{ " + Object.keys(v).map((k) => JSON.stringify(k) + ": " + inline(v[k])).join(", ") + " }";
  }
  return inline(v);
}
function buildText() {
  const found = scanObject(text, mapId);
  if (!found) throw new Error("Aufbau der Datei nicht erkannt");
  const changed = KEYS.filter((k) => JSON.stringify(data[k]) !== origJson[k]);
  const edits = [], inserts = [];
  changed.forEach((k) => {
    const span = found.keys[k];
    if (span) edits.push({ at: span.valStart, end: span.valEnd, value: literal(k, data[k], /^\[\s*\{\s*"/.test(text.slice(span.valStart, span.valStart + 80))) });
    else if (data[k] !== null) inserts.push("\n    " + k + ": " + literal(k, data[k]) + ",");
  });
  let out = text;
  edits.sort((a, b) => b.at - a.at).forEach((e) => { out = out.slice(0, e.at) + e.value + out.slice(e.end); });
  if (inserts.length) out = out.slice(0, found.open + 1) + inserts.join("") + out.slice(found.open + 1);
  return out;
}
const isDirty = () => !!data && KEYS.some((k) => JSON.stringify(data[k]) !== origJson[k]);
async function save() {
  if (busy || !isDirty()) return;
  busy = true;
  $("btnSave").disabled = true;
  try {
    const expected = {};
    KEYS.forEach((k) => { expected[k] = JSON.stringify(data[k]); });
    const body = new Blob([buildText()], { type: "text/javascript" });
    const res = await api("/ws/terminal/map/save?game=" + encodeURIComponent(GAME) + "&map=" + encodeURIComponent(mapId) + "&base=" + baseSha,
      { method: "POST", body });
    await loadMapList();
    await loadMap(mapId, true);
    // Gegenprobe: die frisch gelesene Datei muss genau das enthalten, was hier steht.
    const wrong = KEYS.filter((k) => JSON.stringify(data[k]) !== expected[k]);
    if (wrong.length) toast("Gespeichert, aber die Datei weicht ab (" + wrong.join(", ") + "). Die Fassung davor liegt in " + (res.backup || ".uploads/karten-sicherung/") + ".", true);
    else toast("Gespeichert" + (res.bumped ? " – das Spiel lädt die neue Fassung" : ""));
  } catch (e) {
    if (e.message === "syntax_error") toast("Nicht gespeichert: die Datei wäre fehlerhaft geworden (" + ((e.data && e.data.detail) || "Syntaxfehler") + ").", true);
    else toast(ERRORS[e.message] || "Speichern fehlgeschlagen (" + e.message + ")", true);
  } finally {
    busy = false;
    updateButtons();
  }
}

/* ── Verlauf ── */
function commit() {
  const snap = JSON.stringify(data);
  if (history[historyAt] !== snap) {
    history = history.slice(0, historyAt + 1);
    history.push(snap);
    if (history.length > HISTORY_MAX) history.shift();
    historyAt = history.length - 1;
  }
  renderAll();
}
function travel(step) {
  const at = historyAt + step;
  if (at < 0 || at >= history.length) return;
  historyAt = at;
  data = JSON.parse(history[at]);
  if (!regionById(selId)) selId = null;
  if (!regionById(linkFrom)) linkFrom = null;
  draft = [];
  rebuildShapes();
  renderAll();
}
function updateButtons() {
  $("btnUndo").disabled = historyAt <= 0;
  $("btnRedo").disabled = historyAt >= history.length - 1;
  $("btnSave").disabled = busy || !isDirty();
}

/* ── Ansicht ── */
const svg = $("map");
function pxPerUnit() { return (svg.clientWidth || 1) / view.w; }
function applyView() { svg.setAttribute("viewBox", view.x + " " + view.y + " " + view.w + " " + view.h); }
/* Der Ausschnitt hat immer das Seitenverhältnis der Zeichenfläche — dann ist
   die Umrechnung Bildschirm ⇄ Karte eine einfache Skalierung. */
function fitView() {
  const aspect = (svg.clientWidth || 1) / (svg.clientHeight || 1);
  let w = full.w, h = full.h;
  if (w / h > aspect) h = w / aspect; else w = h * aspect;
  view = { x: full.x - (w - full.w) / 2, y: full.y - (h - full.h) / 2, w, h };
  applyView();
}
function toMap(clientX, clientY) {
  const r = svg.getBoundingClientRect();
  return [view.x + ((clientX - r.left) / r.width) * view.w, view.y + ((clientY - r.top) / r.height) * view.h];
}
function zoomAt(factor, clientX, clientY) {
  const r = svg.getBoundingClientRect();
  const fx = clientX === undefined ? 0.5 : (clientX - r.left) / r.width, fy = clientY === undefined ? 0.5 : (clientY - r.top) / r.height;
  const w = Math.min(full.w * 4, Math.max(full.w / 400, view.w * factor)), h = w * (r.height / r.width);
  view = { x: view.x + fx * (view.w - w), y: view.y + fy * (view.h - h), w, h };
  applyView();
  renderOverlays();
}

/* ── Zeichnen ── */
function continentColor(key) {
  const c = data.continents.find((x) => x.key === key);
  return (c && c.color) || "#8a8f98";
}
function capitalHouse(id) {
  return Object.keys(data.capitals || {}).find((h) => data.capitals[h] === id) || "";
}
function renderRegions() {
  const g = $("gRegions");
  g.textContent = "";
  pathEls = new Map();
  const near = selId && mode !== "link" ? (regionById(selId).neighbors || []) : [];
  data.regions.forEach((r) => {
    const cls = "region" + (r.id === selId ? " sel" : "") + (r.id === linkFrom ? " from" : "") + (near.includes(r.id) ? " near" : "");
    const p = svgEl("path", { d: r.d || "", class: cls, fill: continentColor(r.continent), "fill-rule": "evenodd" });
    p.dataset.id = r.id;
    g.appendChild(p);
    pathEls.set(r.id, p);
  });
  // Ausgewähltes zuletzt zeichnen, damit sein Rand nicht verdeckt wird.
  [selId, linkFrom].forEach((id) => { if (id && pathEls.get(id)) g.appendChild(pathEls.get(id)); });
}
function renderOverlays() {
  const scale = pxPerUnit();
  const links = $("gLinks"), labels = $("gLabels"), handles = $("gHandles"), drafts = $("gDraft");
  links.textContent = ""; labels.textContent = ""; handles.textContent = ""; drafts.textContent = "";

  // Verbindungen: im Verbindungs-Modus alle, sonst nur die des ausgewählten Gebiets.
  const focus = linkFrom || selId;
  const seen = new Set();
  data.regions.forEach((a) => (a.neighbors || []).forEach((bid) => {
    const b = regionById(bid);
    if (!b) return;
    const key = a.id < bid ? a.id + "|" + bid : bid + "|" + a.id;
    const hot = a.id === focus || bid === focus;
    if (seen.has(key) || (mode !== "link" && !hot)) return;
    seen.add(key);
    const oneway = !(b.neighbors || []).includes(a.id);
    links.appendChild(svgEl("line", { x1: a.cx, y1: a.cy, x2: b.cx, y2: b.cy, class: "link" + (hot ? " hot" : "") + (oneway ? " oneway" : "") }));
  }));
  // Einseitige Verbindungen, die nur der ANDERE kennt, fallen oben mit auf,
  // weil jede Richtung einmal durchlaufen wird.

  const castles = new Set(data.castles || []), harbors = new Set(data.harbors || []);
  const font = 11 / scale;
  data.regions.forEach((r) => {
    const s = shapes.get(r.id);
    const marks = (capitalHouse(r.id) ? "★" : "") + (castles.has(r.id) ? "🏰" : "") + (harbors.has(r.id) ? "⚓" : "");
    const roomy = r.id === selId || (s && s.box.w * scale > 54);
    if (!roomy && !marks) return;
    const t = svgEl("text", { x: r.cx, y: r.cy, "font-size": font });
    t.textContent = roomy ? (marks ? marks + " " : "") + baseName(r.name) : marks;
    if (!roomy) t.setAttribute("class", "mark");
    labels.appendChild(t);
  });

  if (mode === "shape" && selId && shapes.get(selId) && shapes.get(selId).polygonal) {
    const s = shapes.get(selId), r = regionById(selId), rad = 5 / scale;
    s.rings.forEach((ring, ri) => ring.forEach((p, k) => {
      const q = ring[(k + 1) % ring.length];
      const mid = svgEl("circle", { cx: (p[0] + q[0]) / 2, cy: (p[1] + q[1]) / 2, r: rad * 0.7, class: "handle mid" });
      mid.dataset.h = "m:" + ri + ":" + k;
      handles.appendChild(mid);
    }));
    s.rings.forEach((ring, ri) => ring.forEach((p, k) => {
      const c = svgEl("circle", { cx: p[0], cy: p[1], r: rad, class: "handle" });
      c.dataset.h = "v:" + ri + ":" + k;
      handles.appendChild(c);
    }));
    const c = svgEl("rect", { x: r.cx - rad, y: r.cy - rad, width: rad * 2, height: rad * 2, class: "handle center", transform: "rotate(45 " + r.cx + " " + r.cy + ")" });
    c.dataset.h = "c";
    handles.appendChild(c);
  }
  if (draft.length) {
    drafts.appendChild(svgEl("polyline", { points: draft.map((p) => p[0] + "," + p[1]).join(" "), class: "draft" }));
    draft.forEach((p) => drafts.appendChild(svgEl("circle", { cx: p[0], cy: p[1], r: 4 / scale, class: "handle" })));
  }
}
const HELP = {
  select: "Gebiet anklicken und rechts ändern. Ziehen verschiebt die Karte, das Mausrad zoomt.",
  link: "Erst ein Gebiet anklicken (grün), dann jeden Nachbarn: ein Klick verbindet, ein zweiter trennt. Rot gestrichelt = nur in eine Richtung eingetragen.",
  shape: "Ecken ziehen · goldene Punkte fügen eine Ecke ein · Doppelklick löscht eine Ecke · Umschalt + Ziehen verschiebt das ganze Gebiet · die grüne Raute ist der Platz für Name und Figuren.",
  wand: "In eine Fläche des Bildes klicken: alles in ähnlicher Farbe bis zur nächsten Grenzlinie wird ein Gebiet. Läuft die Fläche über, die Toleranz kleiner stellen; bleibt sie zu klein, größer.",
  draw: "Ecken nacheinander anklicken – nah an einer vorhandenen Ecke rastet der Punkt ein. Doppelklick, Eingabetaste oder Klick auf den ersten Punkt schließt das Gebiet; Esc bricht ab.",
};
function renderPanel() {
  const r = selId ? regionById(selId) : null;
  $("regionBox").hidden = !r;
  $("noRegion").hidden = !!r;
  if (r) {
    $("regionId").textContent = "· " + r.id;
    if (document.activeElement !== $("rName")) $("rName").value = r.name || "";
    const cont = $("rCont");
    cont.textContent = "";
    data.continents.forEach((c) => { const o = el("option", null, c.name || c.key); o.value = c.key; cont.appendChild(o); });
    if (!data.continents.some((c) => c.key === r.continent)) { const o = el("option", null, "(" + r.continent + ")"); o.value = r.continent || ""; cont.appendChild(o); }
    cont.value = r.continent || "";
    $("rCastle").checked = (data.castles || []).includes(r.id);
    $("rHarbor").checked = (data.harbors || []).includes(r.id);
    const houses = Array.from(new Set(Object.keys((mapObj && mapObj.houses) || {}).concat(Object.keys(data.capitals || {}))));
    $("fCapital").hidden = !houses.length;
    const cap = $("rCapital");
    cap.textContent = "";
    const none = el("option", null, "– keine –"); none.value = ""; cap.appendChild(none);
    houses.forEach((h) => { const o = el("option", null, ((mapObj.houses || {})[h] || {}).name || h); o.value = h; cap.appendChild(o); });
    cap.value = capitalHouse(r.id);
    const box = $("rNeighbors");
    box.textContent = "";
    (r.neighbors || []).forEach((nid) => {
      const other = regionById(nid);
      const oneway = !other || !(other.neighbors || []).includes(r.id);
      const chip = el("span", "chip" + (oneway ? " oneway" : ""), other ? baseName(other.name) : nid + " (fehlt)");
      if (oneway) chip.title = "Nur in eine Richtung eingetragen";
      const x = el("button", null, "✕");
      x.type = "button";
      x.title = "Verbindung trennen";
      x.addEventListener("click", () => { unlink(r.id, nid); commit(); });
      chip.appendChild(x);
      box.appendChild(chip);
    });
    if (!(r.neighbors || []).length) box.appendChild(el("span", "hint", "keine"));
    const s = shapes.get(r.id);
    $("convertBox").hidden = !(mode === "shape" && s && !s.polygonal);
    $("btnShape").hidden = mode === "shape";
  }
  const conts = $("conts");
  conts.textContent = "";
  data.continents.forEach((c) => {
    const count = data.regions.filter((r) => r.continent === c.key).length;
    const row = el("div", "cont");
    const color = el("input"); color.type = "color"; color.value = /^#[0-9a-f]{6}$/i.test(c.color || "") ? c.color : "#888888";
    color.addEventListener("input", () => { c.color = color.value; data.regions.forEach((r) => { if (r.continent === c.key && pathEls.get(r.id)) pathEls.get(r.id).setAttribute("fill", c.color); }); });
    color.addEventListener("change", commit);
    const name = el("input"); name.type = "text"; name.maxLength = 60; name.value = c.name || ""; name.setAttribute("aria-label", "Name des Reichs");
    name.addEventListener("change", () => { c.name = name.value.trim() || c.key; commit(); });
    const bonus = el("input"); bonus.type = "number"; bonus.min = 0; bonus.max = 99; bonus.value = c.bonus == null ? 0 : c.bonus; bonus.title = "Bonus"; bonus.setAttribute("aria-label", "Bonus");
    bonus.addEventListener("change", () => { c.bonus = Math.max(0, Math.min(99, Math.round(Number(bonus.value) || 0))); commit(); });
    const del = el("button", null, "🗑"); del.type = "button"; del.disabled = count > 0;
    del.title = count ? "Erst alle Gebiete einem anderen Reich zuordnen" : "Reich löschen";
    del.addEventListener("click", () => { data.continents = data.continents.filter((x) => x !== c); commit(); });
    row.appendChild(color); row.appendChild(name); row.appendChild(bonus); row.appendChild(del);
    row.appendChild(el("div", "n", count + (count === 1 ? " Gebiet" : " Gebiete") + " · " + c.key));
    conts.appendChild(row);
  });
}
function renderAll() {
  renderBackdrop();
  renderRegions();
  renderOverlays();
  renderPanel();
  updateButtons();
  $("help").textContent = HELP[mode];
  document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
}

/* ── Ändern ── */
function setMode(next) {
  mode = next;
  draft = [];
  if (mode !== "link") linkFrom = null;
  renderAll();
}
function select(id) {
  selId = id;
  renderAll();
}
function unlink(a, b) {
  [[a, b], [b, a]].forEach(([x, y]) => { const r = regionById(x); if (r && r.neighbors) r.neighbors = r.neighbors.filter((n) => n !== y); });
}
/* Nachbarschaft gilt immer in beide Richtungen: ein Klick verbindet beide
   Seiten bzw. trennt beide — auch wenn vorher nur eine eingetragen war. */
function toggleLink(a, b) {
  const A = regionById(a), B = regionById(b);
  if (!A || !B || a === b) return;
  A.neighbors = A.neighbors || [];
  B.neighbors = B.neighbors || [];
  const both = A.neighbors.includes(b) && B.neighbors.includes(a);
  unlink(a, b);
  if (!both) { A.neighbors.push(b); B.neighbors.push(a); }
}
function syncTerritory(r, field, before, after) {
  const t = (data.allTerritories || []).find((x) => x.id === r.id);
  if (t && t[field] === before) t[field] = after;   // nur wenn die 3D-Liste denselben Wert führte
}
function toggleIn(key, id, on) {
  const list = (data[key] || []).filter((x) => x !== id);
  if (on) list.push(id);
  data[key] = list;
}
function deleteRegion(id) {
  data.regions = data.regions.filter((r) => r.id !== id);
  data.regions.forEach((r) => { if (r.neighbors) r.neighbors = r.neighbors.filter((n) => n !== id); });
  if (data.allTerritories) data.allTerritories = data.allTerritories.filter((t) => t.id !== id);
  if (data.castles) data.castles = data.castles.filter((x) => x !== id);
  if (data.harbors) data.harbors = data.harbors.filter((x) => x !== id);
  Object.keys(data.capitals || {}).forEach((h) => { if (data.capitals[h] === id) delete data.capitals[h]; });
  shapes.delete(id);
  selId = null;
  commit();
}
function newRegionId() {
  // Dem Muster der vorhandenen Kennungen folgen ("isl38" → "isl39").
  let prefix = "g", max = 0;
  const count = {};
  data.regions.forEach((r) => { const m = /^(.*?)(\d+)$/.exec(r.id); if (m) count[m[1]] = (count[m[1]] || 0) + 1; });
  const best = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  if (best !== undefined) prefix = best;
  data.regions.forEach((r) => { const m = /^(.*?)(\d+)$/.exec(r.id); if (m && m[1] === prefix) max = Math.max(max, +m[2]); });
  let id = prefix + (max + 1);
  while (regionById(id) || (data.allTerritories || []).some((t) => t.id === id)) id = prefix + (++max + 1);
  return id;
}
function sharedCount(ringA, id) {
  const s = shapes.get(id);
  if (!s) return 0;
  let n = 0;
  ringA.forEach((p) => { if (s.rings.some((r) => r.some((q) => Math.abs(q[0] - p[0]) < EPS && Math.abs(q[1] - p[1]) < EPS))) n++; });
  return n;
}
/* Kommen sich zwei Umrisse irgendwo näher als `limit`? (Für Gebiete aus dem
   Bild: zwischen ihnen liegt die Grenzlinie, gemeinsame Ecken gibt es nicht.) */
function ringsNear(a, b, limit) {
  const reach = (p, r) => {
    for (let k = 0; k < r.length; k++) {
      const u = r[k], v = r[(k + 1) % r.length], dx = v[0] - u[0], dy = v[1] - u[1];
      const t = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / (dx * dx + dy * dy || 1e-9)));
      if (Math.hypot(p[0] - (u[0] + t * dx), p[1] - (u[1] + t * dy)) <= limit) return true;
    }
    return false;
  };
  return a.some((p) => reach(p, b)) || b.some((p) => reach(p, a));
}
function createRegion(ring, near) {
  if (!data.continents.length) { toast("Lege zuerst rechts ein Reich an – jedes Gebiet gehört zu einem"); return null; }
  const id = newRegionId();
  const cont = (selId && regionById(selId).continent) || data.continents[0].key;
  let name = "Neues Gebiet";
  for (let k = 2; data.regions.some((r) => r.name === name); k++) name = "Neues Gebiet " + k;
  const c = centroid(ring);
  const region = { id, name, continent: cont, cx: round(c[0], 2), cy: round(c[1], 2), d: ringsToD([ring]), neighbors: [] };
  data.regions.push(region);
  if (Array.isArray(data.allTerritories)) data.allTerritories.push({ id, label: name, group: cont, d: region.d });
  // Nachbar ist, wer eine Kante teilt (zwei gemeinsame Ecken) — oder, bei
  // Gebieten aus dem Bild, wer nur durch die Grenzlinie getrennt ist.
  data.regions.forEach((r) => {
    if (r.id === id) return;
    const other = shapes.get(r.id);
    if (sharedCount(ring, r.id) >= 2 || (near && other && other.rings.some((o) => ringsNear(ring, o, near)))) toggleLink(id, r.id);
  });
  shapes.set(id, { rings: [ring], polygonal: true, box: boxOf([ring]) });
  selId = id;
  commit();
  toast(region.neighbors.length ? "Gebiet angelegt – " + (region.neighbors.length === 1 ? "ein Nachbar" : region.neighbors.length + " Nachbarn") + " erkannt"
    : "Gebiet angelegt – Nachbarn bitte im Modus „Verbindungen“ setzen");
  return region;
}
function finishDraft() {
  if (draft.length < 3) { toast("Ein Gebiet braucht mindestens drei Ecken"); return; }
  const ring = draft.map((p) => [round(p[0], 2), round(p[1], 2)]);
  if (!createRegion(ring, 0)) return;            // Entwurf bleibt stehen, bis es ein Reich gibt
  setMode("select");
}
function snapPoint(pt) {
  const limit = 8 / pxPerUnit();
  let best = null, bestDist = limit;
  shapes.forEach((s) => s.rings.forEach((ring) => ring.forEach((q) => {
    const dist = Math.hypot(q[0] - pt[0], q[1] - pt[1]);
    if (dist < bestDist) { bestDist = dist; best = q; }
  })));
  return best ? [best[0], best[1]] : pt;
}
function convertShape() {
  const s = shapes.get(selId);
  if (!s) return;
  const tolerance = Math.max(full.w, full.h) / 4000;
  s.rings = s.rings.map((r) => simplify(r, tolerance));
  storeShape(selId);
  commit();
}

/* ── Zeiger: klicken, ziehen, zoomen ── */
const pointers = new Map();
let down = null;        // laufende Geste eines einzelnen Zeigers
let pinch = null;
let lastClick = { at: 0, key: "" };
let overlayQueued = false;
function queueOverlays() {
  if (overlayQueued) return;
  overlayQueued = true;
  requestAnimationFrame(() => { overlayQueued = false; renderOverlays(); });
}
function startDrag(ev) {
  const target = ev.target, h = target.dataset && target.dataset.h;
  const pt = toMap(ev.clientX, ev.clientY);
  const g = { x: ev.clientX, y: ev.clientY, pt, view0: Object.assign({}, view), moved: false, kind: "pan", id: (target.dataset && target.dataset.id) || null, h: h || "" };
  if (mode === "shape" && h) {
    const s = shapes.get(selId);
    if (h === "c") {
      g.kind = "center";
    } else {
      let [type, ri, k] = h.split(":");
      ri = +ri; k = +k;
      if (type === "m") {                               // neue Ecke auf der Kante, gleich weiterziehen
        const ring = s.rings[ri], p = ring[k], q = ring[(k + 1) % ring.length];
        ring.splice(k + 1, 0, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
        k = k + 1;
        g.inserted = true;
        g.h = "v:" + ri + ":" + k;
      }
      g.kind = "vertex";
      g.ri = ri; g.k = k;
      const p0 = s.rings[ri][k];
      // Ecken der Nachbarn, die an derselben Stelle liegen, wandern mit.
      g.mates = [];
      if ($("chkShared").checked && !g.inserted) {
        shapes.forEach((os, oid) => {
          if (oid === selId || !os.polygonal) return;
          os.rings.forEach((ring) => ring.forEach((q) => { if (Math.abs(q[0] - p0[0]) < EPS && Math.abs(q[1] - p0[1]) < EPS) g.mates.push({ id: oid, point: q }); }));
        });
      }
    }
  } else if (mode === "shape" && ev.shiftKey && g.id && g.id === selId && shapes.get(selId).polygonal) {
    g.kind = "move";
    g.last = pt;
  }
  return g;
}
function dragTo(ev) {
  const g = down, pt = toMap(ev.clientX, ev.clientY);
  if (g.kind === "pan") {
    const r = svg.getBoundingClientRect();
    view.x = g.view0.x - ((ev.clientX - g.x) / r.width) * view.w;
    view.y = g.view0.y - ((ev.clientY - g.y) / r.height) * view.h;
    applyView();
    return;
  }
  const s = shapes.get(selId), r = regionById(selId);
  if (g.kind === "vertex") {
    const p = s.rings[g.ri][g.k];
    p[0] = pt[0]; p[1] = pt[1];
    pathEls.get(selId).setAttribute("d", ringsToD(s.rings));
    const touched = new Set();
    g.mates.forEach((m) => { m.point[0] = pt[0]; m.point[1] = pt[1]; touched.add(m.id); });
    touched.forEach((id) => pathEls.get(id).setAttribute("d", ringsToD(shapes.get(id).rings)));
  } else if (g.kind === "move") {
    const dx = pt[0] - g.last[0], dy = pt[1] - g.last[1];
    g.last = pt;
    s.rings.forEach((ring) => ring.forEach((p) => { p[0] += dx; p[1] += dy; }));
    r.cx += dx; r.cy += dy;
    pathEls.get(selId).setAttribute("d", ringsToD(s.rings));
  } else if (g.kind === "center") {
    r.cx = pt[0]; r.cy = pt[1];
  }
  queueOverlays();
}
function endDrag() {
  const g = down, r = regionById(selId);
  if (g.kind === "vertex" || g.kind === "move") {
    storeShape(selId);
    (g.mates || []).forEach((m) => storeShape(m.id));
  }
  if (r) { r.cx = round(r.cx, 2); r.cy = round(r.cy, 2); }
  commit();
}
function click(g, ev) {
  const now = Date.now();
  const key = g.h || g.id || "bg";
  const twice = now - lastClick.at < 350 && (mode === "draw" || lastClick.key === key);
  lastClick = { at: now, key };
  if (mode === "wand") {
    if (g.id) { select(g.id); toast("Hier liegt schon ein Gebiet"); return; }
    wandAt(g.pt);
    return;
  }
  if (mode === "draw") {
    const pt = snapPoint(g.pt);
    const first = draft[0], last = draft[draft.length - 1], near = 9 / pxPerUnit();
    if (draft.length >= 3 && (twice || Math.hypot(pt[0] - first[0], pt[1] - first[1]) < near)) { finishDraft(); return; }
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 1e-6) return;
    draft.push(pt);
    renderOverlays();
    return;
  }
  if (mode === "shape" && g.h) {
    if (g.inserted) { storeShape(selId); commit(); return; }       // Klick auf goldenen Punkt: Ecke bleibt
    if (twice && g.h[0] === "v") {
      const s = shapes.get(selId), ring = s.rings[g.ri];
      if (ring.length <= 3) { toast("Ein Gebiet braucht mindestens drei Ecken"); return; }
      ring.splice(g.k, 1);
      storeShape(selId);
      lastClick.at = 0;
      commit();
    }
    return;
  }
  if (mode === "link") {
    if (!g.id) { linkFrom = null; renderAll(); return; }
    if (!linkFrom) { linkFrom = g.id; selId = g.id; renderAll(); return; }
    if (g.id === linkFrom) { linkFrom = null; renderAll(); return; }
    toggleLink(linkFrom, g.id);
    commit();
    return;
  }
  if (g.id) select(g.id);
  else if (mode === "select") select(null);
}
svg.addEventListener("pointerdown", (ev) => {
  if (ev.button > 0) return;
  $("side").classList.remove("open");
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (pointers.size === 2) {                            // zwei Finger: zoomen statt ziehen
    if (down && down.kind !== "pan" && (down.moved || down.inserted)) travelDiscard();
    down = null;
    const [a, b] = Array.from(pointers.values());
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    return;
  }
  down = startDrag(ev);
  try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* Zeiger schon weg */ }
});
/* Eine per Zwei-Finger-Geste abgebrochene Bearbeitung zurücknehmen. */
function travelDiscard() {
  data = JSON.parse(history[historyAt]);
  rebuildShapes();
  renderAll();
}
svg.addEventListener("pointermove", (ev) => {
  if (!pointers.has(ev.pointerId)) return;
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (pinch && pointers.size === 2) {
    const [a, b] = Array.from(pointers.values());
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    zoomAt(pinch.dist / dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
    pinch.dist = dist;
    return;
  }
  if (!down) return;
  if (!down.moved && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 4) return;
  down.moved = true;
  dragTo(ev);
});
function pointerEnd(ev) {
  if (!pointers.has(ev.pointerId)) return;
  pointers.delete(ev.pointerId);
  if (pinch) { if (pointers.size < 2) pinch = null; return; }
  const g = down;
  down = null;
  if (!g) return;
  if (!g.moved) { down = g; click(g, ev); down = null; }
  else if (g.kind !== "pan") { down = g; endDrag(); down = null; }
}
svg.addEventListener("pointerup", pointerEnd);
svg.addEventListener("pointercancel", pointerEnd);
svg.addEventListener("wheel", (ev) => { ev.preventDefault(); zoomAt(ev.deltaY > 0 ? 1.18 : 1 / 1.18, ev.clientX, ev.clientY); }, { passive: false });

/* ── Bedienelemente ── */
function setupUi() {
  document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  $("zoomIn").addEventListener("click", () => zoomAt(1 / 1.4));
  $("zoomOut").addEventListener("click", () => zoomAt(1.4));
  $("zoomFit").addEventListener("click", () => { fitView(); renderOverlays(); });
  $("btnUndo").addEventListener("click", () => travel(-1));
  $("btnRedo").addEventListener("click", () => travel(1));
  $("btnSave").addEventListener("click", save);
  $("btnSide").addEventListener("click", () => $("side").classList.toggle("open"));
  $("btnNewMap").addEventListener("click", openNewMap);
  $("nmCancel").addEventListener("click", () => { $("newMap").hidden = true; });
  $("nmCreate").addEventListener("click", createMap);
  $("nmName").addEventListener("keydown", (ev) => { if (ev.key === "Enter") createMap(); });
  $("btnBackdrop").addEventListener("click", () => $("fileBackdrop").click());
  $("fileBackdrop").addEventListener("change", (ev) => { const f = ev.target.files[0]; ev.target.value = ""; uploadBackdrop(f); });
  $("backShow").addEventListener("change", (ev) => { backdrop.show = ev.target.checked; saveBackdropMeta(); renderBackdrop(); });
  $("backOpacity").addEventListener("input", (ev) => { backdrop.opacity = Number(ev.target.value) / 100; saveBackdropMeta(); renderBackdrop(); });
  [["backX", "x"], ["backY", "y"], ["backW", "w"]].forEach(([id, k]) => $(id).addEventListener("change", (ev) => {
    const v = Number(ev.target.value);
    if (!isFinite(v) || (k === "w" && v <= 0)) return;
    if (k === "w") backdrop.h = round(backdrop.h * (v / backdrop.w), 2);   // Seitenverhältnis halten
    backdrop[k] = v;
    saveBackdropMeta();
    computeFull();
    renderBackdrop();
  }));
  $("backFit").addEventListener("click", () => { placeBackdrop(backdrop.w / backdrop.h); saveBackdropMeta(); computeFull(); fitView(); renderAll(); });
  $("backRemove").addEventListener("click", removeBackdrop);
  const stage = $("stage");
  stage.addEventListener("dragover", (ev) => ev.preventDefault());
  stage.addEventListener("drop", (ev) => { ev.preventDefault(); uploadBackdrop(ev.dataTransfer && ev.dataTransfer.files[0]); });
  $("mapSelect").addEventListener("change", async (ev) => {
    const next = ev.target.value;
    if (isDirty() && !confirm("Ungespeicherte Änderungen an dieser Karte verwerfen?")) { ev.target.value = mapId; return; }
    selId = null;
    try { await loadMap(next); } catch (e) { toast("Karte lässt sich nicht öffnen (" + e.message + ")", true); ev.target.value = mapId; }
  });
  $("rName").addEventListener("change", (ev) => {
    const r = regionById(selId);
    if (!r) return;
    const before = r.name, after = ev.target.value.trim().slice(0, 60) || before;
    r.name = after;
    syncTerritory(r, "label", before, after);
    commit();
  });
  $("rCont").addEventListener("change", (ev) => {
    const r = regionById(selId);
    if (!r) return;
    const before = r.continent;
    r.continent = ev.target.value;
    syncTerritory(r, "group", before, r.continent);
    commit();
  });
  $("rCastle").addEventListener("change", (ev) => { if (selId) { toggleIn("castles", selId, ev.target.checked); commit(); } });
  $("rHarbor").addEventListener("change", (ev) => { if (selId) { toggleIn("harbors", selId, ev.target.checked); commit(); } });
  $("rCapital").addEventListener("change", (ev) => {
    if (!selId) return;
    data.capitals = data.capitals || {};
    Object.keys(data.capitals).forEach((h) => { if (data.capitals[h] === selId) delete data.capitals[h]; });
    if (ev.target.value) data.capitals[ev.target.value] = selId;   // jedes Haus hat genau eine Hauptstadt
    commit();
  });
  $("btnShape").addEventListener("click", () => setMode("shape"));
  $("btnConvert").addEventListener("click", convertShape);
  $("btnDelete").addEventListener("click", () => {
    const r = regionById(selId);
    if (r && confirm("Gebiet „" + baseName(r.name) + "“ löschen? Nachbarschaften, Burg, Hafen und Hauptstadt dieses Gebiets werden mit entfernt. "
        + "Andere Angaben der Karte, die es nennen (z.B. Brücken oder Seewege), bleiben stehen und müssen im Terminal angepasst werden.")) deleteRegion(selId);
  });
  $("btnAddCont").addEventListener("click", () => {
    let n = data.continents.length + 1, key = "Reich" + n;
    while (data.continents.some((c) => c.key === key)) key = "Reich" + (++n);
    const hue = (n * 67) % 360;
    const c = document.createElement("canvas").getContext("2d");
    c.fillStyle = "hsl(" + hue + " 45% 55%)";
    data.continents.push({ key, name: "Neues Reich " + n, color: c.fillStyle, bonus: 2, ownerHouse: null });
    commit();
  });
  document.addEventListener("keydown", (ev) => {
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || "");
    const mod = ev.ctrlKey || ev.metaKey, key = ev.key.toLowerCase();
    if (!$("newMap").hidden) { if (key === "escape") $("newMap").hidden = true; return; }
    if (mod && key === "s") { ev.preventDefault(); save(); return; }
    if (typing) return;
    if (mod && key === "z") { ev.preventDefault(); travel(ev.shiftKey ? 1 : -1); }
    else if (mod && key === "y") { ev.preventDefault(); travel(1); }
    else if (mod) return;
    else if (key === "1") setMode("select");
    else if (key === "2") setMode("link");
    else if (key === "3") setMode("shape");
    else if (key === "4") setMode("draw");
    else if (key === "5" && backdrop) setMode("wand");
    else if (key === "enter" && mode === "draw") finishDraft();
    else if (key === "escape") {
      if (draft.length) { draft = []; renderOverlays(); }
      else if (linkFrom) { linkFrom = null; renderAll(); }
      else select(null);
    }
  });
  window.addEventListener("beforeunload", (ev) => { if (isDirty()) { ev.preventDefault(); ev.returnValue = ""; } });
  new ResizeObserver(() => {
    if (!data) return;
    // Seitenverhältnis des Ausschnitts an die Zeichenfläche anpassen.
    view.h = view.w * ((svg.clientHeight || 1) / (svg.clientWidth || 1));
    applyView();
    renderOverlays();
  }).observe($("stage"));
}

async function loadMapList() {
  const info = await api("/ws/terminal/maps?game=" + encodeURIComponent(GAME));
  maps = info.maps || [];
  gameBase = info.base || "";
  const sel = $("mapSelect");
  sel.textContent = "";
  maps.forEach((m) => { const o = el("option", null, "🗺 " + m.name); o.value = m.id; sel.appendChild(o); });
  if (mapId) sel.value = mapId;
  return info;
}
function showGate(title, html) {
  $("gateTitle").textContent = title;
  $("gateMsg").innerHTML = html;
  $("bar").hidden = true;
  $("app").hidden = true;
  $("gate").hidden = false;
}
async function init() {
  if (!/^[a-z0-9_-]{1,64}$/.test(GAME)) { location.replace("../"); return; }
  let info;
  try {
    info = await loadMapList();
  } catch (e) {
    if (e.message === "twofa_required") showGate("🔒 Zwei-Faktor-Anmeldung nötig", 'Zum Schutz deines Kontos ist sie fürs Studio Pflicht. <a href="/account/2fa/">Jetzt einrichten</a>');
    else if (e.status === 401) showGate("🔒 Bitte einloggen", "Das Studio steht Erstellern offen. Melde dich auf der Startseite an – das Ersteller-Recht kannst du in der Studio-Auswahl beantragen.");
    else if (ERRORS[e.message]) showGate("🔒 Kein Zugriff", ERRORS[e.message]);
    else showGate("⚠ Nicht erreichbar", "Die Spieleverwaltung antwortet gerade nicht. Bitte später noch einmal versuchen.");
    return;
  }
  const title = (info.game && info.game.title) || GAME;
  document.title = title + " – Karten-Editor";
  if (!maps.length) {
    showGate("🗺 Keine Karten", "„" + title + "“ hat keine Karten, die sich hier bearbeiten lassen. Der Editor versteht Karten im Ordner <code>maps/&lt;karte&gt;/&lt;karte&gt;.js</code> (Format von Warbound Atlas).");
    return;
  }
  $("gameTitle").textContent = "🗺 " + title;
  $("modelLink").href = "../3d/";
  $("codeLink").href = "/code/" + encodeURIComponent(GAME);
  $("bar").hidden = false;
  $("app").hidden = false;
  setupUi();
  const want = query.get("map");
  try {
    await loadMap(maps.some((m) => m.id === want) ? want : maps[0].id);
  } catch (e) {
    showGate("⚠ Karte nicht lesbar", "Die Karte lässt sich nicht öffnen: " + String(e.message).replace(/[<>&]/g, ""));
  }
}
init();
