// Weitere Party-Spiele:
//  · obstregen      — Obst fällt vom Himmel, einsammeln; wer am wenigsten hat, fliegt raus (Punkte)
//  · heisserpudding — heißer Pudding wird durch Berühren weitergegeben; wer ihn beim Platzen hat, ist raus
//  · wackelpudding  — Puddingfelder wackeln, versinken im Sirup und tauchen wieder auf; immer schneller
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { toon } from '../core/engine.js?v=202611302354';
import { pick, addSea } from './themes.js?v=202611302354';
import { tilesGet, tilesSet } from './arenas.js?v=202611302354';

const _v = new THREE.Vector3();

function steerTo(c, x, z, speed = 1) {
  const dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz);
  if (d < 0.25) return { x: 0, z: 0, d };
  const s = Math.min(1, d / 1.0) * speed;
  return { x: dx / d * s, z: dz / d * s, d };
}
function ringSpawns(n, r0, y) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, r = r0 + (i % 2) * 1.6;
    out.push(new THREE.Vector3(Math.cos(a) * r, y + 1, Math.sin(a) * r));
  }
  return out;
}
// Runde Arena mit Rand (aus Klötzen), damit niemand herunterfällt
function roundArena(L, theme, rng, R, wall = 1.2) {
  const floor = L.cyl([0, -0.5, 0], R, 1, pick(theme.floor, rng), { segments: 56 });
  const n = 28, col = pick(theme.accent, rng);
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, w = 2 * Math.PI * R / n + 0.1;
    L.box([Math.cos(a) * (R + 0.3), wall / 2, Math.sin(a) * (R + 0.3)], [0.6, wall, w], i % 2 ? col : '#ffffff', { rot: [0, -a, 0] });
  }
  for (let i = 1; i <= 2; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * i / 3, 0.07, 4, 64), toon(pick(theme.accent, rng)));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.52; floor.mesh.add(ring);
  }
  return floor;
}

