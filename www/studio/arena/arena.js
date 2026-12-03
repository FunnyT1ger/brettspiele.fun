/* Arena-Editor (/studio/arena/): Karten für einzelne Minispiele und Strecken.
   Gespeichert wird über den Terminal-Daemon als games/<spiel>/arenas/<name>.json
   in der Testumgebung; der Daemon führt daneben arenas/index.json, aus der das
   Spiel seine Karten wählt.

   Was es zu bauen gibt, sagt das Spiel selbst in arenas/schema.json: je
   Minispiel eine Kartenart samt Bausteinen, Grenzen und der eingebauten Arena
   als Vorlage. Der Editor kennt nur die drei Kartenarten:

     field   { radius, items: [{t, x, z, r, …}] }       rundes Feld mit Hindernissen
     grid    { cols, rows, cells: ["#..S", …] }         Raster, ein Zeichen je Zelle
     track   { points: [[x, z], …] }                    geschlossene Strecke in Fahrtrichtung
             + items, sections [{from, …}], colors {…}  falls das Schema sie anbietet

   Dazu arena.opts: benannte Zahlen (z.B. die Spielzeit), ebenfalls aus dem Schema;
   ein opt mit "options" wird als Auswahl angezeigt und speichert die Nummer. */

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const GAME = params.get("game") || "";
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const round = (v, step) => { const s = step || 0.01; return Math.round(Math.round(v / s) * s * 1000) / 1000; };
const copy = (v) => JSON.parse(JSON.stringify(v));

function toast(text, ms = 2800) {
  const t = $("toast");
  t.textContent = text; t.className = "toast show";
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.className = "toast"; }, ms);
}

/* ── Zustand ── */
let SCHEMA = { games: [] };
let LIMITS = { items: 120, grid: 48, points: 64 };
let BASE = "";
let spec = null;           // Eintrag des Minispiels aus dem Schema
let arena = null;          // die Karte in Arbeit (Form je nach spec.kind)
let currentName = "";
let savedState = "";
let history = [], historyAt = -1;
let arenas = [];
let busy = false;
let tool = "move";
let sel = -1;              // gewähltes Hindernis bzw. gewählter Wegpunkt
let snap = true;
let drag = null, hover = null;
let view = { W: 600, H: 600, s: 1, ox: 0, oy: 0 };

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
  no_arenas_dir: "Dieses Spiel kann keine Karten aus dem Arena-Editor laden.",
  arena_exists: "Eine Karte mit diesem Namen gibt es schon – bitte anders benennen.",
  too_many_arenas: "Dieses Spiel hat schon die Höchstzahl an Karten – bitte eine löschen.",
  bad_items: "Mit den Hindernissen stimmt etwas nicht.",
  bad_grid: "Das Raster ist nicht in Ordnung.",
  bad_track: "Die Strecke ist nicht in Ordnung (zu wenige Punkte oder zwei Punkte an derselben Stelle).",
  too_large: "Die Karte ist zu groß.",
  bad_sections: "Mit den Abschnitten der Strecke stimmt etwas nicht.",
  bad_colors: "Eine Farbe ist nicht in Ordnung.",
  bad_size: "Die Größe der Spielfläche ist nicht in Ordnung.",
};
const errorText = (e) => ERRORS[e && e.message] || "Hat nicht geklappt (" + ((e && e.message) || "Fehler") + ")";

