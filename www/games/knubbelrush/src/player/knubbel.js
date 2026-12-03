// Der „Knubbel“: rundes Gummiwesen mit Stummelfüßen, großen Augen und Feder-Antenne.
// Nur Grundformen. Aussehen: Farbe, Muster (uni/streifen/punkte), Hut.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { toon } from '../core/engine.js?v=202611302354';

export const COLORS = ['#ff7ab6', '#7ad7ff', '#ffd36b', '#9cf27a', '#c59bff', '#ff9f6b', '#6bf2d2', '#ff6b7f', '#f2f2f2', '#6b8bff', '#f7a8ff', '#b8e06b'];
export const PATTERNS = ['uni', 'streifen', 'punkte'];
export const HATS = ['keiner', 'zylinder', 'propeller', 'bluete', 'koch'];

const R = 0.5;
const geo = {
  body: new THREE.SphereGeometry(R, 28, 20),
  foot: new THREE.SphereGeometry(0.17, 12, 8),
  eye: new THREE.SphereGeometry(0.13, 14, 10),
  pupil: new THREE.SphereGeometry(0.065, 10, 8),
  shine: new THREE.SphereGeometry(0.025, 6, 4),
  stalk: new THREE.CylinderGeometry(0.022, 0.03, 0.42, 6),
  tip: new THREE.SphereGeometry(0.075, 12, 8),
  shadow: new THREE.CircleGeometry(0.48, 20),
  fist: new THREE.SphereGeometry(0.14, 12, 8)
};
geo.stalk.translate(0, 0.21, 0);

const texCache = new Map();
function patternTexture(color, pattern) {
  const key = color + pattern;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, 128, 64);
  const lighter = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.55).getStyle();
  g.fillStyle = lighter;
  if (pattern === 'streifen') { for (let y = 4; y < 64; y += 14) g.fillRect(0, y, 128, 6); }
  if (pattern === 'punkte') {
    for (let y = 8; y < 64; y += 14) for (let x = (y / 14 % 2) * 9 + 6; x < 128; x += 18) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  texCache.set(key, t);
  return t;
}
const bodyMatCache = new Map();
function bodyMaterial(color, pattern) {
  const key = color + pattern;
  if (bodyMatCache.has(key)) return bodyMatCache.get(key);
  const m = toon('#ffffff', { noCache: true });
  if (pattern === 'uni') m.color.set(color); else m.map = patternTexture(color, pattern);
  bodyMatCache.set(key, m);
  return m;
}

function buildHat(kind) {
  const g = new THREE.Group();
  if (kind === 'zylinder') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 20), toon('#2b2340'));
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.2, 0.32, 20), toon('#2b2340'));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.06, 20), toon('#ff6b7f'));
    top.position.y = 0.17; band.position.y = 0.05;
    g.add(brim, top, band);
  } else if (kind === 'propeller') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon('#6b8bff'));
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 6), toon('#ffd36b'));
    stick.position.y = 0.32;
    const prop = new THREE.Group(); prop.position.y = 0.39; prop.name = 'prop';
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.012, 0.06), toon(['#ff6b7f', '#ffd36b', '#9cf27a'][i]));
      blade.position.x = 0.13; const p = new THREE.Group(); p.rotation.y = i * Math.PI * 2 / 3; p.add(blade); prop.add(p);
    }
    g.add(cap, stick, prop);
  } else if (kind === 'bluete') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.035, 6, 20), toon('#6fbf5a'));
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), toon(['#ff9fd0', '#fff07a', '#ffffff', '#c59bff'][i % 4]));
      f.position.set(Math.cos(a) * 0.27, 0.03, Math.sin(a) * 0.27); f.scale.y = 0.6;
      g.add(f);
    }
  } else if (kind === 'koch') {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 18), toon('#ffffff'));
    band.position.y = 0.04; g.add(band);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), toon('#ffffff'));
      puff.position.set(Math.cos(a) * 0.12, 0.24, Math.sin(a) * 0.12); g.add(puff);
    }
    const mid = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), toon('#ffffff')); mid.position.y = 0.3; g.add(mid);
  }
  return g;
}

