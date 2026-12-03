// Bühne für Hauptmenü und Siegerehrung: Torte, ein Held in der Mitte (dein Knubbel bzw.
// der Sieger mit Krone), hüpfende Freunde und — beim Sieg — Konfetti.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { toon } from '../core/engine.js?v=202611302354';
import { Knubbel, COLORS, PATTERNS, HATS } from '../player/knubbel.js?v=202611302354';

export function makeCrown() {
  const g = new THREE.Group();
  const gold = toon('#ffcf3c', { emissive: '#ffb000', emissiveIntensity: 0.35 });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.24, 0.16, 16, 1, true), gold);
  band.material.side = THREE.DoubleSide;
  g.add(band);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 6), gold);
    sp.position.set(Math.cos(a) * 0.24, 0.17, Math.sin(a) * 0.24); g.add(sp);
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), toon(['#ff3d7f', '#3c8dff', '#2fd4a0'][i % 3]));
    gem.position.set(Math.cos(a) * 0.255, 0.02, Math.sin(a) * 0.255); g.add(gem);
  }
  g.name = 'krone';
  return g;
}

export function createStage(engine) {
  const g = new THREE.Group();
  const cake = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.7, 0.7, 40), toon('#fff0c9'));
  cake.position.y = -0.35; cake.receiveShadow = true; g.add(cake);
  const icing = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.65, 0.12, 40), toon('#ff9ccf'));
  icing.position.y = 0.02; g.add(icing);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), toon(COLORS[i % COLORS.length]));
    c.position.set(Math.cos(a) * 1.45, 0.1, Math.sin(a) * 1.45); g.add(c);
  }
  // Boden bis zum Horizont (der Nebel verschluckt den Rand), dazu Riesen-Spielzeug drumherum.
  const ground = new THREE.Mesh(new THREE.CircleGeometry(170, 48), toon('#ffd9ec'));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.7; ground.receiveShadow = true; g.add(ground);
  const deco = new THREE.Group(); g.add(deco);
  const rnd = (() => { let a = 7; return () => (a = (a * 16807) % 2147483647) / 2147483647; })();
  // Bauklötze (teils gestapelt)
  const blocks = [[-6, -7, 1.4], [-4.6, -8.6, 1.1], [7.5, -9, 1.6], [9.5, -6.5, 1.2], [-10, -3, 1.5], [12, -13, 2.2], [-13, -12, 2]];
  blocks.forEach(([x, z, s], i) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), toon(COLORS[(i * 5 + 2) % COLORS.length]));
    b.position.set(x, -0.7 + s / 2, z); b.rotation.y = rnd() * 1.5; deco.add(b);
    if (i % 3 === 0) {
      const t2 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.7, s * 0.7, s * 0.7), toon(COLORS[(i * 5 + 6) % COLORS.length]));
      t2.position.set(x, -0.7 + s + s * 0.35, z); t2.rotation.y = rnd() * 1.5; deco.add(t2);
    }
  });
  // Lutscher
  const stick = toon('#ffffff');
  [[-7.5, -4.5, 3.2, 0], [5.5, -11, 4.2, 4], [-3, -13, 3.6, 7], [14, -5, 3.8, 1]].forEach(([x, z, h, c]) => {
    const st2 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, h, 8), stick);
    st2.position.set(x, -0.7 + h / 2, z); deco.add(st2);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.3, 28), toon(COLORS[c]));
    head.rotation.x = Math.PI / 2; head.position.set(x, -0.7 + h + 0.6, z); deco.add(head);
    const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.11, 8, 24), toon('#ffffff'));
    swirl.position.set(x, -0.7 + h + 0.6, z + 0.16); deco.add(swirl);
  });
  // Gummibonbons
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2, r = 4.5 + rnd() * 9;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 2;
    if (z > 2) continue;   // nicht vor der Kamera
    const gd = new THREE.Mesh(new THREE.SphereGeometry(0.35 + rnd() * 0.25, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon(COLORS[i % COLORS.length]));
    gd.position.set(x, -0.7, z); gd.scale.y = 1.3; deco.add(gd);
  }
  // Ballons und Wolken (bewegen sich in update)
  const balloons = [];
  [[-5, 4.5, -6, 0], [-2.4, 5.6, -8, 1], [4.6, 5, -7, 2], [7.8, 6.2, -10, 4], [10.5, 4.2, -6, 7]].forEach(([x, y, z, c], i) => {
    const bl = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 14), toon(COLORS[c]));
    ball.scale.y = 1.18; bl.add(ball);
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.14, 8), toon(COLORS[c]));
    knot.position.y = -0.68; knot.rotation.x = Math.PI; bl.add(knot);
    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 2, 4), stick);
    str.position.y = -1.75; bl.add(str);
    bl.position.set(x, y, z); bl.userData = { y, ph: i * 1.7 }; deco.add(bl); balloons.push(bl);
  });
  const clouds = [];
  const cloudMat = toon('#ffffff');
  [[-18, 13, -40], [6, 16, -48], [26, 12, -42], [-34, 15, -55]].forEach(([x, y, z]) => {
    const c = new THREE.Group();
    [[0, 0, 2.6], [2.4, -0.4, 2], [-2.4, -0.5, 1.9], [1, 1.3, 1.8]].forEach(([dx, dy, r]) => {
      const s2 = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), cloudMat); s2.position.set(dx, dy, 0); c.add(s2);
    });
    c.scale.y = 0.75; c.position.set(x, y, z); g.add(c); clouds.push(c);
  });

  const friends = [];
  const spots = [[-2.6, -1.2], [2.6, -1.2], [-1.6, -2.8], [1.6, -2.8], [0, -3.6], [-3.4, 0.9], [3.4, 0.9]];
  spots.forEach(([x, z], i) => {
    const k = new Knubbel({ color: COLORS[(i * 3 + 1) % COLORS.length], pattern: PATTERNS[i % 3], hat: HATS[(i + 1) % HATS.length] });
    k.root.position.set(x, -0.2, z);
    k.baseY = -0.2; k.phase = i * 1.3; k.turn.rotation.y = Math.atan2(x, 6 - z) * 0.8;
    g.add(k.root); friends.push(k);
  });
  g.traverse(o => { if (o.isMesh && o !== ground && !clouds.some(c => c === o.parent)) o.castShadow = true; });

  // Konfetti
  const N = 220;
  const conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.07), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), N);
  const cd = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < N; i++) { cd.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), s: Math.random() * 6 }); conf.setColorAt(i, new THREE.Color(COLORS[i % COLORS.length])); }
  conf.visible = false; g.add(conf);
  function resetConf(c) { c.p.set((Math.random() - 0.5) * 8, 6 + Math.random() * 6, (Math.random() - 0.5) * 6); c.v.set((Math.random() - 0.5) * 0.6, -1.2 - Math.random(), 0); }
  cd.forEach(resetConf);

  let hero = null, heroBase = null, t = 0, winner = false;
  const st = {
    group: g,
    setHero(k, isWinner) {
      if (hero) { g.remove(hero.root); const cr = hero.body.getObjectByName('krone'); if (cr) hero.body.remove(cr); }
      hero = k; winner = !!isWinner;
      if (k) {
        heroBase = { pos: k.root.position.clone(), vis: k.root.visible };
        k.root.position.set(0, 0.6, 0); k.root.visible = true;
        k.tilt.rotation.set(0, 0, 0);
        g.add(k.root);
        if (winner) { const c = makeCrown(); c.position.set(0, k.look.hat === 'keiner' ? 0.48 : 0.78, 0); k.body.add(c); }
      }
      conf.visible = winner;
      for (const f of friends) f.root.visible = !winner;
      deco.visible = !winner;
    },
    show() { if (!g.parent) engine.scene.add(g); },
    hide() { if (g.parent) engine.scene.remove(g); },
    update(dt) {
      t += dt;
      const still = { x: 0, y: 0, z: 0 };
      if (hero) {
        const hop = Math.max(0, Math.sin(t * (winner ? 4 : 2.4)));
        hero.root.position.y = 0.6 + hop * (winner ? 0.9 : 0.6);
        if (hop < 0.05 && !hero.landed) { hero.kick(-0.35); hero.landed = true; } else if (hop > 0.2) hero.landed = false;
        hero.update(dt, { vel: { y: Math.cos(t * 2.4) * 3 }, accel: { x: Math.sin(t * 3) * 20, y: 0, z: 0 }, ground: hop < 0.05, dive: false, tumble: 0, yaw: winner ? Math.sin(t * 1.2) * 0.6 : t * 0.8, speed: 0 });
      }
      for (const k of friends) {
        if (!k.root.visible) continue;
        const j = Math.max(0, Math.sin(t * 3 + k.phase));
        k.root.position.y = k.baseY + j * 0.5;
        k.update(dt, { vel: { y: 0 }, accel: still, ground: j < 0.05, dive: false, tumble: 0, yaw: k.turn.rotation.y, speed: 0 });
      }
      for (const b of balloons) { b.position.y = b.userData.y + Math.sin(t * 0.9 + b.userData.ph) * 0.35; b.rotation.z = Math.sin(t * 0.7 + b.userData.ph) * 0.12; }
      for (const c of clouds) { c.position.x += dt * 0.4; if (c.position.x > 45) c.position.x = -45; }
      if (conf.visible) {
        for (let i = 0; i < N; i++) {
          const c = cd[i];
          c.p.addScaledVector(c.v, dt); c.p.x += Math.sin(t * 2 + c.s) * dt * 0.6;
          if (c.p.y < -0.6) resetConf(c);
          e.set(t * 3 + c.s, t * 2 + c.s * 2, 0); q.setFromEuler(e);
          m.compose(c.p, q, one); conf.setMatrixAt(i, m);
        }
        conf.instanceMatrix.needsUpdate = true;
      }
      const cam = engine.camera, wide = cam.aspect > 1.2;
      if (winner) { cam.position.set(0, 1.6, 5.4); cam.lookAt(0, 0.2, 0); }
      else {
        // Breit: Torte links neben dem Menü; hochkant: Torte zwischen Titel und Menükarte.
        const sw = Math.sin(t * 0.25) * 0.25;
        if (wide) { cam.position.set(3.6 + sw, 2.4, 7.2); cam.lookAt(3.6, 1.0, 0); }
        else { cam.position.set(sw, 3.4, 10.5); cam.lookAt(0, -0.9, 0); }
      }
      engine.followSun(p.set(0, 0, 0));
    }
  };
  return st;
}
