// sound.js — tiny shared sound helper for brettspiele.fun games.
// Browser-safe: sounds are only played after user interaction or explicit game events.
// Adds a persistent, cross-game mute toggle and auto-injects a small speaker
// button into each game's top action bar (next to the language/theme controls).
(() => {
  'use strict';

  const STORE_KEY = 'brettspiele.muted';
  const VOL_KEY   = 'brettspiele.volumes';

  function loadMuted() {
    try { return localStorage.getItem(STORE_KEY) === '1'; } catch (_) { return false; }
  }
  function loadVols() {
    try { return { ...{music:18, sfx:100}, ...JSON.parse(localStorage.getItem(VOL_KEY) || '{}') }; }
    catch (_) { return {music:18, sfx:100}; }
  }
  let muted = loadMuted();
  let vols  = loadVols();

  function saveVols() {
    try { localStorage.setItem(VOL_KEY, JSON.stringify(vols)); } catch (_) {}
  }

  /* ===== Effekte: erzeugt statt abgespielt =========================== */
  // Früher lagen hier MP3-Dateien (Karte ziehen, Sieg, Hintergrundmusik).
  // Ihre Herkunft ließ sich nicht belegen, deshalb entstehen die Klänge jetzt
  // wie das Würfeln per Web Audio — die Aufrufe der Spiele bleiben gleich.
  const SYNTH = {
    // Karte ziehen: kurzes, heller werdendes Wischen und ein leises Aufsetzen.
    draw(c, dest, t, vol, rate) {
      const len = 0.17 / rate, n = Math.ceil(c.sampleRate * len);
      const buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource(); src.buffer = buf;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
      bp.frequency.setValueAtTime(900 * rate, t);
      bp.frequency.exponentialRampToValueAtTime(3400 * rate, t + len);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.8 * vol, t + len * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(bp); bp.connect(g); g.connect(dest);
      src.start(t); src.stop(t + len + 0.01);
      const o = c.createOscillator(), og = c.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(220 * rate, t + len * 0.8);
      o.frequency.exponentialRampToValueAtTime(110 * rate, t + len * 0.8 + 0.05);
      og.gain.setValueAtTime(0.22 * vol, t + len * 0.8);
      og.gain.exponentialRampToValueAtTime(0.0001, t + len * 0.8 + 0.06);
      o.connect(og); og.connect(dest);
      o.start(t + len * 0.8); o.stop(t + len * 0.8 + 0.08);
    },
    // Sieg: kurze Fanfare, Dreiklang aufwärts, der letzte Ton bleibt stehen.
    victory(c, dest, t, vol, rate) {
      const notes = [[523.25, 0, 0.16], [659.25, 0.16, 0.16], [783.99, 0.32, 0.16], [1046.5, 0.5, 0.9]];
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      lp.connect(dest);
      for (const [hz, at, len] of notes) {
        const g = c.createGain(), t0 = t + at;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.3 * vol, t0 + 0.02);
        g.gain.setValueAtTime(0.3 * vol, t0 + len * 0.6);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
        g.connect(lp);
        for (const [type, det, lvl] of [['sawtooth', 0, 0.5], ['triangle', 7, 0.6]]) {
          const o = c.createOscillator(), og = c.createGain();
          o.type = type; o.frequency.value = hz * rate; o.detune.value = det; og.gain.value = lvl;
          o.connect(og); og.connect(g);
          o.start(t0); o.stop(t0 + len + 0.02);
        }
      }
    },
  };
  const volumes = { draw: 0.55, victory: 0.7 };

  // opts: volume (0…1), rate (Tonhöhe/Tempo).
  function play(name, opts = {}) {
    const make = SYNTH[name];
    if (!make) return;
    const c = _getAc(); if (!c) return;            // null, wenn stumm geschaltet
    const vol = Math.max(0, Math.min(1, opts.volume ?? volumes[name] ?? 0.6));
    const rate = Math.max(0.25, Math.min(4, opts.rate ?? 1));
    const go = () => { try { make(c, _dest(c), c.currentTime + 0.005, vol, rate); } catch (_) {} };
    if (c.state !== 'running') c.resume().then(go).catch(() => {}); else go();
  }

  /* ===== Hintergrundmusik ============================================= */
  // Eine gemeinsame Musikdatei gibt es nicht mehr. Spiele bringen ihre Musik
  // als Stück aus dem Ton-Studio mit (studio-sound.js, sounds/<name>.json);
  // der Musik-Regler hier gilt dort weiter. startMusic/stopMusic bleiben für
  // ältere Aufrufe bestehen und tun nichts.
  function startMusic() {}
  function stopMusic() {}

  function notify() {
    try { window.dispatchEvent(new CustomEvent('brettspiele-sound-change', { detail: { muted } })); } catch (_) {}
  }
  function setMusicVolume(pct) {
    vols.music = Math.max(0, Math.min(100, Math.round(pct)));
    saveVols();
    notify();
  }
  function getMusicVolume() { return vols.music; }
  function setSfxVolume(pct) {
    vols.sfx = Math.max(0, Math.min(100, Math.round(pct)));
    saveVols();
    if (_acGain) { try { _acGain.gain.value = vols.sfx / 100; } catch (_) {} }
    notify();
  }
  function getSfxVolume() { return vols.sfx; }

  function setMuted(value) {
    muted = !!value;
    try { localStorage.setItem(STORE_KEY, muted ? '1' : '0'); } catch (_) {}
    syncButtons();
    notify();
  }
  function isMuted() { return muted; }
  function toggleMuted() { setMuted(!muted); return muted; }
  function preload() {}              // nichts mehr zu laden — bleibt für ältere Aufrufe

  /* ===== Mute button (auto-injected) ================================= */
  const LABELS = {
    on:  { de:'Ton ausschalten', en:'Mute sound', fr:'Couper le son', es:'Silenciar sonido', it:'Disattiva audio', ru:'Выключить звук', zh:'关闭声音', ja:'音を消す' },
    off: { de:'Ton einschalten', en:'Unmute sound', fr:'Activer le son', es:'Activar sonido', it:'Attiva audio', ru:'Включить звук', zh:'开启声音', ja:'音を出す' },
  };
  function lang() {
    try { return (window.BFI18N && window.BFI18N.getLanguage && window.BFI18N.getLanguage()) || 'de'; } catch (_) { return 'de'; }
  }
  function label() {
    const l = lang();
    const set = muted ? LABELS.off : LABELS.on;
    return set[l] || set.de;
  }

  function injectStyle() {
    if (document.getElementById('brett-sound-style')) return;
    const st = document.createElement('style');
    st.id = 'brett-sound-style';
    st.textContent =
      '.brett-sound-toggle{cursor:pointer}' +
      '.brett-sound-toggle .bs-ico{font-size:1.05em;line-height:1;pointer-events:none}' +
      '.brett-sound-toggle.bs-default{display:inline-flex;align-items:center;justify-content:center;' +
        'width:2.2em;height:2.2em;padding:0;border-radius:8px;border:1px solid rgba(128,128,128,.4);' +
        'background:rgba(128,128,128,.14);color:inherit;font:inherit}' +
      '.brett-sound-toggle.bs-default:hover{background:rgba(128,128,128,.26)}' +
      '.brett-sound-toggle.bs-muted{opacity:.7}' +
      '.brett-sound-toggle--floating{position:fixed;right:14px;bottom:14px;z-index:99999}';
    (document.head || document.documentElement).appendChild(st);
  }

  function syncOne(btn) {
    btn.classList.toggle('bs-muted', muted);
    btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    btn.title = label();
    btn.setAttribute('aria-label', label());
    const ico = btn.querySelector('.bs-ico');
    if (ico) ico.textContent = muted ? '🔇' : '🔊';
  }
  function syncButtons() {
    document.querySelectorAll('.brett-sound-toggle').forEach(syncOne);
  }

  function makeButton(mimicClass) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'brett-sound-toggle' + (mimicClass ? ' ' + mimicClass : ' bs-default');
    btn.innerHTML = '<span class="bs-ico" aria-hidden="true"></span>';
    btn.addEventListener('click', (e) => { e.preventDefault(); toggleMuted(); });
    syncOne(btn);
    return btn;
  }

  function mount() {
    if (document.querySelector('.brett-sound-toggle')) return;
    injectStyle();
    const sel = document.querySelector('[data-language-select]');
    if (sel && sel.parentElement) {
      const bar = sel.parentElement;
      const sib = bar.querySelector('button');
      const mimic = (sib && sib.className) ? sib.className : '';
      const btn = makeButton(mimic);
      const anchor = sib || sel;
      anchor.insertAdjacentElement('afterend', btn);
    } else {
      const btn = makeButton('');
      btn.classList.add('brett-sound-toggle--floating');
      (document.body || document.documentElement).appendChild(btn);
    }
  }

  // Einen Effekt wiederholen, bis die Zeit um ist.
  function playLoop(name, durationMs) {
    if (!SYNTH[name]) return;
    play(name);
    const timer = setInterval(() => play(name), 260);
    setTimeout(() => clearInterval(timer), Math.max(0, durationMs || 0));
  }

  /* ===== Synthetic dice-roll sound (Web Audio API) ==================== */
  let _ac = null;
  let _acGain = null;

  function _getAc() {
    if (muted) return null;
    try {
      if (!_ac) _ac = new (window.AudioContext || window.webkitAudioContext)();
      if (_ac.state === 'suspended') _ac.resume();
      return _ac;
    } catch(_) { return null; }
  }
  function _dest(c) {
    if (!_acGain || _acGain.context !== c) {
      _acGain = c.createGain();
      _acGain.gain.value = vols.sfx / 100;
      _acGain.connect(c.destination);
    }
    return _acGain;
  }

  function diceRoll(durationMs) {
    const c = _getAc(); if (!c) return;
    const dur = ((durationMs != null ? durationMs : 1300)) / 1000;
    function schedule() {
      const t = c.currentTime;
      const dest = _dest(c);
      // Rumble layer
      const rumLen = Math.ceil(c.sampleRate * dur);
      const rumBuf = c.createBuffer(1, rumLen, c.sampleRate);
      const rd = rumBuf.getChannelData(0);
      for (let ri = 0; ri < rumLen; ri++) rd[ri] = Math.random() * 2 - 1;
      const rum = c.createBufferSource(); rum.buffer = rumBuf;
      const rlp = c.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 260;
      const rg = c.createGain();
      rg.gain.setValueAtTime(0.30, t);
      rg.gain.linearRampToValueAtTime(0.001, t + dur);
      rum.connect(rlp); rlp.connect(rg); rg.connect(dest);
      rum.start(t); rum.stop(t + dur + 0.01);
      // Rattling taps
      const N = 26;
      for (let k = 0; k < N; k++) {
        const progress = k / (N - 1);
        let dt = Math.pow(progress, 1.85) * dur * 0.90 + (Math.random() - 0.5) * 0.030;
        dt = Math.max(0.003, Math.min(dt, dur - 0.05));
        const earlyness = 1 - progress;
        const tapLen = 0.012 + Math.random() * 0.024;
        const tapSamples = Math.ceil(c.sampleRate * tapLen);
        const tapBuf = c.createBuffer(1, tapSamples, c.sampleRate);
        const td = tapBuf.getChannelData(0);
        for (let j = 0; j < tapSamples; j++) td[j] = Math.random() * 2 - 1;
        const tap = c.createBufferSource(); tap.buffer = tapBuf;
        const bpf = c.createBiquadFilter(); bpf.type = 'bandpass';
        bpf.frequency.value = 600 + earlyness * 400 + Math.random() * 700;
        bpf.Q.value = 1.6 + Math.random() * 2.2;
        const amp = earlyness * 0.56 + 0.09 + Math.random() * 0.15;
        const tg = c.createGain();
        tg.gain.setValueAtTime(amp, t + dt);
        tg.gain.exponentialRampToValueAtTime(0.001, t + dt + tapLen);
        tap.connect(bpf); bpf.connect(tg); tg.connect(dest);
        tap.start(t + dt); tap.stop(t + dt + tapLen + 0.004);
      }
      // Settling clicks at end
      [dur - 0.130, dur - 0.065, dur - 0.018].forEach(dt => {
        if (dt < 0.005) return;
        const sLen = Math.ceil(c.sampleRate * 0.016);
        const sBuf = c.createBuffer(1, sLen, c.sampleRate);
        const sd = sBuf.getChannelData(0);
        for (let si = 0; si < sLen; si++) sd[si] = Math.random() * 2 - 1;
        const settl = c.createBufferSource(); settl.buffer = sBuf;
        const sbp = c.createBiquadFilter(); sbp.type = 'bandpass';
        sbp.frequency.value = 1100 + Math.random() * 600;
        sbp.Q.value = 3.5;
        const sg = c.createGain();
        sg.gain.setValueAtTime(0.28, t + dt);
        sg.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.016);
        settl.connect(sbp); sbp.connect(sg); sg.connect(dest);
        settl.start(t + dt); settl.stop(t + dt + 0.020);
      });
    }
    if (c.state !== 'running') { c.resume().then(schedule); } else { schedule(); }
  }

  window.BrettSounds = {
    play, playLoop, preload,
    diceRoll,
    setMuted, isMuted, toggleMuted,
    startMusic, stopMusic,
    setMusicVolume, getMusicVolume,
    setSfxVolume, getSfxVolume,
    mountButton: (el) => {
      if (typeof el === 'string') el = document.querySelector(el);
      if (el && !el.classList.contains('brett-sound-toggle')) {
        el.classList.add('brett-sound-toggle');
        if (!el.querySelector('.bs-ico')) el.innerHTML = '<span class="bs-ico" aria-hidden="true"></span>' + el.innerHTML;
        el.addEventListener('click', (e) => { e.preventDefault(); toggleMuted(); });
        syncOne(el);
      }
    }
  };

  window.addEventListener('brettspiele-language-change', syncButtons);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
