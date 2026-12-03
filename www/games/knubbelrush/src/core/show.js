// Die Show: 3 verschiedene Minispiele hintereinander, nach jedem scheiden Spieler aus.
// Das letzte ist immer „Last Man Standing“ oder ein langes Rennen (der Erste gewinnt).
// Jedes Minispiel bekommt ein zufälliges Thema und ein frisch erzeugtes Level.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { World } from './physics.js?v=202611302354';
import { Character } from '../player/controller.js?v=202611302354';
import { LevelBuilder } from '../levels/builder.js?v=202611302354';
import { THEMES, THEME_IDS, applySky } from '../levels/themes.js?v=202611302354';
import { buildRace } from '../levels/race.js?v=202611302354';
import { buildFallnicht, buildKreisel, buildSchrumpf } from '../levels/arenas.js?v=202611302354';
import { buildObstregen, buildHeisserPudding, buildWackelpudding } from '../levels/party.js?v=202611302354';
import { mulberry } from '../levels/testlevel.js?v=202611302354';
import { think, resetAI } from '../bots/bot.js?v=202611302354';
import { Veggies } from './veggies.js?v=202611302354';

export const KINDS = {
  rennen: { icon: '🏁', type: 'race' },
  fallnicht: { icon: '🧇', type: 'survive' },
  kreisel: { icon: '🌀', type: 'survive' },
  schrumpf: { icon: '🎂', type: 'survive' },
  obstregen: { icon: '🍎', type: 'score', noFinal: true },
  heisserpudding: { icon: '🍮', type: 'survive' },
  wackelpudding: { icon: '🟩', type: 'survive' }
};

function shuffle(a, rng) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Plan: [{kind, theme, keep, final, seed}]
// opts: rounds (2–10 Minispiele), final ('zufall' | 'rennen' | 'lms'), punkte (Punkte-Show: niemand scheidet aus)
export function makePlan(n, rng, opts = {}) {
  const kinds = Object.keys(KINDS);
  if (opts.punkte) return makePointsPlan(n, rng, Math.max(2, Math.min(10, opts.rounds || 5)));
  let finals = kinds.filter(k => !KINDS[k].noFinal);
  if (opts.final === 'rennen') finals = finals.filter(k => KINDS[k].type === 'race');
  else if (opts.final === 'lms') finals = finals.filter(k => KINDS[k].type === 'survive');
  const fin = finals[Math.floor(rng() * finals.length)];
  // Weiterkommende je Vorrunde: geometrisch von n auf m (Finalteilnehmer), streng fallend, ≥ 2
  const N = Math.max(2, Math.min(10, opts.rounds || 3));
  const m = Math.max(2, Math.round(n * 0.3));
  const keeps = [];
  let prev = n;
  for (let i = 1; i < N; i++) {
    const want = Math.round(n * Math.pow(m / n, i / (N - 1)));
    const k = Math.min(prev - 1, Math.max(2, want));
    if (k < 2 || k >= prev) break;
    keeps.push(k); prev = k;
  }
  keeps.push(1);
  const rest = cycleKinds(kinds.filter(k => k !== fin), keeps.length - 1, rng);
  const themes = shuffle(THEME_IDS.slice(), rng);
  const seq = rest.concat([fin]);
  return seq.map((kind, i) => ({ kind, theme: themes[i % themes.length], keep: keeps[i], final: i === seq.length - 1, seed: Math.floor(rng() * 1e9) }));
}

