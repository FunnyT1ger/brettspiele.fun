/* Brett-Editor (/studio/brett/): Karten für Spiele mit Rundweg-Brett bauen —
   Rundweg zeichnen, Abzweige setzen, Feldarten festlegen, Gelände gestalten.
   Gespeichert wird über den Terminal-Daemon als games/<spiel>/boards/<name>.json
   in der Testumgebung; der Daemon führt daneben boards/index.json, aus der die
   Lobby des Spiels ihre Kartenwahl füllt.

   Format der Beschreibung (board):
     loop      [[zeile, spalte], …]   Rundweg in Laufrichtung, loop[0] = Start
     branches  [{from, to, cells}]    Abzweig von Rundweg-Feld `from` über `cells`
                                      zurück auf Rundweg-Feld `to` (Nummern in loop)
     types     {"zeile,spalte": art}  fest gesetzte Feldarten, alles andere würfelt das Spiel
     terrain   [[zeile, spalte, art]] Dekoration und Gelände neben dem Weg
     fill      true/false             freie Flächen zusätzlich zufällig bestreuen */

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const GAME = params.get("game") || "";
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const key = (c) => c[0] + "," + c[1];
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const near = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) === 1;

function toast(text, ms = 2800) {
  const t = $("toast");
  t.textContent = text; t.className = "toast show";
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.className = "toast"; }, ms);
}

/* ── Was es gibt ── */
const TILE_TYPES = [
  ["auto", "🎲 Zufall", "#6f7c91", ""], ["blue", "Taler +3", "#35d6c8", "+"], ["red", "Taler −3", "#ff2038", "–"],
  ["event", "Ereignis", "#7bed4a", "?"], ["item", "Gegenstand", "#b14dff", "✦"],
];
const TYPE_COLOR = Object.fromEntries(TILE_TYPES.map((t) => [t[0], t[2]]));
const TYPE_SYM = Object.fromEntries(TILE_TYPES.map((t) => [t[0], t[3]]));
const KINDS = [
  ["grave", "Grabhügel", "#6b5a45", "⚰"], ["stone", "Grabstein", "#7a7f8c", "🪦"], ["deadtree", "Toter Baum", "#5a4632", "🌳"],
  ["church", "Kapelle", "#8c7fb0", "⛪"], ["rock", "Felsen", "#7c7c7c", "🪨"], ["flower", "Blumen", "#c060a0", "🌸"],
  ["swamp", "Sumpf", "#1f6a3a", "🟢"], ["lava", "Lava", "#d8481a", "🌋"], ["fog", "Nebel", "#9fb0c8", "🌫"],
];
const KIND = Object.fromEntries(KINDS.map((k) => [k[0], k]));
const TOOLS = [
  ["loop", "🛤 Rundweg", "Feld für Feld den Rundweg ziehen (auch schräg). Zum Schließen das Startfeld ☠ antippen. Ein Tipp auf ein früheres Feld kürzt den Weg bis dorthin."],
  ["branch", "↗ Abzweig", "Auf einem Feld des Rundwegs ansetzen, über freie Zellen ziehen und auf einem anderen Rundweg-Feld loslassen. An der Gabelung wählt der Spieler später seinen Weg."],
  ["type", "🎨 Feldart", "Art wählen und Wegfelder antippen. „Zufall“ lässt das Spiel bei jeder Partie neu würfeln."],
  ["terrain", "🌲 Gelände", "Art wählen und freie Zellen bemalen. Nachbarzellen mit Sumpf, Lava oder Nebel wachsen zu einem Gebiet zusammen."],
  ["start", "☠ Start", "Ein Feld des geschlossenen Rundwegs antippen: dort beginnen alle Figuren."],
  ["erase", "🧽 Radierer", "Entfernt Gelände, einen ganzen Abzweig oder ein Feld des Rundwegs (der Rundweg ist dann wieder offen)."],
  ["pan", "✋ Verschieben", "Die Karte mit dem Finger verschieben, ohne zu zeichnen."],
];
const GRIDS = [[24, 16], [32, 22], [40, 28], [48, 34]];
let LIMITS = { grid: 48, loop: 160, branches: 24, terrain: 1500 };
const MIN_LOOP = 6;

