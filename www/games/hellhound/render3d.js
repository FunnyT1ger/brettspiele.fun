/* Hellhound — 3D-Tisch (three.js r164, selbst gehostet, über tisch3d/three-global.js).
   Reine Darstellung: game.js ruft window.HH3D.sync(payload) bei jedem render()
   auf; hier wird nie Spielstand verändert. Tippt man einen Hund an, kommt das
   Ereignis "hh3d-hound" {seat} zurück.

   Übernommen und angepasst aus ../durak/render3d.js (Orbit-Kamera, Sitzring,
   Kartenfächer, Flug-Animationen). Raum, Licht, Tisch, Meeples/Stühle und
   Namensschilder kommen aus der gemeinsamen Vorlage ../../assets/tisch3d/
   (window.BFTisch3D) — dort ändern, dann ändert es sich in allen Spielen.
   Karten (Mesh, Texturen, Fächer, Stapel, Ablage, Antippen) kommen aus
   ../../assets/tisch3d/karten.js (window.BFKarten), Bewegungen aus karten-anim.js.
   Hellhound-eigen: vor jedem Platz steht der Höllenhund (Sammlung: ../../modelle/hellhound.glb,
   im Fell eingefärbt, wächst je Phase) auf seinem Stapel durchsichtiger
   Dressurkarten; er glüht nach seiner Höllenglut. In der Mitte Stapel,
   Fundstück und Ablage. */
