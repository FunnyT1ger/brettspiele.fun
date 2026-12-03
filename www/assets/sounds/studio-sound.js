// studio-sound.js — spielt ab, was im Ton-Studio (/studio/ton/) für ein Spiel
// gebaut wurde: Effekte, Musik, Aufnahmen und Sprechtexte.
//
// Je Ton liegt im Spiel eine Beschreibung sounds/<name>.json. Effekte und
// Musik sind darin als REZEPT gespeichert (Wellenform, Noten, Tempo …) und
// werden hier per Web Audio erzeugt — eine Hintergrundmusik kostet so ein paar
// Kilobyte statt mehrerer Megabyte und läuft ohne hörbare Nahtstelle im Kreis.
// Das Studio hört über genau diese Datei vor: was dort klingt, klingt im Spiel
// genauso.
//
//   <script src="/assets/sounds/studio-sound.js?v=…"></script>
//   BrettStudioSound.play('sounds/muenze');            // Effekt
//   const musik = await BrettStudioSound.load('sounds/thema');
//   musik.play({ fade: 1.5 });  …  musik.stop({ fade: 2 });
//
// Lautstärke und Stummschaltung folgen den site-weiten Einstellungen
// (brettspiele.muted / brettspiele.volumes, siehe sound.js).
(() => {
  'use strict';
  if (window.BrettStudioSound) return;

  const MARK = 'brettspieleStudio';
  const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));

  /* ── Audio-Kontext, Busse, Seiten-Lautstärke ───────────────────────── */
  let ac = null;
  const bus = {};                 // music | sfx
  let siteVolume = true;          // false: Studio hört in voller Lautstärke vor

  function siteState() {
    const s = { muted: false, music: 18, sfx: 100 };
    try {
      s.muted = localStorage.getItem('brettspiele.muted') === '1';
      Object.assign(s, JSON.parse(localStorage.getItem('brettspiele.volumes') || '{}'));
    } catch (_) { /* kein Speicher (privater Modus) */ }
    return s;
  }
  // Der Musik-Regler der Seite steht ab Werk auf 18 % — gedacht für eine laut
  // gemasterte MP3. Erzeugte Musik ist leiser, daher die Wurzelkurve.
  function busLevel(role) {
    if (!siteVolume) return 1;
    const s = siteState();
    if (s.muted) return 0;
    return role === 'music' ? Math.sqrt(num(s.music, 0, 100, 18) / 100) : num(s.sfx, 0, 100, 100) / 100;
  }
  function refreshBus() {
    if (!ac) return;
    for (const role of Object.keys(bus)) bus[role].gain.setTargetAtTime(busLevel(role), ac.currentTime, 0.03);
  }
  function context() {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const limiter = ac.createDynamicsCompressor();
      limiter.threshold.value = -8; limiter.knee.value = 8; limiter.ratio.value = 6;
      limiter.attack.value = 0.003; limiter.release.value = 0.2;
      limiter.connect(ac.destination);
      for (const role of ['music', 'sfx']) {
        bus[role] = ac.createGain();
        bus[role].gain.value = busLevel(role);
        bus[role].connect(limiter);
      }
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }
  function out(role) { context(); return bus[role === 'music' ? 'music' : 'sfx']; }
  // Browser geben Ton erst nach einer Nutzeraktion frei. Musik, die vorher
  // gestartet wurde, setzt dann von selbst ein (die Uhr des Kontexts steht bis dahin).
  const unlock = () => { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); };
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlock, { passive: true });
  window.addEventListener('brettspiele-sound-change', () => { refreshBus(); if (siteState().muted) stopSpeech(); });
  window.addEventListener('storage', refreshBus);

  const noiseCache = new WeakMap();
  function noiseBuffer(ctx) {
    let b = noiseCache.get(ctx);
    if (!b) {
      b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      noiseCache.set(ctx, b);
    }
    return b;
  }
  function noiseSource(ctx) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuffer(ctx); s.loop = true;
    return s;
  }

  /* ── Effekte ───────────────────────────────────────────────────────── */
  const WAVES = ['sine', 'triangle', 'square', 'sawtooth', 'noise'];
  const WAVE_GAIN = { sine: 1, triangle: 0.9, square: 0.45, sawtooth: 0.55, noise: 0.8 };
  function cleanSfx(r) {
    r = r || {};
    const freq = num(r.freq, 30, 8000, 440), lowpass = num(r.lowpass, 100, 20000, 20000);
    return {
      wave: WAVES.includes(r.wave) ? r.wave : 'square',
      freq, freqEnd: num(r.freqEnd, 30, 8000, freq),
      attack: num(r.attack, 0, 2, 0.005), hold: num(r.hold, 0, 3, 0.08), decay: num(r.decay, 0.01, 4, 0.2),
      vibDepth: num(r.vibDepth, 0, 12, 0), vibRate: num(r.vibRate, 0.5, 40, 8),
      jump: num(r.jump, -24, 24, 0), jumpAt: num(r.jumpAt, 0, 2, 0.08),
      noise: num(r.noise, 0, 1, 0),
      lowpass, lowpassEnd: num(r.lowpassEnd, 100, 20000, lowpass),
      repeat: int(r.repeat, 1, 8, 1), repeatGap: num(r.repeatGap, 0.02, 1, 0.12),
      echo: num(r.echo, 0, 0.8, 0), echoTime: num(r.echoTime, 0.03, 0.6, 0.18),
      volume: num(r.volume, 0, 1, 0.7),
    };
  }
  function sfxLength(p) {
    const hit = p.attack + p.hold + p.decay;
    // Nachhall: so viele Wiederholungen, bis er unter 2 % gefallen ist.
    const tail = p.echo > 0.01 ? Math.min(3, p.echoTime * Math.ceil(Math.log(0.02) / Math.log(p.echo))) : 0;
    return (p.repeat - 1) * p.repeatGap + hit + tail + 0.03;
  }
  /* Baut den Effekt in `ctx` auf (echter Kontext oder Offline-Kontext fürs
     Rendern). `rate` verschiebt die Tonhöhe. Rückgabe: Dauer in Sekunden. */
  function playSfxInto(ctx, p, dest, t0, level = 1, rate = 1) {
    const total = sfxLength(p), hit = p.attack + p.hold + p.decay;
    const master = ctx.createGain();
    master.gain.value = p.volume * level;
    master.connect(dest);
    const nodes = [master];
    if (p.echo > 0.01) {
      const delay = ctx.createDelay(1), back = ctx.createGain();
      delay.delayTime.value = p.echoTime; back.gain.value = p.echo;
      master.connect(delay); delay.connect(back); back.connect(delay); back.connect(dest);
      nodes.push(delay, back);
    }
    const tone = p.wave === 'noise' ? 0 : 1 - p.noise, hiss = p.wave === 'noise' ? 1 : p.noise;
    let last = null;
    for (let i = 0; i < p.repeat; i++) {
      const t = t0 + i * p.repeatGap, end = t + hit;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(1, t + Math.max(p.attack, 0.002));
      env.gain.setValueAtTime(1, t + Math.max(p.attack, 0.002) + p.hold);
      env.gain.exponentialRampToValueAtTime(0.0001, end);
      let head = env;
      if (p.lowpass < 19900 || p.lowpassEnd < 19900) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass'; f.Q.value = 0.8;
        f.frequency.setValueAtTime(p.lowpass, t);
        f.frequency.exponentialRampToValueAtTime(p.lowpassEnd, end);
        f.connect(env); head = f;
      }
      env.connect(master);
      if (tone > 0) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = p.wave;
        o.frequency.setValueAtTime(p.freq * rate, t);
        o.frequency.exponentialRampToValueAtTime(p.freqEnd * rate, end);
        if (p.jump && p.jumpAt < hit) { o.detune.setValueAtTime(0, t); o.detune.setValueAtTime(p.jump * 100, t + p.jumpAt); }
        if (p.vibDepth > 0) {
          const lfo = ctx.createOscillator(), depth = ctx.createGain();
          lfo.frequency.value = p.vibRate; depth.gain.value = p.vibDepth * 100;
          lfo.connect(depth); depth.connect(o.detune);
          lfo.start(t); lfo.stop(end + 0.02);
        }
        g.gain.value = tone * WAVE_GAIN[p.wave];
        o.connect(g); g.connect(head);
        o.start(t); o.stop(end + 0.02); last = o;
      }
      if (hiss > 0) {
        // Rauschen hat keine Tonhöhe — "tiefer" heißt hier: langsamer abgespielt.
        const n = noiseSource(ctx), g = ctx.createGain();
        n.playbackRate.setValueAtTime(num(p.freq * rate / 880, 0.05, 4, 1), t);
        n.playbackRate.exponentialRampToValueAtTime(num(p.freqEnd * rate / 880, 0.05, 4, 1), end);
        g.gain.value = hiss * WAVE_GAIN.noise;
        n.connect(g); g.connect(head);
        n.start(t, Math.random()); n.stop(end + 0.02); last = n;
      }
    }
    return { duration: total, nodes, last };
  }

  /* ── Musik ─────────────────────────────────────────────────────────── */
  const SCALES = {
    dur:       { label: 'Dur – hell, fröhlich', steps: [0, 2, 4, 5, 7, 9, 11] },
    moll:      { label: 'Moll – ernst, traurig', steps: [0, 2, 3, 5, 7, 8, 10] },
    dorisch:   { label: 'Dorisch – mittelalterlich', steps: [0, 2, 3, 5, 7, 9, 10] },
    penta:     { label: 'Pentatonik – klingt immer gut', steps: [0, 2, 4, 7, 9] },
    mollpenta: { label: 'Moll-Pentatonik – Abenteuer', steps: [0, 3, 5, 7, 10] },
    orient:    { label: 'Orientalisch', steps: [0, 1, 4, 5, 7, 8, 10] },
    harmoll:   { label: 'Harmonisch Moll – dramatisch, düster', steps: [0, 2, 3, 5, 7, 8, 11] },
    phrygisch: { label: 'Phrygisch – finster, bedrohlich', steps: [0, 1, 3, 5, 7, 8, 10] },
  };
  // Stimme: o = Oszillatoren [Welle, Verstimmung in Cent, Pegel, Halbtöne darüber
  // (negativ = darunter, Bruchteile für die schiefen Teiltöne einer Glocke)];
  // a/d/s/r = Hüllkurve (s = 0: klingt wie eine gezupfte Saite von selbst aus);
  // lp = Filter [Faktor zur Tonhöhe am Anfang, am Ende, Zeit]; vib = [Hz, Cent, Verzögerung];
  // fam = Gruppe in der Instrumentenliste des Studios.
  const FAMILIES = {
    tasten: 'Tasten & Zupfen', glocken: 'Glocken', streicher: 'Streicher', blaeser: 'Bläser',
    stimmen: 'Stimmen', flaechen: 'Flächen', bass: 'Bass', sonst: 'Sonstige',
  };
  const INSTRUMENTS = {
    klavier:   { label: 'Klavier', fam: 'tasten', o: [['triangle', 0, 0.8, 0], ['sine', 0, 0.3, 12]], a: 0.004, d: 1.1, s: 0, r: 0.2, gain: 0.5 },
    harfe:     { label: 'Harfe', fam: 'tasten', o: [['triangle', 0, 0.7, 0], ['sine', 0, 0.2, 19]], a: 0.003, d: 1.6, s: 0, r: 0.3, gain: 0.5 },
    laute:     { label: 'Laute', fam: 'tasten', o: [['sawtooth', 0, 0.45, 0], ['triangle', 0, 0.45, 0]], a: 0.003, d: 0.7, s: 0, r: 0.12, lp: [7, 1.5, 0.22], gain: 0.5 },
    cembalo:   { label: 'Cembalo', fam: 'tasten', o: [['sawtooth', 0, 0.45, 0], ['square', 0, 0.2, 12]], a: 0.002, d: 0.8, s: 0, r: 0.1, lp: [10, 3, 0.3], gain: 0.4 },
    orgel:     { label: 'Orgel', fam: 'tasten', o: [['sine', 0, 0.5, 0], ['sine', 0, 0.3, 12], ['sine', 0, 0.18, 19]], a: 0.02, d: 0.1, s: 0.9, r: 0.09, gain: 0.36 },
    kirchenorgel: { label: 'Kirchenorgel', fam: 'tasten', o: [['sine', 0, 0.4, -12], ['sine', 0, 0.45, 0], ['triangle', 0, 0.25, 12], ['sine', 0, 0.15, 19], ['sawtooth', 0, 0.06, 0]], a: 0.06, d: 0.1, s: 0.95, r: 0.35, gain: 0.3 },
    glocke:    { label: 'Glockenspiel', fam: 'glocken', o: [['sine', 0, 0.7, 0], ['sine', 0, 0.28, 19], ['sine', 0, 0.12, 28]], a: 0.002, d: 1.8, s: 0, r: 0.5, gain: 0.45 },
    spieluhr:  { label: 'Spieluhr', fam: 'glocken', o: [['sine', 0, 0.7, 0], ['sine', 0, 0.25, 24], ['triangle', 3, 0.1, 12]], a: 0.002, d: 0.9, s: 0, r: 0.3, gain: 0.45 },
    xylophon:  { label: 'Xylophon', fam: 'glocken', o: [['sine', 0, 0.8, 0], ['sine', 0, 0.25, 24]], a: 0.002, d: 0.35, s: 0, r: 0.1, gain: 0.5 },
    // Kirchenglocke: Unterton, Schlagton, kleine Terz, Quinte, Oktave — die Terz macht sie so ernst.
    turmglocke: { label: 'Turmglocke', fam: 'glocken', o: [['sine', 0, 0.35, -12], ['sine', 0, 0.6, 0], ['sine', 0, 0.4, 3.16], ['sine', 0, 0.25, 7.02], ['sine', 0, 0.2, 12], ['sine', 0, 0.1, 16.1]], a: 0.004, d: 3.5, s: 0, r: 1, gain: 0.3 },
    streicher: { label: 'Streicher', fam: 'streicher', o: [['sawtooth', -7, 0.4, 0], ['sawtooth', 7, 0.4, 0]], a: 0.16, d: 0.3, s: 0.8, r: 0.3, lp: [3, 3, 0], gain: 0.3 },
    cello:     { label: 'Cello', fam: 'streicher', o: [['sawtooth', -4, 0.5, 0], ['sawtooth', 5, 0.3, 0], ['triangle', 0, 0.3, 0]], a: 0.09, d: 0.4, s: 0.8, r: 0.25, lp: [2.2, 3.2, 0.35], vib: [5.2, 12, 0.3], gain: 0.34 },
    kontrabass: { label: 'Kontrabass', fam: 'streicher', o: [['sawtooth', 0, 0.5, 0], ['triangle', 0, 0.5, 0], ['sine', 0, 0.3, -12]], a: 0.14, d: 0.5, s: 0.85, r: 0.3, lp: [2.5, 2.5, 0], gain: 0.45 },
    floete:    { label: 'Flöte', fam: 'blaeser', o: [['sine', 0, 0.8, 0], ['triangle', 0, 0.14, 12]], a: 0.06, d: 0.2, s: 0.85, r: 0.12, vib: [5, 10, 0.18], gain: 0.42 },
    klarinette: { label: 'Klarinette', fam: 'blaeser', o: [['square', 0, 0.5, 0], ['sine', 0, 0.3, 0]], a: 0.05, d: 0.2, s: 0.85, r: 0.1, lp: [4, 4, 0], vib: [5, 6, 0.3], gain: 0.3 },
    blech:     { label: 'Fanfare', fam: 'blaeser', o: [['sawtooth', 0, 0.6, 0], ['square', 0, 0.12, 0]], a: 0.04, d: 0.2, s: 0.8, r: 0.12, lp: [2, 5, 0.09], gain: 0.32 },
    horn:      { label: 'Horn', fam: 'blaeser', o: [['sawtooth', 0, 0.5, 0], ['triangle', 0, 0.4, 0]], a: 0.1, d: 0.3, s: 0.85, r: 0.2, lp: [1.4, 2.6, 0.25], vib: [4.5, 5, 0.5], gain: 0.4 },
    chor:      { label: 'Chor (Summen)', fam: 'stimmen', o: [['sawtooth', -9, 0.3, 0], ['sawtooth', 8, 0.3, 0], ['triangle', 0, 0.35, 0], ['sine', 0, 0.15, 12]], a: 0.3, d: 0.6, s: 0.85, r: 0.6, lp: [2.2, 2.2, 0], vib: [5, 9, 0.4], gain: 0.32 },
    geist:     { label: 'Geisterstimme', fam: 'stimmen', o: [['sine', 0, 0.8, 0], ['sine', 0, 0.1, 12]], a: 0.25, d: 0.3, s: 0.9, r: 0.5, vib: [5.5, 35, 0.1], gain: 0.4 },
    flaeche:   { label: 'Klangfläche', fam: 'flaechen', o: [['triangle', -6, 0.4, 0], ['sine', 6, 0.4, 0], ['sawtooth', 0, 0.1, 0]], a: 0.4, d: 0.5, s: 0.8, r: 0.7, lp: [2.5, 2.5, 0], gain: 0.34 },
    dunkel:    { label: 'Dunkle Fläche', fam: 'flaechen', o: [['sawtooth', -11, 0.35, 0], ['sawtooth', 10, 0.35, 0], ['triangle', 0, 0.3, -12]], a: 0.9, d: 0.8, s: 0.85, r: 1.4, lp: [1.6, 1.6, 0], gain: 0.4 },
    // Grundton, Oktave darunter und ein Hauch Quinte: ein Ton, der unter allem liegen bleibt.
    droehnen:  { label: 'Dröhnen', fam: 'flaechen', o: [['sine', 0, 0.6, 0], ['sine', 4, 0.4, -12], ['sawtooth', -5, 0.15, 0], ['sine', 0, 0.15, 7]], a: 1.2, d: 1, s: 0.9, r: 2, lp: [2, 2, 0], gain: 0.42 },
    bass:      { label: 'Bass', fam: 'bass', o: [['triangle', 0, 0.9, 0], ['sawtooth', 0, 0.22, 0]], a: 0.005, d: 0.3, s: 0.65, r: 0.08, lp: [5, 2, 0.15], gain: 0.6 },
    zupfbass:  { label: 'Zupfbass', fam: 'bass', o: [['triangle', 0, 0.9, 0], ['sawtooth', 0, 0.2, 0]], a: 0.004, d: 0.55, s: 0, r: 0.1, lp: [6, 1.2, 0.12], gain: 0.62 },
    chip:      { label: 'Spielkonsole', fam: 'sonst', o: [['square', 0, 0.5, 0]], a: 0.002, d: 0.08, s: 0.6, r: 0.04, gain: 0.28 },
  };
  const DRUMS = [
    { id: 'kick', label: 'Bassdrum' }, { id: 'tom', label: 'Trommel' }, { id: 'snare', label: 'Snare' },
    { id: 'clap', label: 'Klatschen' }, { id: 'hat', label: 'Hi-Hat' }, { id: 'ohat', label: 'Becken' },
    // Neue Trommeln nur hinten anhängen: gespeicherte Noten meinen die Zeilennummer.
    { id: 'pauke', label: 'Pauke' }, { id: 'kriegstrommel', label: 'Kriegstrommel' }, { id: 'gong', label: 'Gong' },
  ];
  const TRACK_TYPES = {
    melody: { label: 'Melodie', base: 60, inst: 'klavier', len: 2 },
    chords: { label: 'Akkorde', base: 48, inst: 'flaeche', len: 16 },
    bass:   { label: 'Bass', base: 36, inst: 'bass', len: 4 },
    drums:  { label: 'Schlagzeug', base: 0, inst: '', len: 1 },
  };
  const STEPS_PER_BAR = 16, MAX_BARS = 16, MAX_TRACKS = 8, MAX_NOTES = 1500;
  // Mehrere Stimmen addieren sich — so bleibt auch ein volles Stück unter der Aussteuerungsgrenze.
  const MUSIC_GAIN = 0.6;
  // Pegel des Halls bei vollem Regler, im Verhältnis zum trockenen Klang.
  const HALL_GAIN = 2.5;

  function rowCount(music, track) {
    if (track.type === 'drums') return DRUMS.length;
    const n = SCALES[music.scale].steps.length;
    return track.type === 'chords' ? n + 1 : 2 * n + 1;
  }
  function rowMidi(music, track, row) {
    const s = SCALES[music.scale].steps;
    return TRACK_TYPES[track.type].base + 12 * (track.oct || 0) + music.root + 12 * Math.floor(row / s.length) + s[row % s.length];
  }
  const midiFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // Ein Akkord ist seine Stufe plus die übernächste und die danach (Terz und Quinte der Tonleiter).
  const chordRows = (row) => [row, row + 2, row + 4];

  function cleanMusic(r) {
    r = r || {};
    const m = {
      bpm: int(r.bpm, 40, 220, 100), root: int(r.root, 0, 11, 0),
      scale: SCALES[r.scale] ? r.scale : 'dur',
      bars: int(r.bars, 1, MAX_BARS, 4), swing: num(r.swing, 0, 0.5, 0),
      loop: r.loop !== false, volume: num(r.volume, 0, 1, 0.8), hall: num(r.hall, 0, 1, 0), tracks: [],
    };
    const total = m.bars * STEPS_PER_BAR;
    for (const t of (Array.isArray(r.tracks) ? r.tracks : []).slice(0, MAX_TRACKS)) {
      if (!t || !TRACK_TYPES[t.type]) continue;
      const track = {
        id: /^[a-z0-9]{1,12}$/.test(t.id || '') ? t.id : Math.random().toString(36).slice(2, 8),
        type: t.type, name: String(t.name || TRACK_TYPES[t.type].label).slice(0, 30),
        inst: INSTRUMENTS[t.inst] ? t.inst : TRACK_TYPES[t.type].inst,
        oct: int(t.oct, -1, 1, 0), vol: num(t.vol, 0, 1, 0.8), mute: !!t.mute, notes: [],
      };
      const rows = rowCount(m, track), seen = new Set();
      for (const n of (Array.isArray(t.notes) ? t.notes : []).slice(0, MAX_NOTES)) {
        if (!Array.isArray(n)) continue;
        const step = int(n[0], 0, 1e6, -1), row = int(n[1], 0, 1e6, -1);
        if (step < 0 || step >= total || row < 0 || row >= rows || seen.has(step + ':' + row)) continue;
        seen.add(step + ':' + row);
        track.notes.push([step, row, int(n[2], 1, total - step, 1)]);
      }
      m.tracks.push(track);
    }
    return m;
  }
  const stepSeconds = (m) => 60 / m.bpm / 4;
  const musicSeconds = (m) => m.bars * STEPS_PER_BAR * stepSeconds(m);
  // Swing: jedes zweite Sechzehntel kommt etwas später.
  const stepTime = (m, step) => (step + (step % 2 ? m.swing : 0)) * stepSeconds(m);

  function playNote(ctx, dest, instId, freq, t, dur, vel = 1) {
    const I = INSTRUMENTS[instId] || INSTRUMENTS.klavier, peak = Math.max(0.0002, vel * I.gain);
    const g = ctx.createGain();
    let stop;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + I.a);
    if (I.s <= 0) {
      // Gezupft/angeschlagen: klingt unabhängig von der Notenlänge aus.
      stop = t + I.a + I.d + I.r;
      g.gain.exponentialRampToValueAtTime(0.0001, stop);
    } else {
      const end = t + Math.max(dur, I.a + 0.03);
      g.gain.setTargetAtTime(peak * I.s, t + I.a, I.d / 3);
      g.gain.setTargetAtTime(0.0001, end, I.r / 4);
      stop = end + I.r * 1.6;
    }
    let head = g;
    if (I.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.Q.value = 0.7;
      const hz = (k) => Math.min(18000, Math.max(120, freq * k));
      f.frequency.setValueAtTime(hz(I.lp[0]), t);
      if (I.lp[2] > 0) f.frequency.exponentialRampToValueAtTime(hz(I.lp[1]), t + I.lp[2]);
      f.connect(g); head = f;
    }
    let lfo = null, depth = null;
    if (I.vib) {
      lfo = ctx.createOscillator(); depth = ctx.createGain();
      lfo.frequency.value = I.vib[0];
      depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(I.vib[1], t + I.vib[2] + 0.1);
      lfo.connect(depth); lfo.start(t); lfo.stop(stop);
    }
    for (const [type, cents, level, semis] of I.o) {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = type; o.frequency.value = freq * Math.pow(2, semis / 12); o.detune.value = cents;
      og.gain.value = level;
      if (depth) depth.connect(o.detune);
      o.connect(og); og.connect(head);
      o.start(t); o.stop(stop);
    }
    g.connect(dest);
    return stop;
  }
  function playDrum(ctx, dest, id, t, vel = 1) {
    const g = ctx.createGain();
    g.connect(dest);
    const fade = (level, len) => { g.gain.setValueAtTime(level * vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len); };
    const tone = (type, f0, f1, len, level = 1) => {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
      if (level === 1) o.connect(g); else { const part = ctx.createGain(); part.gain.value = level; o.connect(part); part.connect(g); }
      o.start(t); o.stop(t + len + 0.05);
    };
    const hiss = (type, hz, q, len, to = g) => {
      const n = noiseSource(ctx), f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = hz; f.Q.value = q;
      n.connect(f); f.connect(to); n.start(t, Math.random()); n.stop(t + len + 0.05);
    };
    if (id === 'kick') { fade(0.9, 0.32); tone('sine', 150, 42, 0.13); }
    else if (id === 'tom') { fade(0.7, 0.4); tone('sine', 190, 95, 0.3); hiss('bandpass', 400, 1, 0.05); }
    else if (id === 'snare') { fade(0.55, 0.2); tone('triangle', 200, 120, 0.1); hiss('bandpass', 1900, 0.7, 0.2); }
    else if (id === 'hat') { fade(0.28, 0.05); hiss('highpass', 7000, 0.7, 0.05); }
    else if (id === 'ohat') { fade(0.24, 0.35); hiss('highpass', 6000, 0.7, 0.35); }
    else if (id === 'pauke') { fade(0.85, 0.9); tone('sine', 98, 87, 0.9); tone('triangle', 196, 174, 0.25, 0.3); hiss('lowpass', 500, 0.7, 0.04); }
    else if (id === 'kriegstrommel') { fade(1, 0.7); tone('sine', 95, 38, 0.7); hiss('lowpass', 300, 0.7, 0.12); }
    else if (id === 'gong') { fade(0.6, 2.4); tone('sine', 110, 104, 2.4, 0.6); tone('sine', 163, 158, 2.4, 0.35); hiss('bandpass', 320, 2, 2.4); }
    else if (id === 'clap') {
      // Drei dicht aufeinanderfolgende Schläge, dann Ausklang.
      const lvl = 0.5 * vel;
      g.gain.setValueAtTime(0.0001, t);
      for (const dt of [0, 0.012, 0.025]) { g.gain.setValueAtTime(lvl, t + dt); g.gain.exponentialRampToValueAtTime(lvl * 0.2, t + dt + 0.01); }
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      hiss('bandpass', 1300, 0.9, 0.2);
    }
  }
  /* Alles, was in Schritt `step` beginnt, zum Zeitpunkt t einplanen. */
  function scheduleStep(ctx, music, index, gains, step, t) {
    const sec = stepSeconds(music);
    for (const tr of music.tracks) {
      if (tr.mute) continue;
      const list = index.get(tr.id + ':' + step);
      if (!list) continue;
      const dest = gains.get(tr.id);
      for (const [, row, len] of list) {
        if (tr.type === 'drums') playDrum(ctx, dest, DRUMS[row].id, t);
        else if (tr.type === 'chords') for (const r of chordRows(row)) playNote(ctx, dest, tr.inst, midiFreq(rowMidi(music, tr, r)), t, len * sec * 0.96, 0.6);
        else playNote(ctx, dest, tr.inst, midiFreq(rowMidi(music, tr, row)), t, len * sec * 0.92);
      }
    }
  }
  function indexNotes(music) {
    const index = new Map();
    for (const tr of music.tracks) for (const n of tr.notes) {
      const k = tr.id + ':' + n[0];
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(n);
    }
    return index;
  }
  function trackGains(ctx, music, dest, gains = new Map()) {
    for (const tr of music.tracks) {
      if (!gains.has(tr.id)) { const g = ctx.createGain(); g.connect(dest); gains.set(tr.id, g); }
      gains.get(tr.id).gain.value = tr.vol;
    }
    return gains;
  }
  /* Hall für die ganze Musik: der Klang läuft zusätzlich durch einen großen,
     dunklen Raum (abklingendes Rauschen als Raumantwort). Das Rauschen ist
     fest ausgerechnet, damit der Raum im Studio und im Spiel derselbe ist. */
  const hallCache = new WeakMap();
  function hallBuffer(ctx) {
    let b = hallCache.get(ctx);
    if (!b) {
      const n = Math.round(ctx.sampleRate * 3.2);
      b = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = b.getChannelData(0);
      // Die ersten 20 ms bleiben leer: der Raum antwortet erst nach dem Ton selbst.
      let seed = 20261002;
      for (let i = Math.round(ctx.sampleRate * 0.02); i < n; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        d[i] = (seed / 2147483648 - 1) * Math.pow(1 - i / n, 2.6);
      }
      hallCache.set(ctx, b);
    }
    return b;
  }
  /* Rückgabe: set(Anteil 0…1). Der Raum wird erst gebaut, wenn er gebraucht wird. */
  function hallSend(ctx, from, dest) {
    let wet = null;
    return (amount) => {
      if (!wet) {
        if (amount <= 0) return;
        const room = ctx.createConvolver(), dark = ctx.createBiquadFilter();
        room.buffer = hallBuffer(ctx);
        dark.type = 'lowpass'; dark.frequency.value = 2800; dark.Q.value = 0.5;
        wet = ctx.createGain(); wet.gain.value = amount * HALL_GAIN;
        from.connect(room); room.connect(dark); dark.connect(wet); wet.connect(dest);
        return;
      }
      wet.gain.setTargetAtTime(amount * HALL_GAIN, ctx.currentTime, 0.03);
    };
  }
  /* Laufende Musik. Geplant wird immer nur ein Viertelsekunden-Fenster im
     Voraus — so greifen Änderungen (Studio) sofort, und die Schleife hat
     keine Nahtstelle, weil ausklingende Töne einfach weiterklingen. */
  function createMusicPlayer(def, dest, opts = {}) {
    const ctx = context();
    let music = cleanMusic(def), index = indexNotes(music);
    const master = ctx.createGain();
    const level = MUSIC_GAIN * num(opts.volume, 0, 1, 1);
    master.gain.value = music.volume * level;
    master.connect(dest);
    const hall = hallSend(ctx, master, dest);
    hall(music.hall);
    const gains = trackGains(ctx, music, master);
    const loop = opts.loop == null ? music.loop : !!opts.loop;
    let step = 0, origin = 0, timer = null, done = null, lastBus = 0, state = 'idle';
    const total = () => music.bars * STEPS_PER_BAR;
    const ended = new Promise((res) => { done = res; });
    function tick() {
      if (state !== 'running') return;
      const now = ctx.currentTime;
      if (now - lastBus > 1) { lastBus = now; refreshBus(); }
      while (true) {
        if (step >= total()) {
          if (!loop) { finish(Math.max(0, origin + musicSeconds(music) + 1.5 - now)); return; }
          origin += musicSeconds(music); step = 0;
        }
        const t = origin + stepTime(music, step);
        // Im Hintergrund-Tab laufen Zeitgeber nur noch im Sekundentakt — dann weiter vorausplanen.
        if (t > now + (document.hidden ? 1.8 : 0.25)) break;
        // Nach einer Pause des Tabs nichts Verpasstes nachholen.
        if (t >= now - 0.05) scheduleStep(ctx, music, index, gains, step, Math.max(t, now));
        step++;
      }
    }
    function finish(after) {
      clearInterval(timer); timer = null; state = 'done';
      document.removeEventListener('visibilitychange', tick);
      setTimeout(() => { try { master.disconnect(); } catch (_) {} done(); }, after * 1000 + 50);
    }
    return {
      ended,
      start(fade = 0) {
        origin = ctx.currentTime + 0.06; step = 0;
        if (fade > 0) {
          const v = master.gain.value;
          master.gain.setValueAtTime(0.0001, ctx.currentTime); master.gain.linearRampToValueAtTime(v, ctx.currentTime + fade);
        }
        state = 'running';
        tick();
        if (state === 'running') { timer = setInterval(tick, 40); document.addEventListener('visibilitychange', tick); }
        return this;
      },
      stop(fade = 0) {
        if (state !== 'running') return;
        fade = num(fade, 0, 30, 0);
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setTargetAtTime(0.0001, ctx.currentTime, Math.max(0.02, fade / 4));
        finish(Math.max(0.15, fade));
      },
      get playing() { return state === 'running'; },
      /* Stelle in Schritten (mit Nachkommastellen) — für die Abspielmarke. */
      position() {
        const p = (ctx.currentTime - origin) / stepSeconds(music);
        return p < 0 ? 0 : loop ? p % total() : Math.min(p, total());
      },
      update(next) {
        const tempo = music.bpm, pos = (ctx.currentTime - origin) / stepSeconds(music);
        music = cleanMusic(next); index = indexNotes(music);
        trackGains(ctx, music, master, gains);
        master.gain.setTargetAtTime(music.volume * level, ctx.currentTime, 0.03);
        hall(music.hall);
        // Tempo geändert: an derselben Stelle im Stück bleiben.
        if (music.bpm !== tempo) origin = ctx.currentTime - pos * stepSeconds(music);
      },
    };
  }

  /* ── Aufnahmen und hochgeladene Dateien ────────────────────────────── */
  const ROLES = ['sfx', 'music', 'voice'];
  function cleanClip(r) {
    r = r || {};
    return {
      start: num(r.start, 0, 3600, 0), end: num(r.end, 0, 3600, 0),      // end 0 = bis zum Schluss
      fadeIn: num(r.fadeIn, 0, 30, 0), fadeOut: num(r.fadeOut, 0, 30, 0),
      gain: num(r.gain, 0, 8, 1), loop: !!r.loop,
      role: ROLES.includes(r.role) ? r.role : 'sfx',
    };
  }
  function clipSpan(buffer, c) {
    const start = Math.min(c.start, Math.max(0, buffer.duration - 0.01));
    const end = c.end > start ? Math.min(c.end, buffer.duration) : buffer.duration;
    return [start, end];
  }
  function playClipInto(ctx, buffer, c, dest, t0, opts = {}) {
    const [start, end] = clipSpan(buffer, c), rate = num(opts.rate, 0.25, 4, 1);
    const loop = opts.loop == null ? c.loop : !!opts.loop;
    const len = (end - start) / rate, level = c.gain * num(opts.volume, 0, 1, 1);
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buffer; src.playbackRate.value = rate;
    const fin = Math.min(c.fadeIn, len / 2), fout = Math.min(c.fadeOut, len / 2);
    g.gain.setValueAtTime(fin > 0 ? 0.0001 : level, t0);
    if (fin > 0) g.gain.linearRampToValueAtTime(level, t0 + fin);
    if (loop) { src.loop = true; src.loopStart = start; src.loopEnd = end; src.start(t0, start); }
    else {
      if (fout > 0) { g.gain.setValueAtTime(level, t0 + len - fout); g.gain.linearRampToValueAtTime(0.0001, t0 + len); }
      src.start(t0, start, end - start);
    }
    src.connect(g); g.connect(dest);
    return { src, gain: g, duration: loop ? Infinity : len };
  }

  /* ── Sprechtexte ───────────────────────────────────────────────────── */
  function cleanSpeech(r) {
    r = r || {};
    return {
      text: String(r.text || '').slice(0, 2000),
      lang: /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(r.lang || '') ? r.lang : 'de',
      rate: num(r.rate, 0.5, 2, 1), pitch: num(r.pitch, 0, 2, 1),
    };
  }
  function stopSpeech() { try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (_) {} }
  function speak(s, opts = {}) {
    const synth = window.speechSynthesis;
    const text = String(opts.text != null ? opts.text : s.text).slice(0, 2000);
    if (!synth || !window.SpeechSynthesisUtterance || !text.trim() || busLevel('sfx') <= 0) return Promise.resolve(false);
    return new Promise((res) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = String(opts.lang || s.lang); u.rate = s.rate; u.pitch = s.pitch;
      u.volume = busLevel('sfx') * num(opts.volume, 0, 1, 1);
      // Eine zur Sprache passende Stimme des Geräts, falls es eine gibt.
      const voices = synth.getVoices() || [], want = u.lang.toLowerCase();
      const voice = voices.find((v) => v.lang.toLowerCase() === want) || voices.find((v) => v.lang.toLowerCase().startsWith(want.slice(0, 2)));
      if (voice) u.voice = voice;
      u.onend = () => res(true); u.onerror = () => res(false);
      if (opts.queue !== true) synth.cancel();
      synth.speak(u);
    });
  }

  /* ── Rendern in eine Datei (Studio: Wellenbild, .wav) ──────────────── */
  function offline(seconds, sampleRate) {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    return new Ctx(1, Math.max(1, Math.ceil(seconds * sampleRate)), sampleRate);
  }
  function renderSfx(def, sampleRate = 44100) {
    const p = cleanSfx(def), ctx = offline(sfxLength(p), sampleRate);
    playSfxInto(ctx, p, ctx.destination, 0);
    return ctx.startRendering();
  }
  /* seamless: zwei Durchläufe rendern und den zweiten ausschneiden — er
     enthält den Ausklang des ersten und lässt sich nahtlos wiederholen. */
  async function renderMusic(def, { seamless = false, sampleRate = 44100 } = {}) {
    const m = cleanMusic(def), len = musicSeconds(m), total = m.bars * STEPS_PER_BAR;
    // Einmaliges Stück: Platz für den Ausklang — mit Hall braucht er länger.
    const ctx = offline(seamless ? len * 2 : len + (m.hall > 0 ? 4.5 : 2.5), sampleRate);
    const master = ctx.createGain();
    master.gain.value = m.volume * MUSIC_GAIN; master.connect(ctx.destination);
    hallSend(ctx, master, ctx.destination)(m.hall);
    const gains = trackGains(ctx, m, master), index = indexNotes(m);
    for (let pass = 0; pass < (seamless ? 2 : 1); pass++)
      for (let s = 0; s < total; s++) scheduleStep(ctx, m, index, gains, s, pass * len + stepTime(m, s));
    const buf = await ctx.startRendering();
    if (!seamless) return buf;
    const n = Math.round(len * sampleRate), cut = ctx.createBuffer(1, n, sampleRate);
    cut.copyToChannel(buf.getChannelData(0).subarray(n, 2 * n), 0);
    return cut;
  }
  function renderClip(buffer, clip, sampleRate = 44100) {
    const c = Object.assign(cleanClip(clip), { loop: false }), [a, b] = clipSpan(buffer, c);
    const ctx = offline(b - a, sampleRate);
    playClipInto(ctx, buffer, c, ctx.destination, 0);
    return ctx.startRendering();
  }
  /* 16-Bit-PCM, Mono (Kanäle werden gemittelt). Was über die Aussteuerungsgrenze
     ginge, wird im Ganzen leiser gemacht statt abgeschnitten. */
  function encodeWav(buffer) {
    const n = buffer.length, ch = buffer.numberOfChannels, sr = buffer.sampleRate;
    const data = new DataView(new ArrayBuffer(44 + n * 2));
    const text = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
    text(0, 'RIFF'); data.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt ');
    data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true);
    data.setUint32(24, sr, true); data.setUint32(28, sr * 2, true); data.setUint16(32, 2, true); data.setUint16(34, 16, true);
    text(36, 'data'); data.setUint32(40, n * 2, true);
    const chans = [], mix = new Float32Array(n);
    for (let c = 0; c < ch; c++) chans.push(buffer.getChannelData(c));
    let peak = 0;
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let c = 0; c < ch; c++) v += chans[c][i];
      mix[i] = v / ch;
      if (Math.abs(mix[i]) > peak) peak = Math.abs(mix[i]);
    }
    const scale = peak > 1 ? 1 / peak : 1;
    for (let i = 0; i < n; i++) {
      const v = mix[i] * scale;
      data.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    }
    return data.buffer;
  }

  /* ── Laden und Abspielen im Spiel ──────────────────────────────────── */
  const KINDS = ['sfx', 'music', 'clip', 'speech'];
  class Sound {
    constructor(def, buffer) {
      this.kind = def.kind;
      this.title = String(def.title || '');
      this.buffer = buffer || null;
      this.def = this.kind === 'sfx' ? cleanSfx(def.sfx) : this.kind === 'music' ? cleanMusic(def.music)
        : this.kind === 'clip' ? cleanClip(def.clip) : cleanSpeech(def.speech);
      this.role = this.kind === 'music' ? 'music' : this.kind === 'clip' ? this.def.role : 'sfx';
      this.active = new Set();
    }
    get duration() {
      return this.kind === 'sfx' ? sfxLength(this.def) : this.kind === 'music' ? musicSeconds(this.def)
        : this.kind === 'clip' && this.buffer ? clipSpan(this.buffer, this.def).reduce((a, b) => b - a) : 0;
    }
    get playing() { return this.active.size > 0; }
    /* opts: volume (0…1), rate (Tonhöhe/Tempo von Effekten und Aufnahmen),
       loop (true/false statt der Voreinstellung), fade (Einblenden in s),
       text/lang (Sprechtext ersetzen, z.B. durch die Übersetzung). */
    play(opts = {}) {
      const ctx = context();
      refreshBus();
      const dest = out(this.role), t = ctx.currentTime + 0.01;
      let handle;
      if (this.kind === 'speech') {
        handle = { stop: stopSpeech, ended: speak(this.def, opts) };
      } else if (this.kind === 'music') {
        // Dieselbe Musik läuft nur einmal: ein zweiter Aufruf ändert nichts.
        const running = [...this.active][0];
        if (running) return running;
        const player = createMusicPlayer(this.def, dest, opts).start(num(opts.fade, 0, 30, 0));
        handle = { stop: (fade) => player.stop(fade), ended: player.ended, player };
      } else if (this.kind === 'sfx') {
        const r = playSfxInto(ctx, this.def, dest, t, num(opts.volume, 0, 1, 1), num(opts.rate, 0.25, 4, 1));
        let finish;
        const ended = new Promise((res) => { finish = res; });
        const timer = setTimeout(() => { r.nodes.forEach((n) => { try { n.disconnect(); } catch (_) {} }); finish(); }, r.duration * 1000 + 80);
        handle = { ended, stop: () => { clearTimeout(timer); r.nodes.forEach((n) => { try { n.disconnect(); } catch (_) {} }); finish(); } };
      } else {
        if (!this.buffer) return { stop() {}, ended: Promise.resolve() };
        const c = playClipInto(ctx, this.buffer, opts.fade > 0 ? Object.assign({}, this.def, { fadeIn: opts.fade }) : this.def, dest, t, opts);
        const ended = new Promise((res) => { c.src.onended = res; });
        handle = {
          ended,
          stop: (fade) => {
            fade = num(fade, 0, 30, 0);
            c.gain.gain.cancelScheduledValues(ctx.currentTime);
            c.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, Math.max(0.01, fade / 4));
            try { c.src.stop(ctx.currentTime + Math.max(0.05, fade)); } catch (_) {}
          },
        };
      }
      // Wer stoppt, ist sofort "aus" — auch wenn der Ton noch ausblendet.
      const halt = handle.stop;
      handle.stop = (fade) => { this.active.delete(handle); halt(fade); };
      this.active.add(handle);
      Promise.resolve(handle.ended).then(() => this.active.delete(handle));
      return handle;
    }
    /* opts.fade: Ausblenden in Sekunden (Musik, Aufnahmen). */
    stop(opts = {}) { for (const h of [...this.active]) h.stop(num(opts.fade, 0, 30, 0)); }
  }

  const cache = new Map();        // Adresse → Promise<Sound>
  const loaded = new Map();       // Adresse → Sound (zum sofortigen Stoppen)
  function resolve(url) {
    url = String(url);
    if (!/\.json(\?|$)/.test(url)) url += '.json';
    return new URL(url, document.baseURI).href;
  }
  async function fetchSound(href) {
    const r = await fetch(href, { cache: 'no-cache' });
    if (!r.ok) throw new Error('Ton nicht gefunden: ' + href);
    const def = await r.json();
    if (!def || !def[MARK] || !KINDS.includes(def.kind)) throw new Error('Keine Ton-Datei aus dem Studio: ' + href);
    let buffer = null;
    if (def.kind === 'clip') {
      // Nur ein Dateiname neben der Beschreibung — kein Pfad, keine fremde Adresse.
      if (!/^[a-z0-9][a-z0-9-]*\.[a-z0-9]{2,4}$/.test(def.file || '')) throw new Error('Ton ohne Audiodatei: ' + href);
      const file = new URL(def.file + '?v=' + encodeURIComponent(def.rev || 0), href).href;
      const a = await fetch(file);
      if (!a.ok) throw new Error('Audiodatei fehlt: ' + file);
      buffer = await decode(await a.arrayBuffer());
    }
    const sound = new Sound(def, buffer);
    loaded.set(href, sound);
    return sound;
  }
  function decode(bytes) {
    const ctx = context();
    // Safari kennt nur die Rückruf-Form.
    return new Promise((res, rej) => { const p = ctx.decodeAudioData(bytes, res, rej); if (p && p.catch) p.catch(rej); });
  }
  function load(url) {
    const href = resolve(url);
    if (!cache.has(href)) {
      const p = fetchSound(href);
      cache.set(href, p);
      p.catch(() => cache.delete(href));
    }
    return cache.get(href);
  }

  window.BrettStudioSound = {
    load,
    preload: (urls) => Promise.all((urls || []).map((u) => load(u).catch(() => null))),
    /* Laden (einmalig) und abspielen. Fehler landen in der Konsole, nicht im Spiel. */
    play: (url, opts) => load(url).then((s) => s.play(opts)).catch((e) => { console.warn('[BrettStudioSound]', e.message); return null; }),
    stop: (url, opts) => { const s = loaded.get(resolve(url)); if (s) s.stop(opts); },
    stopAll: (opts) => { stopSpeech(); for (const s of loaded.values()) s.stop(opts); },
    fromDefinition: (def, buffer) => new Sound(def, buffer),
    /* Bausteine für das Studio. */
    engine: {
      MARK, KINDS, WAVES, SCALES, INSTRUMENTS, FAMILIES, DRUMS, TRACK_TYPES, ROLES, STEPS_PER_BAR, MAX_BARS, MAX_TRACKS,
      context, out, decode,
      useSiteVolume: (on) => { siteVolume = !!on; refreshBus(); },
      cleanSfx, sfxLength, playSfxInto, renderSfx,
      cleanMusic, rowCount, rowMidi, chordRows, midiFreq, stepSeconds, musicSeconds, playNote, playDrum, createMusicPlayer, renderMusic,
      cleanClip, clipSpan, playClipInto, renderClip,
      cleanSpeech, speak, stopSpeech, encodeWav,
    },
  };
})();
