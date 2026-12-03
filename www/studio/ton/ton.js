/* Ton-Studio (/studio/ton/): Effekte, Musik, Aufnahmen und Sprechtexte für ein
   Spiel bauen. Erzeugt und abgespielt wird mit denselben Bausteinen, die auch
   das Spiel benutzt (/assets/sounds/studio-sound.js) — was hier klingt, klingt
   dort genauso. Gespeichert wird über den Terminal-Daemon in
   games/<spiel>/sounds/ der Testumgebung. */
import { VOICES, VOICE_RATE, disguise } from "./stimme.js?v=20261001-stimme";

const E = window.BrettStudioSound.engine;
E.useSiteVolume(false);          // Vorhören unabhängig von Stummschaltung und Reglern der Seite

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const GAME = params.get("game") || "";
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const uid = () => Math.random().toString(36).slice(2, 8);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function toast(text, ms = 2600) {
  const t = $("toast");
  t.textContent = text; t.className = "toast show";
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.className = "toast"; }, ms);
}

/* ── Zustand ── */
let doc = null;            // { kind, sfx | music | clip | speech }
let currentName = "";      // Dateiname (ohne Endung) auf dem Server, "" = neu
let savedState = "";       // Vergleichsstand für "ungespeicherte Änderungen"
let history = [], historyAt = -1;
let sounds = [];           // Liste vom Server
let maxBytes = 0;
let busy = false;
// Audiodaten einer Aufnahme/Datei. source: rec = frisch aufgenommen,
// upload = neu hochgeladen (bytes = Originaldatei), server = liegt schon im Spiel.
// raw = unveränderte Aufnahme (bleibt im Browser), voice = gewählte Verfremdung;
// buffer ist dann die verfremdete Fassung — nur sie wird je hochgeladen.
const clip = { buffer: null, bytes: null, file: "", source: "", dirty: false, peaks: null, raw: null, voice: "" };
let lastVoice = VOICES[0].id;
let sfxBuffer = null;
let player = null;         // laufende Musik
let voice = null;          // laufender Effekt / Aufnahme: { stop, t0, len }
let activeTrack = "";
let listPlaying = null;    // Vorhören in der Liste: { name, handle }

/* ── Server ── */
async function api(path, opts) {
  const r = await fetch(path, Object.assign({ credentials: "same-origin", cache: "no-store" }, opts));
  let d = {};
  try { d = await r.json(); } catch (e) { /* kein JSON (z.B. nginx-Fehlerseite) */ }
  if (!r.ok) throw Object.assign(new Error(d.error || ("http_" + r.status)), { status: r.status, data: d });
  return d;
}
function putSound(name, kind, body, isNew) {
  const q = "game=" + encodeURIComponent(GAME) + "&name=" + encodeURIComponent(name) + "&kind=" + kind + (isNew ? "&new=1" : "");
  return api("/ws/terminal/sound/save?" + q, {
    method: "POST", headers: { "Content-Type": "application/octet-stream" }, body,
  });
}
const ERRORS = {
  not_authorized: "Du bist nicht mehr angemeldet – bitte neu einloggen.",
  twofa_required: "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten.",
  game_denied: "Für dieses Spiel hast du keine Rechte.",
  game_archived: "Das Spiel ist archiviert.",
  game_missing: "Das Spiel gibt es nicht (mehr).",
  sound_exists: "Einen Ton mit diesem Namen gibt es schon – bitte anders benennen.",
  too_many_sounds: "Dieses Spiel hat schon die Höchstzahl an Tönen – bitte einen löschen.",
  not_audio: "Dieses Dateiformat geht nicht. Möglich sind WAV, MP3, OGG, M4A und WebM.",
  too_large: "Die Datei ist zu groß.",
  no_space: "Auf dem Server ist kein Platz mehr.",
  http_413: "Die Datei ist zu groß.",
};
const errorText = (e) => ERRORS[e && e.message] || "Hat nicht geklappt (" + ((e && e.message) || "Fehler") + ")";

function slugify(text) {
  return String(text || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}
const kb = (bytes) => bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1048576).toFixed(1).replace(".", ",") + " MB";
const secs = (s) => (s < 10 ? s.toFixed(2) : s.toFixed(1)).replace(".", ",") + " s";

/* ── Zeichenfläche ── */
function fit(canvas, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px"; canvas.style.height = h + "px";
  }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return g;
}
/* Kleinster und größter Ausschlag je Bildspalte. */
function peaksOf(buffer, cols) {
  const data = buffer.getChannelData(0), out = new Float32Array(cols * 2), per = data.length / cols;
  for (let x = 0; x < cols; x++) {
    let lo = 0, hi = 0;
    const end = Math.min(data.length, Math.floor((x + 1) * per));
    for (let i = Math.floor(x * per); i < end; i++) { const v = data[i]; if (v < lo) lo = v; else if (v > hi) hi = v; }
    out[x * 2] = lo; out[x * 2 + 1] = hi;
  }
  return out;
}
function drawPeaks(g, peaks, w, h, color, scale = 1) {
  g.fillStyle = color;
  const mid = h / 2;
  for (let x = 0; x < w; x++) {
    const lo = clamp(peaks[x * 2] * scale, -1, 1), hi = clamp(peaks[x * 2 + 1] * scale, -1, 1);
    g.fillRect(x, mid - hi * mid * 0.92, 1, Math.max(1, (hi - lo) * mid * 0.92));
  }
}

/* ── Dokument, Verlauf ── */
const snapshot = () => doc ? JSON.stringify({ kind: doc.kind, title: $("soundTitle").value, body: doc[doc.kind] }) : "";
// Ein neuer Ton gilt erst als "geändert", wenn nach dem Anlegen etwas passiert ist.
const dirty = () => !!doc && (clip.dirty || (currentName ? snapshot() !== savedState : historyAt > 0));
function commit() {
  const s = snapshot();
  if (history[historyAt] === s) return;
  history = history.slice(0, historyAt + 1);
  history.push(s);
  if (history.length > 120) history.shift();
  historyAt = history.length - 1;
  syncBar();
}
function travel(step) {
  const s = history[historyAt + step];
  if (!s) return;
  historyAt += step;
  const d = JSON.parse(s);
  doc[doc.kind] = d.body;
  $("soundTitle").value = d.title;
  showEditor();
  if (player) player.update(doc.music);
}
function syncBar() {
  const has = !!doc;
  $("soundTitle").disabled = !has;
  $("btnPlay").disabled = !has || (doc.kind === "clip" && !clip.buffer);
  $("btnSave").disabled = !has || busy || (doc.kind === "clip" && !clip.buffer);
  $("btnDownload").disabled = !has || doc.kind === "speech" || (doc.kind === "clip" && !clip.buffer);
  $("btnUndo").disabled = historyAt <= 0;
  $("btnRedo").disabled = historyAt >= history.length - 1;
  $("btnPlay").textContent = isPlaying() ? "■ Stopp" : "▶ Anhören";
  $("btnPlay").classList.toggle("on", isPlaying());
  $("fileHint").textContent = !has ? "" : currentName ? "sounds/" + currentName + ".json" : "noch nicht gespeichert";
  $("useBox").hidden = !has;
  if (has) {
    const name = currentName || slugify($("soundTitle").value) || "name";
    $("useText").innerHTML = "";
    $("useText").append(
      currentName ? "Gespeichert als " : "Nach dem Speichern heißt der Ton ", el("code", "", name),
      ". Sag Claude im Terminal, wann er zu hören sein soll – oder im Code: ",
      el("code", "", "BrettStudioSound.play('sounds/" + name + "')"), ".");
  }
}
function startDocument(next, title, name) {
  stopAll();
  if (next.kind !== "clip") setClipAudio(null, "");
  doc = next; currentName = name || "";
  $("soundTitle").value = title || "";
  history = []; historyAt = -1;
  commit();
  savedState = name ? snapshot() : "";
  const u = new URL(location.href);
  if (name) u.searchParams.set("sound", name); else u.searchParams.delete("sound");
  window.history.replaceState(null, "", u);
  showEditor();
  renderList();
  $("side").classList.remove("open");
}
function leaveOk() { return !dirty() || confirm("Die Änderungen an diesem Ton sind noch nicht gespeichert. Trotzdem weiter?"); }

function showEditor() {
  const kind = doc && doc.kind;
  $("empty").hidden = !!doc;
  $("edSfx").hidden = kind !== "sfx";
  $("edMusic").hidden = kind !== "music";
  $("edClip").hidden = kind !== "clip";
  $("edSpeech").hidden = kind !== "speech";
  if (kind === "sfx") showSfx();
  if (kind === "music") showMusic();
  if (kind === "clip") showClip();
  if (kind === "speech") showSpeech();
  syncBar();
}

