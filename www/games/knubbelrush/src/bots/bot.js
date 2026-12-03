// Bot-Gehirn. Drei Fähigkeitsstufen (Tempo, Reaktion, Fehlerquote, Rempel-Lust).
// Rennen: Wegpunkte des Levels mit Streuung, springt an Lücken/Stufen und über flache
// Hindernisse, wartet auf bewegte Plattformen. Arenen: Level liefert L.think().
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';

const TIERS = [
  { speed: 0.84, react: 0.22, miss: 0.22, aggro: 0.25, dive: 0.0008 },
  { speed: 0.92, react: 0.14, miss: 0.11, aggro: 0.4, dive: 0.0015 },
  { speed: 1.0, react: 0.08, miss: 0.04, aggro: 0.6, dive: 0.0025 }
];
const _a = new THREE.Vector3(), _c = new THREE.Vector3();

// level: 'leicht' | 'gemischt' | 'schwer' (Lobby-Einstellung)
export function makeAI(rng, level = 'gemischt') {
  const r = rng();
  const [a, b] = level === 'leicht' ? [0.7, 0.97] : level === 'schwer' ? [0.05, 0.35] : [0.35, 0.8];
  const tier = r < a ? 0 : r < b ? 1 : 2;
  return { tier, ...TIERS[tier], seed: Math.floor(rng() * 1e6), stuck: 0, wiggle: 0, wiggleDir: 1, jumpCd: 0, lastPos: new THREE.Vector3() };
}
export function resetAI(ai) { ai.hop = null; ai.padN = undefined; ai.backT = 0; ai.waitT = 0; ai.target = null; ai.spot = null; ai.stuck = 0; ai.wiggle = 0; ai.jumpCd = 0; }

function laneOf(ai, i) { const h = Math.sin(i * 127.1 + ai.seed * 0.013) * 43758.5453; return (h - Math.floor(h)) * 2 - 1; }

// Liefert cmd {x, z, jump, dive, bump}
export function think(c, ai, L, world, chars, dt) {
  let cmd;
  if (L.think) cmd = L.think(c, ai, chars) || { x: 0, z: 0 };
  else cmd = raceThink(c, ai, L, world, chars);
  ai.jumpCd = Math.max(0, ai.jumpCd - dt);

  // Lücke/Stufe voraus → springen (beide Modi)
  const ml = Math.hypot(cmd.x, cmd.z);
  if (c.ground && ml > 0.2 && !cmd.hold) {
    _a.set(c.pos.x + cmd.x / ml * 1.15, c.pos.y + 1.2, c.pos.z + cmd.z / ml * 1.15);
    const g = world.groundBelow(_a, 6);
    const feet = c.pos.y - c.r;
    if (L.think && g < feet - 0.8) {
      // Arena: vorn geht es runter (Rand/Loch). Liegt dahinter (≈2,6 m) wieder Boden auf meiner Höhe → drüberspringen,
      // sonst nicht hineinspringen, sondern stehen bleiben und neues Ziel wählen
      _a.set(c.pos.x + cmd.x / ml * 2.6, c.pos.y + 1.2, c.pos.z + cmd.z / ml * 2.6);
      const g2 = world.groundBelow(_a, 6);
      if (Math.abs(g2 - feet) < 0.4 && ai.jumpCd <= 0) { cmd.jump = Math.random() > ai.miss * 0.5; ai.jumpCd = 0.45; }
      else if (!(Math.abs(g2 - feet) < 0.4)) { cmd.x = cmd.z = 0; ai.target = null; ai.spot = null; ai.spotT = 0; }
    } else if ((g < feet - 1.2 || g > feet + 0.38) && ai.jumpCd <= 0) {
      // daneben = zu spät reagiert (kurz darauf neuer Versuch), nicht „gar nicht gesprungen“
      if (Math.random() > ai.miss) { cmd.jump = true; ai.jumpCd = 0.45; } else ai.jumpCd = 0.1;
      if (cmd.jump && L.waypoints && ai.airWp === undefined) { let j = 0; while (j < L.waypoints.length - 1 && L.waypoints[j].z >= c.pos.z - 0.4) j++; if (L.waypoints[j].stone) ai.airWp = j; }
    }
  }
  // festhängen → hüpfen und seitlich ausweichen
  const moved = _a.subVectors(c.pos, ai.lastPos).setY(0).length();
  ai.lastPos.copy(c.pos);
  if (ml > 0.3 && moved < dt * 0.8 && c.tumble <= 0) ai.stuck += dt; else ai.stuck = Math.max(0, ai.stuck - dt * 2);
  if (ai.stuck > 1.1) { cmd.jump = true; ai.wiggle = 0.7; ai.wiggleDir = Math.random() < 0.5 ? -1 : 1; ai.stuck = 0; }
  if (ai.wiggle > 0) { ai.wiggle -= dt; const x = cmd.x; cmd.x += -cmd.z * ai.wiggleDir; cmd.z += x * ai.wiggleDir; }

  // Arenen: anfangs friedlich, Rangeleien nehmen mit der Zeit zu (L.calm = Sekunden bis volle Härte)
  const rt = L.show && L.show.round ? L.show.round.t : 99;
  const ag = ai.aggro * (L.calm ? Math.min(1, rt / L.calm) : 1) * (cmd.calm ? 0.25 : 1);   // auf Steinen/Säulen zurückhaltender
  // Rempler: jemand dicht vor mir
  if (c.bumpCd <= 0 && Math.random() < ag * 0.02) {
    for (const o of chars) {
      if (o === c || o.out) continue;
      _a.subVectors(o.pos, c.pos); const d = _a.length();
      if (d < 1.4 && _a.x * Math.sin(c.yaw) + _a.z * Math.cos(c.yaw) > 0.3) { cmd.bump = true; break; }
    }
  }
  // leichter Schlag, wenn jemand direkt vor mir steht
  if (c.punchCd <= 0 && Math.random() < ag * 0.012) {
    for (const o of chars) {
      if (o === c || o.out) continue;
      _a.subVectors(o.pos, c.pos);
      if (_a.length() < 1.2 && _a.x * Math.sin(c.yaw) + _a.z * Math.cos(c.yaw) > 0.5) { cmd.punch = true; break; }
    }
  }
  const l = Math.hypot(cmd.x, cmd.z);
  if (l > 1) { cmd.x /= l; cmd.z /= l; }
  cmd.x *= ai.speed; cmd.z *= ai.speed;
  return cmd;
}