// count Spielarten: alle einmal gemischt, bei mehr Runden von vorn (nie zweimal dieselbe hintereinander)
function cycleKinds(pool, count, rng) {
  const out = [];
  while (out.length < count) {
    const b = shuffle(pool.slice(), rng);
    if (out.length && b[0] === out[out.length - 1] && b.length > 1) b.push(b.shift());
    out.push(...b);
  }
  return out.slice(0, count);
}
// Punkte-Show: alle spielen jede Runde, Punkte nach Platz. keep = wann die Runde endet
// (Rennen: so viele im Ziel; Überleben: so viele übrig).
function makePointsPlan(n, rng, N) {
  const seq = cycleKinds(Object.keys(KINDS), N, rng);
  const themes = shuffle(THEME_IDS.slice(), rng);
  return seq.map((kind, i) => {
    const type = KINDS[kind].type;
    const keep = type === 'race' ? Math.max(1, Math.ceil(n * 0.6)) : type === 'score' ? Math.ceil(n / 2) : Math.max(1, Math.round(n * 0.2));
    return { kind, theme: themes[i % themes.length], keep, final: false, points: true, seed: Math.floor(rng() * 1e9) };
  });
}

export class Show {
  constructor(engine, players, plan, opts) {
    this.engine = engine;
    this.players = players;          // [{id, name, bot, knubbel, ai, alive, place}]
    this.world = new World();
    this.plan = plan || makePlan(players.length, Math.random, opts);
    this.points = !!(opts && opts.punkte);   // Punkte-Show
    // Netz: 'solo' | 'host' | 'guest'. Gast rechnet nur die eigene Figur, Regeln/Bots macht der Host.
    this.role = (opts && opts.role) || 'solo';
    for (const p of players) p.points = 0;
    this.roundIdx = -1;
    this.level = null; this.chars = [];
    this.outOrder = [];              // Ausgeschiedene in Reihenfolge (über alle Runden)
    this.round = null;
    this.listeners = {};
  }
  on(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
  emit(ev, ...a) { (this.listeners[ev] || []).forEach(f => f(...a)); }

  get current() { return this.plan[this.roundIdx]; }
  alivePlayers() { return this.players.filter(p => p.alive); }

  get guest() { return this.role === 'guest'; }
  // Gast: Runde idx so aufbauen, wie der Host sie hat (alive = Spieler-IDs, die noch dabei sind)
  buildRound(idx, alive) {
    this.roundIdx = idx;
    if (alive) for (const p of this.players) p.alive = alive.includes(p.id);
    this.build(this.current);
  }
  // Nächstes Minispiel aufbauen (true) oder Show vorbei (false)
  next() {
    this.roundIdx++;
    if (this.roundIdx >= this.plan.length || this.alivePlayers().length <= 1) return false;
    this.build(this.current);
    return true;
  }
  build(R) {
    this.dispose();
    const rng = mulberry(R.seed), theme = THEMES[R.theme];
    const L = new LevelBuilder(this.engine.scene, this.world);
    const ps = this.alivePlayers();
    const n = ps.length;
    if (R.kind === 'rennen') buildRace(L, theme, rng, { segments: R.segments || (R.final ? 11 : 8), players: n, only: R.only });
    else if (R.kind === 'fallnicht') buildFallnicht(L, theme, rng, { layers: R.final ? 4 : 3, players: n });
    else if (R.kind === 'kreisel') buildKreisel(L, theme, rng, { players: n, final: R.final });
    else if (R.kind === 'schrumpf') buildSchrumpf(L, theme, rng, { players: n, final: R.final });
    else if (R.kind === 'obstregen') buildObstregen(L, theme, rng, { players: n, final: R.final });
    else if (R.kind === 'heisserpudding') buildHeisserPudding(L, theme, rng, { players: n, final: R.final });
    else buildWackelpudding(L, theme, rng, { players: n, final: R.final });
    L.show = this; L.guest = this.guest;
    applySky(this.engine, theme);
    this.level = L; L.time = 0;
    this.veggies = new Veggies(this.engine.scene);
    this.round = {
      ...R, type: KINDS[R.kind].type, t: 0, started: false, over: false,
      qualified: [], out: [], timeLimit: R.kind === 'rennen' ? (R.final ? 300 : 210) : R.kind === 'obstregen' ? 60 : R.kind === 'heisserpudding' ? 0 : (R.final ? 0 : 150)
    };
    // Startplätze mischen
    const spawns = shuffle(L.spawns.slice(0, n), mulberry(R.seed + 7));   // auf allen Geräten gleich
    this.chars = ps.map((p, i) => {
      const c = new Character(p.knubbel, { id: p.id, name: p.name, bot: p.bot });
      c.player = p; c.score = 0; c.remote = !!p.remote;
      const sp = spawns[i];
      const yaw = L.spawnYaw !== undefined && R.kind === 'rennen' ? L.spawnYaw : Math.atan2(-sp.x, -sp.z);
      c.place(sp, yaw);
      c.setCheckpoint(L.checkpoints[0] ? L.checkpoints[0].spawn : sp, yaw, 0);
      if (L.checkpoints[0]) c.checkpointIndex = 0;
      c.frozen = true;
      c.onFall = this.round.type === 'race' ? null : (ch => { if (this.guest) { ch.fell = true; ch.frozen = true; ch.vel.set(0, 0, 0); } else this.eliminate(ch); return false; });
      p.knubbel.root.visible = true; p.knubbel.shadow.visible = true;
      this.engine.scene.add(p.knubbel.root, p.knubbel.shadow);
      if (p.ai) resetAI(p.ai);
      return c;
    });
    for (const p of this.players) if (!p.alive) { this.engine.scene.remove(p.knubbel.root, p.knubbel.shadow); }
  }
  start() { this.round.started = true; for (const c of this.chars) c.frozen = false; }

  eliminate(c) {
    if (c.out) return;
    c.out = true; c.outT = 0;
    this.round.out.push(c.player);
    this.emit('out', c);
  }
  qualify(c) {
    if (c.out) return;
    c.out = true; c.done = true;
    this.round.qualified.push(c.player);
    this.emit('qualified', c);
  }
  activeChars() { return this.chars.filter(c => !c.out); }

  // Ein fester Physikschritt
  step(dt, playerCmd) {
    const L = this.level, R = this.round;
    L.time += dt;
    L.update(L.time, dt);
    if (L.update2 && R.started) L.update2(R.t, dt, this.chars);
    for (const c of this.chars) {
      if (c.hidden) continue;
      if (c.remote) { if (c.netStep) c.netStep(dt); continue; }   // Figur eines anderen Geräts: nur nachführen
      let cmd;
      if (!R.started || c.out) cmd = { x: 0, z: 0 };
      else if (c.player.bot) cmd = c.botCmd || { x: 0, z: 0 };
      else cmd = playerCmd;
      c.step(dt, cmd, this.world, this.chars);
      if (c.out && !c.done && !this.guest) { c.outT += dt; if (c.outT > 1.5 && !c.hidden) { c.hidden = true; c.k.root.visible = false; c.k.shadow.visible = false; } }
    }
    Character.separate(this.chars.filter(c => !c.hidden));
    if (this.veggies) this.veggies.update(dt, this.chars.filter(c => !c.out && !c.hidden), (this.world.killY ?? -20));
  }
  // Einmal pro Bild: Bots denken, Checkpoints, Ziel, Rundenende
  frame(dt) {
    const L = this.level, R = this.round;
    if (R.started && !R.over) R.t += dt;
    if (this.guest) {
      // Gast: nur Checkpoints der eigenen Figur; Ziel, Ausscheiden, Bots → Host
      for (const c of this.chars) if (!c.remote) for (const cp of L.checkpoints) if (cp.index > c.checkpointIndex && cp.box.containsPoint(c.pos)) { c.setCheckpoint(cp.spawn, cp.yaw, cp.index); this.emit('checkpoint', c); }
      return;
    }
    for (const c of this.chars) {
      if (c.player.bot && R.started && !c.out) c.botCmd = think(c, c.player.ai, L, this.world, this.chars, dt);
      if (!c.remote) for (const cp of L.checkpoints) if (cp.index > c.checkpointIndex && cp.box.containsPoint(c.pos)) { c.setCheckpoint(cp.spawn, cp.yaw, cp.index); if (!c.player.bot) this.emit('checkpoint', c); }
      if (R.type === 'race' && !c.out && L.finish && L.finish.containsPoint(c.pos)) this.qualify(c);
    }
    if (!R.started || R.over) return;
    // Bot-Zuschauer (im Ziel oder ausgeschieden) werfen ab und zu faules Gemüse
    const targets = this.activeChars();
    if (targets.length) for (const p of this.players) {
      if (!p.bot) continue;
      const c = this.chars.find(x => x.player === p);
      if (c && !c.out) continue;
      if (Math.random() < dt / 7) {
        const t = targets[Math.floor(Math.random() * targets.length)];
        const a = Math.random() * Math.PI * 2;
        const from = new THREE.Vector3(t.pos.x + Math.cos(a) * 11, t.pos.y + 7, t.pos.z + Math.sin(a) * 11);
        this.veggies.throw(from, t, 0.8);
        this.emit('throw', from, t, 0.8);
      }
    }
    const active = this.activeChars();
    let end = false;
    if (R.type === 'race') {
      if (R.qualified.length >= R.keep) end = true;
      else if (active.length === 0) end = true;
    } else if (R.type === 'score') {
      // endet nur über die Zeit
    } else {
      if (active.length <= R.keep) end = true;
    }
    if (R.timeLimit && R.t >= R.timeLimit) end = true;
    if (end) this.finishRound();
  }
  finishRound() {
    const R = this.round;
    R.over = true;
    const active = this.activeChars();
    if (R.type === 'race') {
      // nicht im Ziel → raus (Reihenfolge: wer weiter vorne war, scheidet später aus)
      active.sort((a, b) => b.pos.z - a.pos.z).forEach(c => { c.out = true; R.out.push(c.player); });
    } else if (R.type === 'score') {
      // die Besten nach Punkten kommen weiter, der Rest scheidet aus (schlechteste zuerst)
      const byScore = active.slice().sort((a, b) => (b.score - a.score) || (Math.random() - 0.5));
      byScore.forEach((c, i) => { c.out = true; if (i < R.keep) { c.done = true; R.qualified.push(c.player); } });
      byScore.slice(R.keep).reverse().forEach(c => R.out.push(c.player));
    } else {
      // Überlebende kommen weiter; im Finale: der Letzte (oder zuletzt Gefallene) gewinnt
      active.forEach(c => { c.out = true; c.done = true; R.qualified.push(c.player); });
    }
    if (R.final) {
      // Finale: genau einer gewinnt — fehlt er (alle gleichzeitig raus), der zuletzt Ausgeschiedene
      if (!R.qualified.length && R.out.length) R.qualified.push(R.out.pop());
      if (R.qualified.length > 1) R.out.push(...R.qualified.splice(1).reverse());
    }
    // Platzierung dieser Runde (beste zuerst): Rennen = Zielreihenfolge, sonst Weiterkommende vor
    // Ausgeschiedenen (wer später raus war, steht weiter vorn). Gleichstand nur für Überlebende.
    const order = R.qualified.concat(R.out.slice().reverse());
    const tie = R.type === 'survive' ? R.qualified.length : 1;
    R.ranks = order.map((p, i) => ({ p, place: i < tie ? 0 : i, pts: 0 }));
    if (this.points) {
      for (const r of R.ranks) { r.pts = order.length - r.place; r.p.points += r.pts; }
    } else for (const p of R.out) { p.alive = false; this.outOrder.push(p); }
    this.emit('roundOver', R);
  }
  // Endstand: Sieger zuerst, dann umgekehrte Ausscheide-Reihenfolge
  ranking() {
    if (this.points) return this.players.slice().sort((a, b) => b.points - a.points);
    const winner = this.players.filter(p => p.alive);
    return winner.concat(this.outOrder.slice().reverse());
  }
  dispose() {
    if (this.level) this.level.dispose();
    if (this.veggies) { this.veggies.dispose(); this.veggies = null; }
    for (const p of this.players) {
      this.engine.scene.remove(p.knubbel.root, p.knubbel.shadow);
      const pu = p.knubbel.body.getObjectByName('pudding'); if (pu) p.knubbel.body.remove(pu);
    }
    this.level = null; this.chars = [];
  }
}