/* Regler: `get`/`set` lesen und schreiben den Wert, bei `log` wächst er
   gleichmäßig in Tonschritten statt in Hertz. */
function slider(host, spec) {
  const [label, min, max, step, unit, log] = spec.def;
  const wrap = el("label", "sl"), head = el("span", "", label + " "), val = el("b"), input = el("input");
  input.type = "range";
  if (log) { input.min = 0; input.max = 1000; input.step = 1; } else { input.min = min; input.max = max; input.step = step; }
  const show = (v) => { val.textContent = unit === "%" ? Math.round(v * 100) + " %" : (step >= 1 || log ? Math.round(v) : String(Math.round(v * 100) / 100).replace(".", ",")) + (unit ? " " + unit : ""); };
  const read = () => log ? min * Math.pow(max / min, input.value / 1000) : Number(input.value);
  const write = (v) => { input.value = log ? Math.round(1000 * Math.log(clamp(v, min, max) / min) / Math.log(max / min)) : v; show(v); };
  input.addEventListener("input", () => { const v = read(); show(v); spec.set(v); });
  input.addEventListener("change", commit);
  head.appendChild(val); wrap.append(head, input); host.appendChild(wrap);
  write(spec.get());
  return { refresh: () => write(spec.get()) };
}

/* ══ Effekte ══ */
const SFX_PRESETS = [
  ["🪙 Münze", () => ({ wave: pick(["square", "triangle"]), freq: rnd(800, 1300), attack: 0, hold: rnd(0.03, 0.06), decay: rnd(0.2, 0.4), jump: pick([5, 7, 12]), jumpAt: rnd(0.05, 0.09), volume: 0.6 })],
  ["🦘 Sprung", () => { const f = rnd(220, 420); return { wave: pick(["square", "triangle"]), freq: f, freqEnd: f * rnd(1.8, 2.6), hold: 0.04, decay: rnd(0.12, 0.25) }; }],
  ["💥 Treffer", () => ({ wave: pick(["sawtooth", "square"]), freq: rnd(300, 600), freqEnd: rnd(60, 120), noise: rnd(0.4, 0.8), hold: 0.01, decay: rnd(0.1, 0.22), lowpass: rnd(2500, 6000), lowpassEnd: 500 })],
  ["🧨 Explosion", () => ({ wave: "noise", freq: rnd(180, 400), freqEnd: rnd(40, 80), hold: rnd(0.03, 0.1), decay: rnd(0.5, 1.2), lowpass: rnd(3000, 8000), lowpassEnd: rnd(200, 500), echo: rnd(0, 0.3), echoTime: 0.12, volume: 0.9 })],
  ["🔫 Laser", () => ({ wave: pick(["sawtooth", "square", "triangle"]), freq: rnd(900, 1800), freqEnd: rnd(120, 300), hold: 0.02, decay: rnd(0.12, 0.3), vibDepth: pick([0, 0, 2]), vibRate: 25 })],
  ["⭐ Power-up", () => { const f = rnd(300, 500); return { wave: pick(["square", "triangle"]), freq: f, freqEnd: f * rnd(2, 3), hold: rnd(0.15, 0.3), decay: rnd(0.15, 0.3), vibDepth: rnd(1, 3), vibRate: rnd(10, 18) }; }],
  ["🖱 Klick", () => { const f = rnd(500, 1400); return { wave: pick(["sine", "triangle", "square"]), freq: f, freqEnd: f * 0.7, attack: 0, hold: 0.005, decay: rnd(0.02, 0.05), volume: 0.5 }; }],
  ["✅ Erfolg", () => ({ wave: pick(["triangle", "sine", "square"]), freq: rnd(480, 680), hold: 0.2, decay: rnd(0.3, 0.5), jump: pick([4, 5, 7]), jumpAt: 0.1, echo: 0.3, echoTime: 0.16, volume: 0.6 })],
  ["❌ Fehler", () => { const f = rnd(110, 170); return { wave: pick(["sawtooth", "square"]), freq: f, freqEnd: f * 0.8, hold: 0.12, decay: 0.1, repeat: 2, repeatGap: 0.2, lowpass: 1800 }; }],
  ["✨ Zauber", () => { const f = rnd(700, 1100); return { wave: "sine", freq: f, freqEnd: f * rnd(1.5, 2.2), hold: 0.1, decay: rnd(0.4, 0.7), vibDepth: rnd(2, 5), vibRate: rnd(6, 12), echo: rnd(0.4, 0.6), echoTime: rnd(0.1, 0.18), volume: 0.5 }; }],
  ["🃏 Karte", () => ({ wave: "noise", freq: rnd(900, 1500), freqEnd: rnd(2000, 3200), attack: 0.02, hold: 0.02, decay: rnd(0.06, 0.12), lowpass: rnd(5000, 9000), volume: 0.5 })],
  ["👣 Schritt", () => ({ wave: "noise", freq: rnd(120, 220), freqEnd: 80, hold: 0.01, decay: rnd(0.05, 0.1), lowpass: rnd(700, 1400), lowpassEnd: 300 })],
  ["🔔 Glocke", () => ({ wave: "sine", freq: pick([523, 659, 784, 880, 1047]), hold: 0.02, decay: rnd(1, 1.8), echo: 0.25, echoTime: 0.22, volume: 0.6 })],
  ["🚨 Alarm", () => ({ wave: "square", freq: rnd(600, 900), jump: pick([-5, -7, 5]), jumpAt: 0.15, hold: 0.26, decay: 0.04, repeat: 3, repeatGap: 0.34, volume: 0.4 })],
  ["🫧 Plopp", () => ({ wave: "sine", freq: rnd(300, 500), freqEnd: rnd(900, 1400), attack: 0, hold: 0.01, decay: rnd(0.05, 0.09) })],
];
const WAVE_LABELS = { sine: "∿ Weich", triangle: "△ Rund", square: "⊓ Kantig", sawtooth: "◺ Scharf", noise: "░ Rauschen" };
// [Schlüssel, Beschriftung, von, bis, Schritt, Einheit, logarithmisch]
const SFX_SLIDERS = [
  ["freq", "Tonhöhe am Anfang", 30, 4000, 1, "Hz", true], ["freqEnd", "Tonhöhe am Ende", 30, 4000, 1, "Hz", true],
  ["attack", "Einschwingen", 0, 1, 0.005, "s"], ["hold", "Halten", 0, 1.5, 0.005, "s"], ["decay", "Ausklingen", 0.01, 3, 0.01, "s"],
  ["jump", "Tonsprung", -24, 24, 1, "Halbtöne"], ["jumpAt", "Sprung nach", 0, 0.5, 0.005, "s"],
  ["vibDepth", "Zittern: Stärke", 0, 6, 0.1, ""], ["vibRate", "Zittern: Tempo", 1, 30, 0.5, "Hz"],
  ["noise", "Rauschanteil", 0, 1, 0.01, "%"],
  ["lowpass", "Helligkeit am Anfang", 200, 20000, 1, "Hz", true], ["lowpassEnd", "Helligkeit am Ende", 200, 20000, 1, "Hz", true],
  ["repeat", "Wiederholungen", 1, 8, 1, "×"], ["repeatGap", "Abstand", 0.03, 0.6, 0.005, "s"],
  ["echo", "Hall", 0, 0.8, 0.01, "%"], ["echoTime", "Hall-Abstand", 0.03, 0.5, 0.005, "s"],
  ["volume", "Lautstärke", 0, 1, 0.01, "%"],
];
let sfxControls = [], sfxTimer = 0;
function buildSfxUi() {
  for (const [label, make] of SFX_PRESETS) {
    const b = el("button", "btn small", label);
    b.type = "button";
    b.addEventListener("click", () => { doc.sfx = E.cleanSfx(make()); commit(); showSfx(); sfxChanged(true); });
    $("sfxPresets").appendChild(b);
  }
  const any = el("button", "btn small primary", "🎲 Überrasch mich");
  any.type = "button";
  any.addEventListener("click", () => { doc.sfx = E.cleanSfx(pick(SFX_PRESETS)[1]()); commit(); showSfx(); sfxChanged(true); });
  $("sfxPresets").appendChild(any);
  for (const w of E.WAVES) {
    const b = el("button", "btn small", WAVE_LABELS[w]);
    b.type = "button"; b.dataset.wave = w;
    b.addEventListener("click", () => { doc.sfx.wave = w; commit(); showSfx(); sfxChanged(true); });
    $("sfxWaves").appendChild(b);
  }
  sfxControls = SFX_SLIDERS.map(([key, ...def]) => slider($("sfxSliders"), {
    def, get: () => doc ? doc.sfx[key] : def[1],
    set: (v) => { doc.sfx[key] = v; doc.sfx = E.cleanSfx(doc.sfx); sfxChanged(false); },
  }));
  $("sfxSliders").addEventListener("change", () => sfxChanged(true));
  $("sfxMutate").addEventListener("click", () => {
    const p = Object.assign({}, doc.sfx);
    for (const [key, , min, max, , , log] of SFX_SLIDERS) {
      if (key === "repeat" || key === "volume" || key === "jump") continue;
      p[key] = log ? p[key] * rnd(0.85, 1.18) : p[key] + (max - min) * rnd(-0.04, 0.04) * (p[key] ? 1 : 0);
    }
    doc.sfx = E.cleanSfx(p); commit(); showSfx(); sfxChanged(true);
  });
}
function showSfx() {
  sfxControls.forEach((c) => c.refresh());
  for (const b of $("sfxWaves").children) b.classList.toggle("on", b.dataset.wave === doc.sfx.wave);
  sfxChanged(false);
}
/* Nach jeder Änderung neu rendern (Wellenbild, Dauer) — und auf Wunsch abspielen. */
function sfxChanged(play) {
  clearTimeout(sfxTimer);
  const mine = doc;
  sfxTimer = setTimeout(async () => {
    const buf = await E.renderSfx(mine.sfx);
    if (doc !== mine) return;
    sfxBuffer = buf;
    drawSfx();
    $("sfxInfo").textContent = "Dauer " + secs(buf.duration) + " · als Datei " + kb(44 + buf.length * 2);
  }, 60);
  if (play && $("sfxAuto").checked) playCurrent(true);
}
function drawSfx() {
  const c = $("sfxWave"), w = c.clientWidth || 600, h = c.clientHeight || 110;
  const g = fit(c, w, h);
  if (sfxBuffer) drawPeaks(g, peaksOf(sfxBuffer, w), w, h, css("--gold"));
}

