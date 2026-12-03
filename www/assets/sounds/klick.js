// klick.js — der gemeinsame Klick-Ton aller Spiele (Vorbild: Warbound Atlas).
//
// game-chrome.js lädt diese Datei selbst nach; Seiten ohne game-chrome.js
// (lets-draw, play.html in iframes) binden sie direkt ein:
//   <script src="../../assets/sounds/klick.js?v=…"></script>
//
// Klingt bei Klicks auf alles Bedienbare: Knöpfe, Links, Reiter, Häkchen und
// Elemente mit cursor:pointer (Karten, Felder …). Gesperrte Knöpfe schweigen.
//   <body data-bf-klick="alle">  jeder Klick, auch auf Brett/Karte (Warbound)
//   <body data-bf-klick="aus">   Spiel klickt selbst oder gar nicht
//   <… data-bf-klick="aus">      einzelnes Element (und Inhalt) stumm
//   BFKlick.play(1)              von Hand, 1 = tiefer (z. B. Zurück/Abbrechen)
//
// Stumm/Lautstärke folgen den Seiten-Einstellungen: brettspiele.muted und
// brettspiele.volumes.click (0–100, ab Werk 75, unabhängig vom Effekt-Regler).
(() => {
  'use strict';
  if (window.BFKlick) return;

  const VOL_KEY = 'brettspiele.volumes';
  let ac = null, noise = null, last = 0;

  function muted() {
    try {
      if (window.BrettSounds && BrettSounds.isMuted) return BrettSounds.isMuted();
      return localStorage.getItem('brettspiele.muted') === '1';
    } catch (_) { return false; }
  }
  function getVolume() {
    try { const v = JSON.parse(localStorage.getItem(VOL_KEY) || '{}').click; return typeof v === 'number' ? v : 75; }
    catch (_) { return 75; }
  }
  function setVolume(pct) {
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    try {
      const v = JSON.parse(localStorage.getItem(VOL_KEY) || '{}');
      v.click = pct;
      localStorage.setItem(VOL_KEY, JSON.stringify(v));
    } catch (_) {}
  }
  function context() {
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    } catch (_) { return null; }
  }
  // Ein Rausch-Puffer für alle Klicks statt eines neuen je Klick (Handy).
  function noiseSource(c) {
    if (!noise || noise.sampleRate !== c.sampleRate) {
      noise = c.createBuffer(1, Math.ceil(c.sampleRate * 0.25), c.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = c.createBufferSource();
    s.buffer = noise;
    return s;
  }

  // Der Warbound-Klick: gefilterter Rausch-„Körper" (55 ms) plus ein 5-ms-
  // Anschlag aus den Höhen. Tonhöhe und Pegel schwanken je Klick ein wenig,
  // damit schnelle Klickfolgen nicht maschinell klingen.
  function play(variant) {
    const now = Date.now();
    if (now - last < 30) return;           // Doppel-Auslösung abfangen
    last = now;
    if (muted()) return;
    const vol = getVolume() / 100;
    if (vol <= 0) return;
    const c = context(); if (!c) return;
    const go = () => {
      const t = c.currentTime + 0.002;
      const lvl = vol * (0.92 + Math.random() * 0.16);
      const off = Math.random() * 0.15;
      const body = noiseSource(c);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.2;
      bp.frequency.value = (variant === 1 ? 700 : 1050) * (0.96 + Math.random() * 0.08);
      const bg = c.createGain();
      bg.gain.setValueAtTime(lvl, t);
      bg.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      body.connect(bp); bp.connect(bg); bg.connect(c.destination);
      body.start(t, off, 0.06);
      const atk = noiseSource(c);
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 4000;
      const ag = c.createGain();
      ag.gain.setValueAtTime(lvl * 0.85, t);
      ag.gain.exponentialRampToValueAtTime(0.001, t + 0.005);
      atk.connect(hp); hp.connect(ag); ag.connect(c.destination);
      atk.start(t, off + 0.08, 0.006);
    };
    if (c.state !== 'running') c.resume().then(go).catch(() => {}); else go();
  }

  const BEDIENBAR = 'button, a[href], summary, label, select, [role="button"], [role="tab"], ' +
    '[role="menuitem"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"], ' +
    'input[type="checkbox"], input[type="radio"], input[type="button"], input[type="submit"], [onclick]';

  function soll(e) {
    const modus = document.body && document.body.dataset.bfKlick;
    if (modus === 'aus') return false;
    let el = e.target;
    if (el && el.nodeType !== 1) el = el.parentElement;
    if (!el || !el.closest) return modus === 'alle';
    if (el.closest('[data-bf-klick="aus"]')) return false;
    const ziel = el.closest(BEDIENBAR);
    if (ziel && (ziel.disabled || ziel.getAttribute('aria-disabled') === 'true')) return false;
    if (modus === 'alle' || ziel) return true;
    try { return getComputedStyle(el).cursor === 'pointer'; } catch (_) { return false; }
  }

  // Erfassungsphase: klingt auch, wenn ein Spiel stopPropagation() ruft.
  document.addEventListener('click', (e) => { if (soll(e)) play(); }, { capture: true, passive: true });
  // Kontext schon beim Antippen wecken, damit der erste Klick nicht verspätet kommt.
  window.addEventListener('pointerdown', () => { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); }, { passive: true });

  window.BFKlick = { play, getVolume, setVolume };
})();
