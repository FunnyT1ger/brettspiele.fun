// Knubbel Rush — schlanke Kollisionswelt (statt Rapier: hier wird nichts gebaut/gebündelt).
// Figuren sind Kugeln; die Welt besteht aus Quadern und stehenden Zylindern, die sich
// bewegen/drehen dürfen. Jeder Körper merkt sich seine Lage vom letzten Schritt, damit
// eine Figur, die darauf steht, mitgenommen wird (Fließband, Drehscheibe, Wippe).
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';

const _v = new THREE.Vector3(), _l = new THREE.Vector3(), _c = new THREE.Vector3();
const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();

export class Body {
  // shape: 'box' (half: Vector3) | 'cyl' (radius, halfH) | 'ball' (radius)
  constructor(opts) {
    this.shape = opts.shape || 'box';
    this.half = opts.half ? opts.half.clone() : new THREE.Vector3(0.5, 0.5, 0.5);
    this.radius = opts.radius || 1;
    this.halfH = opts.halfH || 0.5;
    this.pos = opts.pos ? opts.pos.clone() : new THREE.Vector3();
    this.quat = opts.quat ? opts.quat.clone() : new THREE.Quaternion();
    this.matrix = new THREE.Matrix4();
    this.prevMatrix = new THREE.Matrix4();
    this.inverse = new THREE.Matrix4();
    this.conveyor = opts.conveyor || null;   // Vector3 (Welt) — schiebt, wer draufsteht
    this.bouncy = opts.bouncy || 0;          // Rückstoß beim Berühren (Schubwellen, Walzen)
    this.kill = !!opts.kill;                 // Berührung = raus (Sirup)
    this.tag = opts.tag || '';
    this.mesh = opts.mesh || null;
    this.enabled = true;
    this.bound = this.shape === 'box' ? this.half.length() : this.shape === 'ball' ? this.radius : Math.hypot(this.radius, this.halfH);
    this.sync(true);
  }
  sync(first) {
    if (!first) this.prevMatrix.copy(this.matrix);
    this.matrix.compose(this.pos, this.quat, _v.set(1, 1, 1));
    this.inverse.copy(this.matrix).invert();
    if (first) this.prevMatrix.copy(this.matrix);
    if (this.mesh) { this.mesh.position.copy(this.pos); this.mesh.quaternion.copy(this.quat); }
  }
  // Nächster Punkt der Oberfläche zu p (Welt). Gibt true zurück, wenn p innen liegt.
  closest(p, out) {
    _l.copy(p).applyMatrix4(this.inverse);
    let inside = false;
    if (this.shape === 'box') {
      const h = this.half;
      _c.set(THREE.MathUtils.clamp(_l.x, -h.x, h.x), THREE.MathUtils.clamp(_l.y, -h.y, h.y), THREE.MathUtils.clamp(_l.z, -h.z, h.z));
      if (_c.equals(_l)) {
        inside = true;
        // auf die nächste Fläche schieben
        const dx = h.x - Math.abs(_l.x), dy = h.y - Math.abs(_l.y), dz = h.z - Math.abs(_l.z);
        if (dy <= dx && dy <= dz) _c.y = Math.sign(_l.y || 1) * h.y;
        else if (dx <= dz) _c.x = Math.sign(_l.x || 1) * h.x;
        else _c.z = Math.sign(_l.z || 1) * h.z;
      }
    } else if (this.shape === 'ball') {
      const d = _l.length(), R = this.radius;
      inside = d < R;
      if (d < 1e-6) _c.set(0, R, 0); else _c.copy(_l).multiplyScalar(R / d);
    } else {
      const r = Math.hypot(_l.x, _l.z), R = this.radius, H = this.halfH;
      const y = THREE.MathUtils.clamp(_l.y, -H, H);
      if (r <= R && Math.abs(_l.y) <= H) {
        inside = true;
        const dSide = R - r, dTop = H - Math.abs(_l.y);
        if (dTop <= dSide) _c.set(_l.x, Math.sign(_l.y || 1) * H, _l.z);
        else { const k = r > 1e-6 ? R / r : 0; _c.set(r > 1e-6 ? _l.x * k : R, _l.y, _l.z * k); }
      } else {
        const k = r > R ? R / r : 1;
        _c.set(_l.x * k, y, _l.z * k);
      }
    }
    out.copy(_c).applyMatrix4(this.matrix);
    return inside;
  }
  // Wohin wäre Weltpunkt p durch die Bewegung dieses Schritts gewandert?
  carry(p, out) {
    _m.copy(this.prevMatrix).invert();
    return out.copy(p).applyMatrix4(_m).applyMatrix4(this.matrix);
  }
}

export class World {
  constructor() { this.bodies = []; }
  add(b) { this.bodies.push(b); return b; }
  remove(b) { const i = this.bodies.indexOf(b); if (i >= 0) this.bodies.splice(i, 1); }
  clear() { this.bodies.length = 0; }

  // Kugel (Mittelpunkt pos, Radius r) aus allen Körpern schieben.
  // Liefert {ground, groundBody, normal, hits:[{body,n}]}.
  resolveSphere(pos, r, vel, res) {
    res.ground = false; res.groundBody = null; res.killed = false; res.hits.length = 0;
    res.normal.set(0, 1, 0);
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (const b of this.bodies) {
        if (!b.enabled) continue;
        // Grobtest über Begrenzungskugel
        const br = b.bound;
        if (pos.distanceToSquared(b.pos) > (br + r) * (br + r)) continue;
        const inside = b.closest(pos, _c);
        _v.subVectors(pos, _c);
        let d = _v.length();
        if (!inside && d >= r) continue;
        if (b.kill) { res.killed = true; continue; }
        if (d < 1e-6) { _v.set(0, 1, 0); d = 0; } else _v.divideScalar(d);
        if (inside) _v.negate();
        const push = inside ? r + d : r - d;
        pos.addScaledVector(_v, push);
        const vn = vel.dot(_v);
        if (vn < 0) vel.addScaledVector(_v, -vn);
        if (_v.y > 0.6) { res.ground = true; res.groundBody = b; res.normal.copy(_v); }
        if (pass === 0) res.hits.push({ body: b, n: _v.clone() });
        any = true;
      }
      if (!any) break;
    }
    return res;
  }

  // Strahl nach unten: Höhe des Bodens unter (x,z) — für Schatten und Bots.
  groundBelow(pos, maxDown = 30) {
    let best = -Infinity;
    for (const b of this.bodies) {
      if (!b.enabled || b.kill) continue;
      const dx = b.pos.x - pos.x, dz = b.pos.z - pos.z;
      if (dx * dx + dz * dz > b.bound * b.bound) continue;
      const p = _l.set(pos.x, pos.y, pos.z);
      b.closest(p, _c);
      if (Math.abs(_c.x - pos.x) < 0.05 && Math.abs(_c.z - pos.z) < 0.05 && _c.y <= pos.y + 0.01 && _c.y > pos.y - maxDown) best = Math.max(best, _c.y);
    }
    return best;
  }
}

export function newResult() { return { ground: false, groundBody: null, killed: false, normal: new THREE.Vector3(0, 1, 0), hits: [] }; }