/* ── Zustand ── */
let board = null;          // { cols, rows, loop, closed, branches:[{from:[r,c], to:[r,c], cells}], types, terrain:{key:art}, fill }
let currentName = "";
let savedState = "";
let history = [], historyAt = -1;
let boards = [];
let busy = false;
let tool = "loop", paintType = "auto", paintKind = "grave";
let cell = 26;             // Kantenlänge einer Zelle in Pixeln
let hover = null, drag = null;

/* ── Server ── */
async function api(path, opts) {
  const r = await fetch(path, Object.assign({ credentials: "same-origin", cache: "no-store" }, opts));
  let d = {};
  try { d = await r.json(); } catch (e) { /* kein JSON (z.B. nginx-Fehlerseite) */ }
  if (!r.ok) throw Object.assign(new Error(d.error || ("http_" + r.status)), { status: r.status, data: d });
  return d;
}
const ERRORS = {
  not_authorized: "Du bist nicht mehr angemeldet – bitte neu einloggen.",
  twofa_required: "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten.",
  game_denied: "Für dieses Spiel hast du keine Rechte.",
  game_archived: "Das Spiel ist archiviert.",
  game_missing: "Das Spiel gibt es nicht (mehr).",
  no_boards_dir: "Dieses Spiel kann keine Karten aus dem Brett-Editor laden.",
  board_exists: "Eine Karte mit diesem Namen gibt es schon – bitte anders benennen.",
  too_many_boards: "Dieses Spiel hat schon die Höchstzahl an Karten – bitte eine löschen.",
  bad_loop: "Der Rundweg ist nicht in Ordnung (zu kurz, zu lang oder nicht zusammenhängend).",
  bad_branch: "Ein Abzweig ist nicht in Ordnung.",
  too_large: "Die Karte ist zu groß.",
};
const errorText = (e) => ERRORS[e && e.message] || "Hat nicht geklappt (" + ((e && e.message) || "Fehler") + ")";

