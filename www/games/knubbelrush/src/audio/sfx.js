// Töne per WebAudio, synthetisiert (keine Dateien). Beachtet Stummschaltung + Lautstärke der Site.
let ctx = null, master = null, noiseBuf = null, cur = null;
let ownVolume = 0.8;

function vol() {
  const BS = window.BrettSounds;
  if (BS && BS.isMuted && BS.isMuted()) return 0;
  let site = 1;
  try { const v = JSON.parse(localStorage.getItem('brettspiele.volumes') || '{}'); if (typeof v.sfx === 'number') site = v.sfx / 100; } catch (_) {}
  return site * ownVolume;
}
export function setVolume(v) { ownVolume = v; }
export function getVolume() { return ownVolume; }
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
function tone({ f0, f1 = f0, dur = 0.15, type = 'sine', gain = 0.3, at = 0 }) {
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(cur); o.start(t); o.stop(t + dur + 0.02);
}
function noise({ dur = 0.2, f = 800, q = 1, gain = 0.3, at = 0, f1 }) {
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q; bp.frequency.setValueAtTime(f, t);
  if (f1) bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(bp); bp.connect(g); g.connect(cur); s.start(t); s.stop(t + dur);
}
const SOUNDS = {
  jump: () => tone({ f0: 320, f1: 720, dur: 0.16, type: 'triangle', gain: 0.22 }),
  land: () => { tone({ f0: 180, f1: 70, dur: 0.12, gain: 0.25 }); noise({ dur: 0.08, f: 400, gain: 0.08 }); },
  dive: () => noise({ dur: 0.3, f: 600, f1: 2400, q: 0.8, gain: 0.18 }),
  bump: () => { tone({ f0: 140, f1: 420, dur: 0.22, type: 'square', gain: 0.08 }); tone({ f0: 260, f1: 90, dur: 0.25, gain: 0.25 }); },
  hit: () => { tone({ f0: 600, f1: 150, dur: 0.35, type: 'sawtooth', gain: 0.07 }); noise({ dur: 0.15, f: 1200, gain: 0.12 }); },
  punch: () => noise({ dur: 0.08, f: 900, f1: 300, q: 0.7, gain: 0.12 }),
  smack: () => { tone({ f0: 220, f1: 110, dur: 0.1, type: 'square', gain: 0.07 }); noise({ dur: 0.06, f: 2000, gain: 0.15 }); },
  splat: () => { noise({ dur: 0.18, f: 500, f1: 150, q: 0.6, gain: 0.3 }); tone({ f0: 160, f1: 60, dur: 0.12, gain: 0.15 }); },
  throw: () => noise({ dur: 0.2, f: 1500, f1: 700, q: 1.2, gain: 0.08 }),
  pickup: () => tone({ f0: 880, f1: 1320, dur: 0.1, type: 'triangle', gain: 0.14 }),
  gold: () => [988, 1319, 1760].forEach((f, i) => tone({ f0: f, dur: 0.12, type: 'triangle', gain: 0.14, at: i * 0.06 })),
  pass: () => tone({ f0: 500, f1: 900, dur: 0.12, type: 'square', gain: 0.06 }),
  pop: () => { noise({ dur: 0.35, f: 400, f1: 120, q: 0.5, gain: 0.4 }); tone({ f0: 120, f1: 40, dur: 0.3, gain: 0.3 }); },
  fall: () => tone({ f0: 900, f1: 160, dur: 0.6, type: 'triangle', gain: 0.18 }),
  checkpoint: () => { tone({ f0: 660, dur: 0.12, type: 'triangle', gain: 0.18 }); tone({ f0: 990, dur: 0.22, type: 'triangle', gain: 0.18, at: 0.1 }); },
  beep: () => tone({ f0: 520, dur: 0.18, type: 'square', gain: 0.08 }),
  go: () => tone({ f0: 1040, dur: 0.4, type: 'square', gain: 0.09 }),
  finish: () => [523, 659, 784, 1046].forEach((f, i) => tone({ f0: f, dur: 0.25, type: 'triangle', gain: 0.2, at: i * 0.09 })),
  out: () => [392, 330, 262].forEach((f, i) => tone({ f0: f, dur: 0.3, type: 'triangle', gain: 0.18, at: i * 0.16 }))
};
// Positionstöne: leiser mit Entfernung (dist in Metern), weit weg gar nicht.
export function play(name, dist = 0) {
  if (!ctx || !SOUNDS[name]) return;
  const v = vol() * Math.max(0, 1 - dist / 25);
  if (v <= 0.01) return;
  cur = ctx.createGain(); cur.gain.value = v; cur.connect(master);
  SOUNDS[name]();
}