// ---- Obstregen ------------------------------------------------------------------
const FRUITS = [
  { pts: 1, make: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), toon('#ff4b4b'))); const l = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 4), toon('#4fa83a')); l.position.set(0.06, 0.26, 0); l.rotation.z = -0.6; g.add(l); return g; } },
  { pts: 1, make: () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), toon('#c7e04a')); m.scale.y = 1.35; return m; } },
  { pts: 1, make: () => { const g = new THREE.Group(); for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), toon('#d6143c')); c.position.x = s * 0.13; g.add(c); } const st = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 4, 10, Math.PI), toon('#4fa83a')); st.position.y = 0.12; g.add(st); return g; } },
  { pts: 1, make: () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8), toon('#ffa526')); return m; } },
  { pts: 3, gold: true, make: () => { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), toon('#ffd23c', { emissive: '#ffb000', emissiveIntensity: 0.8 })); return m; } }
];
export function buildObstregen(L, theme, rng, { players = 20, final = false } = {}) {
  const R = 11.5;
  L.world.killY = -12;
  roundArena(L, theme, rng, R);
  addSea(L, theme, [0, 0], 220);
  theme.deco(L, rng, new THREE.Vector3());
  L.spawns = ringSpawns(players, 6, 0);
  L.center = new THREE.Vector3();
  L.score = true;
  const fruits = [];
  let spawnT = 0, fruitId = 0;
  L.fruits = fruits;
  function addFruit(id, fi, x, y, z) {
    const f = FRUITS[fi];
    const m = f.make(); m.traverse(o => { if (o.isMesh) o.castShadow = true; });
    m.position.set(x, y, z);
    L.deco(m);
    fruits.push({ id, fi, m, f, vy: 0, t: 0, landed: false });
  }
  // Netz: Host schickt alle Früchte [id, Sorte, x, y, z, …]; der Gast lässt sie selbst fallen
  L.netGet = () => {
    const o = [];
    for (const F of fruits) o.push(F.id, F.fi, Math.round(F.m.position.x * 100) / 100, Math.round(F.m.position.y * 100) / 100, Math.round(F.m.position.z * 100) / 100);
    return o;
  };
  L.netSet = o => {
    if (!Array.isArray(o)) return;
    const want = new Map();
    for (let k = 0; k + 4 < o.length; k += 5) want.set(o[k], k);
    for (let i = fruits.length - 1; i >= 0; i--) if (!want.has(fruits[i].id)) { L.group.remove(fruits[i].m); fruits.splice(i, 1); }
    const have = new Set(fruits.map(F => F.id));
    for (const [id, k] of want) {
      fruitId = Math.max(fruitId, id);
      if (!have.has(id)) addFruit(id, o[k + 1], o[k + 2], o[k + 3], o[k + 4]);
      else { const F = fruits.find(x => x.id === id); if (Math.abs(F.m.position.y - o[k + 3]) > 0.8) F.m.position.y = o[k + 3]; }
    }
  };
  L.update2 = (t, dt, chars) => {
    spawnT -= dt;
    while (!L.guest && spawnT <= 0) {
      spawnT += 0.32 + rng() * 0.2;
      const fi = rng() < 0.08 ? 4 : Math.floor(rng() * 4);
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (R - 1.2);
      addFruit(++fruitId, fi, Math.cos(a) * r, 14 + rng() * 4, Math.sin(a) * r);
    }
    for (let i = fruits.length - 1; i >= 0; i--) {
      const F = fruits[i];
      F.t += dt;
      if (!F.landed) {
        F.vy -= 14 * dt; F.m.position.y += F.vy * dt;
        if (F.m.position.y <= 0.28) { F.m.position.y = 0.28; F.landed = true; F.vy = 0; F.t = 0; }
      } else F.m.rotation.y += dt * 2;
      let got = null;
      if (L.guest) continue;   // Einsammeln entscheidet der Host
      if (F.m.position.y < 2.2) for (const c of chars) {
        if (c.out) continue;
        if (Math.abs(c.pos.x - F.m.position.x) < 0.85 && Math.abs(c.pos.z - F.m.position.z) < 0.85 && Math.abs(c.pos.y - F.m.position.y) < 1.2) { got = c; break; }
      }
      if (got) { got.score = (got.score || 0) + F.f.pts; got.events.push(F.f.gold ? 'gold' : 'pickup'); got.k.kick(0.2); }
      if (got || (F.landed && F.t > 7)) { L.group.remove(F.m); fruits.splice(i, 1); }
    }
  };
  // Bot: nächstes Obst (gelandet oder bald da), Gold bevorzugt
  L.think = (c, ai) => {
    let best = null, bs = 1e9;
    for (const F of fruits) {
      const d = Math.hypot(F.m.position.x - c.pos.x, F.m.position.z - c.pos.z);
      const land = F.landed ? 0 : Math.max(0, (F.m.position.y - 0.3) / 9);
      const score = Math.max(d / 7, land) / (F.f.gold ? 2.5 : 1) + (F.landed ? 0 : 0.3);
      if (score < bs) { bs = score; best = F; }
    }
    if (!best) return { x: 0, z: 0 };
    return steerTo(c, best.m.position.x, best.m.position.z, ai.speed);
  };
  return L;
}