// Klassisches Skript: three.js kommt als window.THREE aus ../../assets/tisch3d/three-global.js
// (lädt diese Datei per data-danach; Wächter in tisch3d.js). Ohne THREE bleibt der 2D-Tisch.
(function () {
"use strict";
if (!window.THREE || !window.THREE.GLTFLoader) { console.warn("[hellhound] three.js fehlt — 2D-Tisch"); return; }
const THREE = window.THREE;
const GLTFLoader = THREE.GLTFLoader;

const T = window.BFTisch3D.create(THREE, { GLTFLoader });
const SEAT_COLORS = T.platzfarben;
const HOUND_SCALE = { 0: 0.42, 1: 0.42, 2: 0.55, 3: 0.7 };

// Nur noch für den Hund (aus der Modell-Sammlung); Meeples/Stühle lädt die Vorlage.
const loader = new GLTFLoader();
const modelCache = {};
function loadGltf(file) {
  if (!modelCache[file]) {
    modelCache[file] = new Promise((resolve, reject) => {
      loader.load(file, gltf => {
        gltf.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        resolve(gltf);
      }, undefined, reject);
    });
  }
  return modelCache[file];
}

// ===== Maße =====
const CARD_W = 0.2, CARD_H = 0.28, CARD_T = 0.005;
const TABLE_RX = 1.95, TABLE_RZ = 1.3, TABLE_TOP_Y = 0.72;
const SURFACE_Y = TABLE_TOP_Y + 0.032;
const SEAT_RX = 2.65, SEAT_RZ = 2.0;
const HOUND_R = 0.66;   // Anteil des Tischradius, auf dem die Hunde stehen
const HOUND_R_OWN = 0.42; // eigener Hund weiter innen: darunter Platz für Schild + Werte über der Hand
// Stapel, Fundstück und Ablage in der Tischmitte etwas größer als die übrigen Karten —
// von den Plätzen aus sonst schwer zu lesen (Nutzerwunsch 2026-10-19).
const MITTE_SCALE = 1.35;
const MITTE_Z = -0.1;      // Kartenreihe leicht nach hinten: vorn steht der eigene Hund
const DECK_POS = new THREE.Vector3(-0.42 * MITTE_SCALE, SURFACE_Y, MITTE_Z);
const ROUND_POS = new THREE.Vector3(0, SURFACE_Y, MITTE_Z);
const DISCARD_POS = new THREE.Vector3(0.42 * MITTE_SCALE, SURFACE_Y, MITTE_Z);
const PI = Math.PI;

const ORBIT_TARGET = new THREE.Vector3(0, 0.62, 0.2);
const ORBIT_RADIUS_DEFAULT = 3.5, ORBIT_RADIUS_MIN = 2.3, ORBIT_RADIUS_MAX = 5;
const ORBIT_ELEV_DEFAULT = THREE.MathUtils.degToRad(56), ORBIT_ELEV_MIN = THREE.MathUtils.degToRad(32), ORBIT_ELEV_MAX = THREE.MathUtils.degToRad(82);
const ORBIT_AZ_MAX = THREE.MathUtils.degToRad(70);
const ORBIT_EASE = 0.12;

let renderer, scene, camera, canvas;
let tableGroup, deckGroup, roundGroup, discardGroup, flyGroup;
const seats = [];
let clockNow = 0, t0 = 0, lastFrame = 0;
let orbitAz = 0, orbitEl = ORBIT_ELEV_DEFAULT, orbitR = ORBIT_RADIUS_DEFAULT;
let orbitTAz = 0, orbitTEl = ORBIT_ELEV_DEFAULT, orbitTR = ORBIT_RADIUS_DEFAULT;
let dragging = false, dragMoved = 0, lastX = 0, lastY = 0;
const pinch = new Map();
let pinchDist = 0;
// Kartenanimationen: ~0,45 s im Bogen 0,25 (wie früher dt * 2.2).
const A = window.BFKartenAnim.create(THREE, { dauer: 1 / 2.2, bogen: 0.25 });
let deckSig = "", roundSig = "", discardSig = "";
let highlight = { targets: [], hover: -1 };
let lastPayload = null;
let drawEvSeen = "";

// ===== Karten (gemeinsame Bibliothek assets/tisch3d/karten.js) =====
function drawPaw(c, x, y, s, color) {
  c.fillStyle = color;
  c.beginPath(); c.ellipse(x, y + s * 0.25, s * 0.42, s * 0.34, 0, 0, PI * 2); c.fill();
  [[-0.42, -0.2], [-0.15, -0.45], [0.15, -0.45], [0.42, -0.2]].forEach(([dx, dy]) => {
    c.beginPath(); c.ellipse(x + dx * s, y + dy * s, s * 0.14, s * 0.18, 0, 0, PI * 2); c.fill();
  });
}
const TYPE_COLOR = { dressur: "#d9480f", trick: "#0f8b8d", knurren: "#7b3fbf" };
// Größte Schrift (30…18 px), bei der jedes Wort passt und der Name höchstens maxZ Zeilen braucht; gibt die Zeilenhöhe zurück.
function fitFont(c, text, maxW, maxZ) {
  const words = String(text).split(/\s+/);
  for (let px = 30; px >= 18; px -= 2) {
    c.font = "bold " + px + "px system-ui,sans-serif";
    if (words.some(wd => c.measureText(wd).width > maxW)) continue;
    let z = "", n = 1;
    words.forEach(wd => { const t = z ? z + " " + wd : wd; if (c.measureText(t).width > maxW && z) { n++; z = wd; } else z = t; });
    if (n <= maxZ) return Math.round(px * 1.1);
  }
  return 20;
}
// Gezeichnet wird auf einem 256er-Raster; die Textur ist größer (schärfer), daher skalieren.
function drawFace(c, W, H, info, K) {
  const col = TYPE_COLOR[info.type] || "#888";
  const k = W / 256, w = 256, h = H / k;
  c.save(); c.scale(k, k);
  c.fillStyle = "#efe2cc"; K.rundRechteck(c, 4, 4, w - 8, h - 8, 16); c.fill();
  c.strokeStyle = col; c.lineWidth = 4; c.stroke();
  c.fillStyle = col; K.rundRechteck(c, 4, 4, w - 8, 44, 16); c.fill(); c.fillRect(4, 30, w - 8, 18);
  c.fillStyle = "#fff"; c.font = "bold 24px system-ui,sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText(info.typeLabel || "", w / 2, 27);
  c.fillStyle = "#1c120f"; c.textBaseline = "top";
  K.textUmbruch(c, info.name || "", w / 2, 60, w - 22, fitFont(c, info.name || "", w - 22, info.v ? 4 : 3), 4);
  if (info.v) {
    const icons = { glut: "🔥", biss: "🦷", stur: "🐾", rudel: "🌑" };
    ["glut", "biss", "stur", "rudel"].forEach((f, n) => {
      const x = 18 + n * ((w - 36) / 4) + (w - 36) / 8, y = h - 66;
      c.strokeStyle = "rgba(0,0,0,.35)"; c.lineWidth = 2;
      K.rundRechteck(c, x - 26, y - 24, 52, 60, 8);
      if (f in info.v) { c.fillStyle = "#fff6ea"; c.fill(); }
      c.stroke();
      c.font = "18px sans-serif"; c.textBaseline = "middle"; c.fillStyle = "#1c120f";
      c.fillText(icons[f], x, y + 21);
      if (f in info.v) {
        const v = info.v[f];
        c.font = "bold 28px system-ui,sans-serif"; c.fillStyle = v > 0 ? "#b02020" : v < 0 ? "#155fa8" : "#1c120f";
        c.fillText((v > 0 ? "+" : "") + v, x, y - 5);
      }
    });
  } else if (info.text) {
    c.font = "21px system-ui,sans-serif"; c.fillStyle = "#2e211d"; c.textBaseline = "top";
    K.textUmbruch(c, info.text, w / 2, 200, w - 22, 24, 6);
  }
  c.restore();
}
const K = window.BFKarten.create(THREE, {
  masse: { b: CARD_W, h: CARD_H, d: CARD_T },
  textur: [384, 537], rueckTextur: [160, 224], kante: 0xe8ddd0,
  vorderseite: drawFace,
  rueckseite: (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#5a0f0f"); g.addColorStop(1, "#1e0606");
    c.fillStyle = g; K.rundRechteck(c, 4, 4, w - 8, h - 8, 18); c.fill();
    c.strokeStyle = "#ff9a3c"; c.lineWidth = 6; c.stroke();
    drawPaw(c, w / 2, h / 2, w * 0.36, "#ff9a3c");
  }
});
const makeCanvasTexture = K.textur;
// Offene Karten liegen im Tischspot: Vorderseite matt und leicht gedämpft, sonst überstrahlt sie und wird unlesbar.
const cardMesh = info => {
  const m = K.karte(info);
  if (info) { m.material[2].color.setScalar(0.78); m.material[2].roughness = 0.95; }
  return m;
};
const clearGroup = (g, dispose = true) => K.leeren(g, dispose);
// Durchsichtige Dressur-Schicht unter dem Hund.
const layerGeo = K.teilen(new THREE.BoxGeometry(CARD_W * 1.25, 0.012, CARD_H * 1.0));
function layerMesh(sum) {
  const col = sum > 0 ? 0xff5a2a : sum < 0 ? 0x4aa3ff : 0xd8d0c0;
  const m = new THREE.Mesh(layerGeo, new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: 0.55, roughness: 0.2,
    emissive: col, emissiveIntensity: 0.25 }));
  m.receiveShadow = true;
  return m;
}