function slugify(text) {
  return String(text || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}

/* ── Brett: Abfragen ── */
const loopIndex = (c) => board.loop.findIndex((o) => same(o, c));
const branchAt = (c) => board.branches.find((b) => b.cells.some((o) => same(o, c)));
const onPath = (c) => loopIndex(c) >= 0 || !!branchAt(c);
const inGrid = (c) => c[0] >= 0 && c[1] >= 0 && c[0] < board.rows && c[1] < board.cols;
const tileCount = () => board.loop.length + board.branches.reduce((n, b) => n + b.cells.length, 0);

function emptyBoard(cols = 32, rows = 22) {
  return { cols, rows, loop: [], closed: false, branches: [], types: {}, terrain: {}, fill: true };
}
function ringBoard() {
  const b = emptyBoard(), w = 12, h = 8, r0 = Math.floor((b.rows - h) / 2), c0 = Math.floor((b.cols - w) / 2);
  for (let c = 0; c < w; c++) b.loop.push([r0, c0 + c]);
  for (let r = 1; r < h; r++) b.loop.push([r0 + r, c0 + w - 1]);
  for (let c = w - 2; c >= 0; c--) b.loop.push([r0 + h - 1, c0 + c]);
  for (let r = h - 2; r >= 1; r--) b.loop.push([r0 + r, c0]);
  b.closed = true;
  return b;
}
/* Was dem Speichern im Weg steht (leer = alles in Ordnung). */
function problems() {
  const out = [];
  if (board.loop.length < MIN_LOOP) out.push("Der Rundweg braucht mindestens " + MIN_LOOP + " Felder.");
  else if (!board.closed) out.push("Der Rundweg ist noch offen – zum Schließen das Startfeld ☠ antippen.");
  if (board.loop.length > LIMITS.loop) out.push("Der Rundweg ist zu lang (höchstens " + LIMITS.loop + " Felder).");
  if (board.branches.length > LIMITS.branches) out.push("Zu viele Abzweige (höchstens " + LIMITS.branches + ").");
  return out;
}

/* ── Brett: Änderungen ── */
function dropCell(c) { delete board.types[key(c)]; }
function dropBranchesAt(c) {
  for (const b of board.branches.filter((b) => same(b.from, c) || same(b.to, c))) removeBranch(b);
}
function removeBranch(b) {
  b.cells.forEach(dropCell);
  board.branches = board.branches.filter((o) => o !== b);
}
/* Rundweg so drehen, dass `c` das erste Feld ist. */
function rotateTo(c) {
  const i = loopIndex(c);
  if (i > 0) board.loop = board.loop.slice(i).concat(board.loop.slice(0, i));
}
function loopTool(c, first) {
  if (board.closed) { if (first) toast("Der Rundweg ist geschlossen. Entferne mit dem Radierer ein Feld, um ihn wieder zu öffnen."); return false; }
  const L = board.loop, last = L[L.length - 1], i = loopIndex(c);
  if (!L.length) { if (branchAt(c)) return false; delete board.terrain[key(c)]; L.push(c); return true; }
  if (i === 0) {
    if (L.length >= MIN_LOOP && near(last, c)) { board.closed = true; toast("Rundweg geschlossen – " + L.length + " Felder."); return true; }
    if (first) toast(L.length < MIN_LOOP ? "Noch zu kurz zum Schließen (mindestens " + MIN_LOOP + " Felder)." : "Zum Schließen muss das letzte Feld neben dem Startfeld liegen.");
    return false;
  }
  if (i > 0) {                    // früheres Feld angetippt: bis dorthin kürzen
    if (!first || i === L.length - 1) return false;
    for (const gone of L.splice(i + 1)) { dropCell(gone); dropBranchesAt(gone); }
    return true;
  }
  if (branchAt(c) || !near(last, c)) return false;
  if (L.length >= LIMITS.loop) { if (first) toast("Länger darf der Rundweg nicht werden."); return false; }
  delete board.terrain[key(c)];
  L.push(c);
  return true;
}
function eraseTool(c) {
  const k = key(c);
  if (board.terrain[k]) { delete board.terrain[k]; return true; }
  const br = branchAt(c);
  if (br) { removeBranch(br); return true; }
  const i = loopIndex(c);
  if (i < 0) return false;
  dropCell(c); dropBranchesAt(c);
  if (board.closed) {             // öffnen: der Weg beginnt hinter der Lücke und endet davor
    const L = board.loop;
    board.loop = L.slice(i + 1).concat(L.slice(0, i));
    board.closed = false;
  } else {
    for (const gone of board.loop.splice(i)) { dropCell(gone); dropBranchesAt(gone); }
  }
  return true;
}
function reverseLoop() {
  if (board.loop.length < 2) return;
  board.loop = [board.loop[0]].concat(board.loop.slice(1).reverse());
  for (const b of board.branches) { [b.from, b.to] = [b.to, b.from]; b.cells.reverse(); }
}

/* ── Verlauf ── */
const snapshot = () => board ? JSON.stringify({ title: $("boardTitle").value, board }) : "";
const dirty = () => !!board && (currentName ? snapshot() !== savedState : historyAt > 0);
function commit() {
  const s = snapshot();
  if (history[historyAt] === s) return;
  history = history.slice(0, historyAt + 1);
  history.push(s);
  if (history.length > 150) history.shift();
  historyAt = history.length - 1;
  syncBar();
}
function travel(step) {
  const s = history[historyAt + step];
  if (!s) return;
  historyAt += step;
  const d = JSON.parse(s);
  board = d.board; $("boardTitle").value = d.title;
  showEditor();
}
function leaveOk() { return !dirty() || confirm("Die Änderungen an dieser Karte sind noch nicht gespeichert. Trotzdem weiter?"); }
function startBoard(next, title, name) {
  board = next; currentName = name || "";
  $("boardTitle").value = title || "";
  history = []; historyAt = -1;
  commit();
  savedState = name ? snapshot() : "";
  const u = new URL(location.href);
  if (name) u.searchParams.set("board", name); else u.searchParams.delete("board");
  window.history.replaceState(null, "", u);
  fitZoom();
  showEditor(); renderList();
  $("side").classList.remove("open");
}

/* ── Oberfläche ── */
function syncBar() {
  const has = !!board, bad = has ? problems() : [];
  $("boardTitle").disabled = !has;
  $("btnSave").disabled = !has || busy || bad.length > 0;
  $("btnUndo").disabled = historyAt <= 0;
  $("btnRedo").disabled = historyAt >= history.length - 1;
  $("fileHint").textContent = !has ? "" : currentName ? "boards/" + currentName + ".json" : "noch nicht gespeichert";
  if (!has) return;
  const st = $("status");
  st.textContent = "";
  const item = (text, cls) => { const s = el("span", cls || "", text); st.appendChild(s); };
  item("Rundweg: " + board.loop.length + " Felder " + (board.closed ? "✓ geschlossen" : "– offen"), board.closed ? "ok" : "bad");
  item("Abzweige: " + board.branches.length);
  item("Felder gesamt: " + tileCount());
  item("Gelände: " + Object.keys(board.terrain).length + " Zellen");
  for (const p of bad) item("⚠ " + p, "bad");
}
function showEditor() {
  $("empty").hidden = !!board;
  $("editor").hidden = !board;
  if (!board) { syncBar(); return; }
  $("gridSize").value = board.cols + "x" + board.rows;
  $("optFill").checked = board.fill;
  showTools(); draw(); syncBar();
}
function showTools() {
  for (const b of $("tools").children) b.classList.toggle("on", b.dataset.tool === tool);
  $("toolHint").textContent = (TOOLS.find((t) => t[0] === tool) || [])[2] || "";
  const pal = $("palette");
  pal.textContent = "";
  const add = (id, label, color, cur, pick) => {
    const b = el("button", "chip" + (cur === id ? " on" : ""));
    b.type = "button";
    const dot = el("i"); dot.style.background = color;
    b.append(dot, label);
    b.addEventListener("click", () => { pick(id); showTools(); });
    pal.appendChild(b);
  };
  if (tool === "type") for (const [id, label, color] of TILE_TYPES) add(id, label, color, paintType, (v) => { paintType = v; });
  if (tool === "terrain") for (const [id, label, color, emoji] of KINDS) add(id, emoji + " " + label, color, paintKind, (v) => { paintKind = v; });
  $("grid").classList.toggle("pan", tool === "pan");
}
function fitZoom() {
  if (!board) return;
  const w = ($("stage").clientWidth || 900) - 60;
  cell = clamp(Math.floor(w / board.cols), 16, 34);
}

/* ── Zeichnen ── */
function draw() {
  if (!board) return;
  const cv = $("grid"), W = board.cols * cell, H = board.rows * cell, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
  }
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const mid = (c) => [c[1] * cell + cell / 2, c[0] * cell + cell / 2];
  // Gelände
  g.textAlign = "center"; g.textBaseline = "middle";
  for (const [k, kind] of Object.entries(board.terrain)) {
    const [r, c] = k.split(",").map(Number), info = KIND[kind];
    if (!info) continue;
    g.globalAlpha = 0.6; g.fillStyle = info[2];
    g.fillRect(c * cell, r * cell, cell, cell);
    g.globalAlpha = 1;
    if (cell >= 18) { g.font = Math.round(cell * 0.55) + "px system-ui"; g.fillText(info[3], c * cell + cell / 2, r * cell + cell / 2 + 1); }
  }
  // Raster
  g.fillStyle = css("--grid");
  for (let c = 0; c <= board.cols; c++) g.fillRect(c * cell, 0, 1, H);
  for (let r = 0; r <= board.rows; r++) g.fillRect(0, r * cell, W, 1);
  // Verbindungen mit Laufrichtung
  const link = (a, b, color, dash) => {
    const [x0, y0] = mid(a), [x1, y1] = mid(b);
    g.strokeStyle = color; g.lineWidth = Math.max(3, cell * 0.2); g.lineCap = "round";
    g.setLineDash(dash ? [cell * 0.25, cell * 0.22] : []);
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.setLineDash([]);
  };
  const arrow = (a, b, color) => {
    const [x0, y0] = mid(a), [x1, y1] = mid(b), ang = Math.atan2(y1 - y0, x1 - x0), s = cell * 0.2;
    g.save(); g.translate((x0 + x1) / 2, (y0 + y1) / 2); g.rotate(ang);
    g.fillStyle = color; g.beginPath(); g.moveTo(s, 0); g.lineTo(-s * 0.7, s * 0.8); g.lineTo(-s * 0.7, -s * 0.8); g.fill();
    g.restore();
  };
  const L = board.loop, gold = css("--gold"), ink = css("--text");
  for (let i = 0; i + 1 < L.length; i++) link(L[i], L[i + 1], gold);
  if (board.closed && L.length > 1) link(L[L.length - 1], L[0], gold);
  const chains = board.branches.map((b) => [b.from, ...b.cells, b.to]);
  if (drag && drag.arm) chains.push([drag.from, ...drag.arm]);
  for (const ch of chains) for (let i = 0; i + 1 < ch.length; i++) link(ch[i], ch[i + 1], "#b98cff", true);
  for (let i = 0; i + 1 < L.length; i += 2) arrow(L[i], L[i + 1], ink);
  for (const ch of chains) for (let i = 0; i + 1 < ch.length; i++) arrow(ch[i], ch[i + 1], ink);
  // Felder
  const tile = (c, branch, isStart) => {
    const [x, y] = mid(c), type = isStart ? "start" : board.types[key(c)] || "auto";
    g.beginPath(); g.arc(x, y, cell * 0.38, 0, 7);
    g.fillStyle = isStart ? "#e6b23a" : TYPE_COLOR[type]; g.fill();
    g.lineWidth = 2; g.strokeStyle = branch ? "#b98cff" : "rgba(0,0,0,.45)"; g.stroke();
    const sym = isStart ? "☠" : TYPE_SYM[type];
    if (sym && cell >= 16) { g.fillStyle = "#10131a"; g.font = "700 " + Math.round(cell * 0.46) + "px system-ui"; g.fillText(sym, x, y + 1); }
  };
  L.forEach((c, i) => tile(c, false, i === 0));
  for (const b of board.branches) b.cells.forEach((c) => tile(c, true, false));
  if (drag && drag.arm) drag.arm.forEach((c) => tile(c, true, false));
  // offener Rundweg: das Ende, von dem aus weitergezeichnet wird
  if (!board.closed && L.length) {
    const [x, y] = mid(L[L.length - 1]);
    g.strokeStyle = css("--green"); g.lineWidth = 3; g.beginPath(); g.arc(x, y, cell * 0.46, 0, 7); g.stroke();
  }
  if (hover && tool !== "pan") {
    g.strokeStyle = ink; g.lineWidth = 1.5; g.globalAlpha = 0.7;
    g.strokeRect(hover[1] * cell + 1, hover[0] * cell + 1, cell - 2, cell - 2);
    g.globalAlpha = 1;
  }
}