// Trittsteine, Säulen, Vorsprünge (Wegpunkte mit pads): auf dem Stein erst ausrichten, Anlauf nehmen,
// an der Kante abspringen, im Flug den Landepunkt anpeilen. Besetzte Steine meiden bzw. abwarten.
// Liefert null, wenn ich nicht auf einem Stein stehe/von einem abgesprungen bin.
function stoneThink(c, ai, L, world, chars) {
  const wps = L.waypoints;
  if (!c.ground) {
    if (!ai.hop) return null;
    const dx = ai.hop.x - c.pos.x, dz = ai.hop.z - c.pos.z, d = Math.hypot(dx, dz) || 1, k = Math.min(1, d / 1.2);
    return { x: dx / d * k, z: dz / d * k, hold: true, calm: true };
  }
  ai.hop = null;
  if (!L.padOf) { L.padOf = new Map(); wps.forEach((w, n) => w.pads && w.pads.forEach(p => L.padOf.set(p.b, { n, p }))); }
  let on = c.groundBody && L.padOf.get(c.groundBody);
  if (!on) {
    // noch auf festem Boden: kommt gleich der erste Stein (≤ 4 m)? Dann genauso anlaufen, nur ohne Steinmitte
    let i = 0;
    while (i < wps.length - 1 && wps[i].z >= c.pos.z - 0.4) i++;
    const w = wps[i];
    if (!w || !w.pads || !w.pads.some(q => Math.hypot(q.x - c.pos.x, q.z - c.pos.z) < 4.5)) { ai.backT = 0; ai.waitT = 0; ai.padN = undefined; return null; }
    on = { n: i - 1, p: null };
  }
  const me = on.p, nw = wps[on.n + 1];
  if (!nw) return null;
  if (ai.padN !== on.n) { ai.padN = on.n; ai.waitT = 0; ai.backT = 0; ai.pick = null; }
  // Wie voll ist ein Stein (wer steht drauf oder fliegt gerade hin)?
  const busy = q => {
    let k = 0;
    for (const o of chars) {
      if (o === c || o.out || o.done) continue;
      if (Math.hypot(o.pos.x - q.x, o.pos.z - q.z) < 1.2 && o.pos.y > nw.y - 0.2) k++;
      else if (o.player && o.player.ai && o.player.ai.hop === q) k++;
    }
    return k;
  };
  let T;
  if (nw.pads) {
    // nächster Stein: kurzer Sprung, wenig Gedränge, eigene Vorliebe als Tiebreak; Wahl bleibt etwas haften
    let best = null, bs = 1e9;
    for (const q of nw.pads) {
      const from = me || c.pos;
      const sc = Math.hypot(q.x - from.x, q.z - from.z) + busy(q) * 3 + laneOf(ai, on.n) * (q.x - from.x) * 0.15 - (q === ai.pick ? 0.6 : 0);
      if (sc < bs) { bs = sc; best = q; }
    }
    ai.pick = best; T = best;
  } else T = { x: nw.x + laneOf(ai, on.n + 1) * nw.w * 0.3, z: nw.z };
  const toMid = () => {
    if (!me) {   // vom Boden aus: kurz von der Kante zurückweichen
      const bx = c.pos.x - T.x, bz = c.pos.z - T.z, bl = Math.hypot(bx, bz) || 1;
      return { x: bx / bl, z: bz / bl, hold: true, calm: true, near: ai.backT < 0.45 };
    }
    const dx = me.x - c.pos.x, dz = me.z - c.pos.z, d = Math.hypot(dx, dz);
    const k = d < 0.25 ? 0 : Math.min(1, d / 0.8);
    return { x: d ? dx / d * k : 0, z: d ? dz / d * k : 0, hold: true, calm: true, near: d < 0.35 };
  };
  // zurück zur Mitte (Anlauf neu nehmen)
  if (ai.backT > 0) {
    ai.backT -= 1 / 60;
    const m = toMid(); if (m.near) ai.backT = 0;
    return m;
  }
  // Ziel besetzt → in der Mitte kurz warten (höchstens ~2,5 s, dann trotzdem)
  if (nw.pads && busy(T) && ai.waitT < 2.5) { ai.waitT += 1 / 60; return me ? toMid() : { x: 0, z: 0, hold: true, calm: true }; }
  const dx = T.x - c.pos.x, dz = T.z - c.pos.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
  const feet = c.pos.y - c.r;
  const edge = world.groundBelow(_a.set(c.pos.x + ux * 0.45, c.pos.y + 1, c.pos.z + uz * 0.45), 4) < feet - 0.6;
  if (edge) {
    const hs = Math.hypot(c.vel.x, c.vel.z), align = hs > 0.5 ? (c.vel.x * ux + c.vel.z * uz) / hs : 0;
    if (hs > 3.6 && align > 0.9 && Math.random() > ai.miss * 0.25) {
      ai.hop = T; ai.airWp = on.n + 1;
      return { x: ux, z: uz, jump: true, hold: true, calm: true };
    }
    // zu langsam oder schief unterwegs → zurück in die Mitte und neu anlaufen
    ai.backT = 0.8;
    return toMid();
  }
  return { x: ux, z: uz, hold: true, calm: true };
}