function slugify(text) {
  return String(text || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
const specOf = (id) => SCHEMA.games.find((g) => g.id === id);
const range = (r, fallback) => Object.assign({ min: fallback, max: fallback, def: fallback }, typeof r === "number" ? { min: r, max: r, def: r } : r || {});

/* So hoch darf die Zeichenfläche werden, damit sie ganz ins Fenster passt. */
const roomY = () => Math.max(300, window.innerHeight - 250);

/* ── Feld mit Hindernissen ── */
const itemDef = (t) => (spec.items || []).find((d) => d.t === t);
const itemR = (it) => { const d = itemDef(it.t); return it.r != null ? it.r : d && d.r ? range(d.r, 0.5).def : (d && d.size) || 0.5; };
/* Äußerster Rand eines Hindernisses: Radius plus alles, was laut Schema dazuzählt (z.B. die Rampe). */
const itemReach = (it) => { const d = itemDef(it.t) || {}; return itemR(it) + (d.reach ? (it[d.reach] || 0) : 0); };
function newItem(t, x, z) {
  const d = itemDef(t), it = { t, x, z };
  if (d.r) it.r = range(d.r, 0.5).def;
  for (const p of d.props || []) it[p.key] = p.def;
  return it;
}
const Field = {
  empty() { return { kind: "field", radius: range(spec.radius, 8).def, items: [] }; },
  load(a) {
    const R = range(spec.radius, 8);
    const items = (Array.isArray(a.items) ? a.items : []).filter((it) => it && itemDef(it.t)).map((it) => {
      const d = itemDef(it.t), out = { t: it.t, x: +it.x || 0, z: +it.z || 0 };
      if (d.r) out.r = clamp(+it.r || range(d.r, 0.5).def, range(d.r).min, range(d.r).max);
      for (const p of d.props || []) out[p.key] = clamp(it[p.key] != null ? +it[p.key] : p.def, p.min, p.max);
      return out;
    });
    return { kind: "field", radius: clamp(+a.radius || R.def, R.min, R.max), items };
  },
  clean() { return { kind: "field", radius: arena.radius, items: arena.items.map((it) => Object.assign({}, it)) }; },
  tools() {
    return [["move", "✋ Auswählen", "Ein Hindernis antippen, um es zu wählen, und ziehen, um es zu verschieben. Unten lassen sich Größe und Lage genau einstellen."]]
      .concat((spec.items || []).map((d) => ["add:" + d.t, (d.ico ? d.ico + " " : "") + d.label, d.hint || "Auf das Feld tippen, um „" + d.label + "“ zu setzen – gleich weiterziehen, um die Stelle zu treffen."]))
      .concat([["erase", "🧽 Radierer", "Ein Hindernis antippen, um es zu entfernen."]]);
  },
  fit(w) {
    const W = clamp(Math.min(w, roomY()), 280, 640);
    view = { W, H: W, s: W / (arena.radius * 2.24), ox: W / 2, oy: W / 2 };
  },
  actions(host) {
    const R = range(spec.radius, 8);
    if (R.max > R.min) host.appendChild(slider("Größe des Feldes", arena.radius, R.min, R.max, 0.5, (v) => { arena.radius = v; fitZoom(); draw(); syncBar(); }, commit, spec.unit || ""));
    host.appendChild(checkbox("Einrasten", snap, (v) => { snap = v; }, "Hindernisse rasten auf halbe Schritte ein"));
    const clear = el("button", "btn small danger", "🗑 Feld leeren");
    clear.type = "button";
    clear.addEventListener("click", () => { if (arena.items.length && confirm("Alle Hindernisse entfernen?")) { arena.items = []; sel = -1; commit(); showEditor(); } });
    host.appendChild(clear);
  },
  at(x, z) {
    let best = -1, bd = Infinity;
    arena.items.forEach((it, i) => { const d = Math.hypot(it.x - x, it.z - z), r = Math.max(itemR(it), 12 / view.s); if (d <= r && d < bd) { bd = d; best = i; } });
    return best;
  },
  place(x, z) { const g = snap ? 0.5 : 0.05; return [round(x, g), round(z, g)]; },
  // Rand des Feldes greifen und ziehen = Größe ändern (nur mit „Auswählen“)
  edgeAt(x, z) {
    const R = range(spec.radius, 8);
    return tool === "move" && R.max > R.min && Math.abs(Math.hypot(x, z) - arena.radius) < 9 / view.s && Field.at(x, z) < 0 ? "r" : "";
  },
  resizeTo(h, x, z) {
    const R = range(spec.radius, 8), v = clamp(round(Math.hypot(x, z), 0.5), R.min, R.max);
    if (v === arena.radius) return false;
    arena.radius = v;
    return true;
  },
  down(x, z) {
    const i = Field.at(x, z);
    if (tool === "erase") { if (i < 0) return false; arena.items.splice(i, 1); sel = -1; return true; }
    if (tool.startsWith("add:")) {
      const t = tool.slice(4), d = itemDef(t), have = arena.items.filter((it) => it.t === t).length;
      if (d.max && have >= d.max) {
        if (d.max !== 1) { toast("Mehr als " + d.max + "× „" + d.label + "“ geht nicht."); return false; }
        arena.items = arena.items.filter((it) => it.t !== t);        // das Einzelstück umsetzen
      }
      if (arena.items.length >= LIMITS.items) { toast("Mehr Hindernisse gehen nicht."); return false; }
      const [px, pz] = Field.place(x, z);
      arena.items.push(newItem(t, px, pz));
      sel = arena.items.length - 1;
      drag = { item: sel, dx: 0, dz: 0, changed: true };
      return true;
    }
    sel = i;
    if (i >= 0) drag = { item: i, dx: arena.items[i].x - x, dz: arena.items[i].z - z, changed: false };
    showSelection();
    return false;
  },
  move(x, z) {
    if (!drag || drag.item == null) return false;
    const it = arena.items[drag.item], [px, pz] = Field.place(x + drag.dx, z + drag.dz);
    if (it.x === px && it.z === pz) return false;
    it.x = px; it.z = pz; drag.changed = true;
    return true;
  },
  problems() {
    const out = [];
    for (const d of spec.items || []) {
      const n = arena.items.filter((it) => it.t === d.t).length;
      if (d.min && n < d.min) out.push("Es fehlt: " + d.label + (d.min > 1 ? " (mindestens " + d.min + ")" : "") + ".");
      if (d.max && n > d.max) out.push("Zu viele: " + d.label + " (höchstens " + d.max + ").");
    }
    const outside = arena.items.filter((it) => Math.hypot(it.x, it.z) + itemR(it) > arena.radius + 0.01).length;
    if (outside) out.push(outside + (outside === 1 ? " Hindernis ragt" : " Hindernisse ragen") + " über den Rand des Feldes.");
    return out;
  },
  status(item) {
    item("Feld: " + arena.radius + " " + (spec.unit || "") + " Radius");
    for (const d of spec.items || []) item(d.label + ": " + arena.items.filter((it) => it.t === d.t).length + (d.max ? " / " + d.max : ""));
  },
  draw(g) {
    const { W, H, s, ox, oy } = view, R = arena.radius * s;
    g.fillStyle = css("--panel2"); g.beginPath(); g.arc(ox, oy, R, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(ox, oy, R, 0, 7); g.clip();
    g.fillStyle = css("--grid");
    for (let u = -Math.ceil(arena.radius); u <= Math.ceil(arena.radius); u++) { g.fillRect(ox + u * s, 0, 1, H); g.fillRect(0, oy + u * s, W, 1); }
    g.restore();
    g.strokeStyle = css("--gold"); g.lineWidth = 3; g.beginPath(); g.arc(ox, oy, R, 0, 7); g.stroke();
    if (range(spec.radius, 8).max > range(spec.radius, 8).min) areaKnobs(g, [[ox + R, oy], [ox, oy + R], [ox - R, oy], [ox, oy - R]]);
    g.textAlign = "center"; g.textBaseline = "middle";
    arena.items.forEach((it, i) => {
      const d = itemDef(it.t), x = ox + it.x * s, y = oy + it.z * s, r = Math.max(itemR(it) * s, 5), bad = Math.hypot(it.x, it.z) + itemR(it) > arena.radius + 0.01;
      if (d.reach && it[d.reach]) {
        g.setLineDash([5, 4]); g.strokeStyle = d.color || "#888"; g.lineWidth = 1.5;
        g.beginPath(); g.arc(x, y, itemReach(it) * s, 0, 7); g.stroke(); g.setLineDash([]);
      }
      g.globalAlpha = 0.8; g.fillStyle = d.color || "#888"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha = 1;
      g.lineWidth = i === sel ? 3 : 1.5; g.strokeStyle = bad ? css("--red") : i === sel ? css("--text") : "rgba(0,0,0,.5)"; g.stroke();
      if (d.ico && r >= 9) { g.font = Math.round(clamp(r * 1.1, 11, 26)) + "px system-ui"; g.fillStyle = "#fff"; g.fillText(d.ico, x, y + 1); }
    });
  },
  selection(host) {
    const it = arena.items[sel];
    if (!it) return "";
    const d = itemDef(it.t), lim = arena.radius;
    host.appendChild(numberField("Quer (x)", it.x, -lim, lim, 0.05, (v) => { it.x = v; }));
    host.appendChild(numberField("Längs (z)", it.z, -lim, lim, 0.05, (v) => { it.z = v; }));
    if (d.r && range(d.r).max > range(d.r).min) host.appendChild(slider(d.rLabel || "Größe", it.r, range(d.r).min, range(d.r).max, d.r.step || 0.05, (v) => { it.r = v; draw(); syncBar(); }, commit, spec.unit || ""));
    for (const p of d.props || []) host.appendChild(slider(p.label, it[p.key], p.min, p.max, p.step || 0.05, (v) => { it[p.key] = v; draw(); syncBar(); }, commit, p.unit || ""));
    const del = el("button", "btn small danger", "🗑 Entfernen");
    del.type = "button";
    del.addEventListener("click", removeSelected);
    host.appendChild(del);
    return (d.ico ? d.ico + " " : "") + d.label;
  },
  remove() { arena.items.splice(sel, 1); },
};

/* ── Raster ── */
const cellDef = (c) => (spec.cells || []).find((d) => d.c === c);
const floorChar = () => (spec.cells && spec.cells[0] ? spec.cells[0].c : ".");
function emptyRows(cols, rows) { return Array.from({ length: rows }, () => Array.from({ length: cols }, floorChar)); }
/* Irrgarten aus dicken Mauern: Gänge auf den ungeraden Zellen, Start in der Mitte,
   ein Ausgang in der Außenmauer. */
function mazeRows(cols, rows) {
  cols -= 1 - cols % 2; rows -= 1 - rows % 2;
  const wall = (spec.cells.find((d) => d.solid) || {}).c || "#", free = floorChar();
  const g = Array.from({ length: rows }, () => Array.from({ length: cols }, () => wall));
  const stack = [[1, 1]]; g[1][1] = free;
  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const next = [[-2, 0], [2, 0], [0, -2], [0, 2]].map(([dr, dc]) => [r + dr, c + dc, r + dr / 2, c + dc / 2])
      .filter(([nr, nc]) => nr > 0 && nc > 0 && nr < rows - 1 && nc < cols - 1 && g[nr][nc] === wall);
    if (!next.length) { stack.pop(); continue; }
    const [nr, nc, mr, mc] = next[Math.floor(Math.random() * next.length)];
    g[mr][mc] = free; g[nr][nc] = free; stack.push([nr, nc]);
  }
  const [from, to] = spec.reach || [];
  if (from) g[(rows >> 1) | 1][(cols >> 1) | 1] = from;
  if (to) {
    const doors = [];
    for (let c = 1; c < cols; c += 2) doors.push([0, c], [rows - 1, c]);
    for (let r = 1; r < rows; r += 2) doors.push([r, 0], [r, cols - 1]);
    const d = doors[Math.floor(Math.random() * doors.length)];
    g[d[0]][d[1]] = to;
  }
  return g;
}
function gridReachable() {
  const [from, to] = spec.reach || [];
  if (!from || !to) return true;
  const seen = new Set(), queue = [];
  arena.cells.forEach((row, r) => row.forEach((c, i) => { if (c === from) { queue.push([r, i]); seen.add(r + "," + i); } }));
  while (queue.length) {
    const [r, c] = queue.shift();
    if (arena.cells[r][c] === to) return true;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc, k = nr + "," + nc;
      if (nr < 0 || nc < 0 || nr >= arena.rows || nc >= arena.cols || seen.has(k)) continue;
      if ((cellDef(arena.cells[nr][nc]) || {}).solid) continue;
      seen.add(k); queue.push([nr, nc]);
    }
  }
  return false;
}
const Grid = {
  empty() {
    const cols = range(spec.cols, 12).def, rows = range(spec.rows, 12).def;
    return { kind: "grid", cols, rows, cells: emptyRows(cols, rows) };
  },
  random() {
    const cells = mazeRows(range(spec.cols, 12).def, range(spec.rows, 12).def);
    return { kind: "grid", cols: cells[0].length, rows: cells.length, cells };
  },
  load(a) {
    const cols = clamp(a.cols | 0, 2, LIMITS.grid), rows = clamp(a.rows | 0, 2, LIMITS.grid);
    const cells = emptyRows(cols, rows);
    (Array.isArray(a.cells) ? a.cells : []).slice(0, rows).forEach((row, r) => { for (let c = 0; c < cols && c < String(row).length; c++) if (cellDef(row[c])) cells[r][c] = row[c]; });
    return { kind: "grid", cols, rows, cells };
  },
  clean() { return { kind: "grid", cols: arena.cols, rows: arena.rows, cells: arena.cells.map((r) => r.join("")) }; },
  tools() {
    return (spec.cells || []).map((d) => ["c:" + d.c, (d.ico ? d.ico + " " : "") + d.label, d.hint || (d.max === 1 ? "Eine Zelle antippen: dort liegt „" + d.label + "“ (es gibt nur eine)." : "Zellen antippen oder mit gedrücktem Finger darüberziehen."), d.color]);
  },
  fit(w) {
    const cell = clamp(Math.floor(Math.min(w / (arena.cols + 1), roomY() / (arena.rows + 1))), 10, 30);
    view = { W: (arena.cols + 1) * cell, H: (arena.rows + 1) * cell, s: cell, ox: 0, oy: 0 };   // eine Zelle Rand zum Größerziehen
  },
  // Rechte/untere Kante (oder die Ecke) greifen und ziehen = Spalten/Zeilen ändern
  edgeAt(x, z) {
    const ex = x > arena.cols - 0.2 && x < arena.cols + 0.9 && z < arena.rows + 0.9, ez = z > arena.rows - 0.2 && z < arena.rows + 0.9 && x < arena.cols + 0.9;
    return ex && ez ? "xz" : ex ? "x" : ez ? "z" : "";
  },
  resizeTo(h, x, z) {
    const C = range(spec.cols, 12), R = range(spec.rows, 12);
    const cols = h.includes("x") ? clamp(Math.round(x), Math.max(2, C.min), Math.min(C.max, LIMITS.grid)) : arena.cols;
    const rows = h.includes("z") ? clamp(Math.round(z), Math.max(2, R.min), Math.min(R.max, LIMITS.grid)) : arena.rows;
    if (cols === arena.cols && rows === arena.rows) return false;
    Grid.resize(cols, rows);
    return true;
  },
  resize(cols, rows) {
    const cells = emptyRows(cols, rows);
    for (let r = 0; r < Math.min(rows, arena.rows); r++) for (let c = 0; c < Math.min(cols, arena.cols); c++) cells[r][c] = arena.cells[r][c];
    arena.cols = cols; arena.rows = rows; arena.cells = cells;
  },
  actions(host) {
    const C = range(spec.cols, 12), R = range(spec.rows, 12);
    const size = (label, cur, lim, set) => {
      const f = el("label", "check", label + " "), i = el("input", "num");
      i.type = "number"; i.min = lim.min; i.max = lim.max; i.value = cur; i.dataset.size = label;
      i.addEventListener("change", () => { const v = clamp(Math.round(+i.value || cur), lim.min, lim.max); i.value = v; set(v); fitZoom(); commit(); draw(); syncBar(); });
      f.appendChild(i); host.appendChild(f);
    };
    size("Breite", arena.cols, C, (v) => Grid.resize(v, arena.rows));
    size("Höhe", arena.rows, R, (v) => Grid.resize(arena.cols, v));
    const solid = (spec.cells || []).find((d) => d.solid);
    if (solid) {
      const b = el("button", "btn small", "▣ Rand ummauern");
      b.type = "button";
      b.addEventListener("click", () => {
        const keep = (c) => (cellDef(c) || {}).max === 1 || (spec.reach || []).includes(c);
        arena.cells.forEach((row, r) => row.forEach((c, i) => { if ((r === 0 || i === 0 || r === arena.rows - 1 || i === arena.cols - 1) && !keep(c)) row[i] = solid.c; }));
        commit(); draw(); syncBar();
      });
      host.appendChild(b);
    }
    if (spec.generator === "maze") {
      const b = el("button", "btn small", "🎲 Irrgarten würfeln");
      b.type = "button";
      b.addEventListener("click", () => { const cells = mazeRows(arena.cols, arena.rows); arena.cols = cells[0].length; arena.rows = cells.length; arena.cells = cells; fitZoom(); commit(); showEditor(); });
      host.appendChild(b);
    }
    const clear = el("button", "btn small danger", "🗑 Leeren");
    clear.type = "button";
    clear.addEventListener("click", () => { if (confirm("Das ganze Raster leeren?")) { arena.cells = emptyRows(arena.cols, arena.rows); commit(); draw(); syncBar(); } });
    host.appendChild(clear);
  },
  paint(x, z) {
    const c = clamp(Math.floor(x), 0, arena.cols - 1), r = clamp(Math.floor(z), 0, arena.rows - 1), ch = tool.slice(2), d = cellDef(ch);
    if (!d || arena.cells[r][c] === ch) return false;
    if (d.max === 1) arena.cells.forEach((row) => row.forEach((v, i) => { if (v === ch) row[i] = floorChar(); }));
    arena.cells[r][c] = ch;
    return true;
  },
  down(x, z) { drag = { paint: true, changed: Grid.paint(x, z) }; return drag.changed; },
  move(x, z) { if (!drag || !drag.paint) return false; const ch = Grid.paint(x, z); if (ch) drag.changed = true; return ch; },
  problems() {
    const out = [], count = {};
    arena.cells.forEach((row) => row.forEach((c) => { count[c] = (count[c] || 0) + 1; }));
    for (const d of spec.cells || []) {
      const n = count[d.c] || 0;
      if (d.min && n < d.min) out.push("Es fehlt: " + d.label + ".");
      if (d.max && n > d.max) out.push("Zu viele: " + d.label + " (höchstens " + d.max + ").");
    }
    if (!out.length && !gridReachable()) out.push("Vom " + cellDef(spec.reach[0]).label + " führt kein Weg zum " + cellDef(spec.reach[1]).label + ".");
    return out;
  },
  status(item) {
    item("Raster: " + arena.cols + " × " + arena.rows);
    const count = {};
    arena.cells.forEach((row) => row.forEach((c) => { count[c] = (count[c] || 0) + 1; }));
    for (const d of (spec.cells || []).slice(1)) item(d.label + ": " + (count[d.c] || 0));
    if (spec.reach && gridReachable() && count[spec.reach[0]] && count[spec.reach[1]]) item("✓ " + cellDef(spec.reach[1]).label + " erreichbar", "ok");
  },
  draw(g) {
    const { W, H, s } = view;
    g.textAlign = "center"; g.textBaseline = "middle";
    arena.cells.forEach((row, r) => row.forEach((c, i) => {
      const d = cellDef(c);
      if (!d || c === floorChar()) return;
      g.fillStyle = d.color || "#777"; g.fillRect(i * s, r * s, s, s);
      if (d.ico && s >= 14) { g.font = Math.round(s * 0.62) + "px system-ui"; g.fillStyle = "#fff"; g.fillText(d.ico, i * s + s / 2, r * s + s / 2 + 1); }
    }));
    g.fillStyle = css("--grid");
    for (let c = 0; c <= arena.cols; c++) g.fillRect(c * s, 0, 1, arena.rows * s);
    for (let r = 0; r <= arena.rows; r++) g.fillRect(0, r * s, arena.cols * s, 1);
    g.strokeStyle = css("--gold"); g.lineWidth = 2; g.strokeRect(1, 1, arena.cols * s - 1, arena.rows * s - 1);
    areaKnobs(g, [[arena.cols * s, arena.rows * s / 2], [arena.cols * s / 2, arena.rows * s], [arena.cols * s, arena.rows * s]]);
    if (hover) { g.strokeStyle = css("--text"); g.globalAlpha = 0.7; g.lineWidth = 1.5; g.strokeRect(Math.floor(hover[0]) * s + 1, Math.floor(hover[1]) * s + 1, s - 2, s - 2); g.globalAlpha = 1; }
  },
};

/* ── Strecke ── */
/* Spielfläche: fest aus spec.bounds – oder, wenn das Schema spec.area anbietet, je Strecke
   (arena.size {w, h}, Ränder um spec.area.margin eingerückt) und am Rand ziehbar. */
const areaSpec = () => spec.area || null;
const areaSize = () => (arena && arena.kind === "track" && arena.size) || { w: range(areaSpec().w, 2400).def, h: range(areaSpec().h, 1600).def };
const bounds = () => {
  if (areaSpec()) { const m = areaSpec().margin || 0, z = areaSize(); return { x: [m, z.w - m], z: [m, z.h - m] }; }
  const b = spec.bounds || {}; return { x: b.x || [-30, 30], z: b.z || [-30, 30] };
};
/* Griffe am Rand der Spielfläche */
function areaKnobs(g, list) {
  g.fillStyle = css("--gold"); g.strokeStyle = css("--panel"); g.lineWidth = 2;
  for (const [x, y] of list) { g.beginPath(); g.rect(x - 6, y - 6, 12, 12); g.fill(); g.stroke(); }
}
const trackStep = () => (snap ? spec.snap || 0.5 : (spec.snap || 0.5) / 10);
const cr = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); };
/* Die Mittellinie als dichte Punktfolge; seg = Nummer des Wegpunkts, hinter dem der Punkt liegt. */
function samples(pts) {
  const n = pts.length, out = [];
  if (n < 2) return out;
  if (spec.curve === "line") {
    const stepLen = Math.max((spec.width || 6) / 3, 1e-6);
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / stepLen));
      for (let j = 0; j < k; j++) out.push({ x: a[0] + (b[0] - a[0]) * j / k, z: a[1] + (b[1] - a[1]) * j / k, seg: i });
    }
    return out;
  }
  if (n < 3) return pts.map((p, i) => ({ x: p[0], z: p[1], seg: i }));
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n], d = pts[(i + 2) % n];
    for (let j = 0; j < 12; j++) out.push({ x: cr(a[0], b[0], c[0], d[0], j / 12), z: cr(a[1], b[1], c[1], d[1], j / 12), seg: i });
  }
  return out;
}
/* Stellen, an denen sich zwei verschiedene Abschnitte der Strecke näher kommen als erlaubt. */
function tooClose(P) {
  const clear = spec.clear || 0, hits = [];
  if (!clear || P.length < 4) return hits;
  const m = P.length, arc = [0], win = clear * 2;
  let tot = 0;
  for (let i = 0; i < m; i++) { const b = P[(i + 1) % m]; tot += Math.hypot(b.x - P[i].x, b.z - P[i].z); arc.push(tot); }
  for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
    const d = arc[j] - arc[i];
    if (Math.min(d, tot - d) <= win) continue;
    if ((P[j].x - P[i].x) ** 2 + (P[j].z - P[i].z) ** 2 < clear * clear) hits.push(P[i]);
  }
  return hits;
}
function randomTrack() {
  const b = bounds(), cx = (b.x[0] + b.x[1]) / 2, cz = (b.z[0] + b.z[1]) / 2, hx = (b.x[1] - b.x[0]) / 2, hz = (b.z[1] - b.z[0]) / 2;
  const n = 8 + Math.floor(Math.random() * 3), pts = [], step = spec.snap || 0.5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.5, r = 0.52 + Math.random() * 0.36;
    pts.push([round(cx + Math.sin(a) * hx * r, step), round(cz + Math.cos(a) * hz * r, step)]);
  }
  return pts;
}
const secProps = () => (spec.sections && spec.sections.props) || [];
const secZero = () => Object.fromEntries(secProps().map((p) => [p.key, 0]));
const secIsZero = (o) => !o || secProps().every((p) => !o[p.key]);
/* Abschnitte → Werte je Teilstück (Wegpunkt i → i+1), null = wie die Strecke */
function segExpand() {
  const n = arena.points.length, out = new Array(n).fill(null), list = (arena.sections || []).slice().sort((a, b) => a.from - b.from);
  let cur = null, k = 0;
  for (let i = 0; i < n; i++) {
    while (k < list.length && list[k].from <= i) {
      const q = list[k++];
      cur = secIsZero(q) ? null : Object.assign(secZero(), ...secProps().map((p) => ({ [p.key]: q[p.key] || 0 })));
    }
    out[i] = cur;
  }
  return out;
}
function segCompress(arr) {
  const out = [], same = (a, b) => (secIsZero(a) && secIsZero(b)) || (!!a && !!b && secProps().every((p) => (a[p.key] || 0) === (b[p.key] || 0)));
  let prev = null;
  arr.forEach((cur, i) => { if (!same(cur, prev)) out.push(Object.assign({ from: i }, secZero(), cur || {})); prev = cur; });
  return out;
}
/* Wegpunkte umbauen und die Abschnitte dabei mitnehmen */
function withSegs(fn) {
  if (!spec.sections) { fn(null); return; }
  const arr = segExpand();
  fn(arr);
  arena.sections = segCompress(arr);
}
const OBJ = 1000;                 // sel ≥ OBJ: gewähltes Objekt (OBJ + Nummer), sonst Wegpunkt
const isObj = () => sel >= OBJ;
function loadItems(list) {
  return (Array.isArray(list) ? list : []).filter((it) => it && itemDef(it.t)).map((it) => {
    const d = itemDef(it.t), out = { t: it.t, x: +it.x || 0, z: +it.z || 0 };
    if (d.r) out.r = clamp(+it.r || range(d.r, 0.5).def, range(d.r).min, range(d.r).max);
    for (const p of d.props || []) out[p.key] = clamp(it[p.key] != null ? +it[p.key] : p.def, p.min, p.max);
    return out;
  });
}
function optLabel(o, v) { return o.options ? o.options[v] || String(v) : String(v); }
/* Farbe/Breite der Fahrbahn je Teilstück für die Zeichnung */
function roadLook(seg) {
  const co = spec.colorOpt && (spec.opts || []).find((o) => o.key === spec.colorOpt);
  const sc = spec.sections && spec.sections.color && secProps().find((p) => p.key === spec.sections.color);
  let color = co && co.colors ? co.colors[arena.opts[co.key]] : null;
  if (sc && seg && seg[sc.key] && sc.colors) color = sc.colors[seg[sc.key]] || color;
  let width = spec.widthOpt && arena.opts[spec.widthOpt] ? arena.opts[spec.widthOpt] : spec.width || 6;
  const sw = spec.sections && spec.sections.width;
  if (sw && seg && seg[sw]) width = seg[sw];
  return { color: color || spec.road || "#3a3350", width };
}

