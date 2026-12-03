// Arena-Spiele (Überleben): wer in den See fällt, ist raus.
//  · fallnicht  — Felder fallen weg, sobald man draufsteht; mehrere Etagen übereinander
//  · kreisel    — Drehbalken unten (drüberspringen) und oben (nicht hineinspringen), wird schneller
//  · schrumpf   — Tortenfläche schrumpft von außen, Rempeln erwünscht
// Jede Arena liefert update(t, dt, chars) und think(c, ai, chars, t) → Steuerbefehl für Bots.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { toon } from '../core/engine.js?v=202611302354';
import { pick, addSea } from './themes.js?v=202611302354';

const AY = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();

function steerTo(c, x, z, speed = 1) {
  const dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz);
  if (d < 0.3) return { x: 0, z: 0, d };
  const s = Math.min(1, d / 1.2) * speed;
  return { x: dx / d * s, z: dz / d * s, d };
}
// Netz: Zustand der Felder (nur die, die schon wackeln/fallen) als flache Liste [i, state, t·100, …]
export function tilesGet(tiles) {
  const o = [];
  tiles.forEach((b, i) => { if (b.tile.state) o.push(i, b.tile.state, Math.round(b.tile.t * 100)); });
  return o;
}
// Gast übernimmt den Stand des Hosts; onState(b, state) erledigt, was beim Übergang sonst update2 tut.
// mono: Zustände steigen nur (fallende Felder) — sonst wird jeder abweichende Zustand übernommen.
export function tilesSet(tiles, o, mono, onState) {
  if (!Array.isArray(o)) return;
  const seen = new Set();
  for (let k = 0; k + 2 < o.length; k += 3) {
    const b = tiles[o[k]]; if (!b) continue;
    seen.add(o[k]);
    const s = o[k + 1], t = o[k + 2] / 100, T = b.tile;
    if (mono ? s > T.state : s !== T.state) { T.state = s; T.t = t; if (onState) onState(b, s); }
  }
  if (!mono) tiles.forEach((b, i) => { if (b.tile.state && !seen.has(i)) { b.tile.state = 0; b.tile.t = 0; if (onState) onState(b, 0); } });
}
function ringSpawns(n, r0, y) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, r = r0 + (i % 2) * 1.6;
    out.push(new THREE.Vector3(Math.cos(a) * r, y + 1, Math.sin(a) * r));
  }
  return out;
}