/* ══ Musik ══ */
const NOTE_NAMES = ["C", "Cis", "D", "Es", "E", "F", "Fis", "G", "As", "A", "B", "H"];
const CELL = 22, ROW = 22, KEYS = 66;
const TRACK_COLORS = { melody: "#d4a84f", chords: "#57b6d6", bass: "#c77dd6", drums: "#57d68d" };
let noteLen = { melody: 2, chords: 16, bass: 4, drums: 1 };
const track = () => doc.music.tracks.find((t) => t.id === activeTrack) || doc.music.tracks[0];
const totalSteps = () => doc.music.bars * E.STEPS_PER_BAR;

/* Vorschlags-Generator. Ein Stück entsteht aus einer Akkordfolge (eine Stufe
   je Takt), dazu Bass und Schlagzeug nach festem Muster und eine Melodie, die
   sich in Tonleiterschritten bewegt und auf den schweren Zählzeiten auf einem
   Akkordton landet. Form je vier Takte: A B A C — so klingt es nach Absicht. */
const RHYTHMS = {
  lang: [[[0, 16]], [[0, 8], [8, 8]], [[0, 12], [12, 4]], [[0, 10], [10, 6]]],
  ruhig: [[[0, 8], [8, 8]], [[0, 12], [12, 4]], [[0, 16]], [[0, 6], [6, 2], [8, 8]]],
  mittel: [[[0, 4], [4, 4], [8, 8]], [[0, 6], [6, 2], [8, 4], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 8]], [[0, 2], [2, 2], [4, 4], [8, 4], [12, 4]]],
  lebhaft: [[[0, 2], [2, 2], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]], [[0, 2], [2, 2], [4, 4], [8, 2], [10, 2], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 2], [10, 2], [12, 4]]],
};
const BASS = {
  ganz: [[0, 16, 0]], halb: [[0, 8, 0], [8, 8, 0]], geh: [[0, 4, 0], [4, 4, 0], [8, 4, 4], [12, 4, 0]],
  treib: [0, 2, 4, 6, 8, 10, 12, 14].map((s) => [s, 2, 0]), tanz: [[0, 6, 0], [6, 2, 0], [8, 4, 4], [12, 4, 0]],
};
// Zeilen des Schlagzeugs: 0 Bassdrum, 1 Trommel, 2 Snare, 3 Klatschen, 4 Hi-Hat, 5 Becken,
// 6 Pauke, 7 Kriegstrommel, 8 Gong
const BEATS = {
  pop: [[0, 0], [8, 0], [4, 2], [12, 2], [0, 4], [2, 4], [4, 4], [6, 4], [8, 4], [10, 4], [12, 4], [14, 4]],
  treib: [[0, 0], [4, 0], [8, 0], [12, 0], [4, 2], [12, 2], [2, 4], [6, 4], [10, 4], [14, 4]],
  tanz: [[0, 1], [6, 1], [8, 1], [4, 3], [12, 3]],
  leise: [[0, 0], [8, 4], [12, 4]],
};
const STYLES = [
  { label: "🌙 Ruhig", bpm: [66, 84], scales: ["dur", "penta"], progs: [[0, 5, 3, 4], [0, 3, 5, 4], [0, 2, 3, 4]], melody: ["harfe", "glocke", "floete"], chords: ["flaeche"], rhythm: "ruhig", bass: "ganz", beat: "" },
  { label: "☀️ Fröhlich", bpm: [108, 128], scales: ["dur"], progs: [[0, 4, 5, 3], [0, 3, 4, 0], [0, 5, 3, 4]], melody: ["klavier", "floete", "glocke"], chords: ["klavier", "orgel"], rhythm: "lebhaft", bass: "geh", beat: "pop", chordsPerBar: 2 },
  { label: "⚔️ Spannend", bpm: [124, 146], scales: ["moll"], progs: [[0, 5, 2, 6], [0, 0, 5, 6], [0, 3, 4, 4]], melody: ["streicher", "blech"], chords: ["streicher"], rhythm: "mittel", bass: "treib", beat: "treib" },
  { label: "🏰 Mittelalter", bpm: [88, 108], scales: ["dorisch"], progs: [[0, 6, 0, 3], [0, 3, 6, 0], [0, 6, 3, 0]], melody: ["floete", "laute"], chords: ["laute"], rhythm: "lebhaft", bass: "tanz", beat: "tanz", chordsPerBar: 2 },
  { label: "🔮 Geheimnisvoll", bpm: [70, 90], scales: ["moll", "orient"], progs: [[0, 5, 0, 4], [0, 1, 0, 6], [0, 3, 0, 5]], melody: ["glocke", "harfe"], chords: ["flaeche"], rhythm: "ruhig", bass: "ganz", beat: "leise" },
  { label: "👾 Retro", bpm: [130, 156], scales: ["mollpenta", "penta"], progs: [[0, 3, 2, 4], [0, 2, 3, 0], [0, 4, 3, 2]], melody: ["chip"], chords: ["chip"], rhythm: "lebhaft", bass: "treib", beat: "pop", bassInst: "chip" },
  // Vorbild ist die Hintergrundmusik von Warbound Atlas: c-Moll, sehr tief, lange
  // schwebende Töne in einem großen Raum, so gut wie kein Schlagzeug.
  { label: "🌑 Düster", bpm: [50, 62], scales: ["moll", "moll", "harmoll"], roots: [0, 0, 2, 9, 7], progs: [[0, 5, 2, 4], [0, 0, 5, 4], [0, 3, 5, 4], [0, 2, 5, 0]], melody: ["cello", "horn", "chor"], chords: ["dunkel", "chor"], rhythm: "lang", bass: "ganz", bassInst: "droehnen", beat: "", melodyOct: -1, hall: 0.6 },
  { label: "🏆 Fanfare", fanfare: true },
];
function compose(style) {
  if (style.fanfare) return fanfare();
  const scale = pick(style.scales), n = E.SCALES[scale].steps.length;
  const bars = doc && doc.kind === "music" && doc.music.bars >= 4 ? doc.music.bars : 4;
  const prog = pick(style.progs).map((d) => d % n);
  const melody = [], chords = [], bass = [], drums = [];
  const bound = (row) => { while (row < 0 || row > 2 * n) row = row < 0 ? -row : 4 * n - row; return row; };
  // Nächster Akkordton (Stufe, +2, +4 in jeder Oktave) zu einer Zeile.
  const near = (row, deg) => {
    let best = deg;
    for (let o = -1; o <= 2; o++) for (const k of [0, 2, 4]) { const c = deg + k + o * n; if (c >= 0 && c <= 2 * n && Math.abs(c - row) < Math.abs(best - row)) best = c; }
    return best;
  };
  const bank = RHYTHMS[style.rhythm];
  const motif = () => { const r = pick(bank); return { r, moves: r.map(() => pick([-2, -1, -1, 1, 1, 2])) }; };
  const A = motif(), B = motif();
  let row = n + pick([0, 2, 4]);
  for (let b = 0; b < bars; b++) {
    const deg = prog[b % 4], at = b * 16, last = b === bars - 1, phraseEnd = b % 4 === 3;
    const per = style.chordsPerBar || 1;
    for (let k = 0; k < per; k++) chords.push([at + k * 16 / per, deg, 16 / per]);
    for (const [s, len, up] of BASS[style.bass]) bass.push([at + s, bound(deg + up), len]);
    if (style.beat) {
      for (const [s, r] of BEATS[style.beat]) drums.push([at + s, r, 1]);
      if (phraseEnd && style.beat !== "leise") drums.push([at + 14, 2, 1], [at + 15, 2, 1]);
    }
    const m = phraseEnd ? { r: [[0, 4], [4, 4], [8, 8]], moves: [1, -1, 0] } : b % 2 ? B : A;
    m.r.forEach(([s, len], i) => {
      row = bound(row + m.moves[i]);
      if (s % 8 === 0) row = near(row, deg);
      // Schlusston: am Ende des Stücks der Grundton, sonst ein Akkordton.
      if (phraseEnd && i === m.r.length - 1) row = last ? [0, n, 2 * n].reduce((a, c) => Math.abs(c - row) < Math.abs(a - row) ? c : a) : near(row, deg);
      melody.push([at + s, row, len]);
    });
  }
  return E.cleanMusic({
    bpm: Math.round(rnd(style.bpm[0], style.bpm[1])), root: pick(style.roots || [0, 2, 4, 5, 7, 9]), scale, bars, loop: true,
    swing: style.rhythm === "lebhaft" && Math.random() < 0.3 ? 0.2 : 0, hall: style.hall || 0,
    tracks: [
      { id: uid(), type: "melody", inst: pick(style.melody), oct: style.melodyOct || 0, notes: melody },
      { id: uid(), type: "chords", inst: pick(style.chords), notes: chords, vol: 0.55 },
      { id: uid(), type: "bass", inst: style.bassInst || "bass", notes: bass, vol: 0.75 },
      { id: uid(), type: "drums", notes: drums, vol: 0.7 },
    ],
  });
}
function fanfare() {
  const n = 7, up = pick([[0, 2, 4], [0, 4, 2], [2, 4, 4]]);
  const melody = [[0, n + up[0], 2], [2, n + up[0], 2], [4, n + up[1], 4], [8, n + up[1], 2], [10, n + up[2], 2], [12, n + up[2], 4], [16, 2 * n, 14]];
  return E.cleanMusic({
    bpm: Math.round(rnd(112, 132)), root: pick([0, 2, 5, 7]), scale: "dur", bars: 2, loop: false,
    tracks: [
      { id: uid(), type: "melody", inst: "blech", notes: melody },
      { id: uid(), type: "chords", inst: pick(["streicher", "orgel"]), notes: [[0, 0, 8], [8, 4, 8], [16, 0, 14]], vol: 0.6 },
      { id: uid(), type: "bass", inst: "bass", notes: [[0, 0, 8], [8, 4, 8], [16, 0, 14]] },
      { id: uid(), type: "drums", notes: [[0, 2, 1], [2, 2, 1], [4, 2, 1], [8, 2, 1], [10, 2, 1], [12, 2, 1], [14, 2, 1], [15, 2, 1], [16, 0, 1], [16, 5, 1]], vol: 0.7 },
    ],
  });
}