export class Knubbel {
  constructor(look = {}) {
    this.root = new THREE.Group();        // Lage = Mittelpunkt der Physik-Kugel
    this.turn = new THREE.Group();        // Blickrichtung (yaw)
    this.tilt = new THREE.Group();        // Neigen/Kullern
    this.squash = new THREE.Group();      // Squash & Stretch (Ursprung am Boden)
    this.squash.position.y = -R;
    this.body = new THREE.Group(); this.body.position.y = R;
    this.root.add(this.turn); this.turn.add(this.tilt); this.tilt.add(this.squash); this.squash.add(this.body);

    this.bodyMesh = new THREE.Mesh(geo.body, toon('#ffffff'));
    this.bodyMesh.castShadow = true;
    this.body.add(this.bodyMesh);

    // Augen (schauen nach +z = vorne, passend zu yaw: vorne = (sin yaw, 0, cos yaw))
    this.eyes = [];
    for (const s of [-1, 1]) {
      const e = new THREE.Group();
      e.position.set(s * 0.17, 0.12, 0.4);
      const w = new THREE.Mesh(geo.eye, toon('#ffffff'));
      const p = new THREE.Mesh(geo.pupil, toon('#1d1830')); p.position.z = 0.085;
      const sh = new THREE.Mesh(geo.shine, toon('#ffffff', { emissive: '#ffffff', emissiveIntensity: 1 })); sh.position.set(0.025, 0.03, 0.14);
      e.add(w, p, sh);
      this.body.add(e); this.eyes.push(e);
    }
    // Füße
    this.feet = [];
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(geo.foot, toon('#ffffff'));
      f.scale.set(1, 0.6, 1.35); f.position.set(s * 0.2, -0.44, 0.05); f.castShadow = true;
      this.body.add(f); this.feet.push(f);
    }
    // Antenne mit Feder
    this.antenna = new THREE.Group(); this.antenna.position.set(0, 0.46, -0.06);
    this.stalk = new THREE.Mesh(geo.stalk, toon('#ffffff'));
    this.tip = new THREE.Mesh(geo.tip, toon('#ffffff')); this.tip.position.y = 0.45;
    this.antenna.add(this.stalk, this.tip);
    this.body.add(this.antenna);
    this.spring = { ax: 0, az: 0, vx: 0, vz: 0 };

    // Faust für den Schlag (nur kurz sichtbar)
    this.fist = new THREE.Mesh(geo.fist, toon('#ffffff'));
    this.fist.position.set(0.22, -0.02, 0.3); this.fist.visible = false; this.fist.castShadow = true;
    this.body.add(this.fist);
    this.punchT = 0;
    this.hatSlot = new THREE.Group(); this.hatSlot.position.set(0, 0.4, 0.05); this.hatSlot.rotation.x = 0.12;
    this.body.add(this.hatSlot);