/* ── Zeichnen mit Maus und Finger ── */
function cellAt(ev) {
  const r = $("grid").getBoundingClientRect();
  return [clamp(Math.floor((ev.clientY - r.top) / cell), 0, board.rows - 1), clamp(Math.floor((ev.clientX - r.left) / cell), 0, board.cols - 1)];
}
/* Ein Werkzeug auf eine Zelle anwenden. first = der Druck selbst (nicht das Ziehen). */
function apply(c, first) {
  if (tool === "loop") return loopTool(c, first);
  if (tool === "erase") return eraseTool(c);
  if (tool === "type") {
    if (!onPath(c) || (loopIndex(c) === 0)) { if (first && loopIndex(c) === 0) toast("Das Startfeld hat keine Feldart."); return false; }
    const k = key(c), had = board.types[k] || "auto";
    if (had === paintType) return false;
    if (paintType === "auto") delete board.types[k]; else board.types[k] = paintType;
    return true;
  }
  if (tool === "terrain") {
    if (onPath(c)) { if (first) toast("Hier liegt der Weg – Gelände gehört daneben."); return false; }
    const k = key(c);
    if (board.terrain[k] === paintKind) return false;
    if (!board.terrain[k] && Object.keys(board.terrain).length >= LIMITS.terrain) { if (first) toast("Mehr Gelände geht nicht."); return false; }
    board.terrain[k] = paintKind;
    return true;
  }
  if (tool === "start") {
    if (!first) return false;
    if (!board.closed) { toast("Schließe zuerst den Rundweg."); return false; }
    if (loopIndex(c) <= 0) { if (loopIndex(c) < 0) toast("Der Start liegt auf dem Rundweg."); return false; }
    dropCell(c); rotateTo(c);
    return true;
  }
  return false;
}
function branchMove(c) {
  const arm = drag.arm, last = arm.length ? arm[arm.length - 1] : drag.from;
  if (same(c, last)) return;
  if (arm.length > 1 && same(c, arm[arm.length - 2]) || (arm.length === 1 && same(c, drag.from))) { arm.pop(); draw(); return; }   // zurückgezogen
  if (!near(last, c)) return;
  const i = loopIndex(c);
  if (i >= 0) {
    if (!arm.length || same(c, drag.from)) return;
    if (board.branches.length >= LIMITS.branches) { toast("Mehr Abzweige gehen nicht."); drag = null; draw(); return; }
    arm.forEach((a) => { delete board.terrain[key(a)]; });
    board.branches.push({ from: drag.from, to: c, cells: arm.slice() });
    drag = null;
    commit(); draw();
    toast("Abzweig gesetzt – " + arm.length + (arm.length === 1 ? " Feld." : " Felder."));
    return;
  }
  if (branchAt(c) || arm.some((a) => same(a, c)) || arm.length >= 40) return;
  arm.push(c); draw();
}
function bindCanvas() {
  const cv = $("grid");
  cv.addEventListener("pointerdown", (ev) => {
    if (!board || ev.button || tool === "pan") return;
    cv.setPointerCapture(ev.pointerId);
    const c = cellAt(ev);
    if (tool === "branch") {
      if (!board.closed) { toast("Schließe zuerst den Rundweg."); return; }
      if (loopIndex(c) < 0) { toast("Ein Abzweig beginnt auf einem Feld des Rundwegs."); return; }
      drag = { from: c, arm: [] };
      return;
    }
    drag = { changed: apply(c, true), last: c };
    draw(); syncBar();
  });
  cv.addEventListener("pointermove", (ev) => {
    if (!board) return;
    const c = cellAt(ev);
    if (!hover || !same(hover, c)) { hover = c; if (!drag) draw(); }
    if (!drag) return;
    if (drag.arm) { branchMove(c); return; }
    if (same(c, drag.last)) return;
    drag.last = c;
    if (apply(c, false)) { drag.changed = true; }
    draw(); syncBar();
  });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.arm) { if (d.arm.length) toast("Ein Abzweig muss wieder auf dem Rundweg enden."); draw(); return; }
    if (d.changed) commit();
    draw(); syncBar();
  };
  cv.addEventListener("pointerup", end);
  cv.addEventListener("pointercancel", end);
  cv.addEventListener("pointerleave", () => { hover = null; if (!drag) draw(); });
}

