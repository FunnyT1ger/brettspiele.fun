// Kurze Effekte über einer Figur: Funkenkranz + aufsteigende Zahl („+1“).
// Wird aus den Figuren-Ereignissen in main.js ausgelöst (dort kommen Host- und Netz-Ereignisse
// gleichermaßen an), braucht also keine eigene Netz-Nachricht.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';

const starGeo = new THREE.OctahedronGeometry(0.09, 0);
const texCache = new Map();

function textTex(text, color) {
  const key = text + '|' + color;
  if (texCache.has(key)) return texCache.get(key);
  const font = '900 96px Fredoka, system-ui, sans-serif';
  const c = document.createElement('canvas'); c.height = 128;
  let g = c.getContext('2d'); g.font = font;
  c.width = Math.max(128, Math.ceil(g.measureText(text).width + 40));
  g = c.getContext('2d'); g.font = font;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 18; g.strokeStyle = '#2b1d3a';
  g.strokeText(text, c.width / 2, 66);
  g.fillStyle = color; g.fillText(text, c.width / 2, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}

export class Fx {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.items = [];
  }
  // pos: Vector3 (Figurmitte); opt: {text, color, colors (bunte Funken = Konfetti), n (Funken), big}
  pop(pos, { text = '', color = '#ffffff', colors = null, n = 8, big = false, textColor = null } = {}) {
    const s = big ? 1.4 : 1;
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colors ? colors[i % colors.length] : color, transparent: true });
      const m = new THREE.Mesh(starGeo, mat);
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      m.position.set(pos.x, pos.y + 0.5, pos.z);
      this.group.add(m);
      this.items.push({ m, mat, t: 0, life: 0.45, v: new THREE.Vector3(Math.cos(a) * 3.2 * s, 2 + Math.random() * 1.5, Math.sin(a) * 3.2 * s), spin: 8 + Math.random() * 6 });
    }
    if (text) {
      const sm = new THREE.SpriteMaterial({ map: textTex(text, textColor || color), transparent: true, depthTest: false });
      const sp = new THREE.Sprite(sm);
      sp.renderOrder = 10;
      sp.position.set(pos.x, pos.y + 1.3, pos.z);
      this.group.add(sp);
      this.items.push({ m: sp, mat: sm, t: 0, life: 0.75, text: true, size: (big ? 1.3 : 0.95) * s, aspect: sm.map.image.width / 128 });
    }
  }
  // Sterne kreisen kurz um den Kopf einer Figur (Treffer). posRef = c.pos (wird mitverfolgt)
  stars(posRef, { color = '#ffe14a', n = 3, life = 0.9 } = {}) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(starGeo, mat);
      m.scale.setScalar(1.6);
      this.group.add(m);
      this.items.push({ m, mat, t: 0, life, orbit: posRef, a: (i / n) * Math.PI * 2 });
    }
  }
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = it.t / it.life;
      if (k >= 1) {
        this.group.remove(it.m);
        it.mat.dispose();
        this.items.splice(i, 1);
        continue;
      }
      if (it.orbit) {
        const a = it.a + it.t * 9, r = 0.55;
        it.m.position.set(it.orbit.x + Math.cos(a) * r, it.orbit.y + 0.95 + Math.sin(it.t * 14 + it.a) * 0.06, it.orbit.z + Math.sin(a) * r);
        it.m.rotation.y += dt * 10;
        const sc = k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1;
        it.m.scale.setScalar(1.6 * Math.max(0.05, sc));
      } else if (it.text) {
        // kurz aufploppen, dann hochschweben und ausblenden
        const pop = k < 0.2 ? 0.5 + (k / 0.2) * 0.7 : 1.2 - Math.min(0.2, (k - 0.2) * 0.8);
        it.m.scale.set(it.size * it.aspect * pop, it.size * pop, 1);
        it.m.position.y += dt * 1.6;
        it.mat.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      } else {
        it.v.y -= 9 * dt;
        it.m.position.addScaledVector(it.v, dt);
        it.m.rotation.y += it.spin * dt; it.m.rotation.x += it.spin * 0.7 * dt;
        it.m.scale.setScalar(Math.max(0.05, 1 - k));
        it.mat.opacity = 1 - k * k;
      }
    }
  }
  clear() {
    for (const it of this.items) { this.group.remove(it.m); it.mat.dispose(); }
    this.items.length = 0;
  }
}