const makeNameSprite = T.namensschild;
// Werte-Leiste unter dem Hund: 🔥 🦷 🐾 🌑 mit den gerade sichtbaren Werten (rot = höllisch, blau = brav).
const VAL_ICONS = [["glut", "🔥"], ["biss", "🦷"], ["stur", "🐾"], ["rudel", "🌑"]];
function makeValsSprite(v) {
  const tex = makeCanvasTexture((c, w, h) => {
    K.rundRechteck(c, 4, 4, w - 8, h - 8, 26);
    c.fillStyle = "rgba(20,8,6,.86)"; c.fill();
    c.strokeStyle = "rgba(255,190,140,.35)"; c.lineWidth = 3; c.stroke();
    c.textBaseline = "middle";
    const seg = (w - 24) / 4;
    VAL_ICONS.forEach(([f, ic], k) => {
      const x = 12 + seg * k + seg / 2, x0 = v[f] || 0;
      c.font = "40px system-ui,sans-serif"; c.textAlign = "right";
      c.fillStyle = "#fff"; c.fillText(ic, x - 4, h / 2 + 2);
      c.font = "bold 50px system-ui,sans-serif"; c.textAlign = "left";
      c.fillStyle = x0 > 0 ? "#ff7b62" : x0 < 0 ? "#7cc0ff" : "#e8dcd0";
      c.fillText((x0 > 0 ? "+" : "") + x0, x + 2, h / 2 + 3);
    });
  }, 600, 104);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  spr.center.set(0.5, 1);
  spr.renderOrder = 10;
  return spr;
}
// own: der eigene Hund steht vorn unten. Namensschild + Werte liegen VOR ihm (zur Kamera, unter dem Hund im Bild),
// damit das Schild nicht über die Karten in der Tischmitte ragt; die Handkarten liegen darunter.
// Reihenfolge im Bild: Hund → Werte → Name (Sprites hängen jeweils von ihrer Oberkante).
const OWN_VALS = new THREE.Vector3(0, 0.03, 0.2), OWN_VALS_H = 0.104;
const OWN_LABEL = new THREE.Vector3(0, OWN_VALS.y - OWN_VALS_H - 0.035, 0.2), OWN_LABEL_H = 0.16;
function setDogVals(seat, v, own) {
  const sig = v ? VAL_ICONS.map(([f]) => v[f] || 0).join(",") + (own ? "|o" : "") : "";
  if (sig === seat.valsSig) return;
  seat.valsSig = sig;
  disposeSprite(seat.valsSprite);
  seat.valsSprite = null;
  if (!v) return;
  const spr = makeValsSprite(v);
  spr.scale.set(0.72, 0.125, 1);
  if (own) { spr.position.copy(OWN_VALS); spr.scale.set(OWN_VALS_H * 0.72 / 0.125, OWN_VALS_H, 1); }
  else spr.position.set(0, -0.02, 0);
  seat.valsSprite = spr;
  seat.hound.add(spr);
}
function disposeSprite(spr) { if (spr) { spr.parent && spr.parent.remove(spr); spr.material.map.dispose(); spr.material.dispose(); } }