// ---- Heißer Pudding ----------------------------------------------------------------
function makePudding() {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.27, 0.32, 16), toon('#ffcf5c', { noCache: true }));
  p.position.y = 0.16;
  const s = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.07, 16), toon('#8a3b1a'));
  s.position.y = 0.33;
  const ch = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), toon('#ff2f5a'));
  ch.position.y = 0.42;
  g.add(p, s, ch);
  g.userData.body = p; g.name = 'pudding';
  g.scale.setScalar(1.7);
  return g;
}
export function buildHeisserPudding(L, theme, rng, { players = 20, final = false } = {}) {
  const R = 14;
  L.world.killY = -12;
  roundArena(L, theme, rng, R, 3);   // hohe Bande: rausfliegen geht nicht, nur der Pudding entscheidet
  // ein paar Hindernisse zum Verstecken
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + rng(), r = 4 + rng() * 3;
    L.cyl([Math.cos(a) * r, 0.7, Math.sin(a) * r], 0.7 + rng() * 0.4, 1.4, pick(theme.obstacle, rng), { segments: 16 });
  }
  addSea(L, theme, [0, 0], 220);
  theme.deco(L, rng, new THREE.Vector3());
  L.spawns = ringSpawns(players, 6.5, 0);
  L.center = new THREE.Vector3();
  const st = { fuse: 0, fuseLen: final ? 14 : 18, holders: new Set(), started: false };
  L.pudding = st;
  const hot = new THREE.Color('#ff3020'), base = new THREE.Color('#ffcf5c');
  function give(c) {
    st.holders.add(c); c.passCd = 0.8;
    if (!c.puddingMesh) { c.puddingMesh = makePudding(); c.k.body.add(c.puddingMesh); }
    c.puddingMesh.position.set(0, c.k.look.hat === 'keiner' ? 0.48 : 0.8, 0);
    c.puddingMesh.visible = true;
  }
  // Pudding glüht und wackelt, je näher das Platzen
  function glow(t) {
    const k = 1 - Math.min(st.fuseLen, Math.max(0, st.fuse)) / st.fuseLen;
    for (const h of st.holders) {
      const m = h.puddingMesh; if (!m) continue;
      m.userData.body.material.color.copy(base).lerp(hot, k);
      const w = 1 + Math.sin(t * (8 + k * 30)) * 0.08 * (0.3 + k);
      m.scale.set(w * 1.7, (2 - w) * 1.7, w * 1.7);
    }
  }
  function take(c) { st.holders.delete(c); if (c.puddingMesh) c.puddingMesh.visible = false; c.noBackT = 1.2; }
  function deal(chars) {
    const alive = chars.filter(c => !c.out);
    const keep = L.show ? L.show.round.keep : 1;
    const n = Math.max(1, Math.min(Math.ceil(alive.length / 6), alive.length - keep));
    const pool = alive.slice().sort(() => Math.random() - 0.5);
    for (let i = 0; i < n && i < pool.length; i++) give(pool[i]);
    st.fuse = st.fuseLen;
  }
  // Netz: Zündschnur + Träger (Index in chars)
  L.netGet = () => [Math.round(st.fuse * 100) / 100, ...[...st.holders].map(h => L.show.chars.indexOf(h))];
  L.netSet = o => {
    if (!Array.isArray(o) || !L.show) return;
    st.fuse = o[0]; st.started = true;
    const want = new Set(o.slice(1).map(i => L.show.chars[i]).filter(Boolean));
    for (const h of [...st.holders]) if (!want.has(h)) take(h);
    for (const h of want) if (!st.holders.has(h)) give(h);
  };
  L.update2 = (t, dt, chars) => {
    if (L.guest) { st.fuse -= dt; glow(t); return; }
    if (!st.started) { st.started = true; deal(chars); }
    st.fuse -= dt;
    for (const c of chars) { c.passCd = Math.max(0, (c.passCd || 0) - dt); c.noBackT = Math.max(0, (c.noBackT || 0) - dt); }
    // Weitergeben durch Berühren
    for (const h of [...st.holders]) {
      if (h.out) { take(h); continue; }
      if (h.passCd > 0) continue;
      for (const o of chars) {
        if (o === h || o.out || st.holders.has(o) || o.noBackT > 0) continue;
        if (o.pos.distanceToSquared(h.pos) < 1.15 * 1.15) { take(h); give(o); o.events.push('pass'); break; }
      }
    }
    glow(t);
    if (st.fuse <= 0) {
      for (const h of [...st.holders]) {
        take(h);
        if (L.show) { L.show.veggies.splat(h.pos.clone().setY(h.pos.y + 0.8), '#ffcf5c', 22); L.show.eliminate(h); }
        h.vel.set((Math.random() - 0.5) * 4, 9, (Math.random() - 0.5) * 4);
        h.events.push('pop');
      }
      if (L.show && L.show.activeChars().length > L.show.round.keep) deal(chars);
      else st.fuse = 999;
    }
  };
  // Bot: mit Pudding → nächsten jagen; ohne → vor dem nächsten Träger fliehen (in der Arena bleiben)
  L.think = (c, ai, chars) => {
    if (st.holders.has(c)) {
      let foe = null, fd = 1e9;
      for (const o of chars) { if (o === c || o.out || st.holders.has(o) || o.noBackT > 0) continue; const d = o.pos.distanceTo(c.pos); if (d < fd) { fd = d; foe = o; } }
      if (!foe) return { x: 0, z: 0 };
      const s = steerTo(c, foe.pos.x + foe.vel.x * 0.3, foe.pos.z + foe.vel.z * 0.3, ai.speed);
      if (fd < 3 && fd > 1.6 && Math.random() < 0.02) s.dive = true;
      return s;
    }
    let threat = null, td = 1e9;
    for (const h of st.holders) { const d = h.pos.distanceTo(c.pos); if (d < td) { td = d; threat = h; } }
    if (!threat || td > 7) {
      if (!ai.spot || ai.spotT <= 0) { const a = Math.random() * 6.3, r = Math.random() * 8; ai.spot = [Math.cos(a) * r, Math.sin(a) * r]; ai.spotT = 2; }
      ai.spotT -= 1 / 60;
      return steerTo(c, ai.spot[0], ai.spot[1], ai.speed * 0.6);
    }
    // weg vom Träger, aber zur Mitte hin ausweichen, wenn der Rand nah ist
    _v.set(c.pos.x - threat.pos.x, 0, c.pos.z - threat.pos.z).normalize();
    const r = Math.hypot(c.pos.x, c.pos.z);
    if (r > 7) { _v.x -= c.pos.x / r * 1.2; _v.z -= c.pos.z / r * 1.2; _v.x += -_v.z * 0.8; _v.z += _v.x * 0.8; _v.normalize(); }
    const s = { x: _v.x * ai.speed, z: _v.z * ai.speed };
    if (td < 1.8 && c.punchCd <= 0 && Math.random() < 0.02) s.punch = true;
    return s;
  };
  return L;
}

