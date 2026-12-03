/* Sixth Straw — 3D-Welt (three.js r164, klassisch über window.THREE).

   Reine Darstellung: liest den Spielstand und spielt die Schritte eines Zuges als
   Animation ab. Keine Spielregeln hier (die stehen in logic.js). Was eine Welt
   aussehen lässt (Himmel, Figur, Reihe, Basis, Sichtschutz, Effekte, Klänge), kommt aus
   dem Skin (skins/<name>.js) — diese Datei kennt nur Abläufe und Anordnung.

   Kein Tisch: die Figuren stehen in einer Landschaft, rutschen/laufen in ihre Reihen,
   die Basen der Spieler liegen im Kreis um die Mitte.

   API (window.Sixth3D):
     mount(canvas), sync(view), zurBasis(), uebersicht(), beschaeftigt(),
     figurenBilder(o), musik(an)
   view = { st, ich, auswahl, reihenWahl, onFigur(n), onReihe(r) } — st = null: Menü-Kulisse. */
(function () {
  "use strict";
  var THREE = window.THREE;
  if (!THREE || !window.BFTisch3D) { window.Sixth3D = null; window.dispatchEvent(new CustomEvent("sixth3d-fehlt")); return; }
  var L = window.SixthLogic, SKINS = window.SixthSkins || {};
  var T = window.BFTisch3D.create(THREE, { GLTFLoader: THREE.GLTFLoader });
  var HANDY = matchMedia("(pointer: coarse)").matches || Math.min(screen.width, screen.height) < 700;
  var PI = Math.PI, clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;

  // ----- Anordnung (für alle Skins gleich) -----
  var LAYOUT = {
    abstand: 1.12, reiheLaenge: 7.4, reiheBreite: 1.32, oben: 0.2,
    platzX: function (i) { return -2.9 + i * 1.12; },
    reiheZ: function (r) { return (r - 1.5) * 1.78; }
  };
  var WASSER = 6.3;
  // Basis lokal: +z zeigt zur Mitte
  var BASIS = {
    platz: 4.1,
    wand: { x: 0, z: 1.45, b: 4.5, h: 1.5, t: 0.42 },
    hand: function (i) { var reihe = i < 5 ? 0 : 1, s = i % 5; return { x: -1.72 + s * 0.86 + (reihe ? 0.43 : 0), z: reihe ? -0.42 : 0.5 }; },
    start: { x: 0, z: 2.75 },
    meeple: { x: 3.05, z: 1.0 },     // neben dem Sichtschutz: von der Basis UND von der Mitte aus zu sehen
    haufen: { x: -3.1, z: 0.95 },
    iglu: { x: -3.6, z: -4.0, dreh: 0.6 }
  };
  function basisRadius(n) { return Math.max(11.5, n * 5.6 / (2 * PI)); }

  var renderer, scene, camera, canvas, uhr = new THREE.Clock(), zeit = 0;
  var skin = null, skinId = "", weltN = 0, umgebung = null, radius = 11.5;
  var figurMeshes = [], deckelGeo = null, deckelMat = null, verdecktMesh = null, haufenMesh = null;
  var reihen = [];          // Skin-Reihen (Scholle …)
  var basen = [];           // je Spieler
  var figuren = [];         // aktive Figuren
  var anzeige = { reihen: [[], [], [], []] };
  var atlas = null;
  var view = null, ersteSync = true;
  var gezeigt = { zug: null, schritte: 0, durchgang: null };
  var auftraege = [], aktuell = null, tweens = [], aufgedeckt = {};
  var partikel = null;
  var markierung = null;

  // ======================================================================
  // Hilfen für Skins
  // ======================================================================
  var _seite = new THREE.Vector3();
  var _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
  function m4(x, y, z, rx, ry, rz, sx, sy, sz) {
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(sx == null ? 1 : sx, sy == null ? 1 : sy, sz == null ? 1 : sz));
  }
  function teil(geo, matrix) { return [geo, matrix]; }
  // Mehrere Geometrien (mit je eigener Lage) zu einer: nur position + normal.
  function verbinde(teile) {
    var pos = [], nor = [];
    teile.forEach(function (t) {
      var g = t[0].index ? t[0].toNonIndexed() : t[0].clone();
      g.applyMatrix4(t[1]);
      if (!g.attributes.normal) g.computeVertexNormals();
      pos.push(g.attributes.position.array); nor.push(g.attributes.normal.array);
    });
    function flach(listen) {
      var n = 0; listen.forEach(function (a) { n += a.length; });
      var out = new Float32Array(n), o = 0;
      listen.forEach(function (a) { out.set(a, o); o += a.length; });
      return out;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(flach(pos), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(flach(nor), 3));
    geo.computeBoundingSphere();
    return geo;
  }
  var texturen = {};
  function textur(key, zeichne, w, h) {
    if (texturen[key]) return texturen[key];
    var c = document.createElement("canvas"); c.width = w || 256; c.height = h || 256;
    zeichne(c.getContext("2d"), c.width, c.height);
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return (texturen[key] = t);
  }
  function zahlTextur(n, farbe) {
    return textur("zahl" + n + farbe, function (c, w, h) {
      c.fillStyle = farbe; c.font = "bold 170px system-ui,sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(String(n), w / 2, h / 2 + 8);
    });
  }
  function ctx() {
    return { THREE: THREE, scene: scene, radius: radius, wasser: WASSER, handy: HANDY, layout: LAYOUT,
      teil: teil, verbinde: verbinde, m4: m4, textur: textur, zahlTextur: zahlTextur };
  }

  // ======================================================================
  // Schilder (Nummer + Strafpunkte) — ein Textur-Atlas für alle Figuren
  // ======================================================================
  var ZELLE = 128, SPALTEN = 16;
  function baueAtlas() {
    var S = skin.schild, cv = document.createElement("canvas");
    cv.width = ZELLE * SPALTEN; cv.height = ZELLE * SPALTEN;
    var c = cv.getContext("2d");
    for (var n = 1; n < SPALTEN * SPALTEN; n++) {
      var x = (n % SPALTEN) * ZELLE, y = Math.floor(n / SPALTEN) * ZELLE, p = L.strafe(n);
      T.roundRect(c, x + 6, y + 6, ZELLE - 12, ZELLE - 12, 22);
      c.fillStyle = S.farben[p] || "#ffffff"; c.fill();
      c.lineWidth = 5; c.strokeStyle = "rgba(10,25,40,.55)"; c.stroke();
      c.fillStyle = S.schrift; c.textAlign = "center"; c.textBaseline = "middle";
      c.font = "800 " + (n > 99 ? 50 : 60) + "px system-ui,sans-serif";
      c.fillText(String(n), x + ZELLE / 2, y + 50);
      c.strokeStyle = S.symbolFarbe; c.fillStyle = S.symbolFarbe;
      var r = p > 4 ? 6.5 : 8.5, abst = r * 2.3, start = x + ZELLE / 2 - (p - 1) * abst / 2;
      for (var i = 0; i < p; i++) S.symbol(c, start + i * abst, y + 98, r);
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    tex.repeat.set(1 / SPALTEN, 1 / SPALTEN);
    return tex;
  }
  function schildFuer(n) {
    var t = atlas.clone();   // teilt das Bild (eine Übertragung zur Grafikkarte), eigener Ausschnitt
    t.offset.set((n % SPALTEN) / SPALTEN, 1 - (Math.floor(n / SPALTEN) + 1) / SPALTEN);
    t.needsUpdate = true;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true }));
    sp.renderOrder = 5;
    return sp;
  }

  // ======================================================================
  // Figuren (Instancing: je Farbteil ein InstancedMesh für alle Figuren)
  // ======================================================================
  var KAP = 140;
  function Figur(n) {
    this.n = n; this.pos = new THREE.Vector3(); this.dreh = 0; this.neig = 0; this.wackel = 0; this.hop = 0;
    this.skala = 1; this.sichtbar = true; this.schild = null; this.schildAn = true; this.imBlock = false;
    this.ring = null;
  }
  function neueFigur(n, mitSchild) {
    var f = new Figur(n);
    if (mitSchild !== false && n) { f.schild = schildFuer(n); scene.add(f.schild); }
    figuren.push(f);
    return f;
  }
  function entferne(f) {
    var i = figuren.indexOf(f);
    if (i >= 0) figuren.splice(i, 1);
    if (f.schild) { scene.remove(f.schild); f.schild.material.map.dispose(); f.schild.material.dispose(); f.schild = null; }
  }
  function zeichneFiguren() {
    var i = 0, H = skin.figurHoehe, dist = camera.position.length();
    var sk = clamp(camera.position.distanceTo(ziel.t) / 11, 1, 1.9);
    for (var k = 0; k < figuren.length && i < KAP; k++) {
      var f = figuren[k];
      if (f.schild) {
        f.schild.visible = f.sichtbar && f.schildAn && f.skala > 0.3;
        if (skin.schildNeben && f.inReihe) {
          _seite.setFromMatrixColumn(camera.matrixWorld, 0);
          f.schild.position.set(f.pos.x, f.pos.y + H * 0.5, f.pos.z).addScaledVector(_seite, 0.45 + 0.32 * sk);
        } else f.schild.position.set(f.pos.x, f.pos.y + f.hop + H * f.skala + 0.34 * sk, f.pos.z);
        f.schild.scale.setScalar(0.6 * sk * Math.min(1, f.skala));
      }
      if (!f.sichtbar || f.skala <= 0.001) continue;
      _e.set(f.neig, f.dreh, f.wackel, "YXZ");
      _q.setFromEuler(_e);
      _v.set(f.pos.x, f.pos.y + f.hop, f.pos.z);
      _s.setScalar(f.skala);
      _m.compose(_v, _q, _s);
      for (var p = 0; p < figurMeshes.length; p++) figurMeshes[p].setMatrixAt(i, _m);
      i++;
    }
    for (var q = 0; q < figurMeshes.length; q++) { figurMeshes[q].count = i; figurMeshes[q].instanceMatrix.needsUpdate = true; }
    return dist;
  }

  // ======================================================================
  // Welt aufbauen
  // ======================================================================
  function leereSzene() {
    if (!scene) return;
    figuren.slice().forEach(entferne);
    scene.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { if (m.map && !m.map.__geteilt) m.map.dispose(); m.dispose(); });
    });
    while (scene.children.length) scene.remove(scene.children[0]);
    Object.keys(texturen).forEach(function (k) { texturen[k].dispose(); });
    texturen = {};
    basen = []; reihen = []; figurMeshes = []; anzeige.reihen = [[], [], [], []];
    auftraege = []; aktuell = null; tweens = []; aufgedeckt = {};
    markierung = null;
  }
  function baueWelt(id, n) {
    leereSzene();
    skin = SKINS[id] && SKINS[id].umgebung ? SKINS[id] : SKINS.pinguine; skinId = skin.id; weltN = n;
    radius = basisRadius(n);
    var C = ctx();
    umgebung = skin.umgebung(C) || {};
    if (atlas) atlas.dispose();
    atlas = baueAtlas();
    // Figur-Teile
    skin.figur(C).forEach(function (teilDef) {
      var geo = verbinde(teilDef.teile);
      var mat = new THREE.MeshStandardMaterial({ color: teilDef.farbe, roughness: teilDef.rau == null ? 0.6 : teilDef.rau,
        metalness: teilDef.metall || 0, emissive: teilDef.leucht || 0x000000, emissiveIntensity: teilDef.leucht ? (teilDef.leuchtStaerke || 1) : 0,
        transparent: teilDef.durchsicht != null, opacity: teilDef.durchsicht != null ? teilDef.durchsicht : 1, depthWrite: teilDef.durchsicht == null,
        side: teilDef.doppelseitig ? THREE.DoubleSide : THREE.FrontSide });
      var im = new THREE.InstancedMesh(geo, mat, KAP);
      im.count = 0; im.castShadow = true; im.frustumCulled = false;
      scene.add(im); figurMeshes.push(im);
    });
    var d = skin.deckel(C); deckelGeo = d.geo; deckelMat = d.mat;
    var vd = skin.verdeckt(C);
    verdecktMesh = new THREE.InstancedMesh(vd.geo, vd.mat, 16 * 10);
    verdecktMesh.count = 0; verdecktMesh.frustumCulled = false; verdecktMesh.castShadow = true;
    scene.add(verdecktMesh);
    var hf = skin.haufen(C);
    haufenMesh = new THREE.InstancedMesh(hf.geo, hf.mat, 16 * 140);
    haufenMesh.count = 0; haufenMesh.frustumCulled = false; haufenMesh.castShadow = true;
    scene.add(haufenMesh);
    for (var r = 0; r < L.REIHEN; r++) {
      var re = skin.reihe(C, r);
      if (!skin.platz) re.gruppe.position.set(0, 0, LAYOUT.reiheZ(r));   // eigene Lage (Türme) setzt der Skin
      re.gruppe.userData.reihe = r;
      scene.add(re.gruppe);
      reihen.push(re);
    }
    partikel = bauePartikel();
    markierung = baueMarkierung();
  }
  function platzWelt(r, p) {
    if (skin && skin.platz) return skin.platz(r, p, LAYOUT, THREE);
    return new THREE.Vector3(LAYOUT.platzX(p), LAYOUT.oben + (skin && skin.schwebe || 0), LAYOUT.reiheZ(r));
  }
  // Wo eine zu kleine Figur wartet, während ihre Reihe abgeräumt wird
  function vorReihe(r) {
    if (skin && skin.vorReihe) return skin.vorReihe(r, LAYOUT, THREE);
    return platzWelt(r, 0).add(new THREE.Vector3(-1.5, 0, 0));
  }

  // ----- Partikel (Splitter, Spritzer) -----
  function bauePartikel() {
    var geo = new THREE.TetrahedronGeometry(0.07, 0);
    var mat = new THREE.MeshStandardMaterial({ color: (skin.partikel && skin.partikel.bruch) || 0xffffff, roughness: 0.3, flatShading: true });
    var im = new THREE.InstancedMesh(geo, mat, 260);
    im.count = 0; im.frustumCulled = false;
    scene.add(im);
    return { mesh: im, liste: [] };
  }
  function spritzer(pos, anzahl, kraft) {
    for (var i = 0; i < anzahl; i++) {
      if (partikel.liste.length >= 260) partikel.liste.shift();
      var a = Math.random() * PI * 2, s = (0.6 + Math.random()) * (kraft || 1.5);
      partikel.liste.push({ p: pos.clone().add(new THREE.Vector3(0, 0.3, 0)), v: new THREE.Vector3(Math.cos(a) * s, 2 + Math.random() * 2.5 * (kraft || 1), Math.sin(a) * s),
        r: new THREE.Vector3(Math.random() * 6, Math.random() * 6, 0), leben: 0.9 + Math.random() * 0.5, g: 0.6 + Math.random() * 0.8 });
    }
  }
  function partikelTick(dt) {
    var L2 = partikel.liste, i = 0;
    for (var k = L2.length - 1; k >= 0; k--) { L2[k].leben -= dt; if (L2[k].leben <= 0 || L2[k].p.y < -0.5) L2.splice(k, 1); }
    L2.forEach(function (p) {
      p.v.y -= 9 * dt; p.p.addScaledVector(p.v, dt);
      _e.set(p.r.x * zeit, p.r.y * zeit, 0); _q.setFromEuler(_e);
      _s.setScalar(p.g * Math.min(1, p.leben * 2));
      _m.compose(p.p, _q, _s);
      partikel.mesh.setMatrixAt(i++, _m);
    });
    partikel.mesh.count = i; partikel.mesh.instanceMatrix.needsUpdate = true;
  }

  // ----- Zielmarkierung (wohin würde die gewählte Figur gehen?) -----
  function baueMarkierung() {
    var g = new THREE.Group();
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 32), new THREE.MeshBasicMaterial({ color: 0x3cff9a, transparent: true, opacity: 0.9, depthWrite: false }));
    ring.rotation.x = -PI / 2;
    var strahl = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x3cff9a, transparent: true, opacity: 0.35, depthWrite: false }));
    strahl.position.y = 1.2;
    g.add(ring, strahl);
    g.visible = false;
    g.userData = { ring: ring, strahl: strahl };
    scene.add(g);
    return g;
  }

  // ======================================================================
  // Basen der Spieler
  // ======================================================================
  function farbeVon(i) {
    var P = ["#ff7a3c", "#b48cff", "#3cc6c0", "#ffd166", "#ff5a7a", "#7ad36b", "#4f8dff", "#ff9ed8",
             "#c9a26b", "#9be15d", "#e05cff", "#5ce1e6", "#ffb347", "#a0a0ff", "#ff6f61", "#8fd3a8"];
    return P[i % P.length];
  }
  function lokalNachWelt(b, x, y, z) {
    return new THREE.Vector3(x, y, z).applyMatrix4(b.gruppe.matrixWorld);
  }
  function baueBasen(spieler, ich) {
    basen.forEach(function (b) { scene.remove(b.gruppe); if (b.block) scene.remove(b.block); });
    basen = [];
    var n = spieler.length, meinI = Math.max(0, spieler.findIndex(function (p) { return p.id === ich; }));
    spieler.forEach(function (p, i) {
      var a = PI / 2 + ((i - meinI) / n) * PI * 2;
      var hex = p.farbe || farbeVon(i);
      var gr = new THREE.Group();
      gr.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      gr.lookAt(0, 0, 0);
      gr.updateMatrixWorld(true);
      var bau = skin.basis(ctx(), hex, BASIS);
      gr.add(bau.gruppe);
      var meepleGr = new THREE.Group();
      meepleGr.position.set(BASIS.meeple.x, 0, BASIS.meeple.z);
      gr.add(meepleGr);
      scene.add(gr);
      var b = { id: p.id, i: i, winkel: a, hex: hex, gruppe: gr, bau: bau, meeple: meepleGr, figur: null, fig: p.fig,
        bot: !!p.bot, schild: null, schildSig: "", status: null, statusArt: "", block: null, blockN: null,
        anim: { art: "warten", t0: 0, d: 1 }, punkte: 0, seed: Math.random() * 10 };
      basen.push(b);
      ladeMeeple(b, p);
    });
    scene.updateMatrixWorld(true);
  }
  function ladeMeeple(b, p) {
    var id = p.fig && T.figuren.indexOf(p.fig) >= 0 ? p.fig : T.figuren[(b.i * 7 + 3) % T.figuren.length];
    T.stehend(id).then(function (fig) {
      if (basen.indexOf(b) < 0) return;
      fig.scale.multiplyScalar(1.5);
      fig.traverse(function (o) { if (o.isMesh) { o.castShadow = true; } });
      b.meeple.add(fig);
      b.figur = fig;
      var box = new THREE.Box3().setFromObject(fig), oben = box.max.y - b.meeple.getWorldPosition(new THREE.Vector3()).y;
      if (skin.hut && skin.accessoire) {
        var hut = skin.accessoire(ctx(), b.hex);
        hut.position.y = oben - 0.06 + (hut.userData.versatz || 0);
        hut.scale.setScalar(clamp((box.max.x - box.min.x) / 0.75, 0.8, 1.4));
        b.meeple.add(hut);
      }
      if (b.bot) {   // Bots: Antenne mit blinkendem Licht
        var ant = new THREE.Group();
        var stab = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.35, 6), new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 0.7, roughness: 0.3 }));
        stab.position.y = 0.17;
        var licht = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2010, emissiveIntensity: 1 }));
        licht.position.y = 0.37;
        ant.add(stab, licht);
        ant.position.set(0.12, oben + (skin.hut ? 0.18 : 0), 0);
        b.meeple.add(ant);
        b.botLicht = licht;
      }
      b.kopf = oben;
    }).catch(function () {});
  }
  function setzeSchild(b, name, punkte) {
    var sig = name + "|" + punkte;
    if (sig === b.schildSig) return;
    b.schildSig = sig;
    if (b.schild) { b.gruppe.remove(b.schild); b.schild.material.map.dispose(); b.schild.material.dispose(); }
    b.schild = T.namensschild(name, punkte, b.hex);
    b.schild.scale.multiplyScalar(1.55);
    b.schildGroesse = b.schild.scale.clone();
    b.schild.position.set(BASIS.meeple.x, 2.45, BASIS.meeple.z);
    b.gruppe.add(b.schild);
  }
  var STATUS = {
    ok: function (c, w, h) { c.fillStyle = "#2ecc71"; c.beginPath(); c.arc(w / 2, h / 2, w * 0.44, 0, PI * 2); c.fill();
      c.strokeStyle = "#fff"; c.lineWidth = w * 0.11; c.lineCap = "round"; c.beginPath(); c.moveTo(w * 0.28, h * 0.52); c.lineTo(w * 0.44, h * 0.68); c.lineTo(w * 0.73, h * 0.36); c.stroke(); },
    frage: function (c, w, h) { c.fillStyle = "#ff9f1c"; c.beginPath(); c.arc(w / 2, h / 2, w * 0.44, 0, PI * 2); c.fill();
      c.fillStyle = "#fff"; c.font = "bold " + (w * 0.62) + "px system-ui"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("?", w / 2, h / 2 + 4); },
    denkt: function (c, w, h) { c.fillStyle = "rgba(255,255,255,.92)"; c.beginPath(); c.arc(w / 2, h / 2, w * 0.44, 0, PI * 2); c.fill();
      c.fillStyle = "#5a6b7a"; for (var i = 0; i < 3; i++) { c.beginPath(); c.arc(w * (0.3 + i * 0.2), h / 2, w * 0.06, 0, PI * 2); c.fill(); } },
    wut: function (c, w, h) { c.fillStyle = "#e53935"; c.beginPath(); c.arc(w / 2, h / 2, w * 0.44, 0, PI * 2); c.fill();
      c.strokeStyle = "#fff"; c.lineWidth = w * 0.09; c.lineCap = "round";
      for (var i = 0; i < 4; i++) { var a = i * PI / 2 + PI / 4; c.beginPath(); c.moveTo(w / 2 + Math.cos(a) * w * 0.1, h / 2 + Math.sin(a) * h * 0.1); c.lineTo(w / 2 + Math.cos(a) * w * 0.3, h / 2 + Math.sin(a) * h * 0.3); c.stroke(); } }
  };
  function setzeStatus(b, art) {
    if (b.statusArt === art) return;
    b.statusArt = art;
    if (b.status) { b.gruppe.remove(b.status); b.status.material.dispose(); b.status = null; }
    if (!art) return;
    b.status = new THREE.Sprite(new THREE.SpriteMaterial({ map: textur("status-" + art, STATUS[art], 128, 128), depthTest: false, transparent: true }));
    b.status.renderOrder = 11;
    b.status.scale.setScalar(0.55);
    b.status.position.set(BASIS.meeple.x, 3.05, BASIS.meeple.z);
    b.gruppe.add(b.status);
  }
  function animiere(b, art, d) { b.anim = { art: art, t0: zeit, d: d || 1.5 }; }
  function meepleTick(b) {
    if (!b.figur) return;
    var a = b.anim, k = (zeit - a.t0) / a.d, m = b.meeple, f = b.figur;
    var hx = BASIS.meeple.x, hz = BASIS.meeple.z;
    m.position.set(hx, 0, hz); m.rotation.set(0, 0, 0); f.position.y = 0;
    if (k >= 1 && a.art !== "warten") { b.anim = { art: "warten", t0: zeit, d: 1 }; a = b.anim; k = 0; }
    switch (a.art) {
      case "gewaehlt":
        f.position.y = Math.max(0, Math.sin(k * PI)) * 0.35; m.rotation.x = Math.sin(k * PI * 2) * 0.12; break;
      case "jubel":
        f.position.y = Math.abs(Math.sin(k * PI * 3)) * 0.55; m.rotation.y = k * PI * 2; break;
      case "aerger":
        m.rotation.z = Math.sin(k * PI * 10) * 0.22 * (1 - k); f.position.y = Math.abs(Math.sin(k * PI * 6)) * 0.08; break;
      case "schleppen":
        var w = Math.sin(k * PI), zx = lerp(hx, BASIS.haufen.x + 0.9, w), zz = lerp(hz, BASIS.haufen.z, w);
        m.position.set(zx, 0, zz);
        m.rotation.y = k < 0.5 ? -PI / 2 : PI / 2;
        m.rotation.z = Math.sin(k * PI * 12) * 0.1;
        f.position.y = Math.abs(Math.sin(k * PI * 12)) * 0.05; break;
      default:
        f.position.y = Math.sin(zeit * 1.6 + b.seed) * 0.015;
        m.rotation.y = Math.sin(zeit * 0.35 + b.seed) * 0.35;
    }
    if (b.botLicht) b.botLicht.material.emissiveIntensity = 0.4 + (Math.sin(zeit * 5 + b.seed) > 0 ? 1.2 : 0);
  }

  // Strafhaufen: Kristalle als Kegel aufgeschichtet
  var haufenDirty = true;
  function zeichneHaufen() {
    if (!haufenDirty) return;
    haufenDirty = false;
    var i = 0;
    basen.forEach(function (b) {
      var mitte = lokalNachWelt(b, BASIS.haufen.x, 0, BASIS.haufen.z);
      for (var k = 0; k < b.punkte && i < haufenMesh.instanceMatrix.count; k++) {
        var lage = Math.floor(k / 12), inLage = k % 12, rad = 0.8 * Math.max(0.22, 1 - lage / 11);
        var a = inLage / 12 * PI * 2 + lage * 0.7, rr = rad * Math.sqrt((inLage + 0.5) / 12);
        _v.set(mitte.x + Math.cos(a) * rr, 0.09 + lage * 0.15 + (inLage % 2) * 0.03, mitte.z + Math.sin(a) * rr);
        _e.set((k * 1.7) % 1 - 0.5, k * 2.3, (k * 0.9) % 1 - 0.5); _q.setFromEuler(_e); _s.setScalar(1.6);
        _m.compose(_v, _q, _s);
        haufenMesh.setMatrixAt(i++, _m);
      }
    });
    haufenMesh.count = i; haufenMesh.instanceMatrix.needsUpdate = true;
  }
  // Verdeckte Figuren der anderen hinter ihrem Sichtschutz (nur die Anzahl)
  function zeichneVerdeckt(st, ich) {
    var i = 0;
    basen.forEach(function (b) {
      if (b.id === ich) return;
      var anz = st && st.haende && st.haende[b.id] ? st.haende[b.id].length - (st.wahl && st.wahl[b.id] != null ? 1 : 0) : 0;
      for (var k = 0; k < anz && k < 10; k++) {
        var h = BASIS.hand(k), p = lokalNachWelt(b, h.x, 0, h.z);
        _q.identity(); _s.setScalar(1); _m.compose(p, _q, _s);
        verdecktMesh.setMatrixAt(i++, _m);
      }
    });
    verdecktMesh.count = i; verdecktMesh.instanceMatrix.needsUpdate = true;
  }
  function basisVon(id) { for (var i = 0; i < basen.length; i++) if (basen[i].id === id) return basen[i]; return null; }
  function startWelt(b) { return lokalNachWelt(b, BASIS.start.x, 0, BASIS.start.z); }
  function haufenWelt(b) { return lokalNachWelt(b, BASIS.haufen.x, 0, BASIS.haufen.z); }

  // ----- Block (verdeckte Wahl) vor der Basis -----
  function zeigeBlock(b, an, sofort) {
    if (an && !b.block) {
      b.block = new THREE.Mesh(deckelGeo, deckelMat);
      b.block.castShadow = true;
      b.block.position.copy(startWelt(b));
      b.block.rotation.y = -b.winkel + PI / 2;
      scene.add(b.block);
      if (sofort) b.block.scale.setScalar(1);
      else { b.block.scale.setScalar(0.01); tween(0.45, function (k) { if (b.block) b.block.scale.setScalar(Math.max(0.01, ease(k) * (1 + Math.sin(k * PI) * 0.15))); }); }
      animiere(b, "gewaehlt", 0.9);
    } else if (!an && b.block) {
      spritzer(b.block.position, 14, 1.4);
      scene.remove(b.block); b.block = null;
    }
  }

  // ======================================================================
  // Eigene Figuren hinter dem Sichtschutz
  // ======================================================================
  var hand = {};   // n → Figur
  function handAbgleich(st, ich) {
    var b = basisVon(ich);
    var soll = b && st && st.haende && st.haende[ich] ? st.haende[ich].slice() : [];
    var gewaehlt = st && st.wahl ? st.wahl[ich] : null;
    Object.keys(hand).forEach(function (k) {
      var f = hand[k], n = +k;
      if (soll.indexOf(n) < 0 && !f.imBlock) { entferne(f); delete hand[k]; }
    });
    if (!b) return;
    var plaetze = soll.filter(function (n) { return n !== gewaehlt; });
    plaetze.forEach(function (n, i) {
      var f = hand[n], h = BASIS.hand(i), ziel = lokalNachWelt(b, h.x, 0, h.z);
      if (!f) {
        f = hand[n] = neueFigur(n);
        f.pos.copy(ziel); f.skala = 0.01; f.dreh = PI - b.winkel - PI / 2 + PI;
        (function (fig, d) { tween(0.5, function (k) { fig.skala = ease(k); }, d); })(f, i * 0.06);
      }
      f.ziel = ziel;
      f.dreh = -b.winkel - PI / 2;  // Blick zur Mitte
    });
    if (gewaehlt != null && hand[gewaehlt] && !hand[gewaehlt].imBlock) {
      var g = hand[gewaehlt], von = g.pos.clone(), nach = startWelt(b);
      g.imBlock = true; g.ziel = null;
      tween(0.7, function (k) {
        rutsche(g, von, nach, k, false);
        if (k >= 1) { g.sichtbar = false; g.schildAn = false; zeigeBlock(b, true); }
      });
    }
  }
  function handTick() {
    Object.keys(hand).forEach(function (k) {
      var f = hand[k];
      if (!f.ziel || f.imBlock) return;
      f.pos.lerp(f.ziel, 0.15);
      var gew = view && view.auswahl === f.n;
      var grund = skin.schwebe ? skin.schwebe + Math.sin(zeit * 2.4 + f.n) * 0.05 : 0;
      f.hop = grund + (gew ? Math.abs(Math.sin(zeit * 5)) * 0.18 + 0.05 : 0);
      f.wackel = gew ? Math.sin(zeit * 10) * 0.12 : Math.sin(zeit * 2 + f.n) * 0.03;
    });
  }

  // ======================================================================
  // Abläufe (Zeitleiste)
  // ======================================================================
  function ease(k) { k = clamp(k, 0, 1); return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }
  function tween(d, fn, verz) { tweens.push({ t0: zeit + (verz || 0), d: d, fn: fn }); }
  function tweenTick() {
    for (var i = tweens.length - 1; i >= 0; i--) {
      var t = tweens[i];
      if (zeit < t.t0) continue;
      var k = Math.min(1, (zeit - t.t0) / t.d);
      t.fn(k);
      if (k >= 1) tweens.splice(i, 1);
    }
  }
  var planZug = null;   // Zug, zu dem neu geplante Aufträge gehören
  function auftrag(d, start, tick, ende) { auftraege.push({ d: d, start: start, tick: tick, ende: ende, zug: planZug }); }
  function auftragTick() {
    if (!aktuell && auftraege.length) {
      aktuell = auftraege.shift(); aktuell.t0 = zeit;
      if (aktuell.start) aktuell.start();
    }
    if (!aktuell) return;
    var k = Math.min(1, (zeit - aktuell.t0) / aktuell.d);
    if (aktuell.tick) aktuell.tick(k);
    if (k >= 1) {
      var a = aktuell; aktuell = null;
      if (a.ende) a.ende();
      if (!auftraege.length) {
        abgleich();
        var st = view && view.st;
        if (st && st.teil === "waehlen") { gezeigt.durchgang = st.durchgang + ":" + st.zugNr; kameraAuto("basis"); }
      }
    }
  }
  // Rutschen/Laufen von A nach B: Bauchrutscher bei langen Wegen, Hüpfer bei kurzen
  function rutsche(f, von, nach, k, bauch) {
    var e = ease(k), weit = von.distanceTo(nach), art = (skin && skin.bewegung) || "rutschen";
    f.pos.lerpVectors(von, nach, e);
    if (Math.hypot(nach.x - von.x, nach.z - von.z) > 0.05) f.dreh = Math.atan2(nach.x - von.x, nach.z - von.z);
    if (art === "fliegen") {            // Bienen: Bogen durch die Luft, leicht nach vorn geneigt, Flügelzittern
      f.pos.y += Math.sin(k * PI) * Math.min(3, 0.6 + weit * 0.18);
      f.neig = Math.sin(k * PI) * 0.35; f.hop = 0; f.wackel = Math.sin(zeit * 40) * 0.06;
    } else if (art === "schweben") {    // Roboter/Container: gleitet, kippt in Fahrtrichtung
      f.pos.y += Math.sin(k * PI) * Math.min(1.6, 0.3 + weit * 0.08);
      f.neig = Math.sin(k * PI) * 0.22; f.hop = 0; f.wackel = Math.sin(zeit * 3) * 0.05;
    } else if (art === "huepfen") {     // Klötze: viele kleine Sprünge
      f.hop = Math.abs(Math.sin(k * PI * Math.max(1, Math.round(weit * 1.1)))) * 0.45;
      f.neig = 0; f.wackel = Math.sin(k * PI * Math.max(1, Math.round(weit * 1.1))) * 0.15;
    } else if (bauch !== false && weit > 3) {
      var liegen = Math.min(1, Math.min(k, 1 - k) * 6);
      f.neig = liegen * 1.25; f.hop = 0.05 * liegen;
      f.pos.y += Math.sin(k * PI) * 0.6 * (1 - liegen) + liegen * 0.1;
    } else {
      f.hop = Math.abs(Math.sin(k * PI * Math.max(1, Math.round(weit * 1.5)))) * 0.28;
      f.neig = 0;
    }
    if (k >= 1) { f.neig = 0; f.hop = 0; f.wackel = 0; }
  }
  function schauZur(f, ziel) { f.dreh = Math.atan2(ziel.x - f.pos.x, ziel.z - f.pos.z); }
  function aufReihe(f, r, p) {
    f.ruhe = platzWelt(r, p);
    f.pos.copy(f.ruhe); f.inReihe = true;
    f.dreh = skin && skin.blick ? skin.blick(r, p) : skin && skin.blickInReihe != null ? skin.blickInReihe : -PI / 2 + (r % 2 ? 0.08 : -0.08);
  }

  function planeZug(st) {
    var A = st.aufdeck;
    if (!A) return;
    var neuerZug = A.zug !== gezeigt.zug;
    planZug = A.zug;
    var ab = neuerZug ? 0 : gezeigt.schritte;
    if (neuerZug) {
      gezeigt.zug = A.zug; gezeigt.schritte = 0;
      var vorher = A.vorher, karten = A.karten.slice();
      auftrag(L.TAKT.aufdecken, function () {
        setzeReihen(vorher);
        klang("aufdecken");
        aufgedeckt = {};
        karten.forEach(function (k, i) {
          var b = basisVon(k.id); if (!b) return;
          zeigeBlock(b, false);
          if (hand[k.n]) { entferne(hand[k.n]); delete hand[k.n]; }
          var f = neueFigur(k.n);
          f.pos.copy(startWelt(b)); f.skala = 0.01; f.dreh = -b.winkel - PI / 2;
          aufgedeckt[k.id] = f;
          tween(0.55, function (q) { f.skala = ease(q) * (1 + Math.sin(q * PI) * 0.25); }, i * 0.05);
        });
        kameraAuto("mitte");
      });
    }
    var schritte = A.schritte.slice(ab);
    gezeigt.schritte = A.schritte.length;
    schritte.forEach(function (s) { planeSchritt(s); });
    if (st.teil !== "reihe" && (neuerZug || schritte.length)) {
      var genommen = {};
      A.schritte.forEach(function (s) { if (s.art !== "lege") genommen[s.id] = 1; });
      auftrag(L.TAKT.rest, function () {
        basen.forEach(function (b) { if (!genommen[b.id] && A.karten.some(function (k) { return k.id === b.id; })) animiere(b, "jubel", 1.6); });
        klang("jubel");
      });
    }
  }
  function planeSchritt(s) {
    var d = L.TAKT[s.art] || 1;
    var f, von, b;
    if (s.art === "lege") {
      auftrag(d, function () {
        f = aufgedeckt[s.id] || neueFigur(s.n); von = f.pos.clone();
      }, function (k) {
        rutsche(f, von, platzWelt(s.reihe, s.platz), k);
      }, function () {
        aufReihe(f, s.reihe, s.platz);
        anzeige.reihen[s.reihe][s.platz] = f;
        klang("lande");
        spritzer(f.pos, 6, 0.7);
        gefahrAbgleich();
      });
      return;
    }
    // Überlauf / Nehmen: Reihe wandert auf den Strafhaufen
    var weg = [], phase = 0, sinkStart = s.art === "ueberlauf" ? 0.3 : 0.28;
    auftrag(d, function () {
      f = aufgedeckt[s.id] || neueFigur(s.n); von = f.pos.clone();
      b = basisVon(s.id); weg = anzeige.reihen[s.reihe].slice(); phase = 0;
    }, function (k) {
      var vor = s.art === "ueberlauf" ? platzWelt(s.reihe, 5) : vorReihe(s.reihe);
      if (k < sinkStart) { rutsche(f, von, vor, k / sinkStart); return; }
      if (phase === 0) {
        phase = 1;
        f.pos.copy(vor); f.neig = 0; f.hop = 0;
        klang(s.art === "ueberlauf" ? "bruch" : "aerger");
        if (b) { animiere(b, "aerger", 1.1); }
        spritzer(platzWelt(s.reihe, 3), 30, 1.8);
        weg.forEach(function (w) { w.von = w.pos.clone(); w.inReihe = false; });
        f.vorY = vor.y;
      }
      var kb = (k - sinkStart) / (0.8 - sinkStart);   // Bruch + Wanderung
      if (k < 0.8) {
        reihen[s.reihe].brechen(Math.min(1, kb * 1.6));
        var ziel = b ? haufenWelt(b) : new THREE.Vector3();
        weg.forEach(function (w, i) {
          var kk = clamp(kb * 1.3 - i * 0.07, 0, 1);
          rutsche(w, w.von, ziel, kk);
          if (kk >= 1 && w.sichtbar) { w.sichtbar = false; w.schildAn = false; }
        });
        if (s.art === "ueberlauf") f.pos.y = f.vorY - Math.min(1, kb * 1.6) * (skin.sinkt == null ? 0.15 : skin.sinkt) + Math.sin(zeit * 6) * 0.03;
        if (b && kb > 0.15 && b.anim.art !== "schleppen") animiere(b, "schleppen", (0.8 - sinkStart) * d * 0.9);
        return;
      }
      if (phase === 1) {
        phase = 2;
        weg.forEach(entferne);
        anzeige.reihen[s.reihe] = [];
        if (b) { b.punkte += s.punkte; haufenDirty = true; spritzer(haufenWelt(b), 10, 0.8); }
        von = f.pos.clone();
      }
      var kh = (k - 0.8) / 0.2;
      reihen[s.reihe].brechen(1 - ease(kh));
      rutsche(f, von, platzWelt(s.reihe, 0), kh, false);
    }, function () {
      reihen[s.reihe].brechen(0);
      aufReihe(f, s.reihe, 0);
      anzeige.reihen[s.reihe] = [f];
      gefahrAbgleich();
    });
  }
  function gefahrAbgleich() {
    reihen.forEach(function (r, i) { r.gefahr(anzeige.reihen[i].length >= L.PLAETZE ? 1 : 0); });
  }
  // Reihen hart auf einen Stand setzen
  function setzeReihen(liste) {
    for (var r = 0; r < L.REIHEN; r++) {
      var soll = liste[r] || [], ist = anzeige.reihen[r];
      var gleich = soll.length === ist.length && soll.every(function (n, i) { return ist[i] && ist[i].n === n; });
      if (gleich) continue;
      ist.forEach(entferne);
      anzeige.reihen[r] = soll.map(function (n, p) {
        var f = neueFigur(n);
        aufReihe(f, r, p);
        f.skala = 0.01;
        tween(0.4, function (k) { f.skala = ease(k); }, p * 0.05);
        return f;
      });
    }
    gefahrAbgleich();
  }
  // Ruhezustand: alles wie im Stand
  function abgleich() {
    if (!view || aktuell || auftraege.length) return;
    var st = view.st;
    if (!st || st.teil !== "reihe") {
      Object.keys(aufgedeckt).forEach(function (id) {
        var f = aufgedeckt[id];
        if (!anzeige.reihen.some(function (r) { return r.indexOf(f) >= 0; })) entferne(f);
      });
      aufgedeckt = {};
    }
    if (!st) return;
    setzeReihen(st.reihen || []);
    basen.forEach(function (b) {
      var p = st.spieler.find(function (x) { return x.id === b.id; });
      if (p && b.punkte !== p.punkte) { b.punkte = p.punkte; haufenDirty = true; }
    });
  }

  // ======================================================================
  // Kamera (Maus + Touch): drehen, zoomen, verschieben, zurück zur Basis
  // ======================================================================
  var ziel = { t: new THREE.Vector3(), dist: 18, az: 0, el: 0.5 };   // gewünscht
  var kam = { t: new THREE.Vector3(), dist: 18, az: 0, el: 0.5 };    // aktuell (gedämpft)
  var letzteEingabe = -99, kulisse = true;
  function setzeKamera(t, pos) {
    var off = pos.clone().sub(t);
    ziel.t.copy(t); ziel.dist = off.length();
    ziel.az = Math.atan2(off.x, off.z); ziel.el = Math.asin(clamp(off.y / ziel.dist, -1, 1));
    // kürzester Weg beim Drehen
    while (ziel.az - kam.az > PI) ziel.az -= 2 * PI;
    while (ziel.az - kam.az < -PI) ziel.az += 2 * PI;
  }
  function zurBasis() {
    var b = view && basisVon(view.ich);
    if (!b) { uebersicht(); return; }
    var hoch = canvas && canvas.clientHeight > canvas.clientWidth;
    setzeKamera(lokalNachWelt(b, 0, 0.2, hoch ? 3.6 : 4.4), lokalNachWelt(b, 0, hoch ? 5.2 : 3.7, hoch ? -6.2 : -4.9));
  }
  function uebersicht() {
    var b = view && basisVon(view.ich), a = b ? b.winkel : PI / 2;
    var hoch = canvas && canvas.clientHeight > canvas.clientWidth;
    var d = hoch ? 15 : 11.5;
    setzeKamera(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * d * 0.62, d * (hoch ? 1.05 : 0.95), Math.sin(a) * d * 0.62));
  }
  function kameraAuto(art) {
    if (zeit - letzteEingabe < 6) return;
    if (art === "mitte") uebersicht(); else zurBasis();
  }
  function kameraTick(dt) {
    var a = 1 - Math.pow(0.0025, dt);
    if (kulisse) ziel.az += dt * 0.06;
    ziel.el = clamp(ziel.el, 0.12, 1.45);
    ziel.dist = clamp(ziel.dist, 4, radius * 3.2);
    var lim = radius + 6;
    if (ziel.t.length() > lim) ziel.t.setLength(lim);
    kam.t.lerp(ziel.t, a); kam.dist = lerp(kam.dist, ziel.dist, a);
    kam.az = lerp(kam.az, ziel.az, a); kam.el = lerp(kam.el, ziel.el, a);
    var h = kam.dist * Math.cos(kam.el);
    camera.position.set(kam.t.x + h * Math.sin(kam.az), kam.t.y + kam.dist * Math.sin(kam.el), kam.t.z + h * Math.cos(kam.az));
    if (camera.position.y < 0.6) camera.position.y = 0.6;
    camera.lookAt(kam.t);
  }
  function kameraEingabe() {
    var zeiger = {}, start = null, zweiAlt = null;
    function anzahl() { return Object.keys(zeiger).length; }
    function mitte() { var ks = Object.keys(zeiger), x = 0, y = 0; ks.forEach(function (k) { x += zeiger[k].x; y += zeiger[k].y; }); return { x: x / ks.length, y: y / ks.length }; }
    function abstand() { var ks = Object.keys(zeiger); var a = zeiger[ks[0]], b = zeiger[ks[1]]; return Math.hypot(a.x - b.x, a.y - b.y); }
    function schieben(dx, dy) {
      var s = ziel.dist * 0.0016;
      var vor = new THREE.Vector3(Math.sin(ziel.az), 0, Math.cos(ziel.az)), rechts = new THREE.Vector3(vor.z, 0, -vor.x);
      ziel.t.addScaledVector(rechts, dx * s).addScaledVector(vor, -dy * s);
    }
    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    canvas.addEventListener("pointerdown", function (e) {
      canvas.setPointerCapture(e.pointerId);
      zeiger[e.pointerId] = { x: e.clientX, y: e.clientY, knopf: e.button, shift: e.shiftKey };
      if (anzahl() === 1) start = { x: e.clientX, y: e.clientY, t: performance.now() };
      else { start = null; zweiAlt = { d: abstand(), m: mitte() }; }
    });
    canvas.addEventListener("pointermove", function (e) {
      var z = zeiger[e.pointerId]; if (!z) return;
      var dx = e.clientX - z.x, dy = e.clientY - z.y;
      z.x = e.clientX; z.y = e.clientY;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
      letzteEingabe = zeit; kulisse = false;
      if (anzahl() >= 2) {
        var d = abstand(), m = mitte();
        if (zweiAlt) {
          ziel.dist *= zweiAlt.d / Math.max(1, d);
          schieben(-(m.x - zweiAlt.m.x), -(m.y - zweiAlt.m.y));
        }
        zweiAlt = { d: d, m: m };
        return;
      }
      if (z.knopf === 2 || z.shift) { schieben(-dx, -dy); return; }
      ziel.az -= dx * 0.006;
      ziel.el += dy * 0.004;
    });
    function los(e) {
      var z = zeiger[e.pointerId];
      if (z && start && anzahl() === 1 && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8 && performance.now() - start.t < 500) tippen(e);
      delete zeiger[e.pointerId];
      zweiAlt = anzahl() >= 2 ? { d: abstand(), m: mitte() } : null;
      if (!anzahl()) start = null;
    }
    canvas.addEventListener("pointerup", los);
    canvas.addEventListener("pointercancel", function (e) { delete zeiger[e.pointerId]; start = null; zweiAlt = null; });
    canvas.addEventListener("wheel", function (e) {
      e.preventDefault(); letzteEingabe = zeit; kulisse = false;
      ziel.dist *= Math.pow(1.0015, e.deltaY);
    }, { passive: false });
    window.addEventListener("keydown", function (e) {
      if (!view || !view.st || /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) return;
      var k = e.key, schritt = 0.12;
      if (k === "ArrowLeft") ziel.az += schritt; else if (k === "ArrowRight") ziel.az -= schritt;
      else if (k === "ArrowUp") ziel.el += 0.08; else if (k === "ArrowDown") ziel.el -= 0.08;
      else if (k === "+" || k === "=") ziel.dist *= 0.88; else if (k === "-") ziel.dist *= 1.14;
      else return;
      letzteEingabe = zeit; e.preventDefault();
    });
  }

  // Antippen: eigene Figur wählen oder Reihe wählen
  var ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function tippen(e) {
    if (!view || !view.st) return;
    var r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    // eigene Figuren (Abstand Strahl ↔ Figurmitte), Schild zählt mit
    var best = null, bestT = Infinity, H = skin.figurHoehe;
    Object.keys(hand).forEach(function (k) {
      var f = hand[k]; if (f.imBlock || !f.sichtbar) return;
      [f.pos.clone().add(new THREE.Vector3(0, H * 0.5, 0)), f.schild ? f.schild.position : null].forEach(function (p, i) {
        if (!p) return;
        var d = ray.ray.distanceToPoint(p), t = ray.ray.origin.distanceTo(p);
        if (d < (i ? 0.38 : 0.42) && t < bestT) { best = f; bestT = t; }
      });
    });
    if (best && view.onFigur) { view.onFigur(best.n); return; }
    // Reihen (Ebene auf Höhe der Schollen)
    if (view.reihenWahl) {
      var bestR = -1, bestD = 0.85;
      for (var ri = 0; ri < L.REIHEN; ri++) for (var pi = 0; pi < 6; pi++) {
        var d = ray.ray.distanceToPoint(platzWelt(ri, pi).add(new THREE.Vector3(0, H * 0.4, 0)));
        if (d < bestD) { bestD = d; bestR = ri; }
      }
      if (bestR >= 0 && view.onReihe) view.onReihe(bestR);
    }
  }

  // ======================================================================
  // Klang
  // ======================================================================
  var musikObj = null, musikAn = false, windZeit = 0;
  function klang(name, opt) {
    var S = window.BrettStudioSound, url = skin && skin.klang && skin.klang[name];
    if (S && url) S.play(url, opt || {});
  }
  function musik(an) {
    musikAn = !!an;
    var S = window.BrettStudioSound, url = skin && skin.klang && skin.klang.musik;
    if (!S || !url) return;
    if (an && !musikObj) S.load(url).then(function (m) { musikObj = m; if (musikAn) m.play({ fade: 2, volume: 0.6 }); }).catch(function () {});
    else if (an && musikObj) musikObj.play({ fade: 2, volume: 0.6 });
    else if (!an && musikObj) musikObj.stop({ fade: 1.5 });
  }

  // ======================================================================
  // Synchronisieren mit dem Spielstand
  // ======================================================================
  var basenSig = "";
  function sync(v) {
    if (!scene) return;
    view = v;
    var st = v.st;
    var gewSkin = (st && st.skin) || v.skin || "pinguine";
    var n = st ? st.spieler.length : 0;
    if (gewSkin !== skinId || (st && basisRadius(n) !== radius) || (!st && weltN !== 0)) {
      baueWelt(gewSkin, st ? n : 0);
      basenSig = ""; gezeigt = { zug: null, schritte: 0, durchgang: null }; ersteSync = true; hand = {};
    }
    if (!st) {
      kulisse = true;
      if (!anzeige.reihen[0].length) setzeReihen([[7, 18, 23], [41, 44], [66, 70, 75, 81, 90], [99]]);
      if (basen.length) { baueBasen([], null); basenSig = ""; }
      if (zeit - letzteEingabe > 2) setzeKamera(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.sin(ziel.az) * 13, 9.5, Math.cos(ziel.az) * 13));
      if (markierung) markierung.visible = false;
      return;
    }
    if (kulisse) { kulisse = false; }
    var sig = st.spieler.map(function (p) { return p.id + ":" + (p.fig || "") + ":" + (p.bot ? 1 : 0); }).join(",") + "|" + v.ich;
    if (sig !== basenSig) {
      basenSig = sig;
      baueBasen(st.spieler.map(function (p, i) { return { id: p.id, fig: p.fig, bot: p.bot, farbe: farbeVon(i) }; }), v.ich);
      Object.keys(hand).forEach(function (k) { entferne(hand[k]); }); hand = {};
      haufenDirty = true;
      zurBasis();
    }
    // Namensschilder + Status
    basen.forEach(function (b) {
      var p = st.spieler.find(function (x) { return x.id === b.id; });
      if (!p) return;
      setzeSchild(b, (p.bot ? "🤖 " : "") + p.name + (p.id === v.ich ? " •" : ""), (skin.zeichen || "❄") + " " + p.punkte);
      var art = "";
      if (st.teil === "waehlen") art = st.wahl && st.wahl[p.id] != null ? "ok" : "denkt";
      else if (st.teil === "reihe" && st.warteAuf === p.id) art = "frage";
      setzeStatus(b, art);
      var hatBlock = st.teil === "waehlen" && st.wahl && st.wahl[p.id] != null;
      var aufdeckenKommt = st.aufdeck && st.aufdeck.zug !== gezeigt.zug && !ersteSync;
      if (aufdeckenKommt) return;   // Blöcke räumt das Aufdecken selbst ab
      if (b.id !== v.ich) zeigeBlock(b, hatBlock, ersteSync);
      else if (!hatBlock && b.block) zeigeBlock(b, false);
    });
    if (ersteSync) {
      // Einstieg (Neuladen/Beitritt): nichts nachspielen, nur den Stand zeigen
      ersteSync = false;
      gezeigt.zug = st.aufdeck ? st.aufdeck.zug : null;
      gezeigt.schritte = st.aufdeck ? st.aufdeck.schritte.length : 0;
      setzeReihen(st.reihen);
      basen.forEach(function (b) { var p = st.spieler.find(function (x) { return x.id === b.id; }); b.punkte = p ? p.punkte : 0; });
      haufenDirty = true;
      var meine = basisVon(v.ich);
      if (meine && st.wahl && st.wahl[v.ich] != null) zeigeBlock(meine, true, true);
    } else {
      planeZug(st);
    }
    handAbgleich(st, v.ich);
    if (st.teil === "waehlen" && !aktuell && !auftraege.length && gezeigt.durchgang !== st.durchgang + ":" + st.zugNr) {
      gezeigt.durchgang = st.durchgang + ":" + st.zugNr;
      kameraAuto("basis");
    }
    zeichneVerdeckt(st, v.ich);
    abgleich();
  }

  // Zielmarkierung für die ausgewählte Figur
  function markierungTick() {
    if (!markierung) return;
    var st = view && view.st, n = view && view.auswahl;
    if (!st || n == null || view.hilfe === false || aktuell || auftraege.length || st.teil !== "waehlen") { markierung.visible = false; return; }
    var r = L.zielReihe(st.reihen, n), U = markierung.userData;
    if (r < 0) { markierung.visible = false; return; }
    var voll = st.reihen[r].length >= L.PLAETZE;
    var p = platzWelt(r, voll ? 5 : st.reihen[r].length);
    markierung.visible = true;
    markierung.position.set(p.x, p.y + 0.03 + Math.sin(zeit * 3) * 0.02, p.z);
    var farbe = voll ? 0xff3b30 : 0x3cff9a;
    U.ring.material.color.setHex(farbe); U.strahl.material.color.setHex(farbe);
    U.ring.scale.setScalar(1 + Math.sin(zeit * 6) * 0.1);
  }

  // ======================================================================
  // Schleife
  // ======================================================================
  function tick() {
    requestAnimationFrame(tick);
    if (!canvas || document.hidden) { uhr.getDelta(); return; }
    var roh = uhr.getDelta(), dt = Math.min(0.1, roh);
    // Hinkt die Animation dem Stand hinterher (langsames Gerät, Tab war im Hintergrund), schneller nachspielen
    // Rückstand = der Host ist schon beim nächsten Zug, oder es warten Schritte aus mehr als einem Zug.
    var erster = aktuell || auftraege[0], letzter = auftraege[auftraege.length - 1];
    var hinten = view && view.st && erster && ((view.st.teil === "waehlen") || (letzter && letzter.zug !== erster.zug));
    if (hinten) dt = Math.min(0.25, roh) * (1.6 + auftraege.length * 0.3);
    zeit += dt;
    tweenTick(); auftragTick(); handTick();
    if (umgebung && umgebung.update) umgebung.update(zeit, dt);
    reihen.forEach(function (r) { r.update(zeit); });
    anzeige.reihen.forEach(function (reihe, ri) {
      reihe.forEach(function (f) {
        if (!f || !f.ruhe || f.neig !== 0 || aktuell) return;
        var schweb = skin.schwebe ? Math.sin(zeit * 2.4 + f.n) * 0.06 : Math.sin(zeit * 0.9 + ri) * 0.025;
        f.pos.y = f.ruhe.y + schweb; f.wackel = Math.sin(zeit * 2.2 + f.n) * 0.04;
      });
    });
    basen.forEach(function (b) {
      meepleTick(b); if (b.bau.update) b.bau.update(zeit); if (b.block) b.block.rotation.y += dt * 0.4;
      if (b.schild && b.schildGroesse) {   // weit weg: Schild größer, damit Name und Punkte lesbar bleiben
        var f = clamp(camera.position.distanceTo(b.schild.getWorldPosition(_v)) / 12, 1, 2.4);
        b.schild.scale.copy(b.schildGroesse).multiplyScalar(f);
      }
    });
    partikelTick(dt); markierungTick(); zeichneHaufen();
    if (view && view.st && zeit > windZeit) { windZeit = zeit + 8 + Math.random() * 9; klang("wind", { volume: 0.35 }); }
    kameraTick(dt);
    zeichneFiguren();
    renderer.render(scene, camera);
  }
  function groesse() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 62 : 48;
    camera.updateProjectionMatrix();
  }
  function mount(cv) {
    canvas = cv;
    renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: !HANDY || devicePixelRatio < 2, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, HANDY ? 1.6 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(48, 1, 0.1, 400);
    new ResizeObserver(groesse).observe(cv);
    groesse();
    kameraEingabe();
    baueWelt("pinguine", 0);
    sync({ st: null });
    kam.t.copy(ziel.t); kam.dist = ziel.dist; kam.az = ziel.az; kam.el = ziel.el;
    tick();
  }

  window.Sixth3D = {
    mount: mount, sync: sync, musik: musik, klang: klang,
    zurBasis: function () { letzteEingabe = -99; zurBasis(); },
    uebersicht: function () { letzteEingabe = -99; uebersicht(); },
    beschaeftigt: function () { return !!(aktuell || auftraege.length); },
    figurenBilder: function (o) { return T.figurenBilder(o); },
    figuren: T.figuren, farbe: farbeVon,
    _intern: function () { return { figuren: figuren.length, basen: basen.length, auftraege: auftraege.length, aktuell: !!aktuell, anzeige: anzeige.reihen.map(function (r) { return r.map(function (f) { return f.n; }); }) }; }
  };
  var cvEl = document.getElementById("welt3d");
  if (cvEl) {
    try { mount(cvEl); window.dispatchEvent(new CustomEvent("sixth3d-ready")); }
    catch (e) { console.warn("[sixth-straw] 3D nicht verfügbar:", e); window.Sixth3D = null; window.dispatchEvent(new CustomEvent("sixth3d-fehlt")); }
  }
})();
