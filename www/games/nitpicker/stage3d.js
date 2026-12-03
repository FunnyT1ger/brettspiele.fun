/* ================================================================
   Korinthenkacker – 3D-Fernsehstudio hinter der Quiz-Oberfläche
   (2026-11-13). Reine Darstellung: liest nur, was index.html über
   npStage(cmd, arg) meldet, und ändert keinen Spielstand.

   Geladen über tisch3d/three-global.js (data-danach) → globales THREE.
   Ohne WebGL/THREE bleibt alles beim 2D-Quizshow-Look (body.np3d fehlt).

   Befehle (window.NPStage[cmd]):
     szene(name)      setup|lobby|choose|game|risk|results → Kameraeinstellung
     fmt(id)          Formatfarbe (mconly, schaetz, …, risiko; "" = Gold)
     spieler(liste)   [{id,name,color,score,st:'think'|'locked'|'good'|'bad'|'turn'|'',me}]
     wand(o)          LED-Wand: {emoji,text}
     uhr(o)           Countdown auf der Wand: {deadline,total} oder null
     trommel(ms)      Spannung vor der Auflösung
     aufloesung(o)    {good:[ids], allWrong}
     jubel()          Publikum + Konfetti
     boom()           Mine im Minenfeld
     sieger(ranked)   Siegerpodest
   Zustands-Befehle (szene, fmt, spieler, wand, uhr, sieger) puffert index.html
   in window.__npStageQ, damit sie nach dem späten Laden nachgeholt werden.
   ================================================================ */
