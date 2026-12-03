// Themen der Riesen-Spielzeug- und Küchenwelt. Ein Thema liefert Farben, Himmel, den
// „See“ unter den Bahnen (Berührung = runter) und Deko in der Ferne. Hindernisse holen
// sich ihre Farben hier ab, dadurch sieht dasselbe Bauteil in jedem Thema anders aus.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { toon } from '../core/engine.js?v=202611302354';

export const THEMES = {
  keks: {
    id: 'keks', name: { key: 'kr.theme.keks', fallback: 'Keksfabrik' },
    sky: ['#ffe3b8', '#fff6e8'], fog: '#fff0dc',
    sea: '#f4f1ff', seaName: 'milch',
    floor: ['#e8b77a', '#f2cf9b', '#d99a5b', '#f6dcb4'],
    accent: ['#ff8fb8', '#8fd8ff', '#ffffff', '#ffcf5c'],
    obstacle: ['#c0743c', '#ff7a9c', '#7a4a2a'],
    belt: ['#5d6b8a', '#7d8bab'],
    deco: decoKeks
  },
  klotz: {
    id: 'klotz', name: { key: 'kr.theme.klotz', fallback: 'Bauklotzwelt' },
    sky: ['#a9dcff', '#e9f7ff'], fog: '#dff2ff',
    sea: '#5fb4ff', seaName: 'farbe',
    floor: ['#f0c27a', '#e7b066', '#f5d29a', '#dca15b'],
    accent: ['#ff5b5b', '#3c8dff', '#ffd23c', '#3cc46a'],
    obstacle: ['#ff5b5b', '#3c8dff', '#ffd23c'],
    belt: ['#3a3f55', '#575d78'],
    deco: decoKlotz
  },
  pudding: {
    id: 'pudding', name: { key: 'kr.theme.pudding', fallback: 'Puddingland' },
    sky: ['#ffd1ec', '#f3e9ff'], fog: '#f6e6ff',
    sea: '#ff9ccf', seaName: 'sirup',
    floor: ['#ffe9a8', '#b5f2d8', '#ffc9e3', '#d9ccff'],
    accent: ['#ff6fae', '#7fe0c0', '#b79cff', '#ffffff'],
    obstacle: ['#ff6fae', '#9c7bff', '#ffb34d'],
    belt: ['#8a7bd9', '#a99cf0'],
    deco: decoPudding
  },
  bonbon: {
    id: 'bonbon', name: { key: 'kr.theme.bonbon', fallback: 'Bonbonwerk' },
    sky: ['#b8f0ff', '#fff1fb'], fog: '#eafaff',
    sea: '#7a4a32', seaName: 'schoko',
    floor: ['#ffffff', '#ffe0f0', '#e0fff4', '#fff7d6'],
    accent: ['#ff3d7f', '#2fd4a0', '#ffb800', '#7a5cff'],
    obstacle: ['#ff3d7f', '#2fd4a0', '#7a5cff'],
    belt: ['#ff3d7f', '#ffffff'],
    deco: decoBonbon
  }
};
export const THEME_IDS = Object.keys(THEMES);

export function pick(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }

export function applySky(engine, theme) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 128;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, theme.sky[0]); gr.addColorStop(1, theme.sky[1]);
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (engine.scene.background && engine.scene.background.isTexture) engine.scene.background.dispose();
  engine.scene.background = t;
  engine.scene.fog.color.set(theme.fog);
}

// See unter allem (kill) + leichtes Wogen
export function addSea(L, theme, center = [0, 0], size = 260, y = -7) {
  const sea = L.box([center[0], y, center[1]], [size, 2, size], theme.sea, { kill: true, shadow: false });
  sea.mesh.material = toon(theme.sea, { transparent: true, opacity: 0.9 });
  sea.mesh.receiveShadow = false;
  L.move(t => { sea.mesh.position.y = y + Math.sin(t * 0.8) * 0.15; });
  return sea;
}