// ---- Fall nicht ------------------------------------------------------------------
const FALL_WARN = 0.75;   // so lange hält ein betretenes Feld noch (vorher 0,75 → Runde nach 5 s vorbei)
export function buildFallnicht(L, theme, rng, { layers = 2, players = 20 } = {}) {
  const R = 14, size = 1.28, tiles = [];
  const gap = 7;
  const hexW = Math.sqrt(3) * size;
  for (let l = 0; l < layers; l++) {
    const y = -l * gap;
    const cols = theme.floor;
    for (let q = -12; q <= 12; q++) for (let r = -12; r <= 12; r++) {
      const x = hexW * (q + r / 2), z = 1.5 * size * r;
      if (Math.hypot(x, z) > R) continue;
      const col = cols[(q - r + 90 + l) % cols.length];
      const geo = new THREE.CylinderGeometry(size * 0.97, size * 0.97, 0.7, 6);
      const tb = L.cyl([x, y - 0.35, z], size * 0.86, 0.7, col, { geometry: geo, material: toon(col, { noCache: true }) });
      tb.tile = { state: 0, t: 0, base: new THREE.Color(col), layer: l, x, z, y };
      tiles.push(tb);
    }
  }
  const hot = new THREE.Color(theme.accent[0]);
  L.world.killY = -layers * gap - 6;
  addSea(L, theme, [0, 0], 220, -layers * gap - 3);
  theme.deco(L, rng, new THREE.Vector3());
  L.spawns = ringSpawns(players, 8, 0);
  L.spawnYaw = 0;
  L.center = new THREE.Vector3(0, 0, 0);
  L.layerY = l => -l * gap;
  L.tiles = tiles;
  L.calm = 40;
  L.netGet = () => tilesGet(tiles);
  L.netSet = o => tilesSet(tiles, o, true, (b, st) => {
    if (st >= 2) b.enabled = false;
    if (st >= 3) b.mesh.visible = false;
    if (st >= 1) b.mesh.material.color.copy(hot);
  });

  L.update2 = (t, dt, chars) => {
    for (const c of chars) {
      const b = c.groundBody;
      if (c.ground && b && b.tile && b.tile.state === 0) { b.tile.state = 1; b.tile.t = 0; }
    }
    for (const b of tiles) {
      const T = b.tile;
      if (T.state === 1) {
        T.t += dt;
        const k = Math.min(1, T.t / FALL_WARN);
        b.mesh.material.color.copy(T.base).lerp(hot, k);
        b.pos.x = T.x + Math.sin(T.t * 50) * 0.04 * k; b.pos.z = T.z + Math.cos(T.t * 43) * 0.04 * k;
        if (T.t > FALL_WARN) { T.state = 2; T.t = 0; b.enabled = false; }
      } else if (T.state === 2) {
        T.t += dt;
        b.pos.y = T.y - 0.35 - T.t * T.t * 9;
        b.mesh.scale.setScalar(Math.max(0.01, 1 - T.t * 0.8));
        if (T.t > 1.2) { T.state = 3; b.mesh.visible = false; }
      }
    }
  };
  // Nachbarn je Feld (gleiche Etage), für die Bot-Wahl
  for (const b of tiles) b.tile.nb = tiles.filter(o => o !== b && o.tile.layer === b.tile.layer && Math.hypot(o.tile.x - b.tile.x, o.tile.z - b.tile.z) < hexW * 1.1);
  // Bot: auf der eigenen Etage ein heiles Feld in der Nähe anpeilen, das selbst heile Nachbarn hat und wo
  // wenig los ist (sonst trampeln alle dieselbe Stelle weg und fallen in 2 s durch), dabei gemächlich gehen
  L.think = (c, ai, chars) => {
    const layer = Math.max(0, Math.round(-c.pos.y / gap));
    if (!ai.target || ai.target.tile.state !== 0 || ai.target.tile.layer !== layer || ai.reach < 0) {
      let best = null, bs = -1e9;
      for (let i = 0; i < 30; i++) {
        const b = tiles[Math.floor(Math.random() * tiles.length)];
        if (b.tile.state !== 0 || b.tile.layer !== layer) continue;
        const d = Math.hypot(b.tile.x - c.pos.x, b.tile.z - c.pos.z);
        if (d > 7) continue;
        let ok = 0; for (const o of b.tile.nb) if (o.tile.state === 0) ok++;
        let crowd = 0; for (const o of chars) if (o !== c && !o.out && Math.abs(o.pos.y - c.pos.y) < 3 && Math.hypot(o.pos.x - b.tile.x, o.pos.z - b.tile.z) < 2.2) crowd++;
        const score = ok * 0.8 - crowd * 1.5 - Math.abs(d - 2.5) * 0.6 - Math.hypot(b.tile.x, b.tile.z) * 0.05;
        if (score > bs) { bs = score; best = b; }
      }
      ai.target = best; ai.reach = 3 + Math.random() * 2;
    }
    if (!ai.target) return { x: 0, z: 0 };
    const s = steerTo(c, ai.target.tile.x, ai.target.tile.z, ai.speed * 0.45);
    if (s.d < 0.7) ai.reach = -1;
    // hüpfen statt laufen: in der Luft bricht nichts weg, so verbraucht ein Bot weniger Felder
    const under = c.groundBody && c.groundBody.tile;
    if (c.ground && (!under || under.state !== 0 || Math.random() < 0.04)) s.jump = true;
    return s;
  };
  return L;
}