(function () {
  "use strict";
  var THREE = window.THREE;
  if (!THREE || !window.BFTisch3D) return;

  var FMT = { "": 0xffc24b, mconly: 0x5aa9ff, schaetz: 0xff8a3d, schnell: 0xffd23f, schnapp: 0x33dcb0,
    luege: 0xff5fa2, hilo: 0xa78bfa, zeit: 0xe2b26a, risiko: 0xff4d5e };
  var GOLD = 0xffc24b, GOOD = 0x43d99a, BAD = 0xff6b7a;
  var small = Math.min(innerWidth, innerHeight) < 700 || matchMedia("(pointer:coarse)").matches;
  var reduced = (function () { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })();

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !small, powerPreference: "high-performance" });
  } catch (e) { console.warn("[nitpicker] kein WebGL – Studio bleibt 2D", e); return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.25 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  var cv = renderer.domElement;
  cv.className = "np3d-canvas";
  cv.setAttribute("aria-hidden", "true");
  document.body.insertBefore(cv, document.body.firstChild);
  document.body.classList.add("np3d");

  var T = window.BFTisch3D.create(THREE, { GLTFLoader: THREE.GLTFLoader });
  var scene = new THREE.Scene();
  var BG = 0x07051a;
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 16, 38);
  var camera = new THREE.PerspectiveCamera(42, 1, 0.1, 90);
  camera.position.set(0, 4, 13);

  /* ---------- Hilfen ---------- */
  function canvasTex(w, h) {
    var c = document.createElement("canvas"); c.width = w; c.height = h;
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return { c: c, g: c.getContext("2d"), t: t };
  }
  function hex(n) { return "#" + ("000000" + n.toString(16)).slice(-6); }
  function rr(g, x, y, w, h, r) { T.roundRect(g, x, y, w, h, r); }
  var FONT = '"Bricolage Grotesque", "Instrument Sans", system-ui, sans-serif';
  var MONO = '"Space Grotesk", ui-monospace, monospace';
  function fitText(g, text, maxW, size, weight, family) {
    var s = size;
    do { g.font = weight + " " + s + "px " + family; s -= 2; } while (g.measureText(text).width > maxW && s > 10);
  }
  // senkrechter Verlauf (für Lichtkegel und Bodenglühen)
  function glowTex(radial) {
    var o = canvasTex(128, 128), g = o.g, gr;
    if (radial) { gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,.45)"); gr.addColorStop(1, "rgba(255,255,255,0)"); }
    else { gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, "rgba(255,255,255,.75)"); gr.addColorStop(0.5, "rgba(255,255,255,.18)"); gr.addColorStop(1, "rgba(255,255,255,0)"); }
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return o.t;
  }
  var TEX_RADIAL = glowTex(true), TEX_BEAM = glowTex(false);
  function additive(color, map, opacity) {
    return new THREE.MeshBasicMaterial({ color: color, map: map, transparent: true, opacity: opacity == null ? 1 : opacity,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
  }
  function ease(cur, target, k, dt) { return cur + (target - cur) * (1 - Math.exp(-k * dt)); }

  /* ---------- Licht ---------- */
  scene.add(new THREE.HemisphereLight(0x8f80ff, 0x120a24, 0.55));
  var key = new THREE.SpotLight(0xfff1dc, 60, 30, 0.55, 0.6, 1.6);
  key.position.set(0, 9, 8); key.target.position.set(0, 0.6, -2.5);
  scene.add(key, key.target);
  var rimL = new THREE.PointLight(0x7a5cff, 18, 16, 1.7); rimL.position.set(-7, 4, -5); scene.add(rimL);
  var rimR = new THREE.PointLight(0xff5fa2, 14, 16, 1.7); rimR.position.set(7, 4, -5); scene.add(rimR);
  var fmtLight = new THREE.PointLight(GOLD, 20, 14, 1.6); fmtLight.position.set(0, 1.2, 1.5); scene.add(fmtLight);
  var flash = new THREE.PointLight(0xff7a3c, 0, 20, 1.5); flash.position.set(0, 2.5, 0); scene.add(flash);

  /* ---------- Boden + Bühne ---------- */
  var fmtColor = new THREE.Color(GOLD), fmtTarget = new THREE.Color(GOLD);
  var floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64),
    new THREE.MeshStandardMaterial({ color: 0x120e2a, roughness: 0.32, metalness: 0.35 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);

  var stageTex = canvasTex(1024, 1024);
  function drawStageTop() {
    var g = stageTex.g, c = fmtColor.getStyle();
    g.fillStyle = "#1a1438"; g.fillRect(0, 0, 1024, 1024);
    g.save(); g.translate(512, 512);
    for (var i = 0; i < 24; i++) {
      g.rotate(Math.PI / 12);
      g.fillStyle = i % 2 ? "rgba(255,255,255,.035)" : "rgba(255,255,255,.075)";
      g.beginPath(); g.moveTo(0, 0); g.lineTo(-70, 520); g.lineTo(70, 520); g.closePath(); g.fill();
    }
    g.restore();
    g.lineWidth = 10;
    [480, 340, 200].forEach(function (r, k) {
      g.strokeStyle = c; g.globalAlpha = 0.85 - k * 0.2;
      g.beginPath(); g.arc(512, 512, r, 0, Math.PI * 2); g.stroke();
    });
    g.globalAlpha = 1;
    var gr = g.createRadialGradient(512, 512, 0, 512, 512, 190);
    gr.addColorStop(0, c); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.globalAlpha = 0.35; g.fillStyle = gr; g.beginPath(); g.arc(512, 512, 190, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    // Stern in der Mitte
    g.fillStyle = "rgba(255,255,255,.85)"; g.beginPath();
    for (var s = 0; s < 10; s++) { var r = s % 2 ? 48 : 120, a = -Math.PI / 2 + s * Math.PI / 5; g.lineTo(512 + Math.cos(a) * r, 512 + Math.sin(a) * r); }
    g.closePath(); g.fill();
    stageTex.t.needsUpdate = true;
  }
  var stageDisc = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.8, 0.16, 72),
    [new THREE.MeshStandardMaterial({ color: 0x241c4f, roughness: 0.4, metalness: 0.5 }),
     new THREE.MeshStandardMaterial({ map: stageTex.t, roughness: 0.35, metalness: 0.2, emissive: 0xffffff, emissiveMap: stageTex.t, emissiveIntensity: 0.35 }),
     new THREE.MeshStandardMaterial({ color: 0x241c4f })]);
  stageDisc.position.set(0, 0.08, -2.2); scene.add(stageDisc);
  var stageRing = new THREE.Mesh(new THREE.TorusGeometry(4.72, 0.045, 8, 120), new THREE.MeshBasicMaterial({ color: GOLD, toneMapped: false }));
  stageRing.rotation.x = Math.PI / 2; stageRing.position.set(0, 0.16, -2.2); scene.add(stageRing);
  var floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), additive(GOLD, TEX_RADIAL, 0.22));
  floorGlow.rotation.x = -Math.PI / 2; floorGlow.position.set(0, 0.02, -2.2); scene.add(floorGlow);
  // Lauflichter im Boden (Bögen vor der Bühne)
  var DOTS = 68;
  var chase = new THREE.InstancedMesh(new THREE.CircleGeometry(0.07, 10), new THREE.MeshBasicMaterial({ toneMapped: false }), DOTS);
  (function () {
    var o = new THREE.Object3D();
    for (var k = 0; k < DOTS; k++) {
      var row = k < 34 ? 0 : 1, i = k % 34, a = Math.PI * (0.08 + 0.84 * i / 33), r = 5.4 + row * 0.55;
      o.rotation.x = -Math.PI / 2; o.position.set(Math.cos(a) * r, 0.025, -2.2 + Math.sin(a) * r); o.updateMatrix();
      chase.setMatrixAt(k, o.matrix); chase.setColorAt(k, new THREE.Color(GOLD));
    }
    scene.add(chase);
  })();
  var chaseKey = "", dotCol = new THREE.Color(), WHITE = new THREE.Color(0xffffff);

  /* ---------- LED-Wand ---------- */
  var wallTex = canvasTex(1024, 400);
  var wall = new THREE.Mesh(new THREE.PlaneGeometry(12.5, 4.9), new THREE.MeshBasicMaterial({ map: wallTex.t, toneMapped: false }));
  wall.position.set(0, 3.55, -7.6); scene.add(wall);
  var frameMat = new THREE.MeshStandardMaterial({ color: 0x1b1540, roughness: 0.5, metalness: 0.7 });
  [[0, 6.08, 12.9, 0.16], [0, 1.02, 12.9, 0.16], [-6.37, 3.55, 0.16, 5.2], [6.37, 3.55, 0.16, 5.2]].forEach(function (f) {
    var b = new THREE.Mesh(new THREE.BoxGeometry(f[2], f[3], 0.2), frameMat); b.position.set(f[0], f[1], -7.55); scene.add(b);
  });
  // Seitenwände mit Lichtsäulen
  var pillars = [];
  [-1, 1].forEach(function (s) {
    for (var i = 0; i < 4; i++) {
      var p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 5.5, 0.12), new THREE.MeshBasicMaterial({ color: GOLD, toneMapped: false }));
      p.position.set(s * (7.6 + i * 1.3), 2.75, -6.6 + i * 1.6); scene.add(p); pillars.push(p);
    }
  });
  var wallState = { emoji: "", text: "", clock: null }, wallKey = "";
  function drawWall(now) {
    var g = wallTex.g, W = 1024, H = 400, c = fmtColor.getStyle();
    var cl = wallState.clock, left = cl ? Math.max(0, (cl.deadline - Date.now()) / 1000) : 0;
    var k = [c, wallState.emoji, wallState.text, cl ? Math.ceil(left) + ":" + Math.round(left * 4) : "", reduced ? 0 : Math.floor(now / 250)].join("|");
    if (k === wallKey) return;
    wallKey = k;
    g.fillStyle = "#0a0720"; g.fillRect(0, 0, W, H);
    // Kachelraster mit wanderndem Schimmer
    var ph = now / 1600;
    for (var y = 0; y < H; y += 25) for (var x = 0; x < W; x += 25) {
      var v = 0.05 + 0.07 * (0.5 + 0.5 * Math.sin(x / 90 + y / 60 - ph * 2));
      g.fillStyle = "rgba(255,255,255," + v.toFixed(3) + ")"; g.fillRect(x + 1, y + 1, 23, 23);
    }
    var gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.55);
    gr.addColorStop(0, c); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.globalAlpha = 0.45; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
    g.textAlign = "center"; g.textBaseline = "middle";
    if (cl && left > 0) {
      var p = Math.min(1, left / Math.max(1, cl.total)), low = left <= 5;
      g.lineWidth = 22; g.strokeStyle = "rgba(0,0,0,.45)";
      g.beginPath(); g.arc(W / 2, H / 2, 150, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = low ? hex(BAD) : c;
      g.beginPath(); g.arc(W / 2, H / 2, 150, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke();
      g.fillStyle = "#fff"; g.font = "800 170px " + MONO;
      g.fillText(String(Math.ceil(left)), W / 2, H / 2 + 8);
      if (wallState.emoji) { g.font = "120px " + FONT; g.fillText(wallState.emoji, 150, H / 2); g.fillText(wallState.emoji, W - 150, H / 2); }
    } else {
      var hasE = !!wallState.emoji;
      if (hasE) { g.font = "150px " + FONT; g.fillText(wallState.emoji, W / 2, H * 0.36); }
      g.fillStyle = "#fff"; g.shadowColor = c; g.shadowBlur = 30;
      fitText(g, (wallState.text || "").toUpperCase(), W - 120, hasE ? 92 : 120, 800, FONT);
      g.fillText((wallState.text || "").toUpperCase(), W / 2, hasE ? H * 0.78 : H / 2);
      g.shadowBlur = 0;
    }
    // Rand-Lauflicht
    g.fillStyle = c;
    var step = Math.floor(now / 90) % 8;
    for (var i = 0; i < W; i += 32) if ((i / 32 + step) % 8 < 3) { g.fillRect(i, 0, 20, 6); g.fillRect(W - i - 20, H - 6, 20, 6); }
    wallTex.t.needsUpdate = true;
  }

  /* ---------- Traverse + bewegte Scheinwerfer ---------- */
  var truss = new THREE.Mesh(new THREE.BoxGeometry(18, 0.22, 0.22), frameMat);
  truss.position.set(0, 7.4, -3); scene.add(truss);
  var beams = [];
  var NB = small ? 4 : 6;
  for (var b = 0; b < NB; b++) {
    var head = new THREE.Group();
    head.position.set(-7 + 14 * b / (NB - 1), 7.25, -3);
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.4, 12), frameMat);
    head.add(body);
    var coneGeo = new THREE.CylinderGeometry(0.12, 1.5, 9, 24, 1, true); coneGeo.translate(0, -4.5, 0);
    var cone = new THREE.Mesh(coneGeo, additive(GOLD, TEX_BEAM, 0.16));
    var lens = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), new THREE.MeshBasicMaterial({ color: GOLD, toneMapped: false }));
    lens.rotation.x = Math.PI / 2; lens.position.y = -0.21;
    head.add(cone, lens);
    head.userData = { cone: cone, lens: lens, ph: b * 1.3, alt: b % 2 === 1 };
    scene.add(head); beams.push(head);
  }

  /* ---------- Publikum (Silhouetten im Vordergrund) ---------- */
  var crowd = null, crowdN = 0, crowdBase = [], crowdJump = 0;
  (function () {
    var rows = small ? 2 : 3, per = small ? 16 : 22;
    crowdN = rows * per;
    var geo = new THREE.CapsuleGeometry(0.27, 0.4, 4, 10);
    crowd = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x0b0822, roughness: 0.9 }), crowdN);
    var m = new THREE.Matrix4();
    for (var r = 0; r < rows; r++) for (var i = 0; i < per; i++) {
      var x = -9 + 18 * (i + (r % 2) * 0.5) / per + (Math.random() - 0.5) * 0.25;
      var z = 6.4 + r * 0.95, y = 0.35 + r * 0.32;
      crowdBase.push({ x: x, y: y, z: z, ph: Math.random() * 6.3, s: 0.9 + Math.random() * 0.25 });
      m.makeTranslation(x, y, z); crowd.setMatrixAt(r * per + i, m);
    }
    scene.add(crowd);
  })();

  /* ---------- Konfetti ---------- */
  var CONF = small ? 160 : 320;
  var conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.05), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), CONF);
  conf.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  var confP = [], confNext = 0, dummy = new THREE.Object3D();
  var CONF_COL = [0xffc24b, 0x43d99a, 0x5aa9ff, 0xff5fa2, 0xa78bfa, 0xffffff];
  for (var ci = 0; ci < CONF; ci++) {
    confP.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), w: new THREE.Vector3() });
    conf.setColorAt(ci, new THREE.Color(CONF_COL[ci % CONF_COL.length]));
    dummy.position.set(0, -50, 0); dummy.updateMatrix(); conf.setMatrixAt(ci, dummy.matrix);
  }
  conf.frustumCulled = false; scene.add(conf);
  function burst(at, n, cols, speed) {
    if (reduced) return;
    for (var i = 0; i < n; i++) {
      var q = confP[confNext]; confNext = (confNext + 1) % CONF;
      q.life = 2.6 + Math.random() * 1.4;
      q.p.copy(at);
      var a = Math.random() * Math.PI * 2, s = (speed || 3) * (0.4 + Math.random() * 0.8);
      q.v.set(Math.cos(a) * s * 0.6, 2.5 + Math.random() * (speed || 3), Math.sin(a) * s * 0.4);
      q.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      q.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      if (cols) conf.setColorAt(confNext, new THREE.Color(cols[i % cols.length]));
    }
    if (cols) conf.instanceColor.needsUpdate = true;
  }

  /* ---------- Spielerpulte ---------- */
  var pods = {};          // id → Pult
  var podList = [];       // aktuelle Reihenfolge (Spielerliste)
  var FIG_IDS = (T.figuren && T.figuren.length) ? T.figuren.slice() : ["zauberer", "roboter", "pirat", "astronaut", "koch", "ninja"];
  var usedFig = {};
  function figFor(id) {
    var h = 0; for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    var n = FIG_IDS.length;
    for (var k = 0; k < n; k++) { var f = FIG_IDS[(h + k) % n]; if (!usedFig[f]) { usedFig[f] = id; return f; } }
    return FIG_IDS[h % n];
  }
  var TMP_GOLD = new THREE.Color(GOLD), TMP_GOOD = new THREE.Color(GOOD), TMP_BAD = new THREE.Color(BAD);
  var POD_SCALE = 1.45;
  /* Quizpult: Figur steht auf einem runden Podest HINTER einem Pult (vorher steckte sie im Sechskant-Körper).
     Pult = dunkler Korpus mit Namens-/Punkteschild vorn, leuchtende Deckplatte + Unterlicht in Spielerfarbe,
     Buzzer obendrauf (leuchtet beim Einloggen). */
  var DESK_W = 0.96, DESK_H = 0.42, DESK_D = 0.3, DESK_Z = 0.22;
  var deskBodyGeo = new THREE.BoxGeometry(DESK_W, DESK_H, DESK_D);
  var deskTopGeo = new THREE.BoxGeometry(DESK_W + 0.08, 0.045, DESK_D + 0.1);
  var deskSideGeo = new THREE.BoxGeometry(0.05, DESK_H + 0.02, DESK_D + 0.04);
  var deskFootGeo = new THREE.BoxGeometry(DESK_W + 0.02, 0.035, DESK_D + 0.04);
  var podPanelGeo = new THREE.PlaneGeometry(0.76, 0.38);
  var riserGeo = new THREE.CylinderGeometry(0.42, 0.46, 0.1, 28, 1);
  var riserRingGeo = new THREE.TorusGeometry(0.44, 0.018, 6, 40);
  var buzzBaseGeo = new THREE.CylinderGeometry(0.1, 0.11, 0.035, 18, 1);
  var buzzDomeGeo = new THREE.SphereGeometry(0.075, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  var deskMat = new THREE.MeshStandardMaterial({ color: 0x241c55, roughness: 0.3, metalness: 0.6 });
  var chromeMat = new THREE.MeshStandardMaterial({ color: 0xc9cfe6, roughness: 0.2, metalness: 0.95 });
  var riserMat = new THREE.MeshStandardMaterial({ color: 0x1a1440, roughness: 0.4, metalness: 0.5 });
  function makePod(p) {
    var col = new THREE.Color(p.color || "#ffc24b");
    var g = new THREE.Group();
    var desk = new THREE.Group(); desk.position.z = DESK_Z;
    var body = new THREE.Mesh(deskBodyGeo, deskMat); body.position.y = DESK_H / 2 + 0.03;
    var sideL = new THREE.Mesh(deskSideGeo, chromeMat); sideL.position.set(-DESK_W / 2, DESK_H / 2 + 0.03, 0);
    var sideR = sideL.clone(); sideR.position.x = DESK_W / 2;
    var cap = new THREE.Mesh(deskTopGeo, new THREE.MeshBasicMaterial({ color: col, toneMapped: false }));
    cap.position.y = DESK_H + 0.05;
    var foot = new THREE.Mesh(deskFootGeo, new THREE.MeshBasicMaterial({ color: col, toneMapped: false }));
    foot.position.y = 0.018;
    var tex = canvasTex(512, 280);
    var panel = new THREE.Mesh(podPanelGeo, new THREE.MeshBasicMaterial({ map: tex.t, toneMapped: false }));
    panel.position.set(0, DESK_H / 2 + 0.03, DESK_D / 2 + 0.004);
    var buzzBase = new THREE.Mesh(buzzBaseGeo, chromeMat); buzzBase.position.set(0, DESK_H + 0.09, -0.02);
    var buzz = new THREE.Mesh(buzzDomeGeo, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.25, roughness: 0.25 }));
    buzz.position.set(0, DESK_H + 0.105, -0.02);
    desk.add(body, sideL, sideR, cap, foot, panel, buzzBase, buzz);
    // Podest hinter dem Pult
    var riser = new THREE.Group(); riser.position.z = -0.24;
    var rb = new THREE.Mesh(riserGeo, riserMat); rb.position.y = 0.05;
    var ring = new THREE.Mesh(riserRingGeo, new THREE.MeshBasicMaterial({ color: col, toneMapped: false }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.1;
    riser.add(rb, ring);
    var glow = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), additive(col, TEX_RADIAL, 0.35));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.03;
    var stand = new THREE.Group(); stand.position.set(0, 0.1, -0.24);   // Füße auf dem Podest
    var figWrap = new THREE.Group(); stand.add(figWrap);
    var star = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshBasicMaterial({ color: GOLD, toneMapped: false }));
    star.position.set(0, 1.6, -0.24); star.visible = false;
    g.add(glow, riser, stand, desk, star);
    // Ersatzfigur, bis das Modell geladen ist
    var ph = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 }));
    ph.position.y = 0.42; figWrap.add(ph);
    var fid = figFor(p.id);
    T.stehend(fid).then(function (fig) {
      figWrap.remove(ph); fig.scale.multiplyScalar(1.32); figWrap.add(fig);
    }).catch(function () {});
    g.scale.setScalar(POD_SCALE);
    g.position.set(0, -3, -2); // taucht auf
    scene.add(g);
    return { id: p.id, g: g, cap: cap, foot: foot, ring: ring, buzz: buzz, desk: desk, riser: riser, stand: stand,
      panel: panel, tex: tex, glow: glow, fig: figWrap, star: star, col: col,
      fid: fid, data: p, shownScore: p.score || 0, fromScore: p.score || 0, countT: 1, key: "",
      target: new THREE.Vector3(), rotY: 0, hop: 0, sad: 0, jumpT: 0, lit: 0, step: null };
  }
  function drawPanel(pd) {
    var d = pd.data, g = pd.tex.g, W = 512, H = 280;
    var score = Math.round(pd.shownScore);
    var k = [d.name, d.color, score, d.st, d.me ? 1 : 0].join("|");
    if (k === pd.key) return;
    pd.key = k;
    var c = d.color || "#ffc24b";
    g.clearRect(0, 0, W, H);
    rr(g, 4, 4, W - 8, H - 8, 26);
    var gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#2f2566"); gr.addColorStop(1, "#140f2e");
    g.fillStyle = gr; g.fill();
    g.lineWidth = 8; g.strokeStyle = d.st === "good" ? hex(GOOD) : d.st === "bad" ? hex(BAD) : d.st === "locked" ? hex(GOLD) : c; g.stroke();
    g.fillStyle = c; rr(g, 24, 22, W - 48, 12, 6); g.fill();
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff";
    var nm = (d.name || "?") + (d.me ? " ★" : "");
    fitText(g, nm, W - 70, 64, 700, FONT);
    g.fillText(nm, W / 2, 92);
    g.fillStyle = "rgba(0,0,0,.45)"; rr(g, 120, 140, W - 240, 112, 22); g.fill();
    g.fillStyle = d.st === "good" ? hex(GOOD) : "#ffe6a8"; g.font = "800 92px " + MONO;
    g.fillText(String(score), W / 2, 200);
    if (d.st === "locked") { g.font = "54px " + FONT; g.fillText("🔒", W - 70, 196); }
    pd.tex.t.needsUpdate = true;
  }
  function setPlayers(list) {
    list = list || [];
    var seen = {};
    list.forEach(function (p) {
      seen[p.id] = 1;
      var pd = pods[p.id];
      if (!pd) { pd = pods[p.id] = makePod(p); }
      var prevSt = pd.data.st;
      if ((p.score || 0) !== Math.round(pd.shownScore) && pd.data.score !== p.score) {
        pd.fromScore = pd.shownScore; pd.countT = 0;
      }
      pd.data = p;
      pd.star.visible = !!p.me;
      if (p.st === "locked" && prevSt !== "locked") pd.hop = 0.35;
      if (p.color) {
        pd.col.set(p.color); pd.cap.material.color.set(p.color); pd.glow.material.color.set(p.color);
        pd.foot.material.color.set(p.color); pd.ring.material.color.set(p.color);
        pd.buzz.material.color.set(p.color); pd.buzz.material.emissive.set(p.color);
      }
    });
    Object.keys(pods).forEach(function (id) {
      if (seen[id]) return;
      var pd = pods[id]; scene.remove(pd.g);
      if (usedFig[pd.fid] === id) delete usedFig[pd.fid];
      delete pods[id];
    });
    podList = list.map(function (p) { return pods[p.id]; });
    layout();
  }

  /* ---------- Siegerpodest ---------- */
  var steps = [];
  var stepMat = [0xffd469, 0xc9cfe6, 0xd99a5b].map(function (c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.6 }); });
  [1.1, 0.74, 0.48].forEach(function (h, i) {
    var s = new THREE.Mesh(new THREE.BoxGeometry(1.6, h, 1.3), stepMat[i]);
    s.userData.h = h; s.position.set([0, -1.7, 1.7][i], -h, -1.8); s.visible = false;
    var lbl = canvasTex(128, 128); lbl.g.fillStyle = "rgba(0,0,0,.55)"; lbl.g.font = "800 100px " + FONT;
    lbl.g.textAlign = "center"; lbl.g.textBaseline = "middle"; lbl.g.fillText(String(i + 1), 64, 70);
    var face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), new THREE.MeshBasicMaterial({ map: lbl.t, transparent: true }));
    face.position.set(0, 0, 0.66); s.add(face);
    scene.add(s); steps.push(s);
  });
  var crown = new THREE.Group();
  (function () {
    var m = new THREE.MeshStandardMaterial({ color: 0xffc24b, metalness: 0.9, roughness: 0.25, emissive: 0x6a4500 });
    var ring = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.1, 18, 1, true), m); crown.add(ring);
    for (var i = 0; i < 5; i++) {
      var sp = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 6), m);
      var a = i / 5 * Math.PI * 2; sp.position.set(Math.cos(a) * 0.16, 0.1, Math.sin(a) * 0.16); crown.add(sp);
    }
    crown.scale.setScalar(1.5); crown.visible = false; scene.add(crown);
  })();
  var ranking = null; // [id, …] nach Punkten (Siegerehrung)

  /* ---------- Anordnung ---------- */
  var mode = "setup";
  function layout() {
    var list = podList.filter(Boolean), n = list.length;
    var rankPlace = {};
    if (mode === "results" && ranking) ranking.forEach(function (id, i) { rankPlace[id] = i; });
    var rest = [];
    list.forEach(function (pd) {
      var pl = rankPlace[pd.id];
      if (mode === "results" && pl != null && pl < 3 && list.length > 1) {
        var s = steps[pl];
        pd.target.set(s.position.x, s.userData.h, s.position.z - 0.05);
        pd.rotY = 0; pd.step = pl;
      } else { pd.step = null; rest.push(pd); }
    });
    var m = rest.length, gap = mode === "results" ? 1.8 : (m > 4 ? 2.05 : 2.5);
    if (camera.aspect < 0.8) gap *= m > 4 ? 0.52 : 0.72;   // Hochformat: enger, sonst fallen die äußeren Pulte raus
    rest.forEach(function (pd, i) {
      var x = (i - (m - 1) / 2) * gap;
      var z = mode === "results" ? -4.3 - 0.04 * x * x : -1.6 - 0.06 * x * x;
      pd.target.set(x, 0.16, z);
      pd.rotY = Math.atan2(-x, 12) * 0.6;
    });
    steps.forEach(function (s, i) { s.userData.on = mode === "results" && ranking && ranking.length > i && n > 1; });
  }

  /* ---------- Kamera ---------- */
  var SHOTS = {
    setup:   { p: [0, 4.6, 13.5], l: [0, 2.6, -3.5], orbit: 1 },
    lobby:   { p: [0, 3.8, 11],   l: [0, 1.8, -3],   orbit: 0.6 },
    choose:  { p: [0, 3.1, 7.2],  l: [0, 3.4, -7],   orbit: 0 },
    game:    { p: [0, 3.0, 9.4],  l: [0, 1.9, -3],   orbit: 0 },
    risk:    { p: [0, 3.6, 9.4],  l: [0, 1.7, -2.5], orbit: 0 },
    results: { p: [0, 2.6, 7.4],  l: [0, 1.4, -2.2], orbit: 0 }
  };
  var camPos = new THREE.Vector3().fromArray(SHOTS.setup.p), camLook = new THREE.Vector3().fromArray(SHOTS.setup.l);
  var tgtPos = camPos.clone(), tgtLook = camLook.clone();
  var shake = 0, suspenseUntil = 0, cheerUntil = 0, boomT = 0;

  function resize() {
    var w = cv.clientWidth || innerWidth, h = cv.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Hochkant: weiter zurück und breiteres Bild, damit alle Pulte drauf sind
    camera.fov = w / h < 0.8 ? 58 : 42;
    camera.updateProjectionMatrix();
    layout();
  }
  addEventListener("resize", resize);

  /* ---------- Schleife ---------- */
  var last = performance.now(), running = true, tmpV = new THREE.Vector3();
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (small && now - last < 30) return;
    var dt = Math.min(0.12, (now - last) / 1000); last = now;
    var t = now / 1000, mot = reduced ? 0 : 1;

    // Farbe des Formats weich überblenden
    if (!fmtColor.equals(fmtTarget)) {
      fmtColor.lerp(fmtTarget, 1 - Math.exp(-3 * dt));
      if (Math.abs(fmtColor.r - fmtTarget.r) + Math.abs(fmtColor.g - fmtTarget.g) + Math.abs(fmtColor.b - fmtTarget.b) < 0.01) fmtColor.copy(fmtTarget);
      stageRing.material.color.copy(fmtColor); floorGlow.material.color.copy(fmtColor); fmtLight.color.copy(fmtColor);
      pillars.forEach(function (p) { p.material.color.copy(fmtColor); });
      if (Math.floor(now / 100) !== frame._st) { frame._st = Math.floor(now / 100); drawStageTop(); }
    }
    var suspense = now < suspenseUntil, cheer = now < cheerUntil;

    // Scheinwerfer
    beams.forEach(function (h, i) {
      var u = h.userData, sp = suspense ? 4.5 : cheer ? 2.2 : 0.45;
      u.ph += dt * sp * mot;
      h.rotation.z = Math.sin(u.ph + i) * 0.55;
      h.rotation.x = 0.35 + Math.cos(u.ph * 0.7 + i * 0.6) * 0.3;
      var c = suspense ? 0xffffff : (u.alt ? 0xa78bfa : null);
      if (c != null) { u.cone.material.color.set(c); u.lens.material.color.set(c); }
      else { u.cone.material.color.copy(fmtColor); u.lens.material.color.copy(fmtColor); }
      u.cone.material.opacity = suspense ? (Math.floor(t * 9 + i) % NB === 0 ? 0.32 : 0.06) : cheer ? 0.24 : 0.14;
    });
    // Lauflichter im Boden
    var on = Math.floor(t * (suspense ? 22 : 7) * (mot || 0)), ck = on + "|" + suspense + "|" + fmtColor.getHex();
    if (ck !== chaseKey) {
      chaseKey = ck;
      for (var di = 0; di < DOTS; di++) {
        var row = di < 34 ? 1 : 0, ii = di % 34;
        var lit = ((ii + (row ? on : -on)) % 6 + 6) % 6 < 2;
        dotCol.copy(lit && suspense ? WHITE : fmtColor).multiplyScalar(lit ? 1 : 0.25);
        chase.setColorAt(di, dotCol);
      }
      chase.instanceColor.needsUpdate = true;
    }
    fmtLight.intensity = ease(fmtLight.intensity, suspense ? 40 : 20, 4, dt);
    flash.intensity = Math.max(0, flash.intensity - dt * 90);

    // Pulte
    podList.forEach(function (pd, i) {
      if (!pd) return;
      var g = pd.g;
      g.position.lerp(pd.target, 1 - Math.exp(-4 * dt));
      g.rotation.y = ease(g.rotation.y, pd.rotY, 4, dt);
      if (pd.countT < 1) {
        pd.countT = Math.min(1, pd.countT + dt / 0.9);
        var e = 1 - Math.pow(1 - pd.countT, 3);
        pd.shownScore = pd.fromScore + ((pd.data.score || 0) - pd.fromScore) * e;
      } else pd.shownScore = pd.data.score || 0;
      drawPanel(pd);
      var st = pd.data.st, fig = pd.fig;
      // Sprünge (eingeloggt: kleiner Hopser, richtig: Jubelsprünge)
      pd.hop = Math.max(0, pd.hop - dt);
      if (pd.jumpT > 0) pd.jumpT = Math.max(0, pd.jumpT - dt);
      var y = 0;
      if (pd.jumpT > 0) y = Math.abs(Math.sin(pd.jumpT * 9)) * 0.28 * mot;
      else if (pd.hop > 0) y = Math.sin((0.35 - pd.hop) / 0.35 * Math.PI) * 0.12 * mot;
      fig.position.y = y;
      pd.sad = ease(pd.sad, st === "bad" ? 1 : 0, 5, dt);
      fig.rotation.x = pd.sad * 0.32;
      fig.rotation.z = (st === "think" ? Math.sin(t * 2.2 + i) * 0.07 : 0) * mot;
      fig.rotation.y = (st === "turn" ? Math.sin(t * 3) * 0.25 : 0) * mot + (pd.step === 0 ? Math.sin(t * 1.4) * 0.3 * mot : 0);
      var bright = st === "turn" ? 0.55 + 0.35 * Math.sin(t * 6) : st === "good" ? 0.75 : st === "locked" ? 0.5 : 0.3;
      pd.glow.material.opacity = ease(pd.glow.material.opacity, bright, 6, dt);
      var capCol = st === "locked" ? TMP_GOLD : st === "good" ? TMP_GOOD : st === "bad" ? TMP_BAD : pd.col;
      pd.cap.material.color.copy(capCol); pd.foot.material.color.copy(capCol); pd.ring.material.color.copy(capCol);
      // Buzzer: eingeloggt = gedrückt + hell, sonst ruhig glimmen
      var pressed = st === "locked" || st === "good" || st === "bad";
      pd.buzz.scale.y = ease(pd.buzz.scale.y, pressed ? 0.45 : 1, 12, dt);
      pd.buzz.material.emissiveIntensity = ease(pd.buzz.material.emissiveIntensity,
        pressed ? 1.4 : st === "turn" ? 0.6 + 0.5 * Math.sin(t * 6) : 0.25, 8, dt);
      if (pd.star.visible) { pd.star.rotation.y += dt * 2; pd.star.position.y = 1.6 + Math.sin(t * 2.5) * 0.04; }
      // Pult + Podest ausblenden, wenn der Spieler auf dem Siegerpodest steht (Figur steht dann direkt auf der Stufe)
      var onStep = pd.step != null, sc = onStep ? 0.001 : 1;
      [pd.desk, pd.riser].forEach(function (m) { m.scale.setScalar(ease(m.scale.x, sc, 6, dt)); });
      pd.stand.position.y = ease(pd.stand.position.y, onStep ? 0 : 0.1, 6, dt);
      pd.stand.position.z = ease(pd.stand.position.z, onStep ? 0 : -0.24, 6, dt);
    });
    // Podest heben/senken
    steps.forEach(function (s) {
      var want = s.userData.on ? s.userData.h / 2 : -s.userData.h;
      s.visible = s.position.y > -s.userData.h + 0.01 || s.userData.on;
      s.position.y = ease(s.position.y, want, 3, dt);
    });
    if (mode === "results" && ranking && pods[ranking[0]] && podList.length > 1) {
      var w = pods[ranking[0]];
      crown.visible = true;
      w.fig.getWorldPosition(tmpV);
      crown.position.set(tmpV.x, tmpV.y + 1.75 + Math.sin(t * 2) * 0.05, tmpV.z);
      crown.rotation.y += dt;
      if (!reduced && Math.random() < dt * 3) burst(new THREE.Vector3((Math.random() - 0.5) * 8, 6.5, -2 + (Math.random() - 0.5) * 3), 6, null, 0.5);
    } else crown.visible = false;

    // Publikum
    var mtx = new THREE.Matrix4();
    for (var c = 0; c < crowdN; c++) {
      var cb = crowdBase[c];
      var amp = cheer ? 0.18 : suspense ? 0.03 : 0.015;
      var spd = cheer ? 9 : 1.6;
      var yy = cb.y + Math.abs(Math.sin(t * spd + cb.ph)) * amp * mot;
      mtx.makeScale(cb.s, cb.s, cb.s).setPosition(cb.x, yy, cb.z);
      crowd.setMatrixAt(c, mtx);
    }
    crowd.instanceMatrix.needsUpdate = true;

    // Konfetti
    for (var k = 0; k < CONF; k++) {
      var q = confP[k];
      if (q.life <= 0) continue;
      q.life -= dt;
      q.v.y -= 4.2 * dt; q.v.multiplyScalar(1 - 1.4 * dt);
      if (q.v.y < -1.1) q.v.y = -1.1;
      q.p.addScaledVector(q.v, dt);
      q.r.addScaledVector(q.w, dt);
      dummy.position.copy(q.life > 0 && q.p.y > 0 ? q.p : tmpV.set(0, -50, 0));
      dummy.rotation.set(q.r.x, q.r.y, q.r.z); dummy.updateMatrix();
      conf.setMatrixAt(k, dummy.matrix);
    }
    conf.instanceMatrix.needsUpdate = true;

    // Kamera
    var shot = SHOTS[mode] || SHOTS.game;
    tgtPos.fromArray(shot.p); tgtLook.fromArray(shot.l);
    var portrait = camera.aspect < 0.8;
    if (portrait) { tgtPos.z += 0.8; tgtPos.y += 0.4; }
    if (shot.orbit && mot) { var a = t * 0.08 * shot.orbit; tgtPos.x = Math.sin(a) * 4; tgtPos.z -= (1 - Math.cos(a)) * 2; }
    else if (mot) { tgtPos.x += Math.sin(t * 0.21) * 0.45; tgtPos.y += Math.sin(t * 0.17) * 0.15; }
    if (suspense && mot) { tgtPos.lerp(tgtLook, 0.12); }
    camPos.lerp(tgtPos, 1 - Math.exp(-1.6 * dt));
    camLook.lerp(tgtLook, 1 - Math.exp(-2 * dt));
    camera.position.copy(camPos);
    if (shake > 0) {
      shake = Math.max(0, shake - dt);
      camera.position.x += (Math.random() - 0.5) * shake * 0.5; camera.position.y += (Math.random() - 0.5) * shake * 0.4;
    }
    camera.lookAt(camLook);

    drawWall(now);
    renderer.render(scene, camera);
  }
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) running = false;
    else if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  });

  /* ---------- Befehle ---------- */
  var API = {
    szene: function (s) {
      if (s === mode) return;
      mode = SHOTS[s] ? s : "game";
      if (mode !== "results") { ranking = null; }
      if (mode === "setup" || mode === "lobby") { wallState.clock = null; }
      layout();
    },
    fmt: function (id) { fmtTarget.set(FMT[id || ""] != null ? FMT[id || ""] : GOLD); },
    spieler: setPlayers,
    wand: function (o) { o = o || {}; wallState.emoji = o.emoji || ""; wallState.text = o.text || ""; },
    uhr: function (o) { wallState.clock = o && o.deadline ? { deadline: o.deadline, total: o.total || 20 } : null; },
    trommel: function (ms) { suspenseUntil = performance.now() + (ms || 1500); },
    aufloesung: function (o) {
      o = o || {};
      suspenseUntil = 0;
      (o.good || []).forEach(function (id) {
        var pd = pods[id]; if (!pd) return;
        pd.jumpT = 1.4;
        burst(tmpV.copy(pd.g.position).setY(1.4).clone(), 26, [GOOD, GOLD, 0xffffff], 2.4);
      });
      if (o.good && o.good.length) { cheerUntil = performance.now() + 2200; flash.color.set(GOOD); flash.intensity = 30; }
      else if (o.allWrong) { flash.color.set(BAD); flash.intensity = 25; }
    },
    jubel: function () { cheerUntil = performance.now() + 2400; burst(new THREE.Vector3(0, 2, -2), 60, null, 3.5); },
    boom: function () {
      flash.color.set(0xff6a2a); flash.intensity = 120; shake = reduced ? 0 : 0.6;
      burst(new THREE.Vector3(0, 1.2, -1.5), 70, [0xffb347, 0xff5e62, 0xffd23f, 0xffffff], 4.5);
    },
    sieger: function (ranked) {
      ranking = (ranked || []).map(function (p) { return p.id; });
      layout();
      cheerUntil = performance.now() + 5000;
      setTimeout(function () { burst(new THREE.Vector3(0, 3, -2), 160, null, 4); }, reduced ? 0 : 1500);
    }
  };
  API._shots = SHOTS;
  window.NPStage = API;

  resize();
  // Gepufferte Zustände aus index.html nachholen (Skript lädt nach three.js)
  var Q = window.__npStageQ || {};
  ["fmt", "wand", "uhr", "spieler", "szene", "sieger"].forEach(function (k) { if (k in Q) try { API[k](Q[k]); } catch (e) { console.warn(e); } });
  // Gleich an Ort und Stelle (kein Einflug beim ersten Bild)
  podList.forEach(function (pd) { if (pd) pd.g.position.copy(pd.target); });
  camPos.copy(tgtPos.fromArray((SHOTS[mode] || SHOTS.game).p)); camLook.fromArray((SHOTS[mode] || SHOTS.game).l);

  drawStageTop();
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(function () {
    wallKey = ""; podList.forEach(function (pd) { if (pd) pd.key = ""; }); drawStageTop();
  });
  requestAnimationFrame(frame);
})();
