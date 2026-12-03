// Bewegung einer Figur (Spieler und Bots teilen sie): Laufen, Springen, Hechtsprung,
// Rempler, Kullern nach starkem Treffer, Mitnahme auf bewegten Körpern, Respawn.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { newResult } from '../core/physics.js?v=202611302354';
import { KNUBBEL_RADIUS } from './knubbel.js?v=202611302354';

export const TUNE = {
  speed: 7.2, accelGround: 48, accelAir: 16, friction: 12,
  gravity: 27, jumpVel: 10, coyote: 0.12, buffer: 0.14, airJumpVel: 8.5,
  diveSpeed: 11.5, diveUp: 4.5, diveTime: 0.75, diveRecover: 0.3,
  bumpCooldown: 2, bumpRange: 2.0, bumpForce: 9, dashSpeed: 11, dashTime: 0.28,
  punchCooldown: 0.45, punchRange: 1.7, punchForce: 7, punchStun: 0.45,
  tumbleTime: 1, maxFall: 30
};

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _w = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();

export class Character {
  constructor(knubbel, opts = {}) {
    this.k = knubbel;
    this.id = opts.id || '';
    this.name = opts.name || '';
    this.isBot = !!opts.bot;
    this.r = KNUBBEL_RADIUS;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.prevVel = new THREE.Vector3();
    this.accel = new THREE.Vector3();
    this.yaw = 0;
    this.ground = false; this.groundBody = null; this.groundTime = 0; this.airTime = 0;
    this.buffer = 0; this.diving = 0; this.recover = 0; this.dashT = 0; this.dashHit = new Set(); this.tumble = 0; this.bumpCd = 0; this.punchCd = 0; this.airJumps = 0;
    this.checkpoint = new THREE.Vector3(); this.checkpointYaw = 0; this.checkpointIndex = -1;
    this.res = newResult();
    this.events = [];          // 'jump' | 'land' | 'dive' | 'bump' | 'hit' | 'fall'
    this.out = false;          // ausgeschieden / im Ziel → nicht mehr gesteuert
    this.frozen = false;       // Countdown
  }
  place(p, yaw = 0) {
    this.pos.copy(p); this.vel.set(0, 0, 0); this.yaw = yaw;
    this.diving = this.recover = this.tumble = this.dashT = 0; this.groundBody = null;
    this.k.root.position.copy(this.pos);
  }
  setCheckpoint(p, yaw, index) { this.checkpoint.copy(p); this.checkpointYaw = yaw; this.checkpointIndex = index; }
  respawn() {
    this.place(_p.copy(this.checkpoint).add(_q.set((Math.random() - 0.5) * 2, 1.5, (Math.random() - 0.5) * 2)), this.checkpointYaw);
    this.events.push('fall');
    this.k.kick(0.4);
  }
  // Treffer von außen (Rempler, Hindernis). strong → Kullern.
  // stun: so lange keine Kontrolle (taumeln), damit ein Schlag sichtbar wirkt
  hit(impulse, strong, stun = 0) {
    // Figur eines anderen Geräts: Treffer dorthin schicken, dort wird er angewendet
    if (this.remote) { if (this.onRemoteHit) this.onRemoteHit(impulse, strong, stun); this.k.kick(stun ? -0.5 : -0.25); return; }
    this.vel.add(impulse);
    if (stun && !strong) { this.recover = Math.max(this.recover, stun); this.diving = 0; this.k.kick(-0.3); }
    if (strong) { this.tumble = TUNE.tumbleTime; this.diving = 0; this.events.push('hit'); }
    this.k.kick(-0.25);
  }
  // cmd: {x,z (Welt-Richtung, Länge ≤ 1), jump, jumpHeld, dive, bump}; others: alle Figuren
  step(dt, cmd, world, others) {
    if (this.frozen) { cmd = { x: 0, z: 0 }; }
    const T = TUNE;
    this.bumpCd = Math.max(0, this.bumpCd - dt);
    this.punchCd = Math.max(0, this.punchCd - dt);

    // Mitnahme durch den Körper, auf dem wir stehen (dessen Lage wurde schon fortgeschrieben)
    if (this.groundBody && this.ground) {
      this.groundBody.carry(this.pos, _w);
      // Sprünge des Körpers (z. B. Walze setzt zurück) nicht mitmachen
      if (_w.distanceToSquared(this.pos) < 0.25) this.pos.copy(_w);
      // Drehung mitnehmen (yaw) — ungefähr über einen Punkt vor der Figur
      _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).add(this.pos);
      this.groundBody.carry(_f, _r);
      const yawDelta = Math.atan2(_r.x - _w.x, _r.z - _w.z) - this.yaw;
      if (Math.abs(yawDelta) < 0.5) this.yaw += yawDelta;
      if (this.groundBody.conveyor) this.pos.addScaledVector(this.groundBody.conveyor, dt);
    }

