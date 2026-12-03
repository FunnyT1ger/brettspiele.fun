/* Sixth Straw — gemeinsame Bausteine für Skins (Himmel, Licht, Boden, Streifen, Instanzen).
   Wird vor den Skin-Dateien geladen: SixthSkins._h. Alle Funktionen bekommen den ctx aus welt3d.js. */
(function (g) {
  "use strict";
  var S = g.SixthSkins = g.SixthSkins || {};
  var H = S._h = {};

  // Himmel als Farbverlauf (oben → unten) und Nebel in der Horizontfarbe
  H.himmel = function (ctx, stopps, nebel, nah, fern) {
    var THREE = ctx.THREE, cv = document.createElement("canvas"); cv.width = 16; cv.height = 256;
    var c = cv.getContext("2d"), gr = c.createLinearGradient(0, 0, 0, 256);
    stopps.forEach(function (s) { gr.addColorStop(s[0], s[1]); });
    c.fillStyle = gr; c.fillRect(0, 0, 16, 256);
    var t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    ctx.scene.background = t;
    ctx.scene.fog = new THREE.Fog(nebel, ctx.radius * (nah || 2.6), ctx.radius * (fern || 7.5));
  };
  // Himmelslicht + Sonne mit Schatten über der ganzen Spielfläche
  H.licht = function (ctx, o) {
    var THREE = ctx.THREE, R = ctx.radius;
    ctx.scene.add(new THREE.HemisphereLight(o.oben, o.unten, o.hemi == null ? 1.4 : o.hemi));
    var sonne = new THREE.DirectionalLight(o.sonne, o.staerke == null ? 2.4 : o.staerke);
    var p = o.pos || [0.9, 1.6, 0.6];
    sonne.position.set(R * p[0], R * p[1], R * p[2]);
    sonne.castShadow = true;
    var sh = sonne.shadow, w = R + 6, gr = ctx.handy ? 1024 : 2048;
    sh.mapSize.set(gr, gr);
    sh.camera.left = -w; sh.camera.right = w; sh.camera.top = w; sh.camera.bottom = -w;
    sh.camera.near = 1; sh.camera.far = R * 5; sh.bias = -0.0008; sh.normalBias = 0.02;
    ctx.scene.add(sonne);
    return sonne;
  };
  // Boden: flach im Spielbereich, Hügel draußen. hoehe(x, z, r) darf eigene Formen liefern.
  H.boden = function (ctx, o) {
    var THREE = ctx.THREE, R = ctx.radius, groesse = R * 14, seg = ctx.handy ? 70 : 110;
    var geo = new THREE.PlaneGeometry(groesse, groesse, seg, seg);
    geo.rotateX(-Math.PI / 2);
    var pos = geo.attributes.position, farben = o.farbeVon ? new Float32Array(pos.count * 3) : null, col = new THREE.Color();
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z), y;
      if (o.hoehe) y = o.hoehe(x, z, r);
      else if (r > R + 7) {
        var k = Math.min(1, (r - R - 7) / (R * 1.5)), h = o.huegel == null ? 1 : o.huegel;
        y = h * k * (2.2 + Math.sin(x * 0.11) * 2.4 + Math.cos(z * 0.09 + 1) * 2.1 + Math.sin((x + z) * 0.05) * 3);
      } else y = Math.sin(x * 0.6) * Math.cos(z * 0.5) * 0.04;
      pos.setY(i, y);
      if (farben) { o.farbeVon(x, z, r, y, col); farben[i * 3] = col.r; farben[i * 3 + 1] = col.g; farben[i * 3 + 2] = col.b; }
    }
    geo.computeVertexNormals();
    if (farben) geo.setAttribute("color", new THREE.BufferAttribute(farben, 3));
    var m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: farben ? 0xffffff : o.farbe, vertexColors: !!farben,
      roughness: o.rau == null ? 0.92 : o.rau, metalness: o.metall || 0, flatShading: !!o.kantig }));
    m.receiveShadow = true;
    ctx.scene.add(m);
    return m;
  };
  // Rot-weiße (oder andere) Schrägstreifen, optional rund ausgeschnitten
  H.streifen = function (a, b, rund) {
    return function (c, w, h) {
      c.fillStyle = a; c.fillRect(0, 0, w, h);
      c.strokeStyle = b; c.lineWidth = w / 10;
      for (var i = -w; i < w * 2; i += w / 4) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + w, h); c.stroke(); }
      if (rund) { c.globalCompositeOperation = "destination-in"; c.beginPath(); c.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); c.fill(); }
    };
  };
  // Viele gleiche Dinge in einem Aufruf: liste [{x, y, z, s (oder sx/sy/sz), ry, farbe}]
  H.instanzen = function (ctx, geo, mat, liste, schatten) {
    var THREE = ctx.THREE, im = new THREE.InstancedMesh(geo, mat, Math.max(1, liste.length));
    var m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    liste.forEach(function (p, i) {
      e.set(p.rx || 0, p.ry || 0, p.rz || 0); q.setFromEuler(e);
      s.set(p.sx || p.s || 1, p.sy || p.s || 1, p.sz || p.s || 1);
      m.compose(v.set(p.x, p.y || 0, p.z), q, s);
      im.setMatrixAt(i, m);
      if (p.farbe != null) im.setColorAt(i, new THREE.Color(p.farbe));
    });
    im.count = liste.length;
    if (schatten !== false) { im.castShadow = true; im.receiveShadow = true; }
    ctx.scene.add(im);
    return im;
  };
  // Zufall mit Startwert (gleiche Welt bei jedem Laden)
  H.zufall = function (seed) {
    var s = seed || 1;
    return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  };
  // Punkte im Ring um die Mitte, die den Basen (Radius R ± frei) ausweichen
  H.streu = function (ctx, anzahl, rMin, rMax, seed, frei) {
    var rnd = H.zufall(seed), out = [], R = ctx.radius, f = frei == null ? 4.8 : frei, versuche = 0;
    while (out.length < anzahl && versuche++ < anzahl * 20) {
      var a = rnd() * Math.PI * 2, r = rMin + Math.sqrt(rnd()) * (rMax - rMin);
      if (Math.abs(r - R) < f) continue;
      out.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, r: r, a: a, z1: rnd(), z2: rnd(), z3: rnd() });
    }
    return out;
  };
  // Leuchtschrift/Zahl auf einer Fläche (Reihennummer)
  H.nummer = function (ctx, n, farbe, groesse) {
    var THREE = ctx.THREE;
    var m = new THREE.Mesh(new THREE.PlaneGeometry(groesse || 0.5, groesse || 0.5),
      new THREE.MeshBasicMaterial({ map: ctx.zahlTextur(n, farbe), transparent: true, depthWrite: false }));
    return m;
  };
})(window);