const Track = {
  extras(a, src) {
    if (spec.items) a.items = loadItems(src && src.items);
    if (spec.sections) a.sections = (Array.isArray(src && src.sections) ? src.sections : []).filter((q) => q && Number.isInteger(q.from) && q.from >= 0 && q.from < a.points.length)
      .map((q) => Object.assign({ from: q.from }, ...secProps().map((p) => ({ [p.key]: clamp(+q[p.key] || 0, p.options ? 0 : p.min, p.options ? p.options.length - 1 : p.max) }))));
    if (spec.area) {
      const W = range(spec.area.w, 2400), H = range(spec.area.h, 1600), z = src && src.size;
      a.size = { w: clamp(z && +z.w || W.def, W.min, W.max), h: clamp(z && +z.h || H.def, H.min, H.max) };
    }
    if (spec.colors) {
      a.colors = {};
      for (const c of spec.colors) { const v = src && src.colors && src.colors[c.key]; if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) a.colors[c.key] = v.toLowerCase(); }
    }
    return a;
  },
  empty() {
    const b = bounds(), cx = (b.x[0] + b.x[1]) / 2, cz = (b.z[0] + b.z[1]) / 2, hx = (b.x[1] - b.x[0]) * 0.32, hz = (b.z[1] - b.z[0]) * 0.32, n = Math.max(6, range(spec.points, 4).min), step = spec.snap || 0.5;
    return Track.extras({ kind: "track", points: Array.from({ length: n }, (_, i) => [round(cx + Math.sin(i / n * Math.PI * 2) * hx, step), round(cz - Math.cos(i / n * Math.PI * 2) * hz, step)]) });
  },
  random() { return Track.extras({ kind: "track", points: randomTrack() }); },
  load(a) { return Track.extras({ kind: "track", points: (Array.isArray(a.points) ? a.points : []).filter((p) => Array.isArray(p) && p.length === 2).map((p) => [+p[0] || 0, +p[1] || 0]) }, a); },
  clean() {
    const out = { kind: "track", points: arena.points.map((p) => [p[0], p[1]]) };
    if (spec.items) out.items = arena.items.map((it) => Object.assign({}, it));
    if (spec.sections) out.sections = segCompress(segExpand());
    if (spec.colors) out.colors = Object.assign({}, arena.colors);
    if (spec.area) out.size = Object.assign({}, areaSize());
    return out;
  },
  tools() {
    const objs = spec.items && spec.items.length;
    return [
      ["move", objs ? "✋ Auswählen & ziehen" : "✋ Punkte ziehen", "Wegpunkte" + (objs ? " und Objekte" : "") + " antippen, um sie zu wählen, und ziehen, um sie zu verschieben. Die Strecke ist eine geschlossene Schleife; 🏁 ist der Start, die Pfeile zeigen die Fahrtrichtung." + (spec.sections ? " Einen Wegpunkt wählen, um ab dort einen eigenen Abschnitt einzustellen." : "")],
      ["add", "＋ Punkt einfügen", "Auf oder neben die Strecke tippen: dort entsteht ein neuer Wegpunkt im nächstgelegenen Abschnitt."],
    ].concat((spec.items || []).map((d) => ["add:" + d.t, (d.ico ? d.ico + " " : "") + d.label, d.hint || "Auf die Karte tippen, um „" + d.label + "“ zu setzen – gleich weiterziehen, um die Stelle zu treffen."]))
      .concat([["erase", "🧽 Löschen", "Einen Wegpunkt" + (objs ? " oder ein Objekt" : "") + " antippen, um ihn zu entfernen."]]);
  },
  fit(w) {
    if (areaSpec()) {
      // ganze Spielfläche plus etwas Luft rechts/unten, um sie größer zu ziehen
      const z = areaSize(), bw = z.w * 1.15, bh = z.h * 1.15, W = clamp(Math.min(w, roomY() * bw / bh), 280, 900), s = W / bw;
      view = { W, H: Math.round(bh * s), s, ox: 0, oy: 0 };
      return;
    }
    const b = bounds(), bw = b.x[1] - b.x[0], bh = b.z[1] - b.z[0], W = clamp(Math.min(w, roomY() * bw / bh), 280, 900), s = W / bw;
    view = { W, H: Math.round(bh * s), s, ox: -b.x[0] * s, oy: -b.z[0] * s };
  },
  // Rechten/unteren Rand der Spielfläche (oder die Ecke) greifen und ziehen
  edgeAt(x, z) {
    if (!areaSpec() || tool !== "move" || Track.at(x, z) >= 0 || Track.objAt(x, z) >= 0) return "";
    const a = areaSize(), t = 10 / view.s, ex = Math.abs(x - a.w) < t && z < a.h + t, ez = Math.abs(z - a.h) < t && x < a.w + t;
    return ex && ez ? "xz" : ex ? "x" : ez ? "z" : "";
  },
  resizeTo(h, x, z) {
    const A = areaSpec(), W = range(A.w, 2400), H = range(A.h, 1600), m = A.margin || 0, step = A.step || 50, cur = areaSize();
    // nicht kleiner, als Wegpunkte und Objekte es zulassen
    const need = (k) => Math.max(0, ...arena.points.map((p) => p[k]), ...(arena.items || []).map((it) => (k ? it.z : it.x) + itemR(it))) + m;
    const w = h.includes("x") ? clamp(Math.round(x / step) * step, Math.max(W.min, need(0)), W.max) : cur.w;
    const hh = h.includes("z") ? clamp(Math.round(z / step) * step, Math.max(H.min, need(1)), H.max) : cur.h;
    if (w === cur.w && hh === cur.h) return false;
    arena.size = { w, h: hh };
    return true;
  },
  actions(host) {
    const btn = (label, title, fn) => { const b = el("button", "btn small", label); b.type = "button"; b.title = title; b.addEventListener("click", fn); host.appendChild(b); return b; };
    btn("⇄ Richtung umkehren", "Es wird andersherum gefahren", () => {
      withSegs((arr) => {
        const n = arena.points.length;
        if (arr) { const old = arr.slice(); for (let k = 0; k < n; k++) arr[k] = old[(n - k - 1 + n) % n]; }
        arena.points = [arena.points[0]].concat(arena.points.slice(1).reverse());
      });
      sel = -1; commit(); showEditor();
    });
    btn("🏁 Start hierher", "Der gewählte Wegpunkt wird zum Start", () => {
      if (sel <= 0 || isObj()) { toast(sel === 0 ? "Hier ist der Start schon." : "Wähle erst einen Wegpunkt."); return; }
      withSegs((arr) => {
        if (arr) { const r = arr.slice(sel).concat(arr.slice(0, sel)); arr.splice(0, arr.length, ...r); }
        arena.points = arena.points.slice(sel).concat(arena.points.slice(0, sel));
      });
      sel = 0; commit(); showEditor();
    });
    btn("🎲 Würfeln", "Eine zufällige Strecke als Ausgangspunkt", () => { if (!confirm("Die Strecke durch eine ausgewürfelte ersetzen?")) return; arena.points = randomTrack(); if (spec.sections) arena.sections = []; sel = -1; commit(); showEditor(); });
    if (spec.items && spec.items.length) {
      const clear = btn("🗑 Objekte entfernen", "Alle gesetzten Objekte von der Karte nehmen", () => { if (arena.items.length && confirm("Alle Objekte entfernen?")) { arena.items = []; sel = -1; commit(); showEditor(); } });
      clear.classList.add("danger");
    }
    host.appendChild(checkbox("Einrasten", snap, (v) => { snap = v; }, "Wegpunkte und Objekte rasten ein"));
  },
  at(x, z) {
    let best = -1, bd = Infinity;
    arena.points.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d <= 14 / view.s && d < bd) { bd = d; best = i; } });
    return best;
  },
  objAt(x, z) {
    let best = -1, bd = Infinity;
    (arena.items || []).forEach((it, i) => { const d = Math.hypot(it.x - x, it.z - z), r = Math.max(itemR(it), 12 / view.s); if (d <= r && d < bd) { bd = d; best = i; } });
    return best;
  },
  place(x, z) { const b = bounds(), g = trackStep(); return [clamp(round(x, g), b.x[0], b.x[1]), clamp(round(z, g), b.z[0], b.z[1])]; },
  down(x, z) {
    const i = Track.at(x, z), o = i < 0 ? Track.objAt(x, z) : -1, P = range(spec.points, 4);
    if (tool === "erase") {
      if (o >= 0) { arena.items.splice(o, 1); sel = -1; return true; }
      if (i < 0) return false;
      if (arena.points.length <= Math.max(3, P.min)) { toast("Weniger Wegpunkte gehen nicht."); return false; }
      withSegs((arr) => { if (arr) arr.splice(i, 1); arena.points.splice(i, 1); });
      sel = -1;
      return true;
    }
    if (tool.startsWith("add:")) {
      const t = tool.slice(4), d = itemDef(t), have = arena.items.filter((it) => it.t === t).length;
      if (d.max && have >= d.max) {
        if (d.max !== 1) { toast("Mehr als " + d.max + "× „" + d.label + "“ geht nicht."); return false; }
        arena.items = arena.items.filter((it) => it.t !== t);
      }
      if (arena.items.length >= LIMITS.items) { toast("Mehr Objekte gehen nicht."); return false; }
      const [px, pz] = Track.place(x, z);
      arena.items.push(newItem(t, px, pz));
      sel = OBJ + arena.items.length - 1;
      drag = { item: arena.items.length - 1, dx: 0, dz: 0, changed: true };
      return true;
    }
    if (tool === "add" && i < 0) {
      if (arena.points.length >= Math.min(P.max, LIMITS.points)) { toast("Mehr Wegpunkte gehen nicht."); return false; }
      let seg = arena.points.length - 1, bd = Infinity;
      for (const q of samples(arena.points)) { const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; seg = q.seg; } }
      const p = Track.place(x, z);
      if (arena.points.some((q) => q[0] === p[0] && q[1] === p[1])) return false;
      withSegs((arr) => { if (arr) arr.splice(seg + 1, 0, arr[seg]); arena.points.splice(seg + 1, 0, p); });
      sel = seg + 1;
      drag = { point: sel, dx: 0, dz: 0, changed: true };
      return true;
    }
    if (i >= 0) { sel = i; drag = { point: i, dx: arena.points[i][0] - x, dz: arena.points[i][1] - z, changed: false }; }
    else if (o >= 0) { sel = OBJ + o; drag = { item: o, dx: arena.items[o].x - x, dz: arena.items[o].z - z, changed: false }; }
    else sel = -1;
    showSelection();
    return false;
  },
  move(x, z) {
    if (!drag) return false;
    if (drag.item != null) {
      const it = arena.items[drag.item], [px, pz] = Track.place(x + drag.dx, z + drag.dz);
      if (it.x === px && it.z === pz) return false;
      it.x = px; it.z = pz; drag.changed = true;
      return true;
    }
    if (drag.point == null) return false;
    const p = arena.points[drag.point], q = Track.place(x + drag.dx, z + drag.dz);
    if ((p[0] === q[0] && p[1] === q[1]) || arena.points.some((o) => o !== p && o[0] === q[0] && o[1] === q[1])) return false;
    p[0] = q[0]; p[1] = q[1]; drag.changed = true;
    return true;
  },
  problems() {
    const out = [], P = range(spec.points, 4), n = arena.points.length;
    if (n < Math.max(3, P.min)) out.push("Die Strecke braucht mindestens " + Math.max(3, P.min) + " Wegpunkte.");
    if (n > P.max) out.push("Zu viele Wegpunkte (höchstens " + P.max + ").");
    if (spec.clearBlock && tooClose(samples(arena.points)).length) out.push("Die Strecke kommt sich selbst zu nah – die rot markierten Stellen auseinanderziehen.");
    for (const d of spec.items || []) {
      const c = arena.items.filter((it) => it.t === d.t).length;
      if (d.min && c < d.min) out.push("Es fehlt: " + d.label + (d.min > 1 ? " (mindestens " + d.min + ")" : "") + ".");
      if (d.max && c > d.max) out.push("Zu viele: " + d.label + " (höchstens " + d.max + ").");
    }
    return out;
  },
  status(item) {
    const P = samples(arena.points);
    let len = 0;
    for (let i = 0; i < P.length; i++) { const b = P[(i + 1) % P.length]; len += Math.hypot(b.x - P[i].x, b.z - P[i].z); }
    if (areaSpec()) item("Spielfläche: " + areaSize().w + " × " + areaSize().h);
    item("Wegpunkte: " + arena.points.length);
    item("Länge: " + Math.round(len) + (spec.unit ? " " + spec.unit : ""));
    if (spec.sections) item((spec.sections.label || "Abschnitt") + "e: " + segCompress(segExpand()).length);
    for (const d of spec.items || []) { const c = arena.items.filter((it) => it.t === d.t).length; if (c) item((d.ico ? d.ico + " " : "") + d.label + ": " + c + (d.max ? " / " + d.max : "")); }
    if (spec.clear && !spec.clearBlock && tooClose(P).length) item("⚠ Die Strecke kommt sich selbst sehr nah (rot markiert).", "bad");
  },
  draw(g) {
    const { W, H, s, ox, oy } = view, X = (x) => ox + x * s, Y = (z) => oy + z * s, P = samples(arena.points), pts = arena.points;
    g.fillStyle = css("--grid");
    const b = bounds(), unit = (spec.snap || 0.5) * (spec.gridEvery || 10);
    for (let x = Math.ceil(b.x[0] / unit) * unit; x <= b.x[1]; x += unit) g.fillRect(X(x), 0, 1, H);
    for (let z = Math.ceil(b.z[0] / unit) * unit; z <= b.z[1]; z += unit) g.fillRect(0, Y(z), W, 1);
    if (areaSpec()) {
      const a = areaSize();
      g.strokeStyle = css("--gold"); g.lineWidth = 2; g.strokeRect(X(0) + 1, Y(0) + 1, a.w * s - 2, a.h * s - 2);
      g.setLineDash([4, 6]); g.strokeStyle = css("--muted"); g.lineWidth = 1; g.strokeRect(X(b.x[0]), Y(b.z[0]), (b.x[1] - b.x[0]) * s, (b.z[1] - b.z[0]) * s); g.setLineDash([]);
      areaKnobs(g, [[X(a.w), Y(a.h / 2)], [X(a.w / 2), Y(a.h)], [X(a.w), Y(a.h)]]);
    }
    if (P.length > 1) {
      const segs = spec.sections ? segExpand() : [], look = P.map((q) => roadLook(segs[q.seg]));
      const piece = (i) => { const a = P[i], c = P[(i + 1) % P.length]; g.beginPath(); g.moveTo(X(a.x), Y(a.z)); g.lineTo(X(c.x), Y(c.z)); };
      g.lineJoin = "round"; g.lineCap = "round";
      for (let i = 0; i < P.length; i++) { piece(i); g.strokeStyle = spec.edge || "#b14dff"; g.lineWidth = look[i].width * s + 4; g.stroke(); }
      for (let i = 0; i < P.length; i++) { piece(i); g.strokeStyle = look[i].color; g.lineWidth = look[i].width * s; g.stroke(); }
      // Grenze zwischen zwei Abschnitten
      if (spec.sections) for (const q of segCompress(segs)) {
        const a = pts[q.from], c = pts[(q.from + 1) % pts.length];
        if (!a || !c) continue;
        const L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L, hw = roadLook(segs[q.from]).width / 2 + 6;
        g.strokeStyle = css("--gold"); g.lineWidth = 3;
        g.beginPath(); g.moveTo(X(a[0] + nx * hw), Y(a[1] + nz * hw)); g.lineTo(X(a[0] - nx * hw), Y(a[1] - nz * hw)); g.stroke();
      }
      g.beginPath(); P.forEach((q, i) => (i ? g.lineTo(X(q.x), Y(q.z)) : g.moveTo(X(q.x), Y(q.z)))); g.closePath();
      g.setLineDash([6, 8]); g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1.5; g.stroke(); g.setLineDash([]);
      const every = Math.max(4, Math.round(P.length / Math.max(8, pts.length * 2)));
      g.fillStyle = "rgba(255,255,255,.8)";
      for (let i = Math.floor(every / 2); i < P.length; i += every) {
        const a = P[i], c = P[(i + 1) % P.length], ang = Math.atan2(c.z - a.z, c.x - a.x), k = 6;
        g.save(); g.translate(X(a.x), Y(a.z)); g.rotate(ang);
        g.beginPath(); g.moveTo(k, 0); g.lineTo(-k * 0.7, k * 0.8); g.lineTo(-k * 0.7, -k * 0.8); g.fill(); g.restore();
      }
      // Startlinie quer zur Fahrtrichtung, dahinter die Startaufstellung
      const a = P[0], c = P[1], L = Math.hypot(c.x - a.x, c.z - a.z) || 1, dx = (c.x - a.x) / L, dz = (c.z - a.z) / L, nx = -dz, nz = dx, hw = look[0].width / 2;
      g.strokeStyle = "#fff"; g.lineWidth = 4; g.setLineDash([5, 5]);
      g.beginPath(); g.moveTo(X(a.x + nx * hw), Y(a.z + nz * hw)); g.lineTo(X(a.x - nx * hw), Y(a.z - nz * hw)); g.stroke(); g.setLineDash([]);
      const sg = spec.startGrid;
      if (sg) {
        const per = clamp(Math.round(arena.opts[sg.perRow] || sg.perRowDef || 2), 1, 4), gap = arena.opts[sg.gap] || sg.gapDef || 78;
        g.fillStyle = "rgba(255,255,255,.55)";
        for (let k = 0; k < (sg.count || 8); k++) {
          const row = Math.floor(k / per), col = k % per;
          const lat = per > 1 ? (col - (per - 1) / 2) * Math.min(sg.lateral || 84, (hw * 2 - 50) / (per - 1)) : 0, back = (sg.first || 70) + row * gap;
          const px = a.x + nx * lat - dx * back, pz = a.z + nz * lat - dz * back;
          g.save(); g.translate(X(px), Y(pz)); g.rotate(Math.atan2(dz, dx)); g.fillRect(-(sg.len || 50) * s / 2, -(sg.wid || 30) * s / 2, (sg.len || 50) * s, (sg.wid || 30) * s); g.restore();
        }
      }
      g.fillStyle = css("--red");
      for (const q of tooClose(P)) { g.beginPath(); g.arc(X(q.x), Y(q.z), 4, 0, 7); g.fill(); }
    }
    g.textAlign = "center"; g.textBaseline = "middle";
    (arena.items || []).forEach((it, i) => {
      const d = itemDef(it.t), x = X(it.x), y = Y(it.z), r = Math.max(itemR(it) * s, 5), on = sel === OBJ + i;
      g.globalAlpha = 0.85; g.fillStyle = d.color || "#888"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha = 1;
      g.lineWidth = on ? 3 : 1.5; g.strokeStyle = on ? css("--text") : "rgba(0,0,0,.5)"; g.stroke();
      if (d.ico) { g.font = Math.round(clamp(r * 1.1, 11, 22)) + "px system-ui"; g.fillStyle = "#fff"; g.fillText(d.ico, x, y + 1); }
    });
    pts.forEach((p, i) => {
      g.beginPath(); g.arc(X(p[0]), Y(p[1]), i === sel ? 10 : 8, 0, 7);
      g.fillStyle = i === 0 ? "#e6b23a" : css("--panel"); g.fill();
      g.lineWidth = i === sel ? 3 : 2; g.strokeStyle = i === sel ? css("--text") : css("--gold"); g.stroke();
      g.fillStyle = i === 0 ? "#10131a" : css("--text"); g.font = "700 10px system-ui";
      g.fillText(i === 0 ? "🏁" : String(i + 1), X(p[0]), Y(p[1]) + 1);
    });
  },
  selection(host) {
    const b = bounds(), step = (spec.snap || 0.5) / 10;
    if (isObj()) {
      const it = arena.items[sel - OBJ];
      if (!it) return "";
      const d = itemDef(it.t);
      host.appendChild(numberField("Quer (x)", it.x, b.x[0], b.x[1], step, (v) => { it.x = v; }));
      host.appendChild(numberField("Längs (z)", it.z, b.z[0], b.z[1], step, (v) => { it.z = v; }));
      if (d.r && range(d.r).max > range(d.r).min) host.appendChild(slider(d.rLabel || "Größe", it.r, range(d.r).min, range(d.r).max, d.r.step || 0.05, (v) => { it.r = v; draw(); syncBar(); }, commit, spec.unit || ""));
      for (const p of d.props || []) host.appendChild(slider(p.label, it[p.key], p.min, p.max, p.step || 0.05, (v) => { it[p.key] = v; draw(); syncBar(); }, commit, p.unit || ""));
      const del = el("button", "btn small danger", "🗑 Entfernen");
      del.type = "button";
      del.addEventListener("click", removeSelected);
      host.appendChild(del);
      return (d.ico ? d.ico + " " : "") + d.label;
    }
    const p = arena.points[sel];
    if (!p) return "";
    host.appendChild(numberField("Quer (x)", p[0], b.x[0], b.x[1], step, (v) => { p[0] = v; }));
    host.appendChild(numberField("Längs (z)", p[1], b.z[0], b.z[1], step, (v) => { p[1] = v; }));
    const del = el("button", "btn small danger", "🗑 Punkt löschen");
    del.type = "button";
    del.addEventListener("click", removeSelected);
    host.appendChild(del);
    if (spec.sections) {
      const arr = segExpand(), cur = arr[sel] || secZero(), list = arena.sections || (arena.sections = []);
      const starts = list.some((q) => q.from === sel);
      const box = el("div", "secbox");
      const name = spec.sections.label || "Abschnitt";
      box.appendChild(checkbox("Hier beginnt ein eigener " + name, starts, (on) => {
        // Neu: übernimmt erst einmal, was hier bisher galt. Aus: es gilt wieder der vorige Abschnitt.
        arena.sections = list.filter((q) => q.from !== sel);
        if (on) arena.sections.push(Object.assign({ from: sel }, cur));
        commit(); showSelection(); draw(); syncBar();
      }, spec.sections.hint || ""));
      if (starts) {
        const end = Math.min(...list.map((q) => q.from).filter((f) => f > sel), arena.points.length);
        box.appendChild(el("p", "hint", "Gilt von Wegpunkt " + (sel === 0 ? "🏁" : sel + 1) + " bis " + (end >= arr.length ? "🏁 (Ziel)" : "Wegpunkt " + (end + 1)) + ". „" + (secProps()[0] && secProps()[0].options ? secProps()[0].options[0] : "0") + "“ heißt jeweils: wie die ganze Strecke."));
        const sec = arena.sections.find((q) => q.from === sel);
        const fields = el("div", "fields");
        for (const pr of secProps()) {
          const set = (v) => { sec[pr.key] = v; };
          fields.appendChild(pr.options ? selectField(pr.label, sec[pr.key] || 0, pr.options, (v) => { set(v); commit(); draw(); syncBar(); })
            : slider(pr.label, sec[pr.key] || 0, pr.min, pr.max, pr.step || 1, (v) => { set(v); draw(); syncBar(); }, commit, pr.unit || ""));
        }
        box.appendChild(fields);
      }
      host.appendChild(box);
    }
    return sel === 0 ? "🏁 Start" : "Wegpunkt " + (sel + 1);
  },
  remove() {
    if (isObj()) { arena.items.splice(sel - OBJ, 1); return; }
    if (arena.points.length <= Math.max(3, range(spec.points, 4).min)) { toast("Weniger Wegpunkte gehen nicht."); return false; }
    withSegs((arr) => { if (arr) arr.splice(sel, 1); arena.points.splice(sel, 1); });
  },
};

