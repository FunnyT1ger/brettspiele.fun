/* Tessera — Skin „Märchenwald“. Aufbau wie skins/insel.js (Felder dort erklärt).
   Kein Wasser: die Plättchen liegen auf Waldboden, ringsum ein Saum aus Tannen (extra),
   Glühwürmchen schweben über der Welt. Siedlungen = Pilzdörfer, Wege = Waldpfade. */
(function (g) {
  "use strict";
  var S = g.TesseraSkins = g.TesseraSkins || {};

  function mat(T, farbe, o) { return new T.MeshStandardMaterial(Object.assign({ color: farbe, roughness: 0.85 }, o || {})); }
  function m(T, geo, material, x, y, z, rx, ry, rz) { var me = new T.Mesh(geo, material); me.position.set(x || 0, y || 0, z || 0); me.rotation.set(rx || 0, ry || 0, rz || 0); return me; }

  S.wald = {
    id: "wald",
    name: { key: "tes.skin.wald", fallback: "Märchenwald" },
    farben: { akzent: "#e8505b", grund: "#1f3a1a", logo: ["#e8505b", "#7cc35a", "#ffd36b", "#6b4a2e", "#f6a5c0"] },
    worte: {
      S: ["tes.wald.S", "Pilzdorf"], W: ["tes.wald.W", "Waldpfad"], M: ["tes.wald.M", "Zauberbaum"], L: ["tes.wald.L", "Lichtung"],
      bonus: ["tes.wald.bonus", "Sternblume"], figur: ["tes.wald.figur", "Waldwichtel"]
    },
    symbol: "🌼",
    // Plättchenbild (Hand/Stapel): kräftige Planfarben + Symbole
    plan: { L: "#86c95e", S: "#f2dcaa", W: "#9a6534", M: "#4f7a38", iconS: "🍄", iconM: "🌳" },
    welt: {
      himmel: ["#4a78b8", "#a9cfe6", "#ffe3c4"],
      nebel: { farbe: "#d8e6cc", nah: 24, fern: 85 },
      sonne: { farbe: "#ffe4b8", staerke: 2.5, richtung: [0.6, 1, -0.3] },
      himmelLicht: { oben: "#eef7dd", unten: "#3d5a2a", staerke: 1.2 },
      wasser: null,
      meeresgrund: { farbe: "#3f6a33", tiefe: -0.32 },
      voegel: { farbe: "#f6a5c0", n: 4 }
    },
    boden: {
      L: { farbe: "#86c95e", farbe2: "#66b04c", hoehe: 0 },           // Lichtung: Wiese
      Lrand: { farbe: "#4f8f3a" },                                     // Blumensaum am Dorfrand
      W: { farbe: "#9a6534", farbe2: "#86562a", hoehe: -0.05 },       // Waldpfad: festgetretene Erde
      S: { farbe: "#c9955a", farbe2: "#efdcaa", hoehe: 0.18 },        // Pilzdorf: Moos, innen Dorfplatz
      M: { farbe: "#5f8a45", farbe2: "#47703a", hoehe: 0.16 },        // Hügel des Zauberbaums
      sockel: "#6b4a2e", fuge: "#2b1d10"
    },
    modelle: {
      tanne: "../../modelle/kl-baum.glb",
      moosfels: "../../modelle/wa-deko-moosfels.glb"
    },
    bausteine: function (C) {
      var T = C.THREE, b = {};
      // Pilzhaus: Stiel mit Tür und Fenster, roter Hut mit weißen Punkten
      var ph = new T.Group(), stiel = mat(T, "#f3ead6"), hut = mat(T, "#e0403f", { flatShading: true }), punkt = mat(T, "#ffffff");
      ph.add(m(T, new T.CylinderGeometry(0.07, 0.09, 0.17, 12), stiel, 0, 0.085, 0));
      ph.add(m(T, new T.BoxGeometry(0.045, 0.07, 0.01), mat(T, "#7a4a24"), 0, 0.045, 0.085));
      ph.add(m(T, new T.CircleGeometry(0.018, 10), mat(T, "#ffd36b", { emissive: "#a0702a", emissiveIntensity: 0.4 }), 0.045, 0.12, 0.074, 0, 0.5, 0));
      var hg = new T.SphereGeometry(0.16, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); hg.scale(1, 0.7, 1);
      ph.add(m(T, hg, hut, 0, 0.16, 0));
      [[0.07, 0.24, 0.07], [-0.08, 0.235, 0.04], [0.0, 0.27, -0.05], [-0.04, 0.22, -0.11], [0.11, 0.2, -0.06]].forEach(function (p) { ph.add(m(T, new T.SphereGeometry(0.02, 6, 4), punkt, p[0], p[1], p[2])); });
      b.pilzhaus = ph;
      // kleiner Pilz
      var pz = new T.Group();
      pz.add(m(T, new T.CylinderGeometry(0.012, 0.016, 0.05, 6), stiel, 0, 0.025, 0));
      var kg = new T.SphereGeometry(0.035, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2); kg.scale(1, 0.7, 1);
      pz.add(m(T, kg, mat(T, "#f08a3c"), 0, 0.048, 0));
      b.pilz = pz;
      // Blumentupfer
      var bl = new T.Group(), farben = ["#ffd36b", "#f6a5c0", "#ffffff", "#b48cff"];
      for (var i = 0; i < 5; i++) {
        var a = i * 1.3, r = 0.03 + (i % 2) * 0.03;
        bl.add(m(T, new T.CylinderGeometry(0.004, 0.004, 0.05, 4), mat(T, "#4f8f3a"), Math.cos(a) * r, 0.025, Math.sin(a) * r));
        bl.add(m(T, new T.SphereGeometry(0.014, 6, 4), mat(T, farben[i % 4]), Math.cos(a) * r, 0.055, Math.sin(a) * r));
      }
      b.blumen = bl;
      // Busch
      var bu = new T.Mesh(new T.IcosahedronGeometry(0.09, 0), mat(T, "#4f9a3e", { flatShading: true }));
      bu.scale.set(1.2, 0.8, 1); bu.position.y = 0.05; var buG = new T.Group(); buG.add(bu); b.busch = buG;
      // Sternblume (Bonus): große leuchtende Blüte
      var sb = new T.Group(), gelb = mat(T, "#ffe066", { emissive: "#ffb800", emissiveIntensity: 0.6 });
      sb.add(m(T, new T.CylinderGeometry(0.008, 0.01, 0.14, 5), mat(T, "#3f7f2f"), 0, 0.07, 0));
      for (var j = 0; j < 5; j++) { var bb = m(T, new T.SphereGeometry(0.04, 8, 5), mat(T, "#ffffff", { emissive: "#ffe8f0", emissiveIntensity: 0.3 }), Math.cos(j * 1.2566) * 0.045, 0.15, Math.sin(j * 1.2566) * 0.045); bb.scale.set(1, 0.35, 0.6); bb.rotation.y = -j * 1.2566; sb.add(bb); }
      sb.add(m(T, new T.SphereGeometry(0.028, 8, 6), gelb, 0, 0.16, 0));
      b.sternblume = sb;
      // Glühwürmchen-Licht (Belebung fertiger Pilzdörfer)
      var li = new T.Mesh(new T.SphereGeometry(0.022, 8, 6), new T.MeshBasicMaterial({ color: "#fff27a" }));
      li.position.set(0.05, 0.3, 0.05); b.licht = li;
      // Karren (fährt auf fertigen Pfaden, Wichtel fahren mit), vorne = +z
      var ka = new T.Group(), holz = mat(T, "#9a6a3a"), dunkel = mat(T, "#5a3a1c");
      ka.add(m(T, new T.BoxGeometry(0.46, 0.14, 0.62), holz, 0, 0.26, 0));
      ka.add(m(T, new T.BoxGeometry(0.5, 0.03, 0.66), dunkel, 0, 0.34, 0));
      [-0.27, 0.27].forEach(function (x) { ka.add(m(T, new T.CylinderGeometry(0.17, 0.17, 0.05, 12), dunkel, x, 0.17, -0.05, 0, 0, Math.PI / 2)); });
      ka.add(m(T, new T.BoxGeometry(0.04, 0.04, 0.4), dunkel, -0.12, 0.2, 0.45));
      ka.add(m(T, new T.BoxGeometry(0.04, 0.04, 0.4), dunkel, 0.12, 0.2, 0.45));
      // gezogen von einer Schnecke
      var sn = new T.Group();
      var haus = new T.Mesh(new T.TorusGeometry(0.1, 0.06, 8, 16), mat(T, "#d9884a")); haus.position.y = 0.17; sn.add(haus);
      var koerper = new T.Mesh(new T.CapsuleGeometry(0.05, 0.25, 4, 8), mat(T, "#c7d98a")); koerper.rotation.x = Math.PI / 2; koerper.position.set(0, 0.05, 0.05); sn.add(koerper);
      sn.position.z = 0.75; ka.add(sn);
      b.karren = ka;
      return b;
    },
    kapazitaet: { blumen: 900, tanne: 900 },
    deko: [
      { art: "pilzhaus", wo: "S", n: [1, 3], skala: [0.85, 1.2], abstand: 0.2 },
      { art: "pilz", wo: "Srand", n: [1, 3], skala: [0.8, 1.4], abstand: 0.1 },
      { art: "tanne", wo: "Srand", n: [0, 2], skala: [0.4, 0.6], abstand: 0.18 },
      { art: "tanne", wo: "L", n: [1, 3], skala: [0.35, 0.65], abstand: 0.26 },
      { art: "blumen", wo: "L", n: [1, 3], skala: [0.8, 1.3], abstand: 0.15 },
      { art: "blumen", wo: "Lrand", n: [1, 2], skala: [0.8, 1.2], abstand: 0.12 },
      { art: "busch", wo: "Wrand", n: [1, 2], skala: [0.7, 1.1], abstand: 0.2 },
      { art: "moosfels", wo: "L", n: [0, 1], skala: [0.12, 0.2], abstand: 0.25 }
    ],
    wahrzeichen: function (C) {
      var T = C.THREE, gr = new T.Group();
      var rinde = mat(T, "#7a5232", { flatShading: true }), laub = mat(T, "#3f9a52", { flatShading: true });
      var stamm = new T.Mesh(new T.CylinderGeometry(0.08, 0.17, 0.6, 9), rinde); stamm.position.y = 0.46; stamm.rotation.z = 0.08; gr.add(stamm);
      [[0, 0.95, 0, 0.36], [0.22, 0.82, 0.08, 0.24], [-0.2, 0.86, -0.06, 0.26], [0.04, 1.18, -0.05, 0.22]].forEach(function (p) {
        var k = new T.Mesh(new T.IcosahedronGeometry(p[3], 1), laub); k.position.set(p[0], p[1], p[2]); gr.add(k);
      });
      // Tür im Stamm
      gr.add(m(T, new T.CircleGeometry(0.05, 10, 0, Math.PI), mat(T, "#4a2c14"), 0, 0.2, 0.158));
      // leuchtende Früchte
      var fruchtMat = new T.MeshStandardMaterial({ color: "#ffd0f0", emissive: "#ff7ad6", emissiveIntensity: 0.2 });
      var fr = [[0.3, 0.9, 0.2], [-0.25, 1.0, 0.2], [0.1, 1.2, 0.25], [-0.1, 0.8, 0.33], [0.25, 1.1, -0.2]];
      fr.forEach(function (p) { gr.add(m(T, new T.SphereGeometry(0.04, 8, 6), fruchtMat, p[0], p[1], p[2])); });
      // Funkenkreis — erst wenn der Baum „fertig“ ist
      var funken = new T.Group(); funken.position.y = 0.9; gr.add(funken);
      var fm = new T.MeshBasicMaterial({ color: "#fff6a8", transparent: true, opacity: 0 });
      for (var i = 0; i < 10; i++) { var f = new T.Mesh(new T.SphereGeometry(0.022, 6, 4), fm); f.position.set(Math.cos(i * 0.628) * 0.55, Math.sin(i * 1.7) * 0.15, Math.sin(i * 0.628) * 0.55); funken.add(f); }
      var an = 0, ziel = 0;
      gr.belebe = function (j) { ziel = j ? 1 : 0; };
      gr.update = function (zeit, dt) {
        an += (ziel - an) * Math.min(1, dt * 2);
        funken.rotation.y = zeit * 0.6;
        fm.opacity = 0.9 * an;
        fruchtMat.emissiveIntensity = 0.2 + an * (1.6 + Math.sin(zeit * 2) * 0.4);
      };
      return gr;
    },
    belebung: { licht: "licht", haus: "pilzhaus", fahrzeug: "karren", fahrzeugSkala: 0.3 },
    buehne: { rand: "#6b4a2e", mitte: "#86c95e", deko: [
      { art: "tanne", x: -1.7, z: -0.9, s: 1.3 }, { art: "pilzhaus", x: 1.6, z: -0.7, s: 2.4 }, { art: "tanne", x: -0.5, z: -1.6, s: 1 }, { art: "blumen", x: 0.8, z: -1.3, s: 2.5 }] },
    // Tannensaum ringsum und Glühwürmchen
    extra: function (C) {
      var T = C.THREE, gr = new T.Group();
      var n = C.handy ? 140 : 260;
      var stammG = new T.CylinderGeometry(0.15, 0.2, 1, 6); stammG.translate(0, 0.5, 0);
      var kroneG = new T.ConeGeometry(1, 2.6, 7); kroneG.translate(0, 2.3, 0);
      var stammI = new T.InstancedMesh(stammG, mat(T, "#5a3a1c"), n), kroneI = new T.InstancedMesh(kroneG, mat(T, "#2f6b3a", { flatShading: true }), n);
      var mm = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), p = new T.Vector3(), c = new T.Color();
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 40, s = 0.9 + Math.random() * 1.3;
        p.set(Math.cos(a) * r, -0.32, Math.sin(a) * r); sc.set(s, s * (0.9 + Math.random() * 0.4), s);
        mm.compose(p, q, sc); stammI.setMatrixAt(i, mm); kroneI.setMatrixAt(i, mm);
        kroneI.setColorAt(i, c.setHSL(0.3 + Math.random() * 0.06, 0.45, 0.22 + Math.random() * 0.1));
      }
      gr.add(stammI, kroneI);
      var gw = C.handy ? 40 : 80, gp = new Float32Array(gw * 3), basis = [];
      for (var k = 0; k < gw; k++) basis.push([Math.random() * 2 - 1, Math.random() * 2 - 1, 0.4 + Math.random() * 1.6, Math.random() * 6]);
      var gg = new T.BufferGeometry(); gg.setAttribute("position", new T.BufferAttribute(gp, 3));
      var gm = new T.PointsMaterial({ color: "#fff27a", size: 5, sizeAttenuation: false, transparent: true, opacity: 0.85, depthWrite: false });
      var punkte = new T.Points(gg, gm); punkte.frustumCulled = false; gr.add(punkte);
      gr.update = function (zeit, dt, U) {
        var R = 9;
        for (var k = 0; k < gw; k++) {
          var b = basis[k];
          gp[k * 3] = U.mitte.x + b[0] * R + Math.sin(zeit * 0.4 + b[3]) * 0.8;
          gp[k * 3 + 1] = b[2] + Math.sin(zeit * 0.9 + b[3] * 2) * 0.25;
          gp[k * 3 + 2] = U.mitte.z + b[1] * R + Math.cos(zeit * 0.35 + b[3]) * 0.8;
        }
        gg.attributes.position.needsUpdate = true;
        gm.opacity = 0.55 + Math.sin(zeit * 3) * 0.3;
        punkte.visible = U.mosaik < 0.8;
      };
      return gr;
    },
    figur: {
      haltung: { S: "stehen", M: "stehen", W: "fahrzeug", L: "stehen" },
      // Lichtung: Picknickdecke unter den Füßen
      requisit: { L: function (C) {
        var T = C.THREE, gr = new T.Group();
        gr.add(m(T, new T.BoxGeometry(0.42, 0.01, 0.42), mat(T, "#e0403f"), 0, 0.005, 0));
        [-0.105, 0.105].forEach(function (d) { gr.add(m(T, new T.BoxGeometry(0.42, 0.012, 0.05), mat(T, "#ffffff"), 0, 0.006, d)); gr.add(m(T, new T.BoxGeometry(0.05, 0.012, 0.42), mat(T, "#ffffff"), d, 0.006, 0)); });
        gr.add(m(T, new T.BoxGeometry(0.1, 0.07, 0.07), mat(T, "#b07a3a"), 0.15, 0.04, 0.14));
        return gr;
      } },
      fahrzeugSkala: 0.3, fahrzeugDreh: 0, fahrzeugY: 0,
      // Zipfelmütze mit Bommel
      accessoire: function (C) {
        var T = C.THREE, gr = new T.Group(), rot = mat(T, "#d8343a");
        var kegel = new T.Mesh(new T.ConeGeometry(0.13, 0.3, 14), rot); kegel.position.set(0, 0.12, -0.02); kegel.rotation.x = -0.25; gr.add(kegel);
        var krempe = new T.Mesh(new T.TorusGeometry(0.12, 0.025, 6, 18), mat(T, "#ffffff")); krempe.rotation.x = Math.PI / 2; krempe.position.y = -0.02; gr.add(krempe);
        gr.add(m(T, new T.SphereGeometry(0.035, 8, 6), mat(T, "#ffffff"), 0, 0.26, -0.09));
        return gr;
      }
    },
    klang: {
      legen: "sounds/mw-legen", figur: "sounds/is-figur", wertung: "sounds/is-wertung", fehler: "sounds/is-fehler",
      welle: "sounds/mw-wind", moewe: "sounds/mw-vogel", musik: "sounds/mw-musik", ende: "sounds/is-ende"
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