// ===== Sitzplätze =====
function buildAvatar(hex) {
  const seat = T.platz(hex);   // Meeple/Stuhl, Ersatzfigur, Leuchtring, Platz-Spot
  const fan = new THREE.Group();
  fan.position.set(0, 0.92, 0.5);
  fan.rotation.x = -0.45;
  seat.group.add(fan);

  // Der Hund: eigene Gruppe auf dem Tisch (nicht am Sitz, damit er nicht mitwackelt).
  const hound = new THREE.Group();
  const pile = new THREE.Group();
  hound.add(pile);
  const dogMount = new THREE.Group();
  hound.add(dogMount);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 40),
    new THREE.MeshBasicMaterial({ color: 0xffc23a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -PI / 2; ring.position.y = 0.006;
  hound.add(ring);
  const light = new THREE.PointLight(0xff5a1a, 0, 1.4, 1.8);
  light.position.set(0, 0.35, 0);
  hound.add(light);
  const spot = buildTurnSpot();
  hound.add(spot.group);
  return Object.assign(seat, { fan, nameSprite: null, nameSig: "", fanCount: -1, seed: Math.random() * 10,
    hound, pile, dogMount, ring, light, dog: null, mixer: null, dogSig: "", pileSig: "", pileCount: 0,
    dogSprite: null, dogSpriteSig: "", glowTarget: 0, spot, turnTarget: 0, turnNow: 0 });
}
// Spot auf den Hund am Zug: Spotlicht von oben, sichtbarer Lichtkegel, Lichtfleck am Boden, aufsteigende Funken.
const SPOT_H = 1.5, SPOT_R = 0.3;
const coneGeo = new THREE.ConeGeometry(SPOT_R, SPOT_H, 40, 1, true);
coneGeo.translate(0, SPOT_H / 2, 0);
const spotDiscTex = (() => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 128;
  const c = cv.getContext("2d"), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,236,190,1)"); g.addColorStop(0.55, "rgba(255,200,110,.55)"); g.addColorStop(1, "rgba(255,170,60,0)");
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
function buildTurnSpot() {
  const group = new THREE.Group();
  group.visible = false;
  const light = new THREE.SpotLight(0xffe2a8, 0, 3, 0.32, 0.6, 1.2);
  light.position.set(0, SPOT_H + 0.6, 0);
  light.target.position.set(0, 0, 0);
  group.add(light, light.target);
  // Kegel: unten hell, nach oben ausblendend, Ränder weich (Blickwinkel), additiv.
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { op: { value: 0 }, time: { value: 0 }, col: { value: new THREE.Color(0xffd890) } },
    vertexShader: "varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = position.y / " + SPOT_H.toFixed(2) + ";" +
      " vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",
    fragmentShader: "uniform float op; uniform float time; uniform vec3 col; varying float vY; varying vec3 vN; varying vec3 vV;" +
      " void main(){ float edge = pow(abs(dot(vN, vV)), 1.6); float h = pow(1.0 - vY, 1.4) * smoothstep(0.0, 0.08, vY);" +
      " float shimmer = 0.85 + 0.15 * sin(vY * 18.0 - time * 2.5); gl_FragColor = vec4(col * op * edge * h * shimmer * 0.55, 1.0); }",
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.renderOrder = 5;
  group.add(cone);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(SPOT_R * 1.25, 40),
    new THREE.MeshBasicMaterial({ map: spotDiscTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  disc.rotation.x = -PI / 2; disc.position.y = 0.004; disc.renderOrder = 4;
  group.add(disc);
  // Funken: kleine Punkte, die im Kegel aufsteigen.
  const N = 18, pos = new Float32Array(N * 3), seeds = [];
  for (let k = 0; k < N; k++) seeds.push([Math.random() * PI * 2, Math.random(), Math.random()]);
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const sparks = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffc46a, size: 0.025, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending }));
  group.add(sparks);
  return { group, light, cone, disc, sparks, seeds };
}
function tickTurnSpot(s, dt) {
  const sp = s.spot;
  s.turnNow += ((s.turnTarget || 0) - s.turnNow) * Math.min(1, dt * 4);
  const k = s.turnNow;
  sp.group.visible = k > 0.01;
  if (!sp.group.visible) return;
  const pulse = 0.9 + Math.sin(clockNow * 2.4) * 0.1;
  sp.light.intensity = 14 * k * pulse;
  sp.cone.material.uniforms.op.value = k * pulse;
  sp.cone.material.uniforms.time.value = clockNow;
  sp.disc.material.opacity = 0.75 * k * pulse;
  sp.sparks.material.opacity = k;
  const arr = sp.sparks.geometry.attributes.position.array;
  sp.seeds.forEach(([ang, off, r], j) => {
    const t = (clockNow * 0.25 + off) % 1;                 // 0 unten … 1 oben
    const rad = SPOT_R * (1 - t) * (0.3 + r * 0.6);
    arr[j * 3] = Math.cos(ang + t * 3) * rad;
    arr[j * 3 + 1] = t * SPOT_H * 0.8;
    arr[j * 3 + 2] = Math.sin(ang + t * 3) * rad;
  });
  sp.sparks.geometry.attributes.position.needsUpdate = true;
}
const setSeatCharacter = T.figurSetzen;
// Eigene Modelle je Hund (Blender-Exporte des Nutzers, liegen im Spielordner models/).
// Hunde ohne eigenes Modell nehmen den Standardhund aus der Sammlung und werden im Fell eingefärbt.
const DOG_MODELS = {
  h01: "models/hund-lava-dackel.glb",
  h02: "models/hund-schatten-dobermann.glb",
  h03: "models/hund-schwefel-mops.glb",
  h04: "models/hund-zerberus-pudel.glb",
  h05: "models/hund-glut-husky.glb",
  h06: "models/hund-aschen-windhund.glb",
  h07: "models/hund-rauch-bernhardiner.glb",
  h08: "models/hund-funken-terrier.glb",
  h09: "models/hund-knochen-bulldogge.glb",
  h10: "models/hund-irrlicht-spitz.glb"
};
const DEFAULT_DOG = "../../modelle/hellhound.glb";
// Höhe des Standardhunds; eigene Modelle werden auf dieselbe Höhe gebracht.
let refHeight = null;
function dogRefHeight() {
  if (refHeight == null) refHeight = loadGltf(DEFAULT_DOG).then(g => new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3()).y || 1).catch(() => 1);
  return refHeight;
}
// Eigenes Modell: Sockel und Namensschild weg (der Hund steht auf seinem Kartenstapel), auf Normgröße, Füße auf y=0.
// Dazu ein kleines „Skelett“ für die Code-Animation (dogAnim): Körper-Gruppe, Kopf, Schwanz an seiner Wurzel, Flammen.
function prepCustomDog(scene, h) {
  const drop = [];
  scene.traverse(o => { if (/_(Name|Sockel\w*)$/.test(o.name)) drop.push(o); });
  drop.forEach(o => o.parent && o.parent.remove(o));
  scene.updateMatrixWorld(true);
  // Schwanz + Flamme an einen Drehpunkt an der Schwanzwurzel hängen (Blender-Ursprung liegt im Nullpunkt).
  const tail = scene.children.find(o => /_Schwanz$/.test(o.name)) || null;
  let tailPivot = null;
  if (tail) {
    const tb = new THREE.Box3().setFromObject(tail);
    tailPivot = new THREE.Group();
    tailPivot.position.set(0, tb.min.y, tb.max.z);
    scene.add(tailPivot);
    scene.updateMatrixWorld(true);
    scene.children.filter(o => /_Schwanz(flamme)?$/.test(o.name)).forEach(o => tailPivot.attach(o));
  }
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const k = h / (size.y || 1);
  const c = box.getCenter(new THREE.Vector3());
  scene.scale.setScalar(k);
  scene.position.set(-c.x * k, -box.min.y * k, -c.z * k);
  const body = new THREE.Group();
  body.add(scene);
  const wrap = new THREE.Group();
  wrap.add(body);
  const head = scene.children.find(o => /_Kopf$/.test(o.name)) || null;
  const flames = [];
  scene.traverse(o => { if (/_Schwanzflamme$/.test(o.name)) flames.push({ o, s: o.scale.clone() }); });
  wrap.userData.rig = { h, body, head, headQ: head ? head.quaternion.clone() : null, tail: tailPivot, flames };
  return wrap;
}
// Code-Animation der eigenen Hunde: Atmen, Wedeln, Umschauen, Flackern; Laune nach Höllenglut;
// Freudensprung (höllische Dressur) bzw. Schütteln (brave Dressur) über seat.react = {t, sign}.
const _e = new THREE.Euler(), _hq = new THREE.Quaternion();
function dogAnim(s, dt) {
  const rig = s.dog && s.dog.userData.rig;
  if (!rig) return;
  const t = clockNow + s.seed;
  const g = s.glowTarget || 0;
  const mood = Math.max(-1, Math.min(1, g / 6));          // −1 brav … +1 höllisch
  s.moodNow = (s.moodNow || 0) + (mood - (s.moodNow || 0)) * Math.min(1, dt * 2);
  const m = s.moodNow;
  let hop = 0, shake = 0;
  if (s.react) {
    const p = (clockNow - s.react.t) / (s.react.sign > 0 ? 0.55 : 0.7);
    if (p < 0) { /* Karte fliegt noch */ }
    else if (p >= 1) s.react = null;
    else if (s.react.sign > 0) hop = Math.sin(Math.PI * p);
    else shake = Math.sin(p * Math.PI * 7) * (1 - p);
  }
  // Atmen + Sprung + Schütteln
  const br = Math.sin(t * 2.2);
  rig.body.scale.set(1 - br * 0.008, 1 + br * 0.02 - hop * 0.06, 1);
  rig.body.position.y = hop * rig.h * 0.35;
  rig.body.rotation.x = -hop * 0.25;
  rig.body.rotation.z = shake * 0.18;
  // Kopf: umschauen, nicken, Laune hebt/senkt ihn
  if (rig.head) {
    const look = Math.sin(t * 0.45) * 0.35 * (Math.sin(t * 0.17) > 0 ? 1 : 0.3);
    _e.set(Math.sin(t * 1.3) * 0.04 - m * 0.12 + shake * 0.2, look, Math.sin(t * 0.8) * 0.06 + shake * 0.3);
    rig.head.quaternion.copy(rig.headQ).multiply(_hq.setFromEuler(_e));
  }
  // Schwanz: wedelt schneller und höher, je höllischer
  if (rig.tail) {
    const speed = 5 + m * 4 + hop * 8;
    const amp = 0.35 + m * 0.2 + hop * 0.3;
    rig.tail.rotation.y = Math.sin(t * speed) * amp;
    rig.tail.rotation.x = Math.max(0, -m) * 0.6 + shake * 0.3;
  }
  rig.flames.forEach((f, k) => {
    const fl = 1 + Math.sin(t * 17 + k) * 0.12 + Math.sin(t * 29 + k * 2) * 0.08 + Math.max(0, m) * 0.25;
    f.o.scale.set(f.s.x * (2 - fl) ** 0.5, f.s.y * fl, f.s.z * (2 - fl) ** 0.5);
  });
}
// Hund laden; Standardhund im Fell (Teile „fell_*“) einfärben.
function setDog(seat, color, stage, houndId) {
  const file = DOG_MODELS[houndId] || DEFAULT_DOG;
  const custom = file !== DEFAULT_DOG;
  const scale = HOUND_SCALE[stage] || 0.3;
  const sig = file + "|" + color;
  if (seat.dogSig === sig) { if (seat.dog) seat.dog.userData.targetScale = scale; return; }
  const first = !seat.dogSig;
  if (seat.dog && seat.dogFile === file) {
    seat.dogSig = sig;
    seat.dog.userData.targetScale = scale;
    seat.dog.traverse(o => { if (o.isMesh && o.userData.fur) o.material.color.set(color); });
    return;
  }
  seat.dogSig = sig;
  seat.dogFile = file;
  const token = seat.dogToken = (seat.dogToken || 0) + 1;
  Promise.all([loadGltf(file), custom ? dogRefHeight() : null]).then(([gltf, h]) => {
    if (seat.dogToken !== token) return;
    const old = seat.dog;
    if (old) { seat.dogMount.remove(old); if (seat.mixer) seat.mixer.stopAllAction(); seat.mixer = null; }
    let dog = gltf.scene.clone(true);
    dog.traverse(o => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      if (custom) return;
      let n = o.name || "", p = o.parent;
      while (p && !/^fell_/.test(n)) { n = p.name || ""; p = p.parent; }
      if (/^fell_/.test(o.name) || /^fell_/.test(n)) { o.userData.fur = true; o.material.color.set(color); }
      if (/auge|flamme/.test(o.name)) { o.material.emissive = new THREE.Color(o.material.color); o.material.emissiveIntensity = 0.9; }
    });
    if (custom) dog = prepCustomDog(dog, h);
    dog.scale.setScalar(first || !old ? 0.01 : old.scale.x);
    dog.userData.targetScale = HOUND_SCALE[seat.dogStage] || scale;
    seat.dogMount.add(dog);
    seat.dog = dog;
    if (gltf.animations && gltf.animations.length) {
      seat.mixer = new THREE.AnimationMixer(dog);
      gltf.animations.forEach(clip => { const a = seat.mixer.clipAction(clip); a.play(); a.time = Math.random() * clip.duration; });
    }
  }).catch(() => {
    if (seat.dogToken !== token || seat.dog) return;
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshStandardMaterial({ color }));
    blob.position.y = 0.12; seat.dogMount.add(blob); seat.dog = blob; blob.userData.targetScale = 1;
  });
  seat.dogStage = stage;
}
function seatAngle(i, n) { return PI / 2 + (i / n) * PI * 2; }
function ensureSeats(n) {
  while (seats.length < n) {
    const hex = new THREE.Color(SEAT_COLORS[seats.length % SEAT_COLORS.length]).getHex();
    const av = buildAvatar(hex);
    seats.push(av);
    tableGroup.add(av.group);
    tableGroup.add(av.hound);
  }
  while (seats.length > n) {
    const av = seats.pop();
    tableGroup.remove(av.group);
    tableGroup.remove(av.hound);
  }
  seats.forEach((av, i) => {
    const a = seatAngle(i, n);
    const x = Math.cos(a) * SEAT_RX, z = Math.sin(a) * SEAT_RZ;
    av.group.position.set(x, 0, z);
    av.group.lookAt(0, 0, 0);
    av.baseQuat = av.group.quaternion.clone();
    av.base = { x, z };
    const hr = i === 0 ? HOUND_R_OWN : HOUND_R;
    av.hound.position.set(Math.cos(a) * TABLE_RX * hr, SURFACE_Y, Math.sin(a) * TABLE_RZ * hr);
    av.hound.lookAt(x, SURFACE_Y, z);   // der Hund schaut sein Herrchen an
  });
}
function buildFan(seat, count, hidden) {
  K.faecherVerdeckt(seat.fan, hidden ? 0 : count, { max: 12, spreizung: 0.24, breite: 1.3 });
}
// Stapel der Dressur-Schichten unter dem Hund; neue Schichten fliegen vom Ausspieler ein.
function buildPile(seat, layers, fromLocal) {
  const sig = layers.map(l => l.c + ":" + l.s).join(",");
  if (sig === seat.pileSig) return;
  const grew = layers.length > seat.pileCount && seat.pileSig !== "";
  if (grew && layers.length) { const top = layers[layers.length - 1].s; if (top) seat.react = { t: clockNow + 0.35, sign: top > 0 ? 1 : -1 }; }
  seat.pileSig = sig;
  seat.pileCount = layers.length;
  clearGroup(seat.pile);
  layers.forEach((l, k) => {
    const m = layerMesh(l.s);
    const pos = new THREE.Vector3(((k * 37) % 5 - 2) * 0.004, 0.008 + k * 0.014, ((k * 17) % 5 - 2) * 0.004);
    const rot = new THREE.Euler(0, ((k * 13) % 7 - 3) * 0.05, 0);
    seat.pile.add(m);
    if (grew && k === layers.length - 1 && fromLocal != null) {
      // Startpunkt in Hund-Koordinaten umrechnen.
      const origin = seatOrigin(fromLocal).clone();
      seat.hound.worldToLocal(origin);
      animateIn(m, { pos, rot }, { pos: origin, rot: new THREE.Euler(0.5, 0.8, 0.2) }, 0);
    } else { m.position.copy(pos); m.rotation.copy(rot); }
  });
  seat.dogMount.position.y = 0.008 + layers.length * 0.014;
}