// ---- Wackelpudding ---------------------------------------------------------------
export function buildWackelpudding(L, theme, rng, { players = 20, final = false } = {}) {
  const N = 8, S = 2.7, tiles = [];   // größer statt langsamer
  L.world.killY = -12;
  const cols = ['#ff8fc2', '#9be8c8', '#ffe27a', '#b9a3ff', '#ffb37a'];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = (i - (N - 1) / 2) * S, z = (j - (N - 1) / 2) * S;
    const col = cols[(i * 3 + j) % cols.length];
    const b = L.box([x, -0.6, z], [S - 0.25, 1.2, S - 0.25], col, { material: toon(col, { noCache: true, transparent: true, opacity: 0.92 }) });
    b.tile = { state: 0, t: 0, x, z, base: new THREE.Color(col), ring: Math.min(i, j, N - 1 - i, N - 1 - j) };
    tiles.push(b);
  }
  // Sirup knapp unter den Feldern
  const syrup = L.box([0, -1.6, 0], [220, 1, 220], theme.sea, { kill: true, shadow: false });
  syrup.mesh.material = toon(theme.sea, { transparent: true, opacity: 0.9 });
  L.move(t => { syrup.mesh.position.y = -1.6 + Math.sin(t) * 0.05; });
  theme.deco(L, rng, new THREE.Vector3());
  L.spawns = ringSpawns(players, 6, 0);
  L.center = new THREE.Vector3();
  L.calm = 40;
  const warn = new THREE.Color('#ff3b3b');
  let nextT = 2.5;
  // Nach einer Weile fällt der äußere Ring weg und bleibt weg, dann der nächste (Mitte 2×2 bleibt).
  // Zustände 5 = wackelt (Ring fällt), 6 = versinkt, 7 = weg.
  const SHRINK0 = final ? 25 : 30, SHRINK_GAP = final ? 10 : 12, RINGS = N / 2 - 1;
  const doomAt = ring => SHRINK0 + ring * SHRINK_GAP;
  let doomed = 0, nowT = 0;                       // so viele Ringe sind schon dran
  const gone = b => { b.pos.y = -40; b.mesh.visible = false; };
  L.netGet = () => tilesGet(tiles);
  L.netSet = o => tilesSet(tiles, o, false, (b, st) => {
    b.mesh.visible = st !== 7;
    if (st === 0) { b.pos.y = -0.6; b.mesh.material.color.copy(b.tile.base); b.mesh.scale.set(1, 1, 1); }
    if (st === 7) gone(b);
  });
  L.update2 = (t, dt) => {
    const rate = final ? Math.max(0.25, 1.3 - t * 0.02) : Math.max(0.45, 1.3 - t * 0.015);
    const howMany = final && t > 40 ? 2 : 1;
    nowT = t;
    while (doomed < RINGS && t > doomAt(doomed)) {
      if (!L.guest) for (const b of tiles) if (b.tile.ring === doomed && b.tile.state < 5) { b.tile.state = 5; b.tile.t = 0; }
      doomed++;
    }
    if (!L.guest && t > nextT) {
      nextT = t + rate;
      const stable = tiles.filter(b => b.tile.state === 0);
      // immer ein paar Felder übrig lassen
      for (let n = 0; n < howMany && stable.length > (final ? 1 : 6); n++) {
        const b = stable.splice(Math.floor(Math.random() * stable.length), 1)[0];
        b.tile.state = 1; b.tile.t = 0;
      }
    }
    for (const b of tiles) {
      const T = b.tile; T.t += dt;
      if (T.state === 5) {               // Ring fällt weg: länger wackeln, dann für immer weg
        const k = Math.min(1, T.t / 2.2);
        b.mesh.material.color.copy(T.base).lerp(warn, 0.3 + k * 0.6);
        const w = Math.sin(T.t * 34) * 0.07 * (0.5 + k);
        b.mesh.scale.set(1 + w, 1 - w, 1 + w);
        if (T.t > 2.2) { T.state = 6; T.t = 0; }
      } else if (T.state === 6) {
        b.pos.y = -0.6 - Math.min(1, T.t / 0.6) * 3;
        b.mesh.scale.set(1, 1, 1);
        if (T.t > 0.6) { T.state = 7; T.t = 0; gone(b); }
      } else if (T.state === 7) {
        if (b.mesh.visible) gone(b);
      } else if (T.state === 1) {               // wackeln (Warnung)
        const k = Math.min(1, T.t / 1.4);
        b.mesh.material.color.copy(T.base).lerp(warn, k * 0.7);
        const w = Math.sin(T.t * 28) * 0.06 * (0.4 + k);
        b.mesh.scale.set(1 + w, 1 - w, 1 + w);
        if (T.t > 1.4) { T.state = 2; T.t = 0; }
      } else if (T.state === 2) {        // versinken
        b.pos.y = -0.6 - Math.min(1, T.t / 0.5) * 2.4;
        b.mesh.scale.set(1, 1, 1);
        if (T.t > (final ? 4.5 : 3.5)) {
          // gehört inzwischen zu einem weggefallenen Ring → nicht mehr auftauchen
          if (T.ring < doomed) { T.state = 7; T.t = 0; gone(b); } else { T.state = 3; T.t = 0; }
        }
      } else if (T.state === 3) {        // wieder auftauchen
        b.pos.y = -3 + Math.min(1, T.t / 0.8) * 2.4;
        b.mesh.material.color.copy(T.base);
        if (T.t > 0.8) { T.state = 0; T.t = 0; b.pos.y = -0.6; }
      }
    }
  };
  // Bot: auf ein ruhiges Feld in der Nähe stellen, weg von wackelnden
  L.think = (c, ai) => {
    const here = tiles.find(b => Math.abs(b.tile.x - c.pos.x) < S / 2 && Math.abs(b.tile.z - c.pos.z) < S / 2);
    const bad = !here || here.tile.state !== 0 || (here.tile.ring === doomed && nowT > doomAt(doomed) - 6);
    if (bad || !ai.target || ai.target.tile.state !== 0) {
      let best = null, bs = 1e9;
      for (const b of tiles) {
        if (b.tile.state !== 0) continue;
        let d = Math.hypot(b.tile.x - c.pos.x, b.tile.z - c.pos.z) + Math.random() * 1.5;
        // Ring, der bald wegfällt, meiden
        if (b.tile.ring === doomed && nowT > doomAt(doomed) - 6) d += 8;
        if (d < bs) { bs = d; best = b; }
      }
      ai.target = best;
    }
    if (!ai.target) return { x: 0, z: 0 };
    const s = steerTo(c, ai.target.tile.x, ai.target.tile.z, ai.speed);
    return s;
  };
  return L;
}