/* tidy: Werte einklemmen und Noten streichen, die nach einer Änderung von
   Länge oder Tonleiter nicht mehr ins Raster passen. Das ersetzt die
   Stimmen-Objekte — danach muss showMusic() die Liste neu aufbauen. */
function musicChanged(record = true, tidy = false) {
  if (tidy) doc.music = E.cleanMusic(doc.music);
  if (player) player.update(doc.music);
  if (record) commit();
  drawRoll();
}
function buildMusicUi() {
  for (const style of STYLES) {
    const b = el("button", "btn small", style.label);
    b.type = "button";
    b.addEventListener("click", () => {
      doc.music = compose(style);
      activeTrack = doc.music.tracks[0].id;
      commit(); showMusic();
      if (player) { player.stop(); player = null; }
      playCurrent(true);
    });
    $("musicStyles").appendChild(b);
  }
  NOTE_NAMES.forEach((name, i) => $("mRoot").appendChild(new Option(name, i)));
  for (const [id, s] of Object.entries(E.SCALES)) $("mScale").appendChild(new Option(s.label, id));
  for (const b of [1, 2, 4, 8, 16]) $("mBars").appendChild(new Option(b === 1 ? "1 Takt" : b + " Takte", b));
  for (const [id, t] of Object.entries(E.TRACK_TYPES)) $("trackType").appendChild(new Option(t.label, id));
  const bind = (id, key, live) => {
    $(id).addEventListener(live ? "input" : "change", () => {
      doc.music[key] = $(id).type === "checkbox" ? $(id).checked : Number.isNaN(Number($(id).value)) ? $(id).value : Number($(id).value);
      musicChanged(!live, true);
      showMusic();
    });
    if (live) $(id).addEventListener("change", commit);
  };
  bind("mBpm", "bpm"); bind("mRoot", "root"); bind("mScale", "scale"); bind("mBars", "bars");
  bind("mSwing", "swing", true); bind("mHall", "hall", true); bind("mVolume", "volume", true); bind("mLoop", "loop");
  $("mLoop").addEventListener("change", () => { if (player) { player.stop(); player = null; syncBar(); } });
  $("trackAdd").addEventListener("click", () => {
    if (doc.music.tracks.length >= E.MAX_TRACKS) { toast("Mehr Stimmen gehen nicht."); return; }
    const t = { id: uid(), type: $("trackType").value, notes: [] };
    doc.music.tracks.push(t); activeTrack = t.id;
    musicChanged(true, true); showMusic();
  });
  $("trackClear").addEventListener("click", () => { track().notes = []; musicChanged(); showMusic(); });
  $("trackDel").addEventListener("click", () => {
    if (doc.music.tracks.length < 2) { toast("Eine Stimme muss bleiben."); return; }
    doc.music.tracks = doc.music.tracks.filter((t) => t.id !== track().id);
    activeTrack = doc.music.tracks[0].id;
    musicChanged(); showMusic();
  });
  const grid = $("rollGrid");
  let drag = null;
  const cellAt = (ev) => {
    const r = grid.getBoundingClientRect(), rows = E.rowCount(doc.music, track());
    return { step: clamp(Math.floor((ev.clientX - r.left) / CELL), 0, totalSteps() - 1), row: clamp(rows - 1 - Math.floor((ev.clientY - r.top) / ROW), 0, rows - 1) };
  };
  const noteAt = (c) => track().notes.find((n) => n[1] === c.row && c.step >= n[0] && c.step < n[0] + n[2]);
  const put = (c) => {
    const t = track(), n = [c.step, c.row, Math.min(t.type === "drums" ? 1 : noteLen[t.type], totalSteps() - c.step)];
    // Was die neue Note überdeckt, weicht.
    t.notes = t.notes.filter((o) => o[1] !== c.row || o[0] + o[2] <= n[0] || o[0] >= n[0] + n[2]);
    t.notes.push(n);
    audition(t, c.row);
    return n;
  };
  grid.addEventListener("pointerdown", (ev) => {
    if (ev.button) return;
    const c = cellAt(ev), hit = noteAt(c), mouse = ev.pointerType === "mouse";
    drag = { c, hit, x: ev.clientX, y: ev.clientY, note: null, mouse };
    // Finger: erst beim Loslassen — eine Wischbewegung soll das Raster verschieben.
    if (!mouse) return;
    grid.setPointerCapture(ev.pointerId);
    if (hit) track().notes = track().notes.filter((n) => n !== hit);
    else drag.note = put(c);
    drawRoll();
  });
  grid.addEventListener("pointermove", (ev) => {
    if (!drag || !drag.note || track().type === "drums") return;
    const len = clamp(cellAt(ev).step - drag.note[0] + 1, 1, totalSteps() - drag.note[0]);
    if (ev.clientX - drag.x > CELL / 2 || drag.stretched) {
      drag.stretched = true;
      if (len !== drag.note[2]) { drag.note[2] = len; noteLen[track().type] = len; drawRoll(); }
    }
  });
  const end = (ev) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.mouse) {
      if (ev.type !== "pointerup" || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 10) return;
      if (d.hit) track().notes = track().notes.filter((n) => n !== d.hit); else put(d.c);
    }
    musicChanged(); showMusic();
  };
  grid.addEventListener("pointerup", end);
  grid.addEventListener("pointercancel", end);
}
/* Einen Ton der Stimme kurz anspielen (beim Setzen einer Note). */
function audition(t, row) {
  const ctx = E.context(), dest = E.out("music"), now = ctx.currentTime + 0.01;
  if (t.type === "drums") E.playDrum(ctx, dest, E.DRUMS[row].id, now);
  else for (const r of t.type === "chords" ? E.chordRows(row) : [row]) E.playNote(ctx, dest, t.inst, E.midiFreq(E.rowMidi(doc.music, t, r)), now, 0.3, t.type === "chords" ? 0.6 : 1);
}
function showMusic() {
  const m = doc.music;
  if (!m.tracks.some((t) => t.id === activeTrack)) activeTrack = m.tracks[0] ? m.tracks[0].id : "";
  $("mBpm").value = m.bpm; $("mRoot").value = m.root; $("mScale").value = m.scale; $("mBars").value = m.bars;
  $("mSwing").value = m.swing; $("mHall").value = m.hall; $("mVolume").value = m.volume; $("mLoop").checked = m.loop;
  const host = $("tracks");
  host.textContent = "";
  for (const t of m.tracks) {
    const row = el("div", "track" + (t.id === activeTrack ? " sel" : ""));
    row.dataset.id = t.id;
    const name = el("b", "", t.name);
    name.style.color = TRACK_COLORS[t.type];
    const inst = el("select");
    inst.setAttribute("aria-label", "Instrument");
    if (t.type === "drums") { inst.appendChild(new Option("Schlagzeug", "")); inst.disabled = true; }
    else for (const [fam, label] of Object.entries(E.FAMILIES)) {
      const group = el("optgroup");
      group.label = label;
      for (const [id, i] of Object.entries(E.INSTRUMENTS)) if (i.fam === fam) group.appendChild(new Option(i.label, id));
      inst.appendChild(group);
    }
    inst.value = t.type === "drums" ? "" : t.inst;
    inst.addEventListener("change", () => { t.inst = inst.value; musicChanged(); audition(t, Math.floor(E.rowCount(m, t) / 2)); });
    const oct = el("select");
    oct.setAttribute("aria-label", "Tonlage"); oct.title = "Tonlage: die ganze Stimme eine Oktave tiefer oder höher";
    for (const [v, label] of [[1, "↑ hoch"], [0, "normal"], [-1, "↓ tief"]]) oct.appendChild(new Option(label, v));
    oct.value = t.oct; oct.disabled = t.type === "drums";
    oct.addEventListener("change", () => { t.oct = Number(oct.value); musicChanged(); audition(t, Math.floor(E.rowCount(m, t) / 2)); });
    const vol = el("input");
    vol.type = "range"; vol.min = 0; vol.max = 1; vol.step = 0.02; vol.value = t.vol; vol.title = "Lautstärke der Stimme";
    vol.addEventListener("input", () => { t.vol = Number(vol.value); musicChanged(false); });
    vol.addEventListener("change", commit);
    const mute = el("button", "mini" + (t.mute ? "" : " on"), t.mute ? "🔇" : "🔊");
    mute.type = "button"; mute.title = "Stimme stumm schalten";
    mute.addEventListener("click", (ev) => { ev.stopPropagation(); t.mute = !t.mute; musicChanged(); showMusic(); });
    const count = el("span", "hint", t.notes.length + " ♪");
    count.style.margin = "0";
    row.append(name, inst, oct, vol, mute, count);
    row.addEventListener("click", (ev) => { if (ev.target.closest("select,input,button")) return; activeTrack = t.id; showMusic(); });
    host.appendChild(row);
  }
  drawRoll();
}
function rowLabel(m, t, row) {
  if (t.type === "drums") return E.DRUMS[row].label;
  const midi = E.rowMidi(m, t, row), name = NOTE_NAMES[midi % 12];
  if (t.type !== "chords") return name + (Math.floor(midi / 12) - 1);
  // Akkordname aus Terz und Quinte: klein = Moll.
  const [a, b, c] = E.chordRows(row).map((r) => E.rowMidi(m, t, r));
  return name + (b - a === 3 ? "m" : "") + (c - a === 6 ? "°" : "");
}
function drawRoll() {
  if (!doc || doc.kind !== "music" || !track()) return;
  const m = doc.music, t = track(), rows = E.rowCount(m, t), n = E.SCALES[m.scale].steps.length;
  const w = totalSteps() * CELL, h = rows * ROW;
  const g = fit($("rollGrid"), w, h), k = fit($("rollKeys"), KEYS, h);
  const line = css("--grid"), beat = css("--beat"), text = css("--muted"), tonic = css("--tonic");
  k.font = "11px system-ui"; k.textBaseline = "middle";
  for (let r = 0; r < rows; r++) {
    const y = (rows - 1 - r) * ROW;
    if (t.type !== "drums" && r % n === 0) { g.fillStyle = tonic; g.fillRect(0, y, w, ROW); k.fillStyle = tonic; k.fillRect(0, y, KEYS, ROW); }
    g.fillStyle = line; g.fillRect(0, y + ROW - 1, w, 1);
    k.fillStyle = text; k.fillText(rowLabel(m, t, r), 6, y + ROW / 2);
  }
  for (let s = 0; s <= totalSteps(); s++) {
    g.fillStyle = s % 16 === 0 ? css("--muted") : s % 4 === 0 ? beat : line;
    g.fillRect(s * CELL - (s % 16 === 0 ? 1 : 0), 0, s % 16 === 0 ? 2 : 1, h);
  }
  g.fillStyle = TRACK_COLORS[t.type];
  for (const [s, r, len] of t.notes) {
    const y = (rows - 1 - r) * ROW;
    g.beginPath();
    if (g.roundRect) g.roundRect(s * CELL + 1.5, y + 2, len * CELL - 3, ROW - 5, 4); else g.rect(s * CELL + 1.5, y + 2, len * CELL - 3, ROW - 5);
    g.fill();
  }
}
/* Abspielmarke mitführen. Es läuft immer nur EINE solche Schleife, auch wenn
   die Musik zwischendurch neu gestartet wird. */
