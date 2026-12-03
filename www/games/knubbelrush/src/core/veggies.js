// Faules Gemüse & Obst: Zuschauer (im Ziel / ausgeschieden) werfen auf die, die noch
// spielen. Flugbahn mit Vorhalt, Treffer schubst leicht und lässt die Figur kurz wackeln.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { toon } from './engine.js?v=202611302354';

const G = 16;
const KINDS = [
  { name: 'tomate', color: '#e8402f', make() { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), toon('#d93a2b')); b.scale.y = 0.8; const s = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.08, 5), toon('#3f8f2f')); s.position.y = 0.17; g.add(b, s); return g; } },
  { name: 'salat', color: '#8fd65a', make() { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), toon('#8fd65a')); m.scale.y = 0.75; return m; } },
  { name: 'apfel', color: '#9b3a1e', make() { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8), toon('#8f8a2a'))); const st = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.12, 4), toon('#5a3a1a')); st.position.y = 0.2; g.add(st); return g; } },
  { name: 'banane', color: '#e3d04a', make() { const m = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 6, 12, Math.PI * 0.9), toon('#d8c04a')); return m; } },
  { name: 'karotte', color: '#f08a2a', make() { const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.42, 8), toon('#f08a2a')); c.rotation.x = Math.PI; const l = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.15, 5), toon('#4fa83a')); l.position.y = 0.26; g.add(c, l); return g; } },
  { name: 'aubergine', color: '#5b2a73', make() { const m = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), toon('#4f2466')); m.scale.set(1, 1.6, 1); return m; } }
];

const _d = new THREE.Vector3();
const splatGeo = new THREE.SphereGeometry(0.06, 5, 4);

export class Veggies {
  constructor(scene) {
    this.scene = scene;
    this.flying = [];
    this.bits = [];
    this.group = new THREE.Group(); scene.add(this.group);
    this.events = [];   // {type:'splat'|'throw', pos}
  }
  // von from (Vector3) auf Figur target werfen
  throw(from, target, strength = 1) {
    const kind = KINDS[Math.floor(Math.random() * KINDS.length)];
    const mesh = kind.make(); mesh.traverse(o => { if (o.isMesh) o.castShadow = true; });
    const dist = from.distanceTo(target.pos);
    const T = THREE.MathUtils.clamp(dist / 15, 0.45, 1.3);
    // Vorhalt + leichte Streuung (nicht jeder Wurf trifft)
    const aim = target.pos.clone().addScaledVector(target.vel, T * 0.85);
    aim.x += (Math.random() - 0.5) * 0.9; aim.z += (Math.random() - 0.5) * 0.9; aim.y += 0.1;
    const vel = aim.clone().sub(from).divideScalar(T); vel.y += 0.5 * G * T;
    mesh.position.copy(from);
    this.group.add(mesh);
    this.flying.push({ mesh, vel, kind, t: 0, spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8), strength });
    this.events.push({ type: 'throw', pos: from.clone() });
    this.thrown = (this.thrown || 0) + 1;
  }
  update(dt, chars, floorY = -50) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      f.vel.y -= G * dt;
      f.mesh.position.addScaledVector(f.vel, dt);
      f.mesh.rotation.x += f.spin.x * dt; f.mesh.rotation.y += f.spin.y * dt; f.mesh.rotation.z += f.spin.z * dt;
      let hit = null;
      for (const c of chars) {
        if (c.hidden) continue;
        if (c.pos.distanceToSquared(f.mesh.position) < 0.72 * 0.72) { hit = c; break; }
      }
      if (hit) {
        _d.set(f.vel.x, 0, f.vel.z).normalize().multiplyScalar(3.2 * f.strength);
        _d.y = 1.6 * f.strength;
        if (!hit.remote) hit.vel.add(_d);   // Schubs nur auf dem Gerät, dem die Figur gehört
        hit.k.kick(-0.3);
        hit.splatT = 0.6;
        this.splat(f.mesh.position, f.kind.color, 14);
      } else if (f.t > 4 || f.mesh.position.y < floorY) {
        this.splat(f.mesh.position, f.kind.color, 6, true);
      } else continue;
      this.group.remove(f.mesh);
      this.flying.splice(i, 1);
    }
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      b.t += dt; b.v.y -= G * dt;
      b.m.position.addScaledVector(b.v, dt);
      b.m.scale.setScalar(Math.max(0.01, 1 - b.t * 1.4));
      if (b.t > 0.7) { this.group.remove(b.m); this.bits.splice(i, 1); }
    }
  }
  splat(pos, color, n, quiet) {
    const mat = toon(color);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(splatGeo, mat);
      m.position.copy(pos);
      this.group.add(m);
      this.bits.push({ m, t: 0, v: new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5) });
    }
    if (!quiet) this.events.push({ type: 'splat', pos: pos.clone() });
  }
  dispose() { this.scene.remove(this.group); this.flying.length = 0; this.bits.length = 0; }
}
