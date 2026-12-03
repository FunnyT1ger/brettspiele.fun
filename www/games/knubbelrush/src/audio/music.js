// Hintergrundmusik aus dem Ton-Studio (sounds/*.json, abgespielt über /assets/sounds/studio-sound.js).
// Beachtet Stummschaltung + Musikregler der Site von selbst; dazu der eigene Regler (0…1).
// Browser geben Ton erst nach der ersten Berührung frei → unlock() aus einem Klick/Tastendruck.
let want = null, curName = null, cur = null, vol = 0.8, unlocked = false, token = 0;
const cache = {};
const api = () => window.BrettStudioSound;

async function apply() {
  const name = unlocked && vol > 0 ? want : null;
  if (name === curName) return;
  const my = ++token;
  if (cur) { try { cur.stop({ fade: 1.2 }); } catch (_) {} }
  cur = null; curName = name;
  if (!name || !api()) return;
  try {
    const s = cache[name] || (cache[name] = await api().load('sounds/' + name));
    if (my !== token) return;
    cur = s; s.play({ fade: 1.5, volume: vol, loop: true });
  } catch (e) { console.warn('[knubbelrush] Musik', e && e.message); if (my === token) curName = null; }
}
export function setMusic(name) { want = name || null; apply(); }
export function unlock() { if (unlocked) return; unlocked = true; apply(); }
export function setVolume(v) {
  vol = v;
  // neu starten, damit die Lautstärke greift
  const n = curName; if (cur) { try { cur.stop({ fade: 0.3 }); } catch (_) {} } cur = null; curName = null; token++;
  if (n || want) apply();
}
