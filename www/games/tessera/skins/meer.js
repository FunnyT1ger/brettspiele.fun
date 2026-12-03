/* Tessera — Skin „Unterwasser“. Aufbau wie skins/insel.js (Felder dort erklärt).
   Die ganze Welt liegt unter Wasser: kein Wasserspiegel, dafür dichter blauer Nebel,
   Lichtstrahlen von oben, aufsteigende Blasen, Fischschwärme und Seetang (extra).
   Siedlungen = Korallenstädte, Wege = Strömungen, Wahrzeichen = Riesenmuschel. */
(function (g) {
  "use strict";
  var S = g.TesseraSkins = g.TesseraSkins || {};

  function mat(T, farbe, o) { return new T.MeshStandardMaterial(Object.assign({ color: farbe, roughness: 0.75 }, o || {})); }
  function m(T, geo, material, x, y, z, rx, ry, rz) { var me = new T.Mesh(geo, material); me.position.set(x || 0, y || 0, z || 0); me.rotation.set(rx || 0, ry || 0, rz || 0); return me; }

  S.meer = {
    id: "meer",
    name: { key: "tes.skin.meer", fallback: "Unterwasser" },
    farben: { akzent: "#ff8a6b", grund: "#05304a", logo: ["#ff8a6b", "#2fb6c8", "#ffd36b", "#0b4f7a", "#c86bff"] },
    worte: {
      S: ["tes.meer.S", "Korallenstadt"], W: ["tes.meer.W", "Strömung"], M: ["tes.meer.M", "Riesenmuschel"], L: ["tes.meer.L", "Seegraswiese"],
      bonus: ["tes.meer.bonus", "Seestern"], figur: ["tes.meer.figur", "Taucher"]
    },
    symbol: "⭐",
    // Plättchenbild (Hand/Stapel): kräftige Planfarben + Symbole
    plan: { L: "#d9c792", S: "#ff7f8f", W: "#2c7fb0", M: "#8a7aa6", iconS: "🐠", iconM: "🐚" },
    welt: {
      himmel: ["#5fd0e8", "#0d6a92", "#073a5a"],       // oben hell (Wasseroberfläche), zur Tiefe dunkel
      nebel: { farbe: "#0a4d6e", nah: 30, fern: 95 },
      sonne: { farbe: "#c8f4ff", staerke: 1.8, richtung: [0.3, 1, 0.25] },
      himmelLicht: { oben: "#8fdcf5", unten: "#0a3048", staerke: 1.15 },
      wasser: null,
      meeresgrund: { farbe: "#3f6a6e", tiefe: -0.36 },
      voegel: false
    },
    boden: {
      L: { farbe: "#cdb985", farbe2: "#a9a565", hoehe: 0 },           // Seegraswiese: Sand mit grünen Flecken
      Lrand: { farbe: "#9c8a5c" },                                     // rosa Korallensand am Stadtrand
      W: { farbe: "#2a74a8", farbe2: "#2066a0", hoehe: -0.08 },       // Strömung: tiefe, bläuliche Rinne
      S: { farbe: "#ff6f86", farbe2: "#ffa57a", hoehe: 0.19 },        // Korallenstadt: rosa Riff, innen goldener Platz
      M: { farbe: "#7d6f96", farbe2: "#5f5478", hoehe: 0.17 },        // Felssockel der Muschel
      sockel: "#a7925f", fuge: "#04263a"
    },
    modelle: {
      koralle: "../../modelle/wa-deko-koralle.glb"
    },
    bausteine: function (C) {
      var T = C.THREE, b = {};
      // Korallenturm: gestapelte Kugeln mit runden Fenstern
      var kt = new T.Group(), rosa = mat(T, "#ff8fa3", { flatShading: true }), orange = mat(T, "#ffb36b", { flatShading: true }), fenster = mat(T, "#fff2b0", { emissive: "#ffcf5a", emissiveIntensity: 0.5 });
      kt.add(m(T, new T.SphereGeometry(0.11, 10, 7), rosa, 0, 0.08, 0));
      kt.add(m(T, new T.SphereGeometry(0.08, 10, 7), orange, 0.02, 0.2, 0.01));
      kt.add(m(T, new T.SphereGeometry(0.05, 10, 7), rosa, -0.01, 0.29, 0));
      kt.add(m(T, new T.CircleGeometry(0.022, 10), fenster, 0, 0.09, 0.108));
      kt.add(m(T, new T.CircleGeometry(0.016, 10), fenster, 0.04, 0.21, 0.07, 0, 0.5, 0));
      b.korallenturm = kt;
      // Seegras: Bündel schmaler Halme
      var sg = new T.Group(), gruen = mat(T, "#3f9a5a", { side: T.DoubleSide });
      for (var i = 0; i < 5; i++) { var h = new T.Mesh(new T.ConeGeometry(0.012, 0.2 + (i % 3) * 0.06, 4), gruen); h.position.set(Math.cos(i * 1.3) * 0.03, 0.1 + (i % 3) * 0.03, Math.sin(i * 1.3) * 0.03); h.rotation.z = (i - 2) * 0.12; sg.add(h); }
      b.seegras = sg;
      // Muschel
      var mu = new T.Mesh(new T.SphereGeometry(0.05, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat(T, "#f6e0d0", { flatShading: true }));
      mu.scale.set(1, 0.45, 0.9); var muG = new T.Group(); muG.add(mu); b.muschel = muG;
      // Stein
      var st = new T.Mesh(new T.DodecahedronGeometry(0.07, 0), mat(T, "#7a8a96", { flatShading: true }));
      st.scale.set(1, 0.6, 0.9); st.position.y = 0.02; b.stein = st;
      // Seestern (Bonus)
      var form = new T.Shape();
      for (var k = 0; k < 10; k++) { var r = k % 2 ? 0.035 : 0.09, a = k * Math.PI / 5; if (k) form.lineTo(Math.cos(a) * r, Math.sin(a) * r); else form.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      var sgeo = new T.ExtrudeGeometry(form, { depth: 0.02, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 1 });
      sgeo.rotateX(-Math.PI / 2);
      var stern = new T.Mesh(sgeo, mat(T, "#ff7a3c", { emissive: "#ff5a1a", emissiveIntensity: 0.35 })); stern.position.y = 0.02;
      var sternG = new T.Group(); sternG.add(stern); b.seestern = sternG;
      // Leuchtalge (Belebung fertiger Korallenstädte)
      var li = new T.Mesh(new T.SphereGeometry(0.024, 8, 6), new T.MeshBasicMaterial({ color: "#7dffe9" }));
      li.position.set(0, 0.34, 0); b.licht = li;
      // Mini-U-Boot (fährt Strömungen entlang, trägt Taucher), vorne = +z
      var ub = new T.Group(), gelb = mat(T, "#ffd23c", { metalness: 0.3, roughness: 0.4 });
      var rumpf = new T.Mesh(new T.CapsuleGeometry(0.2, 0.45, 6, 12), gelb); rumpf.rotation.x = Math.PI / 2; rumpf.position.y = 0.24; ub.add(rumpf);
      ub.add(m(T, new T.CylinderGeometry(0.1, 0.12, 0.12, 12), gelb, 0, 0.47, 0.02));
      ub.add(m(T, new T.CircleGeometry(0.08, 14), mat(T, "#9fe6ff", { emissive: "#3aa7c8", emissiveIntensity: 0.4 }), 0, 0.26, 0.43));
      [-1, 1].forEach(function (s) { ub.add(m(T, new T.CircleGeometry(0.05, 12), mat(T, "#9fe6ff"), s * 0.201, 0.26, 0.05, 0, s * Math.PI / 2, 0)); });
      var prop = new T.Group(); prop.position.set(0, 0.24, -0.46);
      prop.add(m(T, new T.BoxGeometry(0.3, 0.05, 0.015), mat(T, "#555")), m(T, new T.BoxGeometry(0.05, 0.3, 0.015), mat(T, "#555")));
      ub.add(prop);
      b.uboot = ub;
      return b;
    },
    kapazitaet: { seegras: 1200, koralle: 900 },
    deko: [
      { art: "korallenturm", wo: "S", n: [1, 3], skala: [0.85, 1.25], abstand: 0.2 },
      { art: "koralle", wo: "Srand", n: [1, 3], skala: [0.12, 0.2], abstand: 0.12 },
      { art: "seegras", wo: "L", n: [2, 4], skala: [0.8, 1.4], abstand: 0.14 },
      { art: "koralle", wo: "Lrand", n: [0, 2], skala: [0.1, 0.16], abstand: 0.14 },
      { art: "muschel", wo: "L", n: [0, 2], skala: [0.8, 1.3], abstand: 0.2 },
      { art: "stein", wo: "Wrand", n: [1, 2], skala: [0.7, 1.2], abstand: 0.2 },
      { art: "seegras", wo: "Wrand", n: [0, 2], skala: [0.8, 1.2], abstand: 0.16 }
    ],
    wahrzeichen: function (C) {
      var T = C.THREE, gr = new T.Group();
      var schale = mat(T, "#f3c6d6", { flatShading: true, side: T.DoubleSide, roughness: 0.5 });
      // Unterschale
      var ug = new T.SphereGeometry(0.38, 16, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); ug.scale(1, 0.45, 1);
      gr.add(m(T, ug, schale, 0, 0.36, 0));
      // Oberschale (klappt auf)
      var deckel = new T.Group(); deckel.position.set(0, 0.36, -0.36); gr.add(deckel);
      var og = new T.SphereGeometry(0.38, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2); og.scale(1, 0.4, 1);
      deckel.add(m(T, og, schale, 0, 0, 0.36));
      // Rippen
      for (var i = 0; i < 7; i++) { var rp = m(T, new T.BoxGeometry(0.02, 0.02, 0.4), mat(T, "#e6a4bc"), (i - 3) * 0.09, 0.12, 0.38, 0.25, (i - 3) * 0.18, 0); deckel.add(rp); }
      var perleMat = new T.MeshStandardMaterial({ color: "#fbf7f0", roughness: 0.15, metalness: 0.35, emissive: "#a0e8ff", emissiveIntensity: 0.1 });
      gr.add(m(T, new T.SphereGeometry(0.11, 18, 12), perleMat, 0, 0.42, 0));
      var an = 0, ziel = 0;
      gr.belebe = function (j) { ziel = j ? 1 : 0; };
      gr.update = function (zeit, dt) {
        an += (ziel - an) * Math.min(1, dt * 1.5);
        deckel.rotation.x = -(0.25 + an * 0.55 + Math.sin(zeit * 0.8) * 0.06);
        perleMat.emissiveIntensity = 0.1 + an * (1.4 + Math.sin(zeit * 2.2) * 0.3);
      };
      return gr;
    },
    belebung: { licht: "licht", haus: "korallenturm", fahrzeug: "uboot", fahrzeugSkala: 0.3 },
    buehne: { rand: "#b9a676", mitte: "#f59a86", deko: [
      { art: "koralle", x: -1.7, z: -0.9, s: 0.6 }, { art: "korallenturm", x: 1.6, z: -0.7, s: 2.4 }, { art: "seegras", x: -0.5, z: -1.6, s: 3 }, { art: "seestern", x: 0.9, z: -1.4, s: 2.5, dreh: 0.4 }] },
    // Lichtstrahlen, Blasen, Fischschwärme, Seetangwald am Rand
    extra: function (C) {
      var T = C.THREE, gr = new T.Group();
      // Seetangwald in der Ferne
      var n = C.handy ? 120 : 240, tg = new T.CylinderGeometry(0.06, 0.12, 1, 5, 4); tg.translate(0, 0.5, 0);
      var tang = new T.InstancedMesh(tg, mat(T, "#3f8a55", { flatShading: true }), n), mm = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), p = new T.Vector3(), c = new T.Color();
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, r = 26 + Math.random() * 30;
        p.set(Math.cos(a) * r, -0.36, Math.sin(a) * r); sc.set(3, 2 + Math.random() * 3, 3);
        mm.compose(p, q, sc); tang.setMatrixAt(i, mm); tang.setColorAt(i, c.setHSL(0.36 + Math.random() * 0.08, 0.5, 0.25 + Math.random() * 0.1));
      }
      gr.add(tang);
      // Lichtstrahlen von der Oberfläche
      var strahlen = [], smat = new T.MeshBasicMaterial({ color: "#dff8ff", transparent: true, opacity: 0.07, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: false });
      for (var s = 0; s < (C.handy ? 5 : 8); s++) {
        var st = new T.Mesh(new T.CylinderGeometry(0.4, 1.3, 12, 10, 1, true), smat), wa = Math.random() * Math.PI * 2, wr = 9 + Math.random() * 8;
        st.userData = { x: Math.cos(wa) * wr, z: Math.sin(wa) * wr, p: Math.random() * 6 };
        st.rotation.z = 0.25; gr.add(st); strahlen.push(st);
      }
      // Blasen
      var bn = C.handy ? 60 : 120, bp = new Float32Array(bn * 3), bb = [];
      for (var k = 0; k < bn; k++) bb.push([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 9, 0.3 + Math.random() * 0.5, Math.random() * 6]);
      var bgeo = new T.BufferGeometry(); bgeo.setAttribute("position", new T.BufferAttribute(bp, 3));
      var blasen = new T.Points(bgeo, new T.PointsMaterial({ color: "#e8fbff", size: 4, sizeAttenuation: false, transparent: true, opacity: 0.6, depthWrite: false }));
      blasen.frustumCulled = false; gr.add(blasen);
      // Fischschwärme: kleine Fische (InstancedMesh), kreisen um die Welt
      var fg = new T.ConeGeometry(0.06, 0.22, 5); fg.rotateX(Math.PI / 2);
      var fn = C.handy ? 30 : 54, fische = new T.InstancedMesh(fg, mat(T, "#ffffff", { roughness: 0.4 }), fn), fd = [];
      var fFarben = ["#ffd23c", "#ff8a6b", "#7dd3ff"];
      for (var f = 0; f < fn; f++) { var sw = f % 3; fd.push({ sw: sw, dx: (Math.random() - 0.5) * 1.2, dy: (Math.random() - 0.5) * 0.6, dz: (Math.random() - 0.5) * 1.2 }); fische.setColorAt(f, c.set(fFarben[sw])); }
      fische.frustumCulled = false; gr.add(fische);
      var fp = new T.Vector3(), fq = new T.Quaternion(), fe = new T.Euler(), eins = new T.Vector3(1, 1, 1);
      gr.update = function (zeit, dt, U) {
        strahlen.forEach(function (st) { var u = st.userData; st.position.set(U.mitte.x + u.x + Math.sin(zeit * 0.1 + u.p) * 2, 5.5, U.mitte.z + u.z); st.visible = U.mosaik < 0.4 && U.kamera.position.y - U.mitte.y < 8; });
        smat.opacity = 0.05 + Math.sin(zeit * 0.5) * 0.015;
        for (var k = 0; k < bn; k++) {
          var b = bb[k], h = (b[2] + zeit * b[3]) % 9;
          bp[k * 3] = U.mitte.x + b[0] * 10 + Math.sin(zeit * 2 + b[4]) * 0.08; bp[k * 3 + 1] = h - 0.2; bp[k * 3 + 2] = U.mitte.z + b[1] * 10;
        }
        bgeo.attributes.position.needsUpdate = true;
        for (var f = 0; f < fn; f++) {
          var d = fd[f], w = 0.18 + d.sw * 0.05, r = 7 + d.sw * 2.5, a = zeit * w * (d.sw === 1 ? -1 : 1) + d.sw * 2.1;
          fp.set(U.mitte.x + Math.cos(a) * r + d.dx, 1.6 + d.sw * 0.9 + d.dy + Math.sin(zeit + f) * 0.05, U.mitte.z + Math.sin(a) * r + d.dz);
          fe.set(0, (d.sw === 1 ? Math.PI : 0) - a, Math.sin(zeit * 8 + f) * 0.2);
          fq.setFromEuler(fe); mm.compose(fp, fq, eins); fische.setMatrixAt(f, mm);
        }
        fische.instanceMatrix.needsUpdate = true;
        fische.visible = blasen.visible = U.mosaik < 0.8;
      };
      return gr;
    },
    figur: {
      haltung: { S: "stehen", M: "stehen", W: "fahrzeug", L: "stehen" },
      // Seegraswiese: Schwimmflossen an den Füßen
      requisit: { L: function (C) {
        var T = C.THREE, gr = new T.Group(), fl = mat(T, "#2fb6c8", { side: T.DoubleSide });
        [-0.05, 0.05].forEach(function (x) { var f = new T.Mesh(new T.BoxGeometry(0.07, 0.012, 0.2), fl); f.position.set(x, 0.01, 0.09); gr.add(f); });
        return gr;
      } },
      fahrzeugSkala: 0.3, fahrzeugDreh: 0, fahrzeugY: 0,
      // Taucherbrille mit Schnorchel
      accessoire: function (C) {
        var T = C.THREE, gr = new T.Group();
        var band = new T.Mesh(new T.TorusGeometry(0.135, 0.015, 6, 22), mat(T, "#ff8a6b")); band.rotation.x = Math.PI / 2; band.position.y = -0.13; gr.add(band);
        gr.add(m(T, new T.BoxGeometry(0.16, 0.07, 0.03), mat(T, "#9fe6ff", { transparent: true, opacity: 0.7, roughness: 0.1 }), 0, -0.13, 0.13));
        var rohr = new T.Mesh(new T.CylinderGeometry(0.013, 0.013, 0.26, 6), mat(T, "#ffd23c")); rohr.position.set(0.14, -0.03, 0.02); gr.add(rohr);
        gr.add(m(T, new T.SphereGeometry(0.02, 6, 4), mat(T, "#ffd23c"), 0.14, 0.1, 0.02));
        return gr;
      }
    },
    klang: {
      legen: "sounds/uw-legen", figur: "sounds/is-figur", wertung: "sounds/is-wertung", fehler: "sounds/is-fehler",
      welle: "sounds/uw-blasen", moewe: "sounds/uw-wal", musik: "sounds/uw-musik", ende: "sounds/is-ende"
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