let headRunning = false;
function followHead(again) {
  if (headRunning && !again) return;
  const head = $("rollHead");
  if (!player || !player.playing || !doc || doc.kind !== "music") {
    headRunning = false; head.hidden = true;
    if (player && !player.playing) { player = null; syncBar(); }
    return;
  }
  headRunning = true;
  const x = player.position() * CELL, sc = $("rollScroll");
  head.hidden = false; head.style.transform = "translateX(" + x + "px)";
  if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = Math.max(0, x - 40);
  requestAnimationFrame(() => followHead(true));
}

/* ══ Aufnahmen und Dateien ══ */
const REC_MAX = 120;
let rec = null, clipControls = [];
const clipLen = () => clip.buffer ? clip.buffer.duration : 0;
const clipEnd = () => doc.clip.end > 0 ? Math.min(doc.clip.end, clipLen()) : clipLen();
function setClipAudio(buffer, source, bytes, file) {
  clip.buffer = buffer; clip.source = source; clip.bytes = bytes || null; clip.file = file || ""; clip.peaks = null;
  clip.dirty = !!buffer && source !== "server";
  clip.raw = null; clip.voice = "";
}
function buildClipUi() {
  const defs = [
    ["fadeIn", "Einblenden", 0, 5, 0.01, "s"], ["fadeOut", "Ausblenden", 0, 5, 0.01, "s"], ["gain", "Lautstärke", 0, 4, 0.01, "%"],
  ];
  clipControls = defs.map(([key, ...def]) => slider($("clipSliders"), {
    def, get: () => doc && doc.clip ? doc.clip[key] : def[1], set: (v) => { doc.clip[key] = v; drawClip(); },
  }));
  $("clipRole").addEventListener("change", () => { doc.clip.role = $("clipRole").value; commit(); showClip(); });
  $("clipLoop").addEventListener("change", () => { doc.clip.loop = $("clipLoop").checked; commit(); });
  $("clipBake").addEventListener("change", () => { clip.bake = $("clipBake").checked; });
  $("clipAll").addEventListener("click", () => { doc.clip.start = 0; doc.clip.end = 0; commit(); showClip(); });
  $("clipSilence").addEventListener("click", () => { trimSilence(); commit(); showClip(); });
  $("clipNorm").addEventListener("click", () => {
    const d = clip.buffer.getChannelData(0), sr = clip.buffer.sampleRate;
    let peak = 0;
    for (let i = Math.floor(doc.clip.start * sr), e = Math.floor(clipEnd() * sr); i < e; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak < 0.001) { toast("Hier ist nichts zu hören."); return; }
    doc.clip.gain = clamp(0.95 / peak, 0, 8);
    commit(); showClip();
  });
  $("recBtn").addEventListener("click", toggleRecording);
  $("clipVoice").addEventListener("change", async () => {
    stopAll();
    if (!clip.raw) clip.raw = clip.buffer;
    clip.voice = $("clipVoice").value;
    if (clip.source === "rec") lastVoice = clip.voice;
    await applyVoice();
    showClip(); syncBar();
  });
  // Anfang und Ende im Wellenbild ziehen.
  const c = $("clipWave");
  let grab = "";
  const timeAt = (ev) => { const r = c.getBoundingClientRect(); return clamp((ev.clientX - r.left) / r.width, 0, 1) * clipLen(); };
  c.addEventListener("pointerdown", (ev) => {
    if (!clip.buffer) return;
    const t = timeAt(ev);
    grab = Math.abs(t - doc.clip.start) <= Math.abs(t - clipEnd()) ? "start" : "end";
    c.setPointerCapture(ev.pointerId);
    move(ev);
  });
  const move = (ev) => {
    if (!grab) return;
    const t = timeAt(ev);
    if (grab === "start") doc.clip.start = clamp(t, 0, clipEnd() - 0.02);
    else doc.clip.end = clamp(t, doc.clip.start + 0.02, clipLen());
    drawClip(); clipInfo();
  };
  c.addEventListener("pointermove", move);
  const up = () => { if (grab) { grab = ""; if (doc.clip.end >= clipLen() - 0.005) doc.clip.end = 0; commit(); showClip(); } };
  c.addEventListener("pointerup", up);
  c.addEventListener("pointercancel", up);
}
function trimSilence() {
  const d = clip.buffer.getChannelData(0), sr = clip.buffer.sampleRate;
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const limit = Math.max(0.01, peak * 0.04);
  let a = 0, b = d.length - 1;
  while (a < b && Math.abs(d[a]) < limit) a++;
  while (b > a && Math.abs(d[b]) < limit) b--;
  if (b - a < sr * 0.05) return;            // (fast) nur Stille — nichts abschneiden
  doc.clip.start = Math.max(0, a / sr - 0.04);
  doc.clip.end = Math.min(clipLen(), b / sr + 0.12);
  if (doc.clip.end >= clipLen() - 0.005) doc.clip.end = 0;
}
const bakeRate = () => clip.voice || doc.clip.role === "voice" ? VOICE_RATE : 44100;
/* Stimme verfremden/verschönern: rechnet clip.buffer aus der unveränderten
   Aufnahme neu. Mikrofon-Aufnahmen gibt es nur verfremdet. */