// ---- Kreisel ----------------------------------------------------------------------
export function buildKreisel(L, theme, rng, { players = 20, final = false } = {}) {
  const R = 14;   // größer statt langsamer
  L.world.killY = -12;
  const disc = L.cyl([0, -0.5, 0], R, 1, pick(theme.floor, rng), { segments: 56 });
  // Ringmuster auf der Scheibe
  for (let i = 1; i <= 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * i / 3.4, 0.08, 4, 64), toon(pick(theme.accent, rng)));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.02; disc.mesh.add(ring); ring.position.y = 0.52;
  }
  const hub = L.cyl([0, 1.6, 0], 1.4, 3.2, pick(theme.accent, rng), { segments: 24 });
  const top = new THREE.Mesh(new THREE.ConeGeometry(1.6, 1.6, 24), toon(pick(theme.obstacle, rng)));
  top.position.y = 2.4; hub.mesh.add(top);
  const lowCol = pick(theme.obstacle, rng), highCol = pick(theme.accent, rng);
  const low = L.box([0, 0.42, 0], [2 * R - 0.2, 0.6, 0.6], lowCol, { bouncy: 0.9 });
  const high = L.box([0, 2.25, 0], [2 * R - 0.2, 0.5, 0.5], highCol, { bouncy: 0.9 });
  const third = L.box([0, 0.42, 0], [R - 1.4, 0.6, 0.6], lowCol, { bouncy: 0.9 });
  third.enabled = false; third.mesh.visible = false;
  const st = { aLow: 0, aHigh: Math.PI / 2, wLow: 0.9, wHigh: -0.6, aThird: 0 };
  L.kreisel = st;
  L.calm = 40;
  L.netGet = () => [st.aLow, st.aHigh, st.aThird, third.enabled ? 1 : 0].map(v => Math.round(v * 1000) / 1000);
  L.netSet = o => {
    if (!Array.isArray(o)) return;
    st.aLow = o[0]; st.aHigh = o[1]; st.aThird = o[2];
    if (o[3] && !third.enabled) { third.enabled = true; third.mesh.visible = true; }
  };
  L.update2 = (t, dt) => {
    const ramp = Math.min(1, t / (final ? 70 : 60));
    st.wLow = 0.9 + ramp * (final ? 1.9 : 1.1);
    st.wHigh = -(0.6 + ramp * (final ? 1.2 : 0.6));
    st.aLow += st.wLow * dt; st.aHigh += st.wHigh * dt;
    low.quat.setFromAxisAngle(AY, st.aLow);
    high.quat.setFromAxisAngle(AY, st.aHigh);
    hub.quat.setFromAxisAngle(AY, st.aLow * 0.5);
    if (final && t > 35) {
      if (!third.enabled) { third.enabled = true; third.mesh.visible = true; }
      st.wThird = -(1.2 + ramp); st.aThird += st.wThird * dt;
      third.pos.set(Math.cos(st.aThird) * (R / 2 + 0.6), 0.42, -Math.sin(st.aThird) * (R / 2 + 0.6));
      third.quat.setFromAxisAngle(AY, st.aThird);
    }
  };
  addSea(L, theme, [0, 0], 220);
  theme.deco(L, rng, new THREE.Vector3());
  L.spawns = ringSpawns(players, 7, 0);
  L.spawnYaw = 0;
  L.center = new THREE.Vector3();
  // Zeit bis ein Balken (zwei Enden → Periode π) den Winkel phi erreicht
  const timeTo = (a, w, phi) => {
    let d = w > 0 ? phi - a : a - phi;
    d = ((d % Math.PI) + Math.PI) % Math.PI;
    return d / Math.abs(w);
  };
  L.think = (c, ai) => {
    if (!ai.spot || ai.spotT <= 0) {
      const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 5.5;   // innen ist der Balken langsamer → leichter zu überspringen
      ai.spot = [Math.cos(a) * r, Math.sin(a) * r]; ai.spotT = 2 + Math.random() * 3;
    }
    ai.spotT -= 1 / 60;
    const s = steerTo(c, ai.spot[0], ai.spot[1], ai.speed * 0.7);
    const r = Math.hypot(c.pos.x, c.pos.z);
    // Winkelraum: Drehung um y mit Winkel a legt den Balken auf (cos a, −sin a) → Bot-Winkel atan2(−z, x)
    const phi = Math.atan2(-c.pos.z, c.pos.x);
    const tLow = timeTo(st.aLow, st.wLow, phi);
    const tHigh = timeTo(st.aHigh, st.wHigh, phi);
    // Sprung ist ~0,1–0,65 s hoch genug → Balken soll ca. 0,33 s nach dem Absprung durchziehen
    if (ai.jt === undefined || ai.jtT <= 0) { ai.jt = 0.33 + (Math.random() - 0.5) * ai.miss * 1.6; ai.jtT = 1; }
    ai.jtT -= 1 / 60;
    s.jump = c.ground && r > 1.5 && tLow < ai.jt && tLow > ai.jt - 0.1 && !(tHigh < 0.75);
    if (s.jump) ai.jtT = 0;
    if (third.enabled) {
      const t3 = timeTo(st.aThird, st.wThird || -1.2, phi);
      if (r < R / 2 + 2.5 && t3 < 0.36 && t3 > 0.26 && c.ground) s.jump = true;
    }
    return s;
  };
  return L;
}