function raceThink(c, ai, L, world, chars) {
  const wps = L.waypoints;
  const sc = stoneThink(c, ai, L, world, chars);
  if (sc) return sc;
  let i = 0;
  while (i < wps.length - 1 && wps[i].z >= c.pos.z - 0.4) i++;
  // im Flug das Sprungziel festhalten (nicht schon den nächsten Stein anpeilen)
  if (!c.ground && ai.airWp !== undefined && ai.airWp < wps.length) i = ai.airWp;
  if (c.ground) ai.airWp = undefined;
  const w = wps[i];
  let tx = w.x + laneOf(ai, i) * w.w * 0.5, tz = w.z;
  if (w.xs) tx = w.xs.reduce((a, b) => Math.abs(b - tx) < Math.abs(a - tx) ? b : a);
  const cmd = { x: 0, z: 0 };
  if (w.target) { const p = w.target(c); tx = p.x; }
  if (w.ready && !w.ready(c) && c.pos.z > w.waitZ - 0.6) {
    // vor der Kante warten, bis die Plattform kommt
    tz = w.waitZ; tx = THREE.MathUtils.clamp(c.pos.x, -2.5, 2.5);
    const dz = tz - c.pos.z;
    cmd.z = THREE.MathUtils.clamp(dz, -1, 1); cmd.x = 0; cmd.hold = Math.abs(dz) < 0.8;
    return cmd;
  }
  const dx = tx - c.pos.x, dz = tz - c.pos.z, d = Math.hypot(dx, dz) || 1;
  cmd.x = dx / d; cmd.z = dz / d;
  if (w.stone) {
    // auf den Stein abbremsen; erst an seiner Kante zum nächsten abspringen
    const k = c.ground ? 1 : Math.min(1, d / 1.4);
    cmd.x *= k; cmd.z *= k;
    if (!c.ground && ai.airWp === undefined) ai.airWp = i;
  }
  // Plattform passt → an der Kante abspringen
  if (w.ready && w.edgeZ !== undefined && c.ground && c.pos.z - w.edgeZ < 0.9 && c.pos.z > w.edgeZ - 0.3) { cmd.z = -1; cmd.x = 0; cmd.jump = true; return cmd; }
  // flache Hindernisse (Walzen, Balken, Murmeln) kurz vor mir → drüberspringen
  if (c.ground && ai.jumpCd <= 0) {
    for (const b of world.bodies) {
      if (!b.bouncy || !b.enabled) continue;
      if (Math.abs(b.pos.z - c.pos.z) > 3.5) continue;
      _a.set(c.pos.x + cmd.x * (0.9 + ai.react * 4), c.pos.y, c.pos.z + cmd.z * (0.9 + ai.react * 4));
      b.closest(_a, _c);
      if (_c.distanceTo(_a) < 0.9 && _c.y < c.pos.y + 0.5) {
        if (Math.random() > ai.miss) cmd.jump = true;
        ai.jumpCd = 0.6; break;
      }
    }
  }
  // gelegentlich Hechtsprung auf freier Strecke
  if (c.ground && Math.random() < ai.dive) cmd.dive = true;
  return cmd;
}