// ===== Tisch =====
function buildTable() { return T.tisch({ rx: TABLE_RX, rz: TABLE_RZ, topY: TABLE_TOP_Y }); }

// Kartenflüge laufen über die gemeinsame Bibliothek (assets/tisch3d/karten-anim.js).
function animateIn(mesh, to, from, delay) {
  return A.flug(mesh, to, { von: from, verzoegerung: delay || 0 });
}
function seatOrigin(localIdx) {
  const s = seats[localIdx];
  if (!s || !s.base) return new THREE.Vector3(0, 1.2, 2);
  return new THREE.Vector3(s.base.x * 0.75, 1.05, s.base.z * 0.75);
}

function buildDeck(count) {
  const sig = String(Math.min(count, 30));
  if (sig === deckSig) return;
  deckSig = sig;
  clearGroup(deckGroup);
  K.stapel(deckGroup, count, { max: 30, start: 0.004, abstand: 0.0052, wackeln: 0.01 });
}
function buildRoundCard(info) {
  const sig = info ? info.id : "";
  if (sig === roundSig) return;
  roundSig = sig;
  clearGroup(roundGroup, false);
  if (!info) return;
  const m = cardMesh(info);
  m.position.set(0, 0.004, 0);
  roundGroup.add(m);
  animateIn(m, { pos: m.position.clone(), rot: new THREE.Euler(0, 0, 0) }, { pos: new THREE.Vector3(-0.42, 0.2, 0), rot: new THREE.Euler(0, 0, PI) }, 0);
}
function buildDiscard(count) {
  const shown = Math.min(30, count);
  const sig = String(shown);
  if (sig === discardSig) return;
  discardSig = sig;
  clearGroup(discardGroup);
  K.ablage(discardGroup, shown);
}

