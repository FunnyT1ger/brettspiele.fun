// Rennstrecke aus Zufallsabschnitten. Die Bahn läuft nach −z; jeder Abschnitt beginnt an
// ctx.z (Vorderkante) auf Bodenhöhe ctx.y und schiebt beides weiter. Für die Bots legt
// jeder Abschnitt Wegpunkte ab: {x,y,z, w (Breite fürs Streuen), ready(c)? (warten bis frei)}.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { toon } from '../core/engine.js?v=202611302354';
import { pick, addSea } from './themes.js?v=202611302354';

const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const W = 10;   // Bahnbreite

function floor(ctx, len, opts = {}) {
  const { L, theme, rng } = ctx;
  const w = opts.w || W;
  const b = L.box([opts.x || 0, ctx.y - 0.5, ctx.z - len / 2], [w, 1, len], opts.color || pick(theme.floor, rng), opts);
  return b;
}
function wp(ctx, x, z, w = 6, extra = {}) { ctx.wps.push({ x, y: ctx.y, z, w, ...extra }); }

// ---- Abschnitte -----------------------------------------------------------------
const SEGMENTS = {
  treppe(ctx) {
    const up = ctx.y < 4 || ctx.rng() < 0.6, n = 3 + Math.floor(ctx.rng() * 2);
    for (let i = 0; i < n; i++) {
      ctx.y += up ? 0.6 : -0.6;
      floor(ctx, 2.4, { color: ctx.theme.floor[i % ctx.theme.floor.length] });
      ctx.z -= 2.4;
    }
    wp(ctx, 0, ctx.z + 1, 8);
  },
  band(ctx) {           // Fließbänder, wechselnde Richtung (seitlich oder gegen die Laufrichtung)
    const { L, theme, rng } = ctx;
    const n = 3 + Math.floor(rng() * 2), back = rng() < 0.4;
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? -1 : 1;
      const tex = beltTexture(theme.belt);
      const mat = toon('#ffffff', { noCache: true }); mat.map = tex;
      const push = back ? new THREE.Vector3(0, 0, 3.4) : new THREE.Vector3(3.6 * dir, 0, 0);
      L.box([0, ctx.y - 0.3, ctx.z - 2.1], [W - 1.2, 0.6, 4], '#fff', { material: mat, conveyor: push });
      for (const s of [-1, 1]) L.box([s * (W / 2 - 0.3), ctx.y + 0.05, ctx.z - 2.1], [0.6, 0.7, 4.2], pick(theme.accent, rng));
      if (back) L.move((t, dt) => { tex.offset.y += dt * 0.42; });
      else { tex.center.set(0.5, 0.5); tex.rotation = Math.PI / 2; L.move((t, dt) => { tex.offset.y -= dt * 0.45 * dir; }); }
      wp(ctx, 0, ctx.z - 2, 4);
      ctx.z -= 4.2;
    }
  },
  walzen(ctx) {         // Walzen rollen der Laufrichtung entgegen → drüberspringen
    const { L, theme, rng } = ctx, len = 18;
    floor(ctx, len);
    const z0 = ctx.z, n = 2 + Math.floor(rng() * 2), col = pick(theme.obstacle, rng);
    for (let i = 0; i < n; i++) {
      const r = 0.55 + rng() * 0.2, sp = 3.2 + rng() * 2;
      const roll = L.cyl([0, ctx.y + r, z0], r, W - 0.4, col, { rot: [0, 0, Math.PI / 2], bouncy: 0.9, segments: 18 });
      const handleL = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.35, r * 0.35, 1.2, 10), toon(pick(theme.accent, rng)));
      handleL.position.y = (W - 0.4) / 2 + 0.6; roll.mesh.add(handleL);
      const handleR = handleL.clone(); handleR.position.y *= -1; roll.mesh.add(handleR);
      const off = i / n * len, y = ctx.y;
      L.move(t => {
        const d = (t * sp + off) % (len + 2);
        roll.pos.set(0, y + r, z0 - len + d - 1);
        roll.quat.setFromAxisAngle(AX, d / r).multiply(new THREE.Quaternion().setFromAxisAngle(AZ, Math.PI / 2));
      });
    }
    wp(ctx, 0, ctx.z - len / 2, 7); ctx.z -= len; wp(ctx, 0, ctx.z + 1, 7);
  },
  stampfer(ctx) {       // Ausstechformen stampfen von oben
    const { L, theme, rng } = ctx, len = 16;
    floor(ctx, len);
    const n = 5 + Math.floor(rng() * 3), col = pick(theme.obstacle, rng), y = ctx.y;
    for (let i = 0; i < n; i++) {
      const x = (rng() - 0.5) * (W - 3), z = ctx.z - 2 - (i + 0.5) * (len - 4) / n;
      const s = 2 + rng() * 0.8;
      const st = L.box([x, y + 4, z], [s, 1.2, s], col, { bouncy: 0.6 });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 6, 6), toon('#cccccc')); pole.position.y = 3.6; st.mesh.add(pole);
      const per = 2.2 + rng() * 1.5, ph = rng() * per;
      L.move(t => {
        const k = ((t + ph) % per) / per;
        // schnell runter, kurz unten, langsam hoch
        const h = k < 0.12 ? 1 - k / 0.12 : k < 0.3 ? 0 : (k - 0.3) / 0.7;
        st.pos.y = y + 0.6 + h * 3.6;
      });
      ctx.hazards.push(st);
    }
    wp(ctx, 0, ctx.z - len / 2, 7); ctx.z -= len; wp(ctx, 0, ctx.z + 1, 7);
  },
  kreisel(ctx) {        // Drehscheibe mit Schlagbalken
    const { L, theme, rng } = ctx, R = 6.5;
    floor(ctx, 2, { w: 4 }); ctx.z -= 2;
    const cz = ctx.z - R + 0.5, y = ctx.y, dir = rng() < 0.5 ? 1 : -1, sp = 1 + rng() * 0.6;
    const disc = L.cyl([0, y - 0.5, cz], R, 1, pick(theme.floor, rng), { segments: 40 });
    const hub = L.cyl([0, y + 0.7, cz], 0.7, 1.4, pick(theme.accent, rng));
    const arms = [L.box([0, y + 0.45, cz], [2 * R - 0.6, 0.6, 0.6], pick(theme.obstacle, rng), { bouncy: 0.75 })];
    if (rng() < 0.5) arms.push(L.box([0, y + 0.45, cz], [2 * R - 0.6, 0.6, 0.6], pick(theme.obstacle, rng), { bouncy: 0.75 }));
    L.move(t => {
      const a = t * sp * dir;
      arms.forEach((arm, i) => arm.quat.setFromAxisAngle(AY, a + i * Math.PI / 2));
      hub.quat.copy(arms[0].quat);
      disc.quat.setFromAxisAngle(AY, -t * 0.3 * dir);
    });
    wp(ctx, 0, cz + R * 0.5, 6); wp(ctx, R * 0.5 * (rng() < 0.5 ? 1 : -1), cz, 3); wp(ctx, 0, cz - R * 0.6, 6);
    ctx.z = cz - R + 0.5;
    floor(ctx, 2, { w: 4 }); ctx.z -= 2;
  },
  luecke(ctx) {         // bewegte Plattformen über einer Lücke (zwei Spuren, gegenläufig)
    const { L, theme, rng } = ctx;
    floor(ctx, 2); ctx.z -= 2;
    const n = 2 + Math.floor(rng() * 2), sp = 0.8 + rng() * 0.4;
    for (let i = 0; i < n; i++) {
      const edge = ctx.z;
      ctx.z -= 1.3;
      const y = ctx.y, z = ctx.z - 1.5, col = pick(theme.accent, rng);
      const plats = [-1, 1].map(side => {
        const ph = (side > 0 ? 0 : Math.PI) + i * 1.3;
        const px = t => side * 2.6 + Math.sin(t * sp + ph) * 1.6;
        const p = L.box([px(0), y - 0.25, z], [3.4, 0.5, 3], col);
        L.move(t => { p.pos.x = px(t); });
        return { p, px };
      });
      // Ziel = Plattform, die in ~0,4 s (Flugzeit) am nächsten ist
      const best = c => plats.reduce((a, b) => Math.abs(b.px(L.time + 0.4) - c.pos.x) < Math.abs(a.px(L.time + 0.4) - c.pos.x) ? b : a);
      wp(ctx, 0, z, 0.5, {
        target: c => { const b = best(c); return { x: b.px(L.time + 0.4) }; }, waitZ: edge + 0.7, edgeZ: edge,
        ready: c => Math.abs(best(c).px(L.time + 0.4) - c.pos.x) < 1.1
      });
      ctx.z -= 3;
    }
    ctx.z -= 1.3;
    floor(ctx, 2); wp(ctx, 0, ctx.z - 1, 6); ctx.z -= 2;
  },
  wippe(ctx) {          // Wippbretter kippen seitlich
    const { L, theme, rng } = ctx, n = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < n; i++) {
      const z = ctx.z - 3, y = ctx.y, sp = 0.8 + rng() * 0.5, ph = rng() * 6;
      const plank = L.box([0, y - 0.3, z], [7, 0.6, 6], pick(theme.floor, rng));
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1, 4, 10), toon(pick(theme.obstacle, rng)));
      base.position.set(0, y - 2.6, z); L.deco(base);
      L.move(t => { plank.quat.setFromAxisAngle(AZ, Math.sin(t * sp + ph) * 0.32); });
      wp(ctx, 0, z, 2.5);
      ctx.z -= 6.6;
    }
  },
  balken(ctx) {         // schmale Stege, Schieber von der Seite
    const { L, theme, rng } = ctx, len = 14, y = ctx.y;
    floor(ctx, 1.5); ctx.z -= 1.5;
    const xs = [-3, 0, 3];
    for (const x of xs) L.box([x, y - 0.3, ctx.z - len / 2], [1.5, 0.6, len], pick(theme.floor, rng));
    const n = 3;
    for (let i = 0; i < n; i++) {
      const z = ctx.z - 2.5 - i * (len - 4) / (n - 1), side = i % 2 ? -1 : 1, per = 2 + rng(), ph = rng() * per;
      const pusher = L.box([side * 7, y + 0.6, z], [4, 1.2, 1.4], pick(theme.obstacle, rng), { bouncy: 0.8 });
      L.move(t => { const k = Math.max(0, Math.sin((t + ph) / per * Math.PI * 2)); pusher.pos.x = side * (6.8 - k * 5.4); });
    }
    const lane = pick(xs, rng);
    wp(ctx, lane, ctx.z - 1, 0.6); wp(ctx, lane, ctx.z - len + 1, 0.6);
    ctx.z -= len;
    floor(ctx, 1.5); ctx.z -= 1.5;
  },
  pilze(ctx) {          // Feld aus Prallkörpern (manche wandern)
    const { L, theme, rng } = ctx, len = 14, y = ctx.y;
    floor(ctx, len);
    for (let i = 0; i < 9; i++) {
      const x = (rng() - 0.5) * (W - 2), z = ctx.z - 1.5 - rng() * (len - 3);
      const r = 0.6 + rng() * 0.5;
      const b = L.cyl([x, y + 0.6, z], r, 1.2, pick(theme.obstacle, rng), { bouncy: 1.4, segments: 16 });
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(pick(theme.accent, rng)));
      cap.position.y = 0.6; b.mesh.add(cap);
      if (rng() < 0.4) { const sp = 0.8 + rng(), amp = 1.5 + rng() * 2, x0 = x; L.move(t => { b.pos.x = THREE.MathUtils.clamp(x0 + Math.sin(t * sp) * amp, -W / 2 + 1, W / 2 - 1); }); }
    }
    wp(ctx, 0, ctx.z - len / 2, 8); ctx.z -= len; wp(ctx, 0, ctx.z + 1, 8);
  },
  murmeln(ctx) {        // Rampe hoch, Murmeln rollen runter
    const { L, theme, rng } = ctx, len = 14, rise = 3.5, y0 = ctx.y;
    const ang = Math.atan2(rise, len), slope = Math.hypot(len, rise);
    L.box([0, y0 + rise / 2 - 0.3, ctx.z - len / 2], [W, 0.6, slope], pick(theme.floor, rng), { rot: [ang, 0, 0] });
    for (const s of [-1, 1]) L.box([s * (W / 2 + 0.3), y0 + rise / 2 + 0.2, ctx.z - len / 2], [0.6, 1.2, slope], pick(theme.accent, rng), { rot: [ang, 0, 0] });
    const n = 3, zTop = ctx.z - len, zBot = ctx.z;
    for (let i = 0; i < n; i++) {
      const r = 0.45 + rng() * 0.15, x = (rng() - 0.5) * (W - 2), sp = 4 + rng() * 1.5;
      const m = L.ballBody([x, y0, zTop], r, pick(theme.accent, rng), { bouncy: 0.9 });
      const off = i / n;
      L.move(t => {
        const k = (t * sp / slope + off) % 1;
        const z = zTop + k * (zBot - zTop);
        const yy = y0 + rise * Math.min(1, Math.max(0, (zBot - z) / len)) + r + 0.3;
        m.pos.set(x, yy, z);
        m.quat.setFromAxisAngle(AX, k * slope / r);
      });
    }
    wp(ctx, 0, ctx.z - len / 2, 8);
    ctx.z -= len; ctx.y += rise;
    floor(ctx, 1); ctx.z -= 1;
  },
  hammer(ctx) {         // Pendelhämmer schwingen quer
    const { L, theme, rng } = ctx, len = 15, y = ctx.y;
    floor(ctx, len);
    const n = 3;
    for (let i = 0; i < n; i++) {
      const z = ctx.z - 2.5 - i * 5, pivotY = y + 7, armL = 6.2, sp = 1.4 + rng() * 0.6, ph = rng() * 6;
      const head = L.box([0, y + 0.8, z], [2, 1.6, 2], pick(theme.obstacle, rng), { bouncy: 1 });
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, armL, 6), toon('#ffffff'));
      L.deco(arm);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 1, 0.5, 0.5), toon(pick(theme.accent, rng)));
      frame.position.set(0, pivotY, z); L.deco(frame);
      L.move(t => {
        const a = Math.sin(t * sp + ph) * 1.0;
        head.pos.set(Math.sin(a) * armL, pivotY - Math.cos(a) * armL, z);
        head.quat.setFromAxisAngle(AZ, a);
        arm.position.set(Math.sin(a) * armL / 2, pivotY - Math.cos(a) * armL / 2, z);
        arm.rotation.z = a;
      });
    }
    wp(ctx, 0, ctx.z - len / 2, 8); ctx.z -= len; wp(ctx, 0, ctx.z + 1, 8);
  },
  wandsprung(ctx) {     // Schacht zwischen zwei Wänden: Vorsprünge abwechselnd links/rechts, nach oben springen
    const { L, theme, rng } = ctx;
    checkpointPad(ctx);
    const rows = 5 + Math.floor(rng() * 3), run = 1.4, depth = 2.0, reach = 4.1, rise = 1.1;
    const y0 = ctx.y, z0 = ctx.z - 0.6, H = rows * rise + 4;
    const wallCol = pick(theme.obstacle, rng), ledgeCol = pick(theme.accent, rng);
    // Wände: tragen die Vorsprünge, oben offen, unten geht es in die Tiefe
    const len = rows * run + depth + 1.5;
    for (const s of [-1, 1]) {
      L.box([s * (W / 2 + 0.4), y0 + H / 2 - 3, z0 - len / 2], [0.8, H, len], wallCol);
      L.box([s * (W / 2 + 0.4), y0 + H - 2.85, z0 - len / 2], [1.1, 0.3, len + 0.2], ledgeCol, { shadow: false });
    }
    const first = rng() < 0.5 ? -1 : 1;
    let y = y0;
    for (let i = 0; i < rows; i++) {
      const side = i % 2 ? -first : first;
      y += rise + (rng() - 0.5) * 0.12;
      const z = z0 - depth / 2 - i * run, x = side * (W / 2 - reach / 2);
      const ledge = L.box([x, y - 0.25, z], [reach, 0.5, depth], ledgeCol);
      // Stütze schräg unter dem Vorsprung (nur Optik)
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.2, depth * 0.8), toon(wallCol));
      strut.position.set(side * (W / 2 - 0.5), y - 0.9, z); L.deco(strut);
      ctx.y = y;
      wp(ctx, x, z, 1.2, { xs: [x], stone: true, pads: [{ x, z, b: ledge }] });
    }
    ctx.y = y + rise;
    ctx.z = z0 - depth - (rows - 1) * run - 0.4;
    floor(ctx, 3); wp(ctx, 0, ctx.z - 1.5, 6); ctx.z -= 3;
  },
  saeulen(ctx) {        // Säulen, jede Reihe höher: von Säule zu Säule nach oben hüpfen
    const { L, theme, rng } = ctx;
    const n = 5 + Math.floor(rng() * 2);
    for (let i = 0; i < n; i++) {
      ctx.z -= 1.1 + rng() * 0.3;
      ctx.y += 0.85 + rng() * 0.25;
      const r = 1.15, lanes = i % 2 ? [-1.9, 1.9] : [-3.6, 0, 3.6], xs = [], pads = [];
      const col = theme.accent[i % theme.accent.length], h = ctx.y + 14;
      for (const lx of lanes) {
        const x = lx + (rng() - 0.5) * 0.3; xs.push(x);
        pads.push({ x, z: ctx.z - r, b: L.cyl([x, ctx.y - h / 2, ctx.z - r], r, h, col, { segments: 18 }) });
      }
      wp(ctx, 0, ctx.z - r, lanes.length === 3 ? 6.4 : 3.4, { xs, stone: true, pads });
      ctx.z -= 2 * r;
    }
    ctx.z -= 1.2; ctx.y += 0.9;
    floor(ctx, 3); wp(ctx, 0, ctx.z - 1.5, 6); ctx.z -= 3;
  },
  steine(ctx) {         // Trittsteine mit Lücken, mehrere Spuren
    const { L, theme, rng } = ctx;
    const n = 3 + Math.floor(rng() * 2);
    for (let i = 0; i < n; i++) {
      ctx.z -= 1.0 + rng() * 0.5;
      ctx.y += (rng() - 0.4) * 0.5;
      const s = 3.0 + rng() * 0.4, lanes = rng() < 0.5 ? [-3.3, 0, 3.3] : [-1.8, 1.8], xs = [], pads = [];
      for (const lx of lanes) {
        const x = lx + (rng() - 0.5) * 0.4; xs.push(x);
        pads.push({ x, z: ctx.z - s / 2, b: L.cyl([x, ctx.y - 0.4, ctx.z - s / 2], s / 2, 0.8, pick(theme.accent, rng), { segments: 20 }) });
      }
      wp(ctx, 0, ctx.z - s / 2, lanes.length === 3 ? 6.4 : 3.4, { xs, stone: true, pads });
      ctx.z -= s;
    }
    ctx.z -= 1.2;
  }
};
export const SEGMENT_NAMES = Object.keys(SEGMENTS);