// Ring aus Deko-Objekten um einen Mittelpunkt
function ring(L, rng, center, n, rMin, rMax, make) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, r = rMin + rng() * (rMax - rMin);
    const o = make(i);
    o.position.x += center.x + Math.cos(a) * r; o.position.z += center.z + Math.sin(a) * r;
    o.rotation.y += rng() * Math.PI * 2;
    L.deco(o);
  }
}
function clouds(L, rng, center) {
  const mat = toon('#ffffff');
  for (let i = 0; i < 10; i++) {
    const g = new THREE.Group(), n = 3 + Math.floor(rng() * 3);
    for (let j = 0; j < n; j++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(2 + rng() * 2, 10, 7), mat);
      s.position.set(j * 2.6 - n, rng() * 1.2, rng() * 1.5); s.scale.y = 0.6; g.add(s);
    }
    const a = rng() * Math.PI * 2, r = 80 + rng() * 40;
    g.position.set(center.x + Math.cos(a) * r, 22 + rng() * 18, center.z + Math.sin(a) * r);
    L.deco(g);
    const sp = 0.3 + rng() * 0.4;
    L.move((t, dt) => { g.position.x += dt * sp; if (g.position.x > center.x + 130) g.position.x = center.x - 130; });
  }
}

function decoKeks(L, rng, center) {
  clouds(L, rng, center);
  ring(L, rng, center, 12, 50, 95, () => {     // Riesenkekse (stehend)
    const g = new THREE.Group();
    const k = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 1.4, 24), toon(pick(['#d99a5b', '#e8b77a', '#7a4a2a'], rng)));
    k.rotation.x = Math.PI / 2; k.position.y = 0;
    g.add(k);
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(new THREE.SphereGeometry(0.7, 6, 5), toon('#4a2a18'));
      const a = rng() * 6.3, r = rng() * 4.5; c.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.7); g.add(c);
    }
    g.rotation.z = (rng() - 0.5) * 0.5;
    return g;
  });
  ring(L, rng, center, 6, 60, 100, () => {     // Nudelhölzer schräg im Milchsee
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 22, 14), toon('#e3b07a'));
    m.rotation.z = 1.1; m.position.y = -3; return m;
  });
}
function decoKlotz(L, rng, center) {
  clouds(L, rng, center);
  const cols = THEMES.klotz.accent;
  ring(L, rng, center, 16, 45, 95, () => {     // Klotztürme
    const g = new THREE.Group(); let y = -7;
    const n = 2 + Math.floor(rng() * 5);
    for (let i = 0; i < n; i++) {
      const s = 3 + rng() * 3;
      const b = new THREE.Mesh(i % 3 === 2 ? new THREE.CylinderGeometry(s / 2, s / 2, s, 16) : new THREE.BoxGeometry(s, s, s), toon(pick(cols, rng)));
      b.position.y = y + s / 2; b.rotation.y = rng(); y += s; g.add(b);
    }
    return g;
  });
}
function decoPudding(L, rng, center) {
  clouds(L, rng, center);
  ring(L, rng, center, 14, 45, 95, () => {     // Puddinge mit Kirsche
    const g = new THREE.Group(), h = 6 + rng() * 10, r = 4 + rng() * 3;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r, h, 20), toon(pick(['#ffe9a8', '#ffc9e3', '#d9ccff', '#b5f2d8'], rng)));
    p.position.y = -7 + h / 2; g.add(p);
    const sauce = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.8, 20), toon('#ff6fae'));
    sauce.position.y = -7 + h; g.add(sauce);
    const ch = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), toon('#ff2f5a'));
    ch.position.y = -7 + h + 1.3; g.add(ch);
    return g;
  });
}
function decoBonbon(L, rng, center) {
  clouds(L, rng, center);
  ring(L, rng, center, 14, 45, 95, () => {     // Lollis
    const g = new THREE.Group(), h = 10 + rng() * 14;
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, h, 8), toon('#ffffff'));
    st.position.y = -7 + h / 2; g.add(st);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 1.2, 24), toon(pick(THEMES.bonbon.accent, rng)));
    disc.rotation.x = Math.PI / 2; disc.position.y = -7 + h + 3; g.add(disc);
    const swirl = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.5, 6, 20), toon('#ffffff'));
    swirl.position.copy(disc.position); swirl.position.z += 0.4; g.add(swirl);
    return g;
  });
}