// ===== Aufbau =====
function mount(canvasEl) {
  canvas = canvasEl;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(48, 1, 0.05, 30);
  scene.add(camera);
  T.ambiente(scene, renderer, { tischY: TABLE_TOP_Y });

  tableGroup = new THREE.Group();
  tableGroup.add(buildTable());
  scene.add(tableGroup);
  deckGroup = new THREE.Group(); deckGroup.position.copy(DECK_POS); deckGroup.scale.setScalar(MITTE_SCALE); tableGroup.add(deckGroup);
  roundGroup = new THREE.Group(); roundGroup.position.copy(ROUND_POS); roundGroup.scale.setScalar(MITTE_SCALE); tableGroup.add(roundGroup);
  discardGroup = new THREE.Group(); discardGroup.position.copy(DISCARD_POS); discardGroup.scale.setScalar(MITTE_SCALE); tableGroup.add(discardGroup);
  flyGroup = new THREE.Group(); tableGroup.add(flyGroup);

  new ResizeObserver(onResize).observe(canvas.parentElement);
  onResize();
  attachPointer();
  t0 = performance.now();
  tick();
}
function onResize() {
  const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 64 : 48;
  camera.updateProjectionMatrix();
}
function updateCamera() {
  const horiz = orbitR * Math.cos(orbitEl);
  camera.position.set(horiz * Math.sin(orbitAz), ORBIT_TARGET.y + orbitR * Math.sin(orbitEl), ORBIT_TARGET.z + horiz * Math.cos(orbitAz));
  camera.lookAt(ORBIT_TARGET);
}
function attachPointer() {
  canvas.addEventListener("pointerdown", e => {
    pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.size === 2) { const [a, b] = [...pinch.values()]; pinchDist = Math.hypot(a.x - b.x, a.y - b.y); dragging = false; return; }
    dragging = true; dragMoved = 0; lastX = e.clientX; lastY = e.clientY;
  });
  window.addEventListener("pointermove", e => {
    if (pinch.has(e.pointerId)) pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.size === 2) {
      const [a, b] = [...pinch.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      orbitTR = THREE.MathUtils.clamp(orbitTR - (d - pinchDist) * 0.01, ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX);
      pinchDist = d;
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    dragMoved += Math.abs(dx) + Math.abs(dy);
    orbitTAz = THREE.MathUtils.clamp(orbitTAz - dx * 0.0055, -ORBIT_AZ_MAX, ORBIT_AZ_MAX);
    orbitTEl = THREE.MathUtils.clamp(orbitTEl + dy * 0.0045, ORBIT_ELEV_MIN, ORBIT_ELEV_MAX);
  });
  const up = e => {
    const wasTap = dragging && dragMoved < 8 && pinch.size === 1;
    pinch.delete(e.pointerId);
    if (wasTap && e.type === "pointerup") {
      if (deckHit(e.clientX, e.clientY)) { window.dispatchEvent(new CustomEvent("hh3d-deck")); dragging = false; return; }
      const s = pickAt(e.clientX, e.clientY, null, 40);
      if (s >= 0) window.dispatchEvent(new CustomEvent("hh3d-hound", { detail: { seat: s } }));
    }
    dragging = false;
  };
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    orbitTR = THREE.MathUtils.clamp(orbitTR + e.deltaY * 0.0018, ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX);
  }, { passive: false });
}
function localToSeat(li) {
  if (!lastPayload || !lastPayload.seats) return -1;
  const n = lastPayload.seats.length;
  return (li + (lastPayload.myIndex || 0)) % n;
}
// Hund unter/nahe einem Bildschirmpunkt (Sitzindex) — erst Strahl, sonst nächster im Umkreis.
function pickAt(x, y, only, radius) {
  if (!canvas || !lastPayload || !lastPayload.seats) return -1;
  const cands = seats.map((s, li) => ({ s, seat: localToSeat(li) })).filter(c => c.seat >= 0 && (!only || only.indexOf(c.seat) >= 0));
  const i = K.treffer(x, y, camera, canvas, cands.map(c => c.s.hound), { rekursiv: true, radius: radius || 0, hoehe: 0.2 });
  return i >= 0 ? cands[i].seat : -1;
}
// Bildschirmposition der obersten Stapelkarte (für die Flug-Animation in die Hand).
function deckScreen() {
  if (!canvas || !deckGroup || document.body.classList.contains("view2d")) return null;
  return A.bildschirmPunkt(deckGroup, camera, canvas, { obenAuf: deckGroup.children.length * 0.0052 });
}
function deckHit(x, y) {
  if (!deckGroup || !deckGroup.children.length) return false;
  if (K.treffer(x, y, camera, canvas, [deckGroup], { rekursiv: true }) === 0) return true;
  const d = deckScreen();
  return !!(d && highlight.deck && Math.hypot(d.x - x, d.y - y) < 45);
}
function setHighlight(h) { highlight = h || { targets: [], hover: -1 }; }