const KINDS = { field: Field, grid: Grid, track: Track };
const KIND_NAME = { field: "Feld mit Hindernissen", grid: "Raster", track: "Strecke" };
const K = () => KINDS[spec.kind];

/* ── Bedienelemente ── */
function slider(label, value, min, max, step, onInput, onDone, unit) {
  const f = el("div", "field"), l = el("label", "", label), b = el("b", "", value + (unit ? " " + unit : "")), i = el("input");
  i.type = "range"; i.min = min; i.max = max; i.step = step; i.value = value; i.dataset.field = label;
  i.addEventListener("input", () => { const v = round(+i.value, step); b.textContent = v + (unit ? " " + unit : ""); onInput(v); });
  i.addEventListener("change", () => onDone && onDone());
  l.appendChild(b); f.append(l, i);
  return f;
}
function numberField(label, value, min, max, step, set) {
  const f = el("div", "field"), l = el("label", "", label), i = el("input", "num");
  i.type = "number"; i.min = min; i.max = max; i.step = step; i.value = value; i.dataset.field = label;
  i.addEventListener("change", () => { const v = clamp(round(+i.value || 0, step), min, max); i.value = v; set(v); commit(); draw(); syncBar(); });
  f.append(l, i);
  return f;
}
function selectField(label, value, options, set) {
  const f = el("div", "field"), l = el("label", "", label), i = el("select", "plain");
  options.forEach((o, k) => i.appendChild(new Option(o, k)));
  i.value = String(value || 0); i.dataset.field = label;
  i.addEventListener("change", () => set(+i.value));
  f.append(l, i);
  return f;
}
function colorField(label, value, auto, set) {
  const f = el("div", "field"), l = el("label", "", label), row = el("div", "row"), i = el("input"), a = el("label", "check");
  const box = el("input"); box.type = "checkbox"; box.checked = !value;
  i.type = "color"; i.value = value || auto || "#808080"; i.disabled = !value;
  i.addEventListener("input", () => set(i.value));
  box.addEventListener("change", () => { i.disabled = box.checked; set(box.checked ? "" : i.value); });
  a.append(box, " automatisch");
  row.append(i, a); f.append(l, row);
  return f;
}
function checkbox(label, value, set, title) {
  const l = el("label", "check"), i = el("input");
  i.type = "checkbox"; i.checked = value; l.title = title || "";
  i.addEventListener("change", () => set(i.checked));
  l.append(i, " " + label);
  return l;
}
function problems() {
  if (!arena) return [];
  return K().problems();
}
function removeSelected() {
  if (sel < 0 || !K().remove) return;
  if (K().remove() === false) return;
  sel = -1; commit(); showEditor();
}

