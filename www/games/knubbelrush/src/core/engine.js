// Renderer, Szene, Licht und Toon-Materialien.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';

export { THREE };

let gradient = null;
function toonRamp() {
  if (gradient) return gradient;
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 235, 235, 235, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  return gradient;
}
const matCache = new Map();
// Weiches Toon-Material (geteilt je Farbe, spart Draw-State bei 20 Figuren).
export function toon(color, opts = {}) {
  const key = color + '|' + (opts.emissive || '') + '|' + (opts.transparent ? opts.opacity : '');
  if (!opts.noCache && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp() });
  if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.emissiveIntensity ?? 0.6; }
  if (opts.transparent) { m.transparent = true; m.opacity = opts.opacity ?? 0.7; }
  if (!opts.noCache) matCache.set(key, m);
  return m;
}

export function createEngine(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#bfe6ff');
  scene.fog = new THREE.Fog('#d9efff', 60, 160);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);

  const hemi = new THREE.HemisphereLight('#fff6fb', '#b9a3ff', 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3dc', 1.7);
  sun.position.set(18, 30, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -35; sc.right = 35; sc.top = 35; sc.bottom = -35; sc.near = 1; sc.far = 90;
  sun.shadow.bias = -0.0008;
  scene.add(sun, sun.target);

  const engine = {
    renderer, scene, camera, sun,
    quality: 'hoch',
    setQuality(q) {
      engine.quality = q;
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(q === 'niedrig' ? Math.min(pr, 1) : q === 'mittel' ? Math.min(pr, 1.5) : pr);
      renderer.shadowMap.enabled = q !== 'niedrig';
      sun.shadow.mapSize.set(q === 'hoch' ? 2048 : 1024, q === 'hoch' ? 2048 : 1024);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
      engine.resize();
    },
    // Schattenkamera folgt dem Spieler (kleiner Schattenbereich = scharf).
    followSun(target) {
      sun.position.set(target.x + 18, target.y + 30, target.z + 12);
      sun.target.position.copy(target);
    },
    resize() {
      const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    },
    render() { renderer.render(scene, camera); }
  };
  window.addEventListener('resize', () => engine.resize());
  // Vollbild/Leisten: Canvas neu vermessen, sobald sich seine Größe ändert (sonst Ränder)
  document.addEventListener('fullscreenchange', () => engine.resize());
  if (window.ResizeObserver) new ResizeObserver(() => engine.resize()).observe(canvas);
  // Grafikkontext verloren (Handy: Speicher knapp) → wiederherstellen statt leerem Bild
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); console.warn('WebGL-Kontext verloren'); });
  canvas.addEventListener('webglcontextrestored', () => { engine.setQuality(engine.quality); });
  engine.resize();
  return engine;
}