async function applyVoice() {
  if (!clip.raw) return;
  const mine = doc;
  busy = true; syncBar();
  toast(VOICES.some((v) => v.id === clip.voice) ? "Die Stimme wird verfremdet …" : "Einen Moment …", 60000);
  await new Promise((r) => setTimeout(r, 30));          // erst die Meldung zeigen, dann rechnen
  try {
    const out = clip.voice ? await disguise(clip.raw, clip.voice === "klar" ? "" : clip.voice) : clip.raw;
    if (doc !== mine) return;
    clip.buffer = out; clip.peaks = null;
    clip.dirty = clip.source !== "server" || !!clip.voice;
    toast(VOICES.some((v) => v.id === clip.voice) ? "Stimme verfremdet – hör sie dir an." : "Fertig", 1800);
  } catch (e) {
    toast("Die Stimme ließ sich nicht bearbeiten.", 5000);
  } finally {
    busy = false; syncBar();
  }
}
function clipInfo() {
  if (!clip.buffer) return;
  const span = clipEnd() - doc.clip.start, baked = 44 + Math.round(span * bakeRate()) * 2;
  $("clipInfo").textContent = "Ausschnitt " + secs(span) + " von " + secs(clipLen());
  // Aufnahmen werden immer als fertiger Ausschnitt gespeichert. Bei Dateien
  // lohnt das nur, wenn der Ausschnitt kleiner ist als das Original.
  const original = clip.bytes ? clip.bytes.byteLength : (sounds.find((s) => s.name === currentName) || {}).size || 0;
  $("clipBakeRow").hidden = clip.source === "rec" || !!clip.voice;
  $("clipBakeText").textContent = "nur den Ausschnitt speichern (WAV, " + kb(baked) + (original ? " statt " + kb(original) : "") + ")";
  if (clip.bake == null) $("clipBake").checked = !!original && baked < original * 0.8 && span < clipLen() - 0.05;
}
const wantBake = () => clip.source === "rec" || !!clip.voice || (clip.bake == null ? $("clipBake").checked : clip.bake);
function showClip() {
  const has = !!clip.buffer;
  $("recBox").hidden = clip.source !== "rec" && has;
  $("clipBox").hidden = !has;
  $("recBtn").textContent = rec ? "■ Aufnahme beenden" : has ? "● Neu aufnehmen" : "● Aufnahme starten";
  $("recBtn").classList.toggle("rec", !!rec);
  if (!has) return;
  clipControls.forEach((c) => c.refresh());
  $("clipRole").value = doc.clip.role; $("clipLoop").checked = doc.clip.loop;
  const pickVoice = $("clipVoice"), mic = clip.source === "rec";
  pickVoice.textContent = "";
  if (!mic) pickVoice.append(new Option("unverändert", ""), new Option("✨ Nur verschönern", "klar"));
  for (const v of VOICES) pickVoice.appendChild(new Option(v.label, v.id));
  pickVoice.value = clip.voice;
  $("clipVoiceHint").textContent = mic
    ? "Deine Stimme wird immer verfremdet und klanglich aufbereitet, bevor sie gespeichert wird – die Originalaufnahme verlässt dein Gerät nicht. Jede Auswahl würfelt die Verfremdung etwas anders. Sprechweise und Inhalt bleiben erkennbar: nenne keine Namen."
    : "Für Dateien mit Stimmen: Verfremden macht die sprechende Person schwerer erkennbar, „Nur verschönern“ entfernt Rumpeln und Rauschen und gleicht die Lautstärke aus.";
  clipInfo(); drawClip();
}
function drawClip(headAt) {
  if (!clip.buffer) return;
  const c = $("clipWave"), w = c.clientWidth || 600, h = c.clientHeight || 140;
  const g = fit(c, w, h);
  if (!clip.peaks || clip.peaks.length !== w * 2) clip.peaks = peaksOf(clip.buffer, w);
  drawPeaks(g, clip.peaks, w, h, css("--gold"), doc.clip.gain);
  const x0 = doc.clip.start / clipLen() * w, x1 = clipEnd() / clipLen() * w, px = w / clipLen();
  g.fillStyle = "rgba(0,0,0,.45)";
  g.fillRect(0, 0, x0, h); g.fillRect(x1, 0, w - x1, h);
  // Ein- und Ausblenden als Keile.
  g.fillStyle = "rgba(0,0,0,.3)";
  const fi = Math.min(doc.clip.fadeIn * px, (x1 - x0) / 2), fo = Math.min(doc.clip.fadeOut * px, (x1 - x0) / 2);
  if (fi > 1) { g.beginPath(); g.moveTo(x0, 0); g.lineTo(x0 + fi, 0); g.lineTo(x0, h / 2); g.lineTo(x0 + fi, h); g.lineTo(x0, h); g.fill(); }
  if (fo > 1) { g.beginPath(); g.moveTo(x1, 0); g.lineTo(x1 - fo, 0); g.lineTo(x1, h / 2); g.lineTo(x1 - fo, h); g.lineTo(x1, h); g.fill(); }
  g.fillStyle = css("--text");
  g.fillRect(x0 - 1, 0, 3, h); g.fillRect(x1 - 2, 0, 3, h);
  if (headAt != null) { g.fillStyle = css("--green"); g.fillRect(headAt / clipLen() * w, 0, 2, h); }
}
async function toggleRecording() {
  if (rec) { rec.recorder.stop(); return; }
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast("Dieser Browser kann nicht aufnehmen – lade stattdessen eine Audiodatei hoch.", 5000); return; }
  if (clip.buffer && !confirm("Die bisherige Aufnahme wird ersetzt. Neu aufnehmen?")) return;
  stopAll();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    toast(e && e.name === "NotFoundError" ? "Kein Mikrofon gefunden." : "Das Mikrofon ist nicht freigegeben. Erlaube es in der Adressleiste des Browsers und versuche es noch einmal.", 6000);
    return;
  }
  const mine = doc, ctx = E.context(), chunks = [];
  const recorder = new MediaRecorder(stream), src = ctx.createMediaStreamSource(stream), meter = ctx.createAnalyser();
  meter.fftSize = 1024; src.connect(meter);
  const level = new Float32Array(meter.fftSize), began = performance.now();
  rec = { recorder };
  const tick = () => {
    if (!rec) return;
    meter.getFloatTimeDomainData(level);
    let peak = 0;
    for (const v of level) peak = Math.max(peak, Math.abs(v));
    const t = (performance.now() - began) / 1000;
    $("recLevel").style.width = Math.min(100, peak * 140) + "%";
    $("recTime").textContent = Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
    if (t >= REC_MAX) recorder.stop(); else requestAnimationFrame(tick);
  };
  recorder.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
  recorder.onstop = async () => {
    rec = null;
    stream.getTracks().forEach((t) => t.stop());
    src.disconnect();
    $("recLevel").style.width = "0";
    if (doc !== mine) return;
    try {
      const raw = await E.decode(await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer());
      setClipAudio(null, "rec");
      clip.raw = raw; clip.voice = lastVoice;
      await applyVoice();
      if (doc !== mine) return;
      if (clip.buffer) {
        doc.clip.start = 0; doc.clip.end = 0;
        trimSilence();
        commit();
      }
    } catch (e) {
      toast("Die Aufnahme ließ sich nicht lesen – bitte noch einmal versuchen.", 5000);
    }
    showClip(); syncBar();
  };
  recorder.start();
  showClip();
  tick();
}
async function openAudioFile(file) {
  if (!file || !leaveOk()) return;
  if (maxBytes && file.size > maxBytes) { toast("Die Datei ist zu groß (höchstens " + kb(maxBytes) + ")."); return; }
  let bytes, buffer;
  try {
    bytes = await file.arrayBuffer();
    buffer = await E.decode(bytes.slice(0));      // decodeAudioData verbraucht seinen Puffer
  } catch (e) {
    toast("Diese Datei lässt sich nicht als Ton lesen. Möglich sind WAV, MP3, OGG, M4A und WebM.", 5000);
    return;
  }
  const title = file.name.replace(/\.[^.]+$/, "").slice(0, 40);
  clip.bake = null;
  setClipAudio(buffer, "upload", bytes);
  startDocument({ kind: "clip", clip: E.cleanClip({ role: buffer.duration > 20 ? "music" : "sfx", loop: buffer.duration > 20 }) }, title, "");
}