/* ── Verlauf ── */
const snapshot = () => arena ? JSON.stringify({ title: $("arenaTitle").value, game: spec.id, arena }) : "";
const dirty = () => !!arena && (currentName ? snapshot() !== savedState : historyAt > 0);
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
  arena = d.arena; $("arenaTitle").value = d.title; sel = -1;
  fitZoom(); showEditor();
}
function leaveOk() { return !dirty() || confirm("Die Änderungen an dieser Karte sind noch nicht gespeichert. Trotzdem weiter?"); }
function withOpts(a, from) {
  a.opts = {};
  for (const o of spec.opts || []) {
    const v = from && from[o.key], lo = o.options ? 0 : o.min, hi = o.options ? o.options.length - 1 : o.max;
    a.opts[o.key] = typeof v === "number" ? clamp(v, lo, hi) : o.def;
  }
  return a;
}
function startArena(game, next, title, name) {
  spec = game; arena = next; currentName = name || ""; sel = -1; drag = null; hover = null;
  tool = K().tools()[0][0];
  $("arenaTitle").value = title || "";
  history = []; historyAt = -1;
  commit();
  savedState = name ? snapshot() : "";
  const u = new URL(location.href);
  if (name) u.searchParams.set("arena", name); else u.searchParams.delete("arena");
  window.history.replaceState(null, "", u);
  fitZoom();
  showEditor(); renderList();
  $("side").classList.remove("open");
}