function beltTexture([a, b]) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = a; g.fillRect(0, 0, 64, 64);
  g.fillStyle = b; for (let i = 0; i < 64; i += 16) g.fillRect(0, i, 64, 7);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 2);
  return t;
}

function checkpointPad(ctx) {
  const { L, theme } = ctx;
  floor(ctx, 4, { color: '#9cf27a' });
  L.flag([-W / 2 + 0.6, ctx.y, ctx.z - 0.5], theme.accent[0]); L.flag([W / 2 - 0.6, ctx.y, ctx.z - 0.5], theme.accent[0]);
  L.checkpoint([0, ctx.y + 2, ctx.z - 2], [W, 4, 4], [0, ctx.y + 1, ctx.z - 2], Math.PI);
  wp(ctx, 0, ctx.z - 2, 8);
  ctx.z -= 4;
}

// Baut eine komplette Strecke. segments = Anzahl Abschnitte.
export function buildRace(L, theme, rng, { segments = 6, players = 20, only = null } = {}) {
  const ctx = { L, theme, rng, z: -4, y: 0, wps: [], hazards: [] };
  L.world.killY = -12;
  // Start
  L.box([0, -0.5, 1], [14, 1, 10], pick(theme.floor, rng));
  L.flag([-6.4, 0, 5.4], theme.accent[0]); L.flag([6.4, 0, 5.4], theme.accent[1]);
  L.checkpoint([0, 1, 1], [14, 4, 10], [0, 1, 0], Math.PI);
  ctx.z = -4;
  // Abschnitte: gemischt, keiner zweimal direkt hintereinander, möglichst wenige Wiederholungen
  const pool = only ? only.slice() : SEGMENT_NAMES.slice();
  let last = '';
  const used = {};
  for (let i = 0; i < segments; i++) {
    const cand = (pool.length > 1 ? pool.filter(n => n !== last) : pool).sort((a, b) => (used[a] || 0) - (used[b] || 0) || rng() - 0.5);
    const minUse = used[cand[0]] || 0;
    const name = pick(cand.filter(n => (used[n] || 0) === minUse), rng);
    used[name] = (used[name] || 0) + 1; last = name;
    SEGMENTS[name](ctx);
    if (i % 2 === 1 && i < segments - 1) checkpointPad(ctx);
  }
  // Ziel
  floor(ctx, 2); ctx.z -= 2;
  const zf = ctx.z;
  floor(ctx, 10, { w: 14, color: '#ffffff' });
  for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) if ((i + j) % 2) L.box([-6 + i * 2, ctx.y + 0.02, zf - 1 - j * 2], [2, 0.05, 2], '#2b2340', { solid: false, shadow: false });
  L.finish = new THREE.Box3(new THREE.Vector3(-7, ctx.y - 1, zf - 10), new THREE.Vector3(7, ctx.y + 6, zf - 0.5));
  const arch = new THREE.Group();
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 5, 12), toon(theme.accent[0])); p.position.set(s * 6.6, ctx.y + 2.5, zf - 0.6); arch.add(p); }
  const top = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 0.7), toon(theme.accent[2])); top.position.set(0, ctx.y + 5.2, zf - 0.6); arch.add(top);
  L.deco(arch);
  wp(ctx, 0, zf - 4, 8);
  ctx.z -= 10;

  addSea(L, theme, [0, ctx.z / 2], Math.max(260, -ctx.z + 160));
  theme.deco(L, rng, new THREE.Vector3(0, 0, ctx.z / 2));

  L.spawns = startGrid(players, 0, 1, 12, 9);
  L.spawnYaw = Math.PI;
  L.waypoints = ctx.wps;
  L.hazards = ctx.hazards;
  L.length = -ctx.z;
  L.center = new THREE.Vector3(0, 0, ctx.z / 2);
}

export function startGrid(n, cx, cz, w, d) {
  const cols = Math.min(5, n), rows = Math.ceil(n / cols), out = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    out.push(new THREE.Vector3(cx + (c - (cols - 1) / 2) * (w / cols), 1, cz + (r - (rows - 1) / 2) * Math.min(2, d / rows)));
  }
  return out;
}