function sync(payload) {
  if (!scene) return;
  lastPayload = payload;
  if (payload.lobby) {
    const mem = payload.members || [];
    const n = Math.max(2, mem.length);
    ensureSeats(n);
    const me = Math.max(0, mem.findIndex(m => m.isMe));
    lastPayload = { seats: mem, myIndex: me };
    seats.forEach((seat, li) => {
      const real = li < mem.length ? mem[(li + me) % mem.length] : null;
      seat.group.visible = !!real;
      seat.hound.visible = !!real;
      setLabel(seat, real ? real.name + (real.isMe ? " •" : "") : "…", "", false);
      if (real) { setSeatCharacter(seat, real.character, real.chair); setDog(seat, real.color || "#5a1c14", 1, real.hound); setDogLabel(seat, real.dog || "", "", 0); }
      setDogVals(seat, null);
      buildFan(seat, 0, true);
      buildPile(seat, [], null);
      seat.glow.material.opacity = 0;
      seat.glowTarget = 0;
      seat.turnTarget = 0;
    });
    buildDeck(0); buildRoundCard(null); buildDiscard(0);
    return;
  }
  const n = payload.seats.length;
  ensureSeats(n);
  const myIdx = payload.myIndex || 0;
  const ev = payload.ev || {};
  payload.seats.forEach((p, idx) => {
    const li = (idx - myIdx + n) % n;
    const seat = seats[li];
    seat.group.visible = true;
    seat.hound.visible = true;
    let sub = p.count + " 🂠";
    if (p.turn) sub = "▶ " + sub;
    if (p.skip) sub += " · ⏸";
    if (p.away) sub += " · zzz";
    if (p.winner) sub = "🏆 " + p.sum;
    setLabel(seat, p.name + (p.isMe ? " •" : ""), sub, p.turn);
    if (seat.nameSprite) seat.nameSprite.visible = !p.isMe;   // eigenes Schild verdeckt sonst die Hand
    setSeatCharacter(seat, p.character, p.chair);
    setDog(seat, p.color, payload.stage, p.hound);
    buildFan(seat, p.count, p.isMe);
    const from = ev.type === "lands" && ev.target === idx ? (ev.seat - myIdx + n) % n : null;
    buildPile(seat, p.layers || [], from);
    setDogLabel(seat, p.dog, (p.total > 0 ? "+" : "") + p.total, p.total, p.shield, li === 0);
    setDogVals(seat, p.vals || null, li === 0);
    seat.glowTarget = p.total;
    seat.glow.material.opacity = p.turn ? 0.7 : 0;
    seat.turnTarget = p.turn && !p.winner ? 1 : 0;
    seat.glow.material.color.setHex(p.turn ? 0xffc23a : seat.hex);
  });
  buildDeck(payload.deckCount || 0);
  buildRoundCard(payload.roundCard || null);
  buildDiscard(payload.discardCount || 0);
  // Andere ziehen: verdeckte Karte fliegt vom Stapel zu ihrem Platz (die eigene fliegt als HTML in die Hand).
  if (ev.type === "draw" && ev.id !== drawEvSeen) {
    const first = !drawEvSeen;
    drawEvSeen = ev.id;
    if (!first && ev.seat !== myIdx && ev.seat >= 0 && ev.seat < n) {
      const m = cardMesh(null);
      flyGroup.add(m);
      const to = flyGroup.worldToLocal(seatOrigin((ev.seat - myIdx + n) % n).clone());
      animateIn(m, { pos: to, rot: new THREE.Euler(PI, 0, 0), scale: 1 },
        { pos: DECK_POS.clone().setY(SURFACE_Y + (0.004 + deckGroup.children.length * 0.0052) * MITTE_SCALE), rot: new THREE.Euler(PI, 0, 0), scale: MITTE_SCALE }, 0)
        .then(() => { flyGroup.remove(m); });
    }
  }
}
function setLabel(seat, name, sub, hot) {
  const sig = name + "|" + sub + "|" + hot;
  if (sig === seat.nameSig) return;
  seat.nameSig = sig;
  disposeSprite(seat.nameSprite);
  const spr = makeNameSprite(name, sub, hot ? "#ffc23a" : "#" + seat.hex.toString(16).padStart(6, "0"));
  spr.position.set(0, 1.62, 0);
  seat.nameSprite = spr;
  seat.group.add(spr);
}
function setDogLabel(seat, dog, sub, tot, shield, own) {
  const sig = dog + "|" + sub + "|" + shield + (own ? "|o" : "");
  if (sig === seat.dogSpriteSig) return;
  seat.dogSpriteSig = sig;
  disposeSprite(seat.dogSprite);
  if (!dog) { seat.dogSprite = null; return; }
  const col = tot > 0 ? "#ff6b3a" : tot < 0 ? "#6cb6ff" : "#d8d0c0";
  const spr = makeNameSprite((shield ? "🛡 " : "") + dog, sub ? "Σ " + sub : "", col);
  spr.scale.set(0.62, 0.21, 1);
  if (own) { spr.center.set(0.5, 1); spr.scale.set(OWN_LABEL_H * 0.95 / 0.32, OWN_LABEL_H, 1); spr.position.copy(OWN_LABEL); }
  else spr.position.set(0, 0.82, 0);
  seat.dogSprite = spr;
  seat.hound.add(spr);
}