/* ── Oberfläche ── */
function syncBar() {
  const has = !!arena, bad = has ? problems() : [];
  $("arenaTitle").disabled = !has;
  $("btnSave").disabled = !has || busy || bad.length > 0;
  $("btnUndo").disabled = historyAt <= 0;
  $("btnRedo").disabled = historyAt >= history.length - 1;
  $("fileHint").textContent = !has ? "" : currentName ? "arenas/" + currentName + ".json" : "noch nicht gespeichert";
  const tryUrl = has && currentName && SCHEMA.try ? BASE + SCHEMA.try.replace("{name}", encodeURIComponent(currentName)).replace("{game}", encodeURIComponent(spec.id)) : "";
  $("tryLink").hidden = !tryUrl;
  if (tryUrl) $("tryLink").href = tryUrl;
  if (!has) return;
  const st = $("status");
  st.textContent = "";
  const item = (text, cls) => st.appendChild(el("span", cls || "", text));
  K().status(item);
  for (const p of bad) item("⚠ " + p, "bad");
}
function showSelection() {
  const host = $("selFields");
  host.textContent = "";
  const title = arena && K().selection ? K().selection(host) : "";
  $("selBox").hidden = !title;
  $("selTitle").textContent = title || "";
}
function showEditor() {
  $("empty").hidden = !!arena;
  $("editor").hidden = !arena;
  if (!arena) { syncBar(); return; }
  $("kindTitle").textContent = (spec.ico ? spec.ico + " " : "") + spec.title + " · " + KIND_NAME[spec.kind];
  const tools = $("tools");
  tools.textContent = "";
  for (const [id, label, , color] of K().tools()) {
    const b = el("button", "chip" + (id === tool ? " on" : ""));
    b.type = "button"; b.dataset.tool = id;
    if (color) { const dot = el("i"); dot.style.background = color; b.appendChild(dot); }
    b.append(label);
    b.addEventListener("click", () => { tool = id; showEditor(); });
    tools.appendChild(b);
  }
  $("toolHint").textContent = ((K().tools().find((t) => t[0] === tool) || [])[2] || "") + (spec.hint ? " " + spec.hint : "");
  const actions = $("actions");
  actions.textContent = "";
  K().actions(actions);
  const opts = $("optFields");
  opts.textContent = "";
  for (const o of spec.opts || []) {
    opts.appendChild(o.options
      ? selectField(o.label, arena.opts[o.key], o.options, (v) => { arena.opts[o.key] = v; commit(); draw(); syncBar(); })
      : slider(o.label, arena.opts[o.key], o.min, o.max, o.step || 1, (v) => { arena.opts[o.key] = v; if (o.key === spec.widthOpt || (spec.startGrid && (o.key === spec.startGrid.perRow || o.key === spec.startGrid.gap))) draw(); }, commit, o.unit || ""));
  }
  for (const c of spec.colors || []) {
    opts.appendChild(colorField(c.label, (arena.colors || {})[c.key] || "", c.auto, (v) => {
      arena.colors = arena.colors || {};
      if (v) arena.colors[c.key] = v.toLowerCase(); else delete arena.colors[c.key];
      commit();
    }));
  }
  $("optBox").hidden = !(spec.opts || []).length && !(spec.colors || []).length;
  $("grid").classList.toggle("move", tool === "move");
  showSelection(); draw(); syncBar();
}
/* Zeichenfläche: der Griff unten rechts vergrößert/verkleinert die Ansicht (merkt sich der Browser) */
let ZOOM = 1;
try { ZOOM = clamp(+localStorage.getItem("brettspiele.arenaZoom") || 1, 0.5, 4); } catch (e) { /* ohne Speicher eben 1 */ }
function fitZoom() {
  if (!arena) return;
  K().fit(($("stage").clientWidth || 900) - 60);
  view = { W: Math.round(view.W * ZOOM), H: Math.round(view.H * ZOOM), s: view.s * ZOOM, ox: view.ox * ZOOM, oy: view.oy * ZOOM };
}
function setZoom(z) {
  ZOOM = clamp(Math.round(z * 100) / 100, 0.5, 4);
  try { localStorage.setItem("brettspiele.arenaZoom", String(ZOOM)); } catch (e) { /* egal */ }
  $("zoomLabel").textContent = Math.round(ZOOM * 100) + " %";
  fitZoom(); draw();
}
function bindZoom() {
  const grip = $("zoomGrip");
  let start = null;
  grip.addEventListener("pointerdown", (ev) => { ev.preventDefault(); grip.setPointerCapture(ev.pointerId); start = { x: ev.clientX, y: ev.clientY, z: ZOOM, w: view.W, h: view.H }; });
  grip.addEventListener("pointermove", (ev) => {
    if (!start) return;
    const f = Math.max((start.w + ev.clientX - start.x) / start.w, (start.h + ev.clientY - start.y) / start.h);
    setZoom(start.z * f);
  });
  const end = () => { start = null; };
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
  grip.addEventListener("dblclick", () => setZoom(1));
  $("zoomLabel").textContent = Math.round(ZOOM * 100) + " %";
}
function draw() {
  if (!arena) return;
  const cv = $("grid"), { W, H } = view, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
  }
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  K().draw(g);
}