// ---- Tortenschrumpf ------------------------------------------------------------
export function buildSchrumpf(L, theme, rng, { players = 20, final = false } = {}) {
  const R = 15, S = 2, tiles = [];   // größer statt langsamer: mehr Ringe = mehr Schritte
  L.world.killY = -12;
  for (let ix = -8; ix <= 8; ix++) for (let iz = -8; iz <= 8; iz++) {
    const x = ix * S, z = iz * S, d = Math.hypot(x, z);
    if (d > R) continue;
    const ringI = Math.floor(d / S);
    const col = theme.floor[(ringI) % theme.floor.length];
    const b = L.box([x, -0.5, z], [S * 0.98, 1, S * 0.98], col, { material: toon(col, { noCache: true }) });
    b.tile = { ring: ringI, state: 0, t: 0, base: new THREE.Color(col), x, z };
    tiles.push(b);
  }
  // Sahnetupfen + Kerze in der Mitte (Deko)
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.2, 8), toon('#ffffff'));
  candle.position.set(0, 0.6, 0);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), toon('#ffcf5c', { emissive: '#ff9f2a', emissiveIntensity: 1 }));
  flame.position.y = 0.75; candle.add(flame);
  L.deco(candle);
  const maxRing = Math.max(...tiles.map(b => b.tile.ring));
  const hot = new THREE.Color(theme.accent[0]);
  const step = final ? 7 : 8;
  let dropRing = maxRing + 1, nextT = final ? 9 : 10, randomMode = false, randT = 0;
  L.calm = 45;
  L.shrink = { get safeR() { return (dropRing) * S - 1; } };
  L.netGet = () => tilesGet(tiles);
  L.netSet = o => tilesSet(tiles, o, true, (b, st) => {
    if (st >= 2) b.enabled = false;
    if (st >= 3) b.mesh.visible = false;
  });
  L.update2 = (t, dt) => {
    if (!L.guest && !randomMode && t > nextT) {
      dropRing--;
      if (dropRing <= 0) { randomMode = true; }
      else { for (const b of tiles) if (b.tile.ring === dropRing && b.tile.state === 0) { b.tile.state = 1; b.tile.t = 0; } }
      nextT = t + step;
    }
    if (randomMode && !L.guest) {             // ganz zum Schluss fallen zufällige Stücke
      randT -= dt;
      if (randT <= 0) { randT = 1.5; const left = tiles.filter(b => b.tile.state === 0); if (left.length) { const b = left[Math.floor(Math.random() * left.length)]; b.tile.state = 1; b.tile.t = 0; } }
    }
    for (const b of tiles) {
      const T = b.tile;
      if (T.state === 1) {
        T.t += dt;
        const k = Math.min(1, T.t / 2.2);
        b.mesh.material.color.copy(T.base).lerp(hot, k);
        b.pos.y = -0.5 + Math.sin(T.t * 30) * 0.05 * k;
        if (T.t > 2.2) { T.state = 2; T.t = 0; b.enabled = false; }
      } else if (T.state === 2) {
        T.t += dt;
        b.pos.y = -0.5 - T.t * T.t * 8;
        b.quat.setFromAxisAngle(_v.set(T.x, 0, T.z).normalize().set(_v.z, 0, -_v.x), T.t * 0.8);
        if (T.t > 1.5) { T.state = 3; b.mesh.visible = false; }
      }
    }
  };
  addSea(L, theme, [0, 0], 220);
  theme.deco(L, rng, new THREE.Vector3());
  L.spawns = ringSpawns(players, 8.5, 0);
  L.spawnYaw = 0;
  L.center = new THREE.Vector3();
  // Bot: in der sicheren Zone bleiben, Gegner anrempeln
  L.think = (c, ai, chars) => {
    const safe = Math.max(1, L.shrink.safeR - 1.5);
    let foe = null, fd = 1e9;
    for (const o of chars) {
      if (o === c || o.out) continue;
      const d = o.pos.distanceTo(c.pos); if (d < fd) { fd = d; foe = o; }
    }
    let s;
    const rt = L.show && L.show.round ? L.show.round.t : 99;
    if (foe && fd < 5 && rt > 12 && Math.random() < ai.aggro * Math.min(1, (rt - 12) / 40) * 0.5) {
      // von außen her anrempeln: Ziel leicht hinter dem Gegner (vom Zentrum gesehen)
      s = steerTo(c, foe.pos.x * 0.9, foe.pos.z * 0.9, ai.speed);
      s.bump = fd < 1.4 && Math.random() < 0.04;
    } else {
      if (!ai.spot || ai.spotT <= 0 || Math.hypot(ai.spot[0], ai.spot[1]) > safe) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * safe;
        ai.spot = [Math.cos(a) * r, Math.sin(a) * r]; ai.spotT = 1.5 + Math.random() * 2;
      }
      ai.spotT -= 1 / 60;
      s = steerTo(c, ai.spot[0], ai.spot[1], ai.speed * 0.8);
    }
    // nicht auf wackelnde Stücke laufen
    const r = Math.hypot(c.pos.x, c.pos.z);
    if (r > safe + 0.5) { const k = ai.speed; s.x = -c.pos.x / r * k; s.z = -c.pos.z / r * k; }
    return s;
  };
  return L;
}