    const control = !this.out && this.tumble <= 0 && this.diving <= 0 && this.recover <= 0;
    let wx = cmd.x || 0, wz = cmd.z || 0;
    if (!control) wx = wz = 0;

    // Laufen
    const accel = this.ground ? T.accelGround : T.accelAir;
    const tx = wx * T.speed, tz = wz * T.speed;
    const dvx = tx - this.vel.x, dvz = tz - this.vel.z;
    const dl = Math.hypot(dvx, dvz), maxDv = accel * dt;
    if (this.tumble > 0) {
      const fr = this.ground ? Math.exp(-dt * 2.2) : 1;
      this.vel.x *= fr; this.vel.z *= fr;
    } else if (this.dashT > 0) {
      // Rempler-Sprint: Tempo halten, nicht bremsen
    } else if (this.diving > 0 || this.recover > 0) {
      const fr = this.ground ? Math.exp(-dt * (this.diving > 0 ? 1.6 : 6)) : 1;
      this.vel.x *= fr; this.vel.z *= fr;
    } else if (dl > 0) {
      const s = Math.min(1, maxDv / dl);
      // ohne Eingabe am Boden kräftiger bremsen
      const boost = (!wx && !wz && this.ground) ? T.friction / accel * 2.2 : 1;
      const s2 = Math.min(1, s * boost);
      this.vel.x += dvx * s2; this.vel.z += dvz * s2;
    }
    if (control && (wx || wz)) {
      const want = Math.atan2(wx, wz);
      let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 14);
    }

    // Springen (Puffer + Kojotenzeit)
    if (cmd.jump) this.buffer = T.buffer; else this.buffer = Math.max(0, this.buffer - dt);
    if (control && this.buffer > 0 && (this.ground || this.airTime < T.coyote) && this.vel.y <= 1) {
      this.vel.y = T.jumpVel; this.ground = false; this.airTime = T.coyote; this.buffer = 0;
      this.groundBody = null;
      this.k.kick(0.55); this.events.push('jump');
    } else if (control && cmd.jump && !this.isBot && !this.ground && this.airJumps > 0 && this.diving <= 0) {
      // Doppelsprung (nur Spieler; Bots-Wegfindung ist auf einfache Sprünge ausgelegt)
      this.airJumps--; this.buffer = 0;
      this.vel.y = Math.max(this.vel.y, T.airJumpVel);
      this.k.kick(0.7); this.events.push('jump');
    }
    // Hechtsprung
    if (cmd.dive && control) {
      _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const keep = Math.max(0, this.vel.x * _f.x + this.vel.z * _f.z);
      const sp = Math.max(T.diveSpeed, keep + 2);
      this.vel.x = _f.x * sp; this.vel.z = _f.z * sp;
      this.vel.y = this.ground ? T.diveUp : Math.max(this.vel.y, T.diveUp * 0.6);
      this.diving = T.diveTime; this.ground = false; this.groundBody = null;
      this.events.push('dive');
    }
    // Rempler
    if (cmd.bump && !this.out && this.tumble <= 0 && this.bumpCd <= 0) {
      this.bumpCd = T.bumpCooldown;
      this.events.push('bump');
      this.k.kick(-0.35);
      _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      // Zielhilfe wie beim Schlag: zum nächsten Gegner im vorderen Halbkreis drehen
      let best = null, bd = T.bumpRange;
      for (const o of others) {
        if (o === this || o.out || o.hidden) continue;
        _r.subVectors(o.pos, this.pos); if (Math.abs(_r.y) > 1.2) continue;
        _r.y = 0; const d = _r.length();
        if (d < bd && d > 1e-3 && _r.dot(_f) / d > -0.2) { bd = d; best = o; }
      }
      if (best) { this.yaw = Math.atan2(best.pos.x - this.pos.x, best.pos.z - this.pos.z); _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
      // kurzer Sprint nach vorn (0,28 s, wird nicht abgebremst) — wer dabei vorn angerempelt wird, kullert
      if (this.diving <= 0) {
        const sp = Math.max(T.dashSpeed, this.vel.x * _f.x + this.vel.z * _f.z);
        this.vel.x = _f.x * sp; this.vel.z = _f.z * sp;
        if (this.ground) this.vel.y = Math.max(this.vel.y, 3.2);
        this.dashT = T.dashTime; this.dashHit.clear();
      }
      // Wer in Reichweite vor mir steht, kullert weg (für Spieler und Bots gleich)
      for (const o of others) {
        if (o === this || o.out || o.hidden) continue;
        _r.subVectors(o.pos, this.pos); if (Math.abs(_r.y) > 1.2) continue;
        const d = _r.setY(0).length();
        if (d > T.bumpRange || d < 1e-3) continue;
        _r.normalize();
        if (_r.dot(_f) < 0.2) continue;
        const f = T.bumpForce * (1 - d / T.bumpRange * 0.25);
        o.hit(_w.copy(_r).multiplyScalar(f).setY(4.5), o.diving <= 0);
        this.dashHit.add(o);
      }
    }
    // während des Sprints: wer vorn berührt wird, kullert auch
    if (this.dashT > 0) {
      this.dashT -= dt;
      _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      for (const o of others) {
        if (o === this || o.out || o.hidden || this.dashHit.has(o)) continue;
        _r.subVectors(o.pos, this.pos); if (Math.abs(_r.y) > 1.2) continue;
        const d = _r.setY(0).length();
        if (d > 1.3 || d < 1e-3) continue;
        _r.normalize(); if (_r.dot(_f) < 0.2) continue;
        o.hit(_w.copy(_r).multiplyScalar(T.bumpForce).setY(4.5), o.diving <= 0);
        this.dashHit.add(o);
      }
    }

    // Sicherheitsnetz gegen Ausreißer
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 24) { this.vel.x *= 24 / hs; this.vel.z *= 24 / hs; }
    if (this.vel.y > 20) this.vel.y = 20;
    // Leichter Schlag: kurzer Schubser nach vorne, kein Kullern
    if (cmd.punch && !this.out && this.tumble <= 0 && this.diving <= 0 && this.punchCd <= 0) {
      this.punchCd = T.punchCooldown;
      this.events.push('punch');
      this.k.punch();
      _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      let best = null, bd = T.punchRange;
      for (const o of others) {
        if (o === this || o.out || o.hidden) continue;
        _r.subVectors(o.pos, this.pos); if (Math.abs(_r.y) > 1.2) continue;
        _r.y = 0; const d = _r.length();
        if (d < bd && d > 1e-3 && _r.dot(_f) / d > -0.2) { bd = d; best = o; }
      }
      if (best) { this.yaw = Math.atan2(best.pos.x - this.pos.x, best.pos.z - this.pos.z); _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
      for (const o of others) {
        if (o === this || o.out) continue;
        _r.subVectors(o.pos, this.pos); const d = _r.length();
        if (d > T.punchRange || d < 1e-3) continue;
        _r.y = 0; _r.normalize();
        if (_r.dot(_f) < 0.35) continue;
        o.hit(_w.copy(_r).multiplyScalar(T.punchForce).setY(3.2), false, T.punchStun);
        o.events.push('smack');
      }
    }
    // Schwerkraft + Integration
    this.vel.y = Math.max(this.vel.y - T.gravity * dt, -T.maxFall);
    this.pos.addScaledVector(this.vel, dt);

    const wasGround = this.ground, fallSpeed = -this.vel.y;
    const res = world.resolveSphere(this.pos, this.r, this.vel, this.res);
    // Stöße durch bewegte Hindernisse
    for (const h of res.hits) {
      const b = h.body;
      if (!b.bouncy) continue;
      _p.copy(this.pos).addScaledVector(h.n, -this.r);
      b.carry(_p, _w);
      _w.sub(_p).divideScalar(Math.max(dt, 1e-4));            // Geschwindigkeit des Hindernisses
      const sp = Math.min(_w.length(), 14);           // Teleport beim Zurücksetzen ≠ Stoß
      const push = Math.max(sp, 3) * b.bouncy;
      _r.copy(h.n).setY(Math.max(0.35, h.n.y)).normalize();
      this.vel.addScaledVector(_r, push);
      if (push > 7 && this.tumble <= 0) { this.tumble = TUNE.tumbleTime; this.diving = 0; this.events.push('hit'); }
    }
    this.ground = res.ground; this.groundBody = res.groundBody;
    if (this.ground) {
      this.airTime = 0; this.groundTime += dt; this.airJumps = 1;
      if (!wasGround && fallSpeed > 4) { this.k.kick(-Math.min(0.6, fallSpeed * 0.04)); this.events.push('land'); }
      if (this.vel.y < 0) this.vel.y = 0;
    } else { this.airTime += dt; this.groundTime = 0; }

    if (this.diving > 0) { this.diving -= dt; if (this.diving <= 0 || (this.ground && this.groundTime > 0.35)) { this.diving = 0; this.recover = T.diveRecover; } }
    else if (this.recover > 0) this.recover -= dt;
    if (this.tumble > 0) this.tumble -= dt;

    if (res.killed || this.pos.y < (world.killY ?? -20)) {
      // Spielmodus entscheidet: zurück zum Checkpoint oder ausgeschieden
      if (!this.onFall || this.onFall(this) !== false) this.respawn();
    }

    // für die Animation
    this.accel.subVectors(this.vel, this.prevVel).divideScalar(Math.max(dt, 1e-4));
    this.prevVel.copy(this.vel);
  }
  // Figuren gegeneinander schubsen (weich)
  static separate(list) {
    const R2 = KNUBBEL_RADIUS * 2;
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (a.out && a.hidden) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]; if (b.out && b.hidden) continue;
        const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= R2 * R2 || d2 < 1e-8) continue;
        if (a.remote && b.remote) continue;   // beide von anderen Geräten: die schieben selbst
        const d = Math.sqrt(d2), push = (R2 - d) * 0.5 / d;
        // Figuren anderer Geräte sind hier unverrückbar, die eigene weicht ganz aus
        const ka = a.remote ? 0 : b.remote ? 2 : 1, kb = b.remote ? 0 : a.remote ? 2 : 1;
        a.pos.x -= dx * push * ka; a.pos.z -= dz * push * ka; b.pos.x += dx * push * kb; b.pos.z += dz * push * kb;
        // Wer oben auf einem anderen sitzt, steht (kann springen) und rutscht seitlich ab
        if (dy > 0.5 && !b.remote) { b.pos.y += (R2 - d) * 0.5; if (b.vel.y < 0) b.vel.y = 0; b.ground = true; b.airTime = 0; b.pos.x += dx / d * 0.02; b.pos.z += dz / d * 0.02; }
        else if (dy < -0.5 && !a.remote) { a.pos.y += (R2 - d) * 0.5; if (a.vel.y < 0) a.vel.y = 0; a.ground = true; a.airTime = 0; a.pos.x -= dx / d * 0.02; a.pos.z -= dz / d * 0.02; }
      }
    }
  }
  sync(dt, world) {
    const k = this.k;
    k.root.position.copy(this.pos);
    k.update(dt, {
      vel: this.vel, accel: this.accel, ground: this.ground, dive: this.diving > 0,
      tumble: this.tumble, yaw: this.yaw, speed: Math.hypot(this.vel.x, this.vel.z)
    });
    k.placeShadow(world.groundBelow(this.pos));
  }
}