/* ── Speichern, Laden, Liste ── */
function toDocument(title) {
  const L = board.loop, idx = (c) => L.findIndex((o) => same(o, c));
  const path = new Set(L.map(key));
  board.branches.forEach((b) => b.cells.forEach((c) => path.add(key(c))));
  const types = {};
  for (const [k, v] of Object.entries(board.types)) if (path.has(k) && k !== key(L[0])) types[k] = v;
  const terrain = Object.entries(board.terrain).filter(([k]) => !path.has(k))
    .map(([k, kind]) => { const [r, c] = k.split(",").map(Number); return [r, c, kind]; })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return {
    brettspieleStudio: { type: "board", version: 1 }, title, rev: Date.now(),
    board: {
      cols: board.cols, rows: board.rows, loop: L,
      branches: board.branches.map((b) => ({ from: idx(b.from), to: idx(b.to), cells: b.cells })),
      types, terrain, fill: board.fill,
    },
  };
}
function fromDocument(doc) {
  const b = doc.board || {}, loop = (b.loop || []).map((c) => [c[0] | 0, c[1] | 0]);
  let rows = 0, cols = 0;
  const see = (c) => { rows = Math.max(rows, c[0] + 1); cols = Math.max(cols, c[1] + 1); };
  loop.forEach(see);
  const branches = (b.branches || []).filter((br) => loop[br.from] && loop[br.to])
    .map((br) => ({ from: loop[br.from], to: loop[br.to], cells: br.cells.map((c) => [c[0] | 0, c[1] | 0]) }));
  branches.forEach((br) => br.cells.forEach(see));
  const terrain = {};
  for (const t of b.terrain || []) if (KIND[t[2]]) { terrain[t[0] + "," + t[1]] = t[2]; see(t); }
  // Das kleinste Raster, in das alles passt — mindestens das gespeicherte.
  const fit = GRIDS.find(([c, r]) => c >= Math.max(cols, b.cols | 0) && r >= Math.max(rows, b.rows | 0)) || GRIDS[GRIDS.length - 1];
  return { cols: fit[0], rows: fit[1], loop, closed: loop.length >= MIN_LOOP, branches, types: Object.assign({}, b.types), terrain, fill: b.fill !== false };
}
async function save() {
  if (!board || busy) return;
  const bad = problems();
  if (bad.length) { toast(bad[0], 4500); return; }
  const title = $("boardTitle").value.trim(), name = currentName || slugify(title);
  if (!name || name === "index") { toast("Bitte gib der Karte oben einen Namen."); $("boardTitle").focus(); return; }
  busy = true; syncBar();
  try {
    const q = "game=" + encodeURIComponent(GAME) + "&name=" + encodeURIComponent(name) + (currentName ? "" : "&new=1");
    await api("/ws/terminal/board/save?" + q, {
      method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: JSON.stringify(toDocument(title || name)),
    });
    currentName = name;
    commit();
    savedState = snapshot();
    const u = new URL(location.href);
    u.searchParams.set("board", name);
    window.history.replaceState(null, "", u);
    await loadList();
    toast("Gespeichert: boards/" + name + ".json – in der Lobby wählbar.");
  } catch (e) {
    toast(errorText(e), 5000);
  } finally {
    busy = false; syncBar();
  }
}
async function loadList() {
  const d = await api("/ws/terminal/boards?game=" + encodeURIComponent(GAME));
  boards = d.boards || [];
  if (d.limits) LIMITS = Object.assign(LIMITS, d.limits);
  $("gameTitle").textContent = "🧭 " + d.game.title;
  document.title = "Brett-Editor – " + d.game.title;
  $("codeLink").href = "/code/" + encodeURIComponent(GAME);
  $("playLink").href = d.base || "#";
  renderList();
}
function renderList() {
  const host = $("boards");
  host.textContent = "";
  $("boardCount").textContent = boards.length ? "(" + boards.length + ")" : "";
  $("boardsHint").textContent = boards.length ? "" : "Noch keine Karten. Was du speicherst, erscheint hier und in der Lobby des Spiels.";
  for (const b of boards) {
    const item = el("div", "board" + (b.name === currentName ? " current" : ""));
    item.dataset.name = b.name;
    const open = el("button", "open");
    open.type = "button";
    const n = el("span", "n");
    n.append(el("b", "", b.title || b.name), el("span", "", b.name + " · " + b.tiles + " Felder"));
    open.append(el("span", "ico", "🗺"), n);
    open.addEventListener("click", () => openBoard(b));
    const del = el("button", "mini del", "🗑");
    del.type = "button"; del.title = "Löschen";
    del.addEventListener("click", () => removeBoard(b));
    item.append(open, del);
    host.appendChild(item);
  }
}
async function openBoard(b) {
  if (!leaveOk()) return;
  try {
    const r = await fetch(b.url + "?t=" + Date.now(), { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) throw new Error("http_" + r.status);
    const doc = await r.json();
    startBoard(fromDocument(doc), doc.title || b.name, b.name);
  } catch (e) { toast("Die Karte lässt sich nicht öffnen."); }
}
async function removeBoard(b) {
  if (!confirm("„" + (b.title || b.name) + "“ löschen? In der Lobby steht die Karte dann nicht mehr zur Wahl.")) return;
  try {
    await api("/ws/terminal/board/delete?game=" + encodeURIComponent(GAME) + "&name=" + encodeURIComponent(b.name), { method: "POST" });
    if (b.name === currentName) { board = null; currentName = ""; savedState = ""; $("boardTitle").value = ""; history = []; historyAt = -1; showEditor(); }
    await loadList();
    toast("Gelöscht");
  } catch (e) { toast(errorText(e)); }
}

/* ── Start ── */
function gate(title, text) {
  $("gateTitle").textContent = title; $("gateMsg").textContent = text;
  $("gate").hidden = false; $("bar").hidden = true; $("app").hidden = true;
}
async function init() {
  if (!/^[a-z0-9_-]{1,64}$/.test(GAME)) { gate("Kein Spiel gewählt", "Öffne den Brett-Editor über die Studio-Auswahl."); return; }
  try {
    await loadList();
  } catch (e) {
    if (e.status === 401) gate("🔒 Bitte einloggen", e.message === "twofa_required" ? ERRORS.twofa_required : "Der Brett-Editor steht Erstellern offen – bitte zuerst auf der Startseite anmelden.");
    else gate(e.message === "no_boards_dir" ? "🧭 Keine Spielbretter" : "🔒 Kein Zugriff", errorText(e));
    return;
  }
  $("bar").hidden = false; $("app").hidden = false;
  for (const [id, label] of TOOLS) {
    const b = el("button", "chip", label);
    b.type = "button"; b.dataset.tool = id;
    b.addEventListener("click", () => { tool = id; showTools(); draw(); });
    $("tools").appendChild(b);
  }
  for (const [c, r] of GRIDS) $("gridSize").appendChild(new Option(c + " × " + r, c + "x" + r));
  $("gridSize").addEventListener("change", () => {
    const [cols, rows] = $("gridSize").value.split("x").map(Number);
    const cells = board.loop.concat(...board.branches.map((b) => b.cells), Object.keys(board.terrain).map((k) => k.split(",").map(Number)));
    if (cells.some((c) => c[0] >= rows || c[1] >= cols)) { toast("Dafür ist die Karte zu groß – erst verkleinern."); $("gridSize").value = board.cols + "x" + board.rows; return; }
    board.cols = cols; board.rows = rows;
    fitZoom(); commit(); draw();
  });
  $("btnZoomIn").addEventListener("click", () => { cell = clamp(cell + 4, 12, 48); draw(); });
  $("btnZoomOut").addEventListener("click", () => { cell = clamp(cell - 4, 12, 48); draw(); });
  $("btnReverse").addEventListener("click", () => { reverseLoop(); commit(); draw(); });
  $("btnClearPath").addEventListener("click", () => {
    if (!board.loop.length || !confirm("Rundweg und Abzweige löschen? Das Gelände bleibt stehen.")) return;
    board.loop = []; board.branches = []; board.types = {}; board.closed = false;
    tool = "loop"; commit(); showEditor();
  });
  $("optFill").addEventListener("change", () => { board.fill = $("optFill").checked; commit(); });
  $("btnNew").addEventListener("click", () => { if (leaveOk()) { tool = "loop"; startBoard(emptyBoard(), "", ""); } });
  $("btnNewRing").addEventListener("click", () => { if (leaveOk()) { tool = "branch"; startBoard(ringBoard(), "", ""); } });
  $("btnSave").addEventListener("click", save);
  $("btnUndo").addEventListener("click", () => travel(-1));
  $("btnRedo").addEventListener("click", () => travel(1));
  $("btnSide").addEventListener("click", () => $("side").classList.toggle("open"));
  $("boardTitle").addEventListener("input", syncBar);
  $("boardTitle").addEventListener("change", commit);
  bindCanvas();
  document.addEventListener("keydown", (ev) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) && ev.target.type !== "checkbox";
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === "s") { ev.preventDefault(); save(); }
    else if (mod && ev.key.toLowerCase() === "z" && !typing) { ev.preventDefault(); travel(ev.shiftKey ? 1 : -1); }
    else if (mod && ev.key.toLowerCase() === "y" && !typing) { ev.preventDefault(); travel(1); }
  });
  window.addEventListener("resize", () => { if (board) draw(); });
  window.addEventListener("beforeunload", (ev) => { if (dirty()) { ev.preventDefault(); ev.returnValue = ""; } });
  showEditor();
  const want = boards.find((b) => b.name === params.get("board"));
  if (want) openBoard(want);
}
init();