/* ══ Sprechtext ══ */
function buildSpeechUi() {
  const sync = (record) => {
    doc.speech = E.cleanSpeech({ text: $("spText").value, lang: $("spLang").value, rate: $("spRate").value, pitch: $("spPitch").value });
    $("spRateV").textContent = String(doc.speech.rate).replace(".", ",") + " ×";
    $("spPitchV").textContent = String(doc.speech.pitch).replace(".", ",");
    if (record) commit(); else syncBar();
  };
  for (const id of ["spText", "spRate", "spPitch"]) { $(id).addEventListener("input", () => sync(false)); $(id).addEventListener("change", () => sync(true)); }
  $("spLang").addEventListener("change", () => sync(true));
}
function showSpeech() {
  const s = doc.speech;
  $("spText").value = s.text; $("spLang").value = s.lang.slice(0, 2); $("spRate").value = s.rate; $("spPitch").value = s.pitch;
  $("spRateV").textContent = String(s.rate).replace(".", ",") + " ×";
  $("spPitchV").textContent = String(s.pitch).replace(".", ",");
  $("spNote").textContent = window.speechSynthesis ? "" : "Dieser Browser kann nicht vorlesen – der Text lässt sich trotzdem speichern.";
}

/* ══ Anhören ══ */
const isPlaying = () => !!(player && player.playing) || !!voice;
function stopAll() {
  if (player) { player.stop(); player = null; }
  if (voice) { voice.stop(); voice = null; }
  if (listPlaying) { listPlaying.handle.stop(); listPlaying = null; }
  if (rec) rec.recorder.stop();
  E.stopSpeech();
  $("rollHead").hidden = true;
}
function playCurrent(restart) {
  if (!doc) return;
  const was = isPlaying();
  stopAll();
  if (was && !restart) { syncBar(); renderList(); return; }
  const ctx = E.context();
  if (doc.kind === "sfx") {
    window.BrettStudioSound.fromDefinition({ kind: "sfx", sfx: doc.sfx }).play();
  } else if (doc.kind === "music") {
    player = E.createMusicPlayer(doc.music, E.out("music")).start();
    followHead();
  } else if (doc.kind === "speech") {
    E.speak(doc.speech);
  } else if (clip.buffer) {
    const t0 = ctx.currentTime + 0.02, span = clipEnd() - doc.clip.start;
    const c = E.playClipInto(ctx, clip.buffer, doc.clip, E.out(doc.clip.role), t0);
    const mine = voice = { stop: () => { try { c.src.stop(); } catch (e) { /* schon zu Ende */ } } };
    c.src.onended = () => { if (voice === mine) { voice = null; drawClip(); syncBar(); } };
    const head = () => {
      if (voice !== mine) return;
      drawClip(doc.clip.start + ((ctx.currentTime - t0) % span + span) % span);
      requestAnimationFrame(head);
    };
    requestAnimationFrame(head);
  }
  syncBar();
}

