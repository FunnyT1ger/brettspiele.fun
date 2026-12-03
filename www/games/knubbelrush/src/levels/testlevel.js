// Testlevel „Spielwiese“: alles, was die Steuerung können muss — Stufen, Fließband,
// Drehbalken (Kullern), bewegte Plattformen, Rampe, Checkpoints, Sirup (= runter).
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { toon } from '../core/engine.js?v=202611302354';
import { LevelBuilder } from './builder.js?v=202611302354';

function stripeTexture(a, b) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = a; g.fillRect(0, 0, 64, 64);
  g.fillStyle = b; for (let i = 0; i < 64; i += 16) g.fillRect(0, i, 64, 8);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildTestLevel(scene, world) {
  const L = new LevelBuilder(scene, world);
  world.killY = -12;

  // Sirup-Meer (Berührung = zurück zum Checkpoint)
  const sea = L.box([0, -7, -40], [200, 2, 220], '#ff9ccf', { kill: true, shadow: false });
  sea.mesh.material = toon('#ff9ccf', { transparent: true, opacity: 0.85 });
  L.move(t => { sea.mesh.position.y = -7 + Math.sin(t * 0.8) * 0.15; });

  // Start
  L.box([0, -0.5, 0], [14, 1, 10], '#fff0c9');
  L.flag([-6, 0, 4], '#ff7ab6'); L.flag([6, 0, 4], '#7ad7ff');
  L.checkpoint([0, 1, 0], [14, 4, 10], [0, 1, 1], Math.PI);

  // Stufen
  L.box([0, 0.3, -7.5], [8, 0.6, 3], '#ffd36b');
  L.box([0, 0.9, -10.5], [8, 0.6, 3], '#ffb36b');
  L.box([0, 1.5, -13.5], [8, 0.6, 3], '#ff936b');

  // Fließbänder (wechselnde Richtung, schieben seitlich)
  for (let i = 0; i < 3; i++) {
    const dir = i % 2 ? -1 : 1;
    const tex = stripeTexture('#8a7bd9', '#a99cf0'); tex.repeat.set(1, 3);
    const mat = toon('#ffffff', { noCache: true }); mat.map = tex;
    L.box([0, 1.5, -17.5 - i * 4.2], [6, 0.6, 4], '#ffffff', { material: mat, conveyor: new THREE.Vector3(3.2 * dir, 0, 0) });
    L.box([3.3, 2.1, -17.5 - i * 4.2], [0.6, 0.6, 4], '#ffffff');
    L.box([-3.3, 2.1, -17.5 - i * 4.2], [0.6, 0.6, 4], '#ffffff');
    tex.rotation = Math.PI / 2; tex.center.set(0.5, 0.5);
    L.move((t, dt) => { tex.offset.y -= dt * 0.25 * dir; });
  }

  // Checkpoint 1
  L.box([0, 1.2, -34], [9, 0.6, 7], '#9cf27a');
  L.flag([-4, 1.5, -31], '#ffd36b'); L.flag([4, 1.5, -31], '#ffd36b');
  L.checkpoint([0, 3, -34], [9, 4, 7], [0, 2.5, -34], Math.PI);

  // Drehscheibe mit Balken
  L.box([0, 1.2, -39.5], [3, 0.6, 4], '#fff0c9');
  const disc = L.cyl([0, 1, -48], 7, 1, '#ffb3d9', { segments: 40 });
  const hub = L.cyl([0, 2.2, -48], 0.8, 1.4, '#ffffff');
  const arm = L.box([0, 2.0, -48], [13, 0.6, 0.6], '#ff6b7f', { bouncy: 0.75 });
  L.move(t => {
    const a = t * 1.3;
    arm.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
    disc.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -t * 0.35);
    hub.quat.copy(arm.quat);
  });

  // Bewegte Plattformen über der Lücke
  L.box([0, 1.2, -57], [4, 0.6, 3], '#fff0c9');
  const p1 = L.box([0, 1.2, -61.5], [3.2, 0.5, 3], '#7ad7ff');
  const p2 = L.box([0, 1.6, -66], [3.2, 0.5, 3], '#c59bff');
  L.move(t => { p1.pos.x = Math.sin(t * 1.1) * 3.2; p2.pos.x = Math.sin(t * 1.1 + Math.PI) * 3.2; p2.pos.y = 1.6 + Math.sin(t * 0.9) * 0.5; });

  // Checkpoint 2 + Rampe zum Ziel
  L.box([0, 1.6, -71.5], [8, 0.6, 5], '#9cf27a');
  L.checkpoint([0, 3.5, -71.5], [8, 4, 5], [0, 3, -71.5], Math.PI);
  const ramp = 10, rise = 3;
  L.box([0, 1.9 + rise / 2, -74 - ramp / 2], [6, 0.6, Math.hypot(ramp, rise)], '#ffd36b', { rot: [Math.atan2(rise, ramp), 0, 0] });
  // Ziel
  L.box([0, 1.6 + rise + 0.3, -88], [12, 0.6, 9], '#ffffff');
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) L.box([-5 + i * 2, 1.6 + rise + 0.62, -84.5 - j * 2], [2, 0.05, 2], '#2b2340', { solid: false, shadow: false });
  L.finish = new THREE.Box3(new THREE.Vector3(-6, 3, -92.5), new THREE.Vector3(6, 9, -83.5));
  const arch = new THREE.Group();
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 4.5, 12), toon('#ff7ab6')); p.position.set(s * 5.5, 7.4, -84); arch.add(p); }
  const top = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.8, 0.6), toon('#ffd36b')); top.position.set(0, 9.8, -84); arch.add(top);
  L.deco(arch);

  // Deko: Wolken + Bonbon-Inseln in der Ferne
  addScenery(L);

  L.spawns = [];
  for (let i = 0; i < 20; i++) L.spawns.push(new THREE.Vector3((i % 5 - 2) * 2.2, 1, 3 - Math.floor(i / 5) * 1.6));
  L.spawnYaw = Math.PI;
  return L;
}

export function addScenery(L) {
  const cloudMat = toon('#ffffff');
  const rnd = mulberry(7);
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group();
    const n = 3 + Math.floor(rnd() * 3);
    for (let j = 0; j < n; j++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(2 + rnd() * 2, 12, 8), cloudMat);
      s.position.set(j * 2.6 - n, rnd() * 1.2, rnd() * 1.5); s.scale.y = 0.6; g.add(s);
    }
    const a = rnd() * Math.PI * 2, r = 70 + rnd() * 40;
    g.position.set(Math.cos(a) * r, 18 + rnd() * 20, -40 + Math.sin(a) * r);
    L.deco(g);
    const sp = 0.3 + rnd() * 0.4;
    L.move((t, dt) => { g.position.x += dt * sp; if (g.position.x > 120) g.position.x = -120; });
  }
  const cols = ['#ffd36b', '#7ad7ff', '#c59bff', '#9cf27a', '#ff9f6b'];
  for (let i = 0; i < 18; i++) {
    const a = rnd() * Math.PI * 2, r = 45 + rnd() * 50;
    const h = 4 + rnd() * 14;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1.5 + rnd() * 2, 2 + rnd() * 2, h, 14), toon(cols[i % cols.length]));
    m.position.set(Math.cos(a) * r, -7 + h / 2, -40 + Math.sin(a) * r);
    L.deco(m);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(2.4 + rnd(), 14, 10), toon(cols[(i + 2) % cols.length]));
    ball.position.copy(m.position); ball.position.y = -7 + h + 1.5;
    L.deco(ball);
  }
}

export function mulberry(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