/* ── Zeichnen mit Maus und Finger ── */
function worldAt(ev) {
  const r = $("grid").getBoundingClientRect();
  return [(ev.clientX - r.left - view.ox) / view.s, (ev.clientY - r.top - view.oy) / view.s];
}
function bindCanvas() {
  const cv = $("grid");
  cv.addEventListener("pointerdown", (ev) => {
    if (!arena || ev.button) return;
    cv.setPointerCapture(ev.pointerId);
    drag = null;
    const [x, z] = worldAt(ev), edge = K().edgeAt ? K().edgeAt(x, z) : "";
    if (edge) { drag = { area: edge, changed: false }; return; }        // Spielfläche größer/kleiner ziehen
    const changed = K().down(x, z);
    if (changed && !drag) commit();
    if (changed) showSelection();
    draw(); syncBar();
  });
  cv.addEventListener("pointermove", (ev) => {
    if (!arena) return;
    const [x, z] = worldAt(ev);
    hover = [x, z];
    if (drag && drag.area) { if (K().resizeTo(drag.area, x, z)) { drag.changed = true; draw(); syncBar(); } return; }
    if (!drag) { const e = K().edgeAt ? K().edgeAt(x, z) : ""; cv.style.cursor = e === "xz" ? "nwse-resize" : e === "x" ? "ew-resize" : e === "z" ? "ns-resize" : e === "r" ? "ew-resize" : ""; }
    if (drag && K().move(x, z)) syncBar();
    if (drag || spec.kind === "grid") draw();
  });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.area) { if (d.changed) { fitZoom(); commit(); showEditor(); } return; }
    if (d.changed) { commit(); showSelection(); }
    draw(); syncBar();
  };
  cv.addEventListener("pointerup", end);
  cv.addEventListener("pointercancel", end);
  cv.addEventListener("pointerleave", () => { hover = null; if (!drag && arena) draw(); });
}