    // Bodenschatten (billig, immer sichtbar — auch bei niedriger Qualität)
    this.shadow = new THREE.Mesh(geo.shadow, new THREE.MeshBasicMaterial({ color: '#2a1f4a', transparent: true, opacity: 0.22, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;

    this.squashV = 0; this.squashX = 0;   // Feder für Squash
    this.walk = 0; this.blink = 2 + Math.random() * 3; this.t = Math.random() * 10;
    this.setLook(look);
  }
  // Name als Schriftzug auf dem Rücken (gewölbtes Stück einer Kugel knapp über dem Körper)
  setName(name) {
    name = String(name || '').trim().slice(0, 16);
    if (this.nameText === name) return;
    this.nameText = name;
    if (!this.namePatch) {
      const PH = 1.7, TH = 0.5;   // Breite/Höhe des Schriftzugs in Radiant
      const g = new THREE.SphereGeometry(R * 1.012, 24, 6, Math.PI * 1.5 - PH / 2, PH, Math.PI / 2 - 0.12 - TH / 2, TH);
      const c = document.createElement('canvas'); c.width = 512; c.height = 150;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      this.nameCanvas = c; this.nameTex = tex;
      this.namePatch = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      this.namePatch.renderOrder = 2;
      this.body.add(this.namePatch);
    }
    this.namePatch.visible = !!name;
    const draw = () => {
      const c = this.nameCanvas, x = c.getContext('2d');
      x.clearRect(0, 0, c.width, c.height);
      if (!this.nameText) return;
      let size = 96;
      x.font = `700 ${size}px Fredoka, "Baloo 2", system-ui, sans-serif`;
      const w = x.measureText(this.nameText).width;
      if (w > c.width - 40) size = Math.floor(size * (c.width - 40) / w);
      x.font = `700 ${size}px Fredoka, "Baloo 2", system-ui, sans-serif`;
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.lineJoin = 'round'; x.lineWidth = Math.max(6, size * 0.16); x.strokeStyle = 'rgba(43,35,64,.85)';
      x.strokeText(this.nameText, c.width / 2, c.height / 2 + 4);
      x.fillStyle = '#ffffff'; x.fillText(this.nameText, c.width / 2, c.height / 2 + 4);
      this.nameTex.needsUpdate = true;
    };
    draw();
    // Schrift lädt evtl. erst später → dann neu zeichnen
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  }
  setLook({ color = COLORS[0], pattern = 'uni', hat = 'keiner' } = {}) {
    this.look = { color, pattern, hat };
    this.bodyMesh.material = bodyMaterial(color, pattern);
    const dark = new THREE.Color(color).multiplyScalar(0.72).getStyle();
    for (const f of this.feet) f.material = toon(dark);
    this.fist.material = toon(dark);
    this.stalk.material = toon(dark);
    this.tip.material = toon(new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35).getStyle(), { emissive: color, emissiveIntensity: 0.25 });
    this.hatSlot.clear();
    if (hat && hat !== 'keiner') { const h = buildHat(hat); this.hatSlot.add(h); this.prop = h.getObjectByName('prop') || null; } else this.prop = null;
    this.antenna.visible = hat !== 'zylinder' && hat !== 'koch';
  }
  punch() { this.punchT = 0.26; this.punchSide = this.punchSide === 1 ? -1 : 1; }
  // Stoß für Squash/Stretch: positiv = strecken (Sprung), negativ = stauchen (Landung)
  kick(v) { this.squashV += v; }
  // Animation je Bild. info: {vel, accel, ground, speed, dive, tumble, yaw}
  update(dt, info) {
    this.t += dt;
    // Squash-Feder
    const k = 160, d = 11;
    this.squashV += (-k * this.squashX - d * this.squashV) * dt;
    this.squashX += this.squashV * dt;
    let sy = 1 + this.squashX;
    if (!info.ground && !info.dive) sy += THREE.MathUtils.clamp(info.vel.y * 0.025, -0.08, 0.12);
    sy = THREE.MathUtils.clamp(sy, 0.6, 1.4);
    const sxz = 1 / Math.sqrt(sy);
    this.squash.scale.set(sxz, sy, sxz);

    this.turn.rotation.y = info.yaw;
    // Neigen: Hechtsprung = Bauchlage, Kullern = Rollen, sonst leicht in Laufrichtung
    let tx = 0, tz = 0;
    if (info.dive) tx = 1.35;
    else tx = Math.min(info.speed, 9) * 0.025;
    if (info.tumble > 0) { this.tumbleRot = (this.tumbleRot || 0) + dt * 12; tx = this.tumbleRot; tz = Math.sin(this.tumbleRot * 0.7) * 0.6; }
    else this.tumbleRot = 0;
    const kk = 1 - Math.exp(-dt * 14);
    this.tilt.rotation.x += (tx - this.tilt.rotation.x) * (info.tumble > 0 ? 1 : kk);
    this.tilt.rotation.z += (tz - this.tilt.rotation.z) * kk;

    // Füße trippeln
    const moving = info.ground && info.speed > 0.5;
    this.walk += dt * (moving ? 6 + info.speed * 1.4 : 0);
    for (let i = 0; i < 2; i++) {
      const ph = this.walk + i * Math.PI;
      const f = this.feet[i];
      f.position.z = 0.05 + (moving ? Math.sin(ph) * 0.14 : 0);
      f.position.y = -0.44 + (moving ? Math.max(0, Math.cos(ph)) * 0.08 : 0);
    }
    if (moving) this.body.position.y = R + Math.abs(Math.sin(this.walk)) * 0.05; else this.body.position.y = R;

    // Antenne: Feder gegen die Beschleunigung (lokal)
    const s = this.spring, cy = Math.cos(info.yaw), syw = Math.sin(info.yaw);
    const axL = info.accel.x * cy - info.accel.z * syw, azL = info.accel.x * syw + info.accel.z * cy;
    s.vx += (-90 * s.ax - 5 * s.vx - azL * 0.07) * dt;
    s.vz += (-90 * s.az - 5 * s.vz + axL * 0.07) * dt;
    s.ax = THREE.MathUtils.clamp(s.ax + s.vx * dt, -0.9, 0.9);
    s.az = THREE.MathUtils.clamp(s.az + s.vz * dt, -0.9, 0.9);
    this.antenna.rotation.x = s.ax + Math.sin(this.t * 2.1) * 0.04;
    this.antenna.rotation.z = s.az;
    this.tip.position.y = 0.45 + (this.squashX * -0.1);

    // Faust schnellt vor und zurück
    if (this.punchT > 0) {
      this.punchT -= dt;
      const k = 1 - Math.abs(this.punchT / 0.26 * 2 - 1);
      this.fist.visible = this.punchT > 0;
      this.fist.position.set(0.24 * this.punchSide, -0.02, 0.3 + k * 0.55);
      this.fist.scale.setScalar(0.8 + k * 0.5);
    }
    // Blinzeln
    this.blink -= dt;
    const closed = this.blink < 0.12 && this.blink > 0;
    for (const e of this.eyes) e.scale.y = closed ? 0.15 : 1;
    if (this.blink <= 0) this.blink = 2 + Math.random() * 4;
    if (this.prop) this.prop.rotation.y += dt * (6 + info.speed * 2);
  }
  // Bodenschatten an Höhe y
  placeShadow(groundY) {
    const p = this.root.position;
    if (!isFinite(groundY)) { this.shadow.visible = false; return; }
    this.shadow.visible = true;
    const h = Math.max(0, p.y - R - groundY);
    this.shadow.position.set(p.x, groundY + 0.02, p.z);
    const s = Math.max(0.35, 1 - h * 0.12);
    this.shadow.scale.setScalar(s);
    this.shadow.material.opacity = 0.24 * s;
  }
}

export const KNUBBEL_RADIUS = R;