/* ══ Speichern, Laden, Liste ══ */
const KIND_ICON = { sfx: "🔔", music: "🎵", clip: "🎙", speech: "💬" };
const KIND_LABEL = { sfx: "Effekt", music: "Musik", clip: "Aufnahme / Datei", speech: "Sprechtext" };
async function save() {
  if (!doc || busy) return;
  const title = $("soundTitle").value.trim(), name = currentName || slugify(title);
  if (!name) { toast("Bitte gib dem Ton oben einen Namen."); $("soundTitle").focus(); return; }
  if (doc.kind === "speech" && !doc.speech.text.trim()) { toast("Der Sprechtext ist noch leer."); return; }
  if (doc.kind === "music" && !doc.music.tracks.some((t) => t.notes.length)) { toast("Die Musik hat noch keine Noten."); return; }
  // Eine Mikrofon-Aufnahme geht nie unverfremdet auf den Server.
  if (doc.kind === "clip" && clip.source === "rec" && !VOICES.some((v) => v.id === clip.voice)) { toast("Bitte zuerst eine Stimme wählen."); return; }
  busy = true; syncBar();
  let first = !currentName;          // nur die erste Anfrage darf "neu" verlangen
  try {
    const def = { brettspieleStudio: { type: "sound", version: 1 }, kind: doc.kind, title: title || name, rev: Date.now() };
    if (doc.kind === "sfx") {
      // Zusätzlich als fertige Datei — für Stellen, die nur eine Audiodatei abspielen können.
      const r = await putSound(name, "audio", E.encodeWav(await E.renderSfx(doc.sfx)), first);
      first = false; def.file = r.file; def.sfx = doc.sfx;
    } else if (doc.kind === "music") {
      def.music = doc.music;
    } else if (doc.kind === "speech") {
      def.speech = doc.speech;
    } else {
      if (wantBake() && (clip.dirty || doc.clip.start > 0 || doc.clip.end > 0 || doc.clip.fadeIn > 0 || doc.clip.fadeOut > 0 || doc.clip.gain !== 1)) {
        const baked = await E.renderClip(clip.buffer, doc.clip, bakeRate());
        const r = await putSound(name, "audio", E.encodeWav(baked), first);
        first = false;
        setClipAudio(baked, "server", null, r.file);
        Object.assign(doc.clip, { start: 0, end: 0, fadeIn: 0, fadeOut: 0, gain: 1 });
        clip.bake = null;
      } else if (clip.dirty) {
        const r = await putSound(name, "audio", clip.bytes, first);
        first = false; clip.file = r.file;
      }
      clip.dirty = false;
      def.file = clip.file; def.clip = doc.clip;
    }
    await putSound(name, "json", JSON.stringify(def), first);
    currentName = name;
    commit();
    savedState = snapshot();
    const u = new URL(location.href);
    u.searchParams.set("sound", name);
    window.history.replaceState(null, "", u);
    await loadList();
    if (doc.kind === "clip") showClip();
    toast("Gespeichert: sounds/" + name + ".json");
  } catch (e) {
    toast(errorText(e), 5000);
  } finally {
    busy = false; syncBar();
  }
}
async function download() {
  if (!doc || doc.kind === "speech") return;
  const buf = doc.kind === "sfx" ? await E.renderSfx(doc.sfx)
    : doc.kind === "music" ? await E.renderMusic(doc.music, { seamless: doc.music.loop })
      : await E.renderClip(clip.buffer, doc.clip, 44100);
  const a = el("a");
  a.href = URL.createObjectURL(new Blob([E.encodeWav(buf)], { type: "audio/wav" }));
  a.download = (currentName || slugify($("soundTitle").value) || "ton") + ".wav";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function loadList() {
  const d = await api("/ws/terminal/sounds?game=" + encodeURIComponent(GAME));
  sounds = d.sounds || []; maxBytes = d.maxBytes || 0;
  $("gameTitle").textContent = "🎧 " + d.game.title;
  document.title = "Ton-Studio – " + d.game.title;
  $("codeLink").href = "/code/" + encodeURIComponent(GAME);
  renderList();
}
function renderList() {
  const host = $("sounds");
  host.textContent = "";
  $("soundCount").textContent = sounds.length ? "(" + sounds.length + ")" : "";
  $("soundsHint").textContent = sounds.length ? "" : "Noch keine Töne. Was du speicherst, erscheint hier.";
  for (const s of sounds) {
    const item = el("div", "sound" + (s.name === currentName ? " current" : ""));
    item.dataset.name = s.name;
    const open = el("button", "open");
    open.type = "button";
    const n = el("span", "n");
    n.append(el("b", "", s.title || s.name), el("span", "", s.name + " · " + (s.editable ? KIND_LABEL[s.kind] : "Datei ohne Beschreibung") + " · " + kb(s.size)));
    open.append(el("span", "ico", s.editable ? KIND_ICON[s.kind] : "📄"), n);
    open.addEventListener("click", () => openSound(s));
    const on = listPlaying && listPlaying.name === s.name;
    const play = el("button", "mini" + (on ? " on" : ""), on ? "■" : "▶");
    play.type = "button"; play.title = "Anhören";
    play.addEventListener("click", () => previewInList(s));
    const del = el("button", "mini del", "🗑");
    del.type = "button"; del.title = "Löschen";
    del.addEventListener("click", () => removeSound(s));
    item.append(open, play, del);
    host.appendChild(item);
  }
}
async function fetchBuffer(url) {
  const r = await fetch(url + "?t=" + Date.now(), { credentials: "same-origin", cache: "no-store" });
  if (!r.ok) throw new Error("http_" + r.status);
  return E.decode(await r.arrayBuffer());
}
async function soundFromServer(s) {
  if (!s.editable) return { def: { kind: "clip", title: s.name, clip: {} }, buffer: await fetchBuffer(s.audio) };
  const r = await fetch(s.url + "?t=" + Date.now(), { credentials: "same-origin", cache: "no-store" });
  if (!r.ok) throw new Error("http_" + r.status);
  const def = await r.json();
  return { def, buffer: def.kind === "clip" ? await fetchBuffer(s.audio) : null };
}
async function previewInList(s) {
  const same = listPlaying && listPlaying.name === s.name;
  stopAll(); syncBar();
  if (same) { renderList(); return; }
  try {
    const { def, buffer } = await soundFromServer(s);
    const handle = window.BrettStudioSound.fromDefinition(def, buffer).play();
    const mine = listPlaying = { name: s.name, handle };
    Promise.resolve(handle.ended).then(() => { if (listPlaying === mine) { listPlaying = null; renderList(); } });
  } catch (e) { toast("Der Ton lässt sich nicht abspielen."); }
  renderList();
}
async function openSound(s) {
  if (!leaveOk()) return;
  try {
    const { def, buffer } = await soundFromServer(s);
    const kind = def.kind;
    clip.bake = null;
    if (kind === "clip") setClipAudio(buffer, "server", null, s.audio.split("/").pop());
    const body = kind === "sfx" ? E.cleanSfx(def.sfx) : kind === "music" ? E.cleanMusic(def.music) : kind === "speech" ? E.cleanSpeech(def.speech) : E.cleanClip(def.clip);
    startDocument({ kind, [kind]: body }, def.title || s.name, s.name);
    // Eine Datei ohne Beschreibung gilt als ungespeichert: erst das Speichern legt sie an.
    if (!s.editable) savedState = "";
  } catch (e) { toast("Der Ton lässt sich nicht öffnen."); }
}
async function removeSound(s) {
  if (!confirm("„" + (s.title || s.name) + "“ löschen? Ein Spiel, das diesen Ton abspielt, bleibt dann an der Stelle stumm.")) return;
  try {
    await api("/ws/terminal/sound/delete?game=" + encodeURIComponent(GAME) + "&name=" + encodeURIComponent(s.name), { method: "POST" });
    if (s.name === currentName) { stopAll(); doc = null; currentName = ""; savedState = ""; $("soundTitle").value = ""; showEditor(); }
    await loadList();
    toast("Gelöscht");
  } catch (e) { toast(errorText(e)); }
}
function newSound(kind) {
  if (kind === "upload") { $("fileUpload").value = ""; $("fileUpload").click(); return; }
  if (!leaveOk()) return;
  clip.bake = null;
  if (kind === "sfx") { startDocument({ kind: "sfx", sfx: E.cleanSfx(SFX_PRESETS[0][1]()) }, "", ""); sfxChanged(true); }
  else if (kind === "music") { const music = compose(STYLES[1]); activeTrack = music.tracks[0].id; startDocument({ kind: "music", music }, "", ""); }
  else if (kind === "speech") startDocument({ kind: "speech", speech: E.cleanSpeech({}) }, "", "");
  else { setClipAudio(null, "rec"); startDocument({ kind: "clip", clip: E.cleanClip({ role: "voice" }) }, "", ""); }
}

/* ══ Start ══ */
function gate(title, text) {
  $("gateTitle").textContent = title; $("gateMsg").textContent = text;
  $("gate").hidden = false; $("bar").hidden = true; $("app").hidden = true;
}
async function init() {
  if (!/^[a-z0-9_-]{1,64}$/.test(GAME)) { gate("Kein Spiel gewählt", "Öffne das Ton-Studio über die Studio-Auswahl."); return; }
  try {
    await loadList();
  } catch (e) {
    if (e.status === 401) gate("🔒 Bitte einloggen", e.message === "twofa_required" ? ERRORS.twofa_required : "Das Ton-Studio steht Erstellern offen – bitte zuerst auf der Startseite anmelden.");
    else gate("🔒 Kein Zugriff", errorText(e));
    return;
  }
  $("bar").hidden = false; $("app").hidden = false;
  buildSfxUi(); buildMusicUi(); buildClipUi(); buildSpeechUi();
  for (const b of document.querySelectorAll("[data-new]")) b.addEventListener("click", () => newSound(b.dataset.new));
  $("fileUpload").addEventListener("change", () => openAudioFile($("fileUpload").files[0]));
  $("btnPlay").addEventListener("click", () => playCurrent(false));
  $("btnSave").addEventListener("click", save);
  $("btnDownload").addEventListener("click", download);
  $("btnUndo").addEventListener("click", () => travel(-1));
  $("btnRedo").addEventListener("click", () => travel(1));
  $("btnSide").addEventListener("click", () => $("side").classList.toggle("open"));
  $("soundTitle").addEventListener("input", syncBar);
  $("soundTitle").addEventListener("change", commit);
  document.addEventListener("keydown", (ev) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) && ev.target.type !== "range" && ev.target.type !== "checkbox";
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === "s") { ev.preventDefault(); save(); }
    else if (mod && ev.key.toLowerCase() === "z" && !typing) { ev.preventDefault(); travel(ev.shiftKey ? 1 : -1); }
    else if (mod && ev.key.toLowerCase() === "y" && !typing) { ev.preventDefault(); travel(1); }
    else if (ev.key === " " && !typing && ev.target.tagName !== "BUTTON" && doc) { ev.preventDefault(); playCurrent(false); }
  });
  const stage = $("stage");
  stage.addEventListener("dragover", (ev) => { ev.preventDefault(); stage.classList.add("dropping"); });
  stage.addEventListener("dragleave", () => stage.classList.remove("dropping"));
  stage.addEventListener("drop", (ev) => { ev.preventDefault(); stage.classList.remove("dropping"); openAudioFile(ev.dataTransfer.files[0]); });
  window.addEventListener("resize", () => { if (!doc) return; if (doc.kind === "sfx") drawSfx(); if (doc.kind === "clip") drawClip(); });
  window.addEventListener("beforeunload", (ev) => { if (dirty()) { ev.preventDefault(); ev.returnValue = ""; } });
  showEditor();
  const want = sounds.find((s) => s.name === params.get("sound"));
  if (want) openSound(want);
}
init();