/* ── Speichern, Laden, Liste ── */
function toDocument(title) {
  return { brettspieleStudio: { type: "arena", version: 1 }, title, rev: Date.now(), game: spec.id, arena: Object.assign(K().clean(), { opts: Object.assign({}, arena.opts) }) };
}
function fromDocument(doc, game) {
  const prev = spec;
  spec = game;
  try { return withOpts(KINDS[game.kind].load(doc.arena || {}), (doc.arena || {}).opts); } finally { spec = prev; }
}
async function save() {
  if (!arena || busy) return;
  const bad = problems();
  if (bad.length) { toast(bad[0], 4500); return; }
  const title = $("arenaTitle").value.trim();
  const name = currentName || (spec.id.toLowerCase() + "-" + slugify(title)).slice(0, 40).replace(/-+$/, "");
  if (!title && !currentName) { toast("Bitte gib der Karte oben einen Namen."); $("arenaTitle").focus(); return; }
  busy = true; syncBar();
  try {
    const q = "game=" + encodeURIComponent(GAME) + "&name=" + encodeURIComponent(name) + (currentName ? "" : "&new=1");
    await api("/ws/terminal/arena/save?" + q, {
      method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: JSON.stringify(toDocument(title || name)),
    });
    currentName = name;
    commit();
    savedState = snapshot();
    const u = new URL(location.href);
    u.searchParams.set("arena", name);
    window.history.replaceState(null, "", u);
    await loadList();
    toast("Gespeichert: arenas/" + name + ".json – das Spiel bietet die Karte jetzt an.");
  } catch (e) {
    toast(errorText(e), 5000);
  } finally {
    busy = false; syncBar();
  }
}
async function loadList() {
  const d = await api("/ws/terminal/arenas?game=" + encodeURIComponent(GAME));
  arenas = d.arenas || [];
  BASE = d.base || "";
  if (d.limits) LIMITS = Object.assign(LIMITS, d.limits);
  $("gameTitle").textContent = "🏟 " + d.game.title;
  document.title = "Arena-Editor – " + d.game.title;
  $("codeLink").href = "/code/" + encodeURIComponent(GAME);
  if (!SCHEMA.games.length && d.schema) {
    try {
      const r = await fetch(d.schema + "?t=" + Date.now(), { credentials: "same-origin", cache: "no-store" });
      const s = r.ok ? await r.json() : null;
      if (s && Array.isArray(s.games)) SCHEMA = { try: typeof s.try === "string" ? s.try : "", games: s.games.filter((g) => g && typeof g.id === "string" && KINDS[g.kind]) };
    } catch (e) { /* ohne Schema bleibt die Liste leer – der Hinweis unten erklärt es */ }
  }
  renderList();
}
function renderList() {
  const host = $("arenas");
  host.textContent = "";
  $("arenaCount").textContent = arenas.length ? "(" + arenas.length + ")" : "";
  $("arenasHint").textContent = arenas.length ? "" : "Noch keine Karten. Was du speicherst, erscheint hier und im Spiel.";
  const groups = SCHEMA.games.map((g) => [g, arenas.filter((a) => a.game === g.id)]);
  const rest = arenas.filter((a) => !specOf(a.game));
  if (rest.length) groups.push([{ id: "", title: "Andere", ico: "❔" }, rest]);
  for (const [g, list] of groups) {
    if (!list.length) continue;
    host.appendChild(el("div", "grp", (g.ico ? g.ico + " " : "") + g.title));
    for (const a of list) {
      const item = el("div", "board" + (a.name === currentName ? " current" : ""));
      item.dataset.name = a.name;
      const open = el("button", "open");
      open.type = "button";
      const n = el("span", "n");
      n.append(el("b", "", a.title || a.name), el("span", "", a.name));
      open.append(el("span", "ico", g.ico || "🗺"), n);
      open.addEventListener("click", () => openArena(a));
      const del = el("button", "mini del", "🗑");
      del.type = "button"; del.title = "Löschen";
      del.addEventListener("click", () => removeArena(a));
      item.append(open, del);
      host.appendChild(item);
    }
  }
}
async function openArena(a) {
  if (!leaveOk()) return;
  const game = specOf(a.game);
  if (!game || game.kind !== a.kind) { toast("Für dieses Minispiel bietet das Spiel keine Karten (mehr) an."); return; }
  try {
    const r = await fetch(a.url + "?t=" + Date.now(), { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) throw new Error("http_" + r.status);
    const doc = await r.json();
    startArena(game, fromDocument(doc, game), doc.title || a.name, a.name);
  } catch (e) { toast("Die Karte lässt sich nicht öffnen."); }
}
async function removeArena(a) {
  if (!confirm("„" + (a.title || a.name) + "“ löschen? Das Spiel bietet die Karte dann nicht mehr an.")) return;
  try {
    await api("/ws/terminal/arena/delete?game=" + encodeURIComponent(GAME) + "&name=" + encodeURIComponent(a.name), { method: "POST" });
    if (a.name === currentName) { arena = null; currentName = ""; savedState = ""; $("arenaTitle").value = ""; history = []; historyAt = -1; showEditor(); }
    await loadList();
    toast("Gelöscht");
  } catch (e) { toast(errorText(e)); }
}
function newArena(how) {
  const game = specOf($("newGame").value);
  if (!game || !leaveOk()) return;
  const prev = spec;
  spec = game;
  let next;
  try {
    const kind = KINDS[game.kind];
    next = how === "template" && game.template ? kind.load(Object.assign({ kind: game.kind }, copy(game.template))) : how === "random" && kind.random ? kind.random() : kind.empty();
    withOpts(next, how === "template" && game.template ? game.template.opts : null);
  } finally { spec = prev; }
  startArena(game, next, "", "");
}
function syncNew() {
  const game = specOf($("newGame").value) || {};
  $("btnNewTemplate").hidden = !game.template;
  $("btnNewRandom").hidden = !(game.kind === "track" || (game.kind === "grid" && game.generator));
}

/* ── Start ── */
function gate(title, text) {
  $("gateTitle").textContent = title; $("gateMsg").textContent = text;
  $("gate").hidden = false; $("bar").hidden = true; $("app").hidden = true;
}
async function init() {
  if (!/^[a-z0-9_-]{1,64}$/.test(GAME)) { gate("Kein Spiel gewählt", "Öffne den Arena-Editor über die Studio-Auswahl."); return; }
  try {
    await loadList();
  } catch (e) {
    if (e.status === 401) gate("🔒 Bitte einloggen", e.message === "twofa_required" ? ERRORS.twofa_required : "Der Arena-Editor steht Erstellern offen – bitte zuerst auf der Startseite anmelden.");
    else gate(e.message === "no_arenas_dir" ? "🏟 Keine Arenen" : "🔒 Kein Zugriff", errorText(e));
    return;
  }
  if (!SCHEMA.games.length) { gate("🏟 Keine Arenen", "Dieses Spiel beschreibt noch nicht, welche Karten es laden kann (arenas/schema.json fehlt)."); return; }
  $("bar").hidden = false; $("app").hidden = false;
  for (const g of SCHEMA.games) $("newGame").appendChild(new Option((g.ico ? g.ico + " " : "") + g.title + " – " + KIND_NAME[g.kind], g.id));
  if (specOf(params.get("mini"))) $("newGame").value = params.get("mini");
  $("newGame").addEventListener("change", syncNew);
  syncNew();
  $("btnNewTemplate").addEventListener("click", () => newArena("template"));
  $("btnNewEmpty").addEventListener("click", () => newArena("empty"));
  $("btnNewRandom").addEventListener("click", () => newArena("random"));
  $("btnSave").addEventListener("click", save);
  $("btnUndo").addEventListener("click", () => travel(-1));
  $("btnRedo").addEventListener("click", () => travel(1));
  $("btnSide").addEventListener("click", () => $("side").classList.toggle("open"));
  $("arenaTitle").addEventListener("input", syncBar);
  $("arenaTitle").addEventListener("change", commit);
  $("tryLink").addEventListener("click", (ev) => { if (dirty() && !confirm("Ausprobiert wird der gespeicherte Stand – deine letzten Änderungen sind noch nicht gespeichert. Trotzdem öffnen?")) ev.preventDefault(); });
  bindCanvas();
  bindZoom();
  document.addEventListener("keydown", (ev) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) && ev.target.type !== "checkbox" && ev.target.type !== "range";
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === "s") { ev.preventDefault(); save(); }
    else if (mod && ev.key.toLowerCase() === "z" && !typing) { ev.preventDefault(); travel(ev.shiftKey ? 1 : -1); }
    else if (mod && ev.key.toLowerCase() === "y" && !typing) { ev.preventDefault(); travel(1); }
    else if ((ev.key === "Delete" || ev.key === "Backspace") && !typing && arena && sel >= 0) { ev.preventDefault(); removeSelected(); }
  });
  window.addEventListener("resize", () => { if (arena) { fitZoom(); draw(); } });
  window.addEventListener("beforeunload", (ev) => { if (dirty()) { ev.preventDefault(); ev.returnValue = ""; } });
  showEditor();
  const want = arenas.find((a) => a.name === params.get("arena"));
  if (want) openArena(want);
}
init();