const _q = new THREE.Quaternion(), _axis = new THREE.Vector3(0, 1, 0);
function tick() {
  requestAnimationFrame(tick);
  const nowMs = performance.now();
  const dt = Math.min(0.1, (nowMs - (lastFrame || nowMs)) / 1000);
  lastFrame = nowMs;
  clockNow = (nowMs - t0) / 1000;
  seats.forEach((s, i) => {
    if (s.mixer) s.mixer.update(dt);
    dogAnim(s, dt);
    tickTurnSpot(s, dt);
    if (s.dog) {
      const ts = s.dog.userData.targetScale || 0.3;
      const cur = s.dog.scale.x;
      if (Math.abs(cur - ts) > 0.001) s.dog.scale.setScalar(cur + (ts - cur) * Math.min(1, dt * 3));
    }
    // Glühen nach Höllenglut: warm bei plus, kalt bei minus.
    const g = s.glowTarget || 0;
    s.light.color.setHex(g >= 0 ? 0xff5a1a : 0x4aa3ff);
    const want = Math.min(3.5, Math.abs(g) * 0.35) * (0.85 + Math.sin(clockNow * 3 + s.seed) * 0.15);
    s.light.intensity += (want - s.light.intensity) * Math.min(1, dt * 4);
    // Zielmarkierung beim Ausspielen
    const li = i, seat = localToSeat(li);
    const isT = highlight.targets.indexOf(seat) >= 0, isH = highlight.hover === seat;
    s.ring.material.opacity = isH ? 0.95 : isT ? 0.35 + Math.sin(clockNow * 5) * 0.2 : 0;
    s.ring.material.color.setHex(isH ? 0xffc23a : 0x7ad36b);
    if (i === 0 || !s.baseQuat) return;
    s.group.position.y = Math.sin(clockNow * 0.9 + s.seed) * 0.01;
    _q.setFromAxisAngle(_axis, Math.sin(clockNow * 0.6 + s.seed) * 0.02);
    s.group.quaternion.copy(s.baseQuat).multiply(_q);
  });
  if (deckGroup) deckGroup.position.y = DECK_POS.y + (highlight.deck ? (0.5 + Math.sin(clockNow * 5) * 0.5) * 0.04 : 0);
  orbitAz += (orbitTAz - orbitAz) * ORBIT_EASE;
  orbitEl += (orbitTEl - orbitEl) * ORBIT_EASE;
  orbitR += (orbitTR - orbitR) * ORBIT_EASE;
  updateCamera();
  A.tick(dt);
  if (!document.body.classList.contains("view2d")) renderer.render(scene, camera);
}

let mounted = false;
function boot() {
  const cv = document.getElementById("table3d");
  if (!cv || mounted) return;
  try {
    mount(cv);
    mounted = true;
  } catch (e) {
    console.warn("[hellhound] 3D nicht verfügbar:", e);
    return;
  }
  window.HH3D = { ready: true, sync, pickAt, setHighlight, deckScreen };
  window.dispatchEvent(new CustomEvent("hh3d-ready"));
}
boot();
})();
