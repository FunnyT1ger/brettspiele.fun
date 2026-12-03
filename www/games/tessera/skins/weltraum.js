/* Tessera — Skin „Weltraumkolonie“. Aufbau wie skins/insel.js (Felder dort erklärt).
   Kein Wasser: die Plättchen liegen als Schollen auf einer dunklen Planetenoberfläche,
   darüber Sternenhimmel mit Ringplanet (extra). Wege = leuchtende Transitbahnen. */
(function (g) {
  "use strict";
  var S = g.TesseraSkins = g.TesseraSkins || {};

  function mat(T, farbe, o) { return new T.MeshStandardMaterial(Object.assign({ color: farbe, roughness: 0.7 }, o || {})); }
  function m(T, geo, material, x, y, z, rx, ry, rz) { var me = new T.Mesh(geo, material); me.position.set(x || 0, y || 0, z || 0); me.rotation.set(rx || 0, ry || 0, rz || 0); return me; }

  S.weltraum = {
    id: "weltraum",
    name: { key: "tes.skin.weltraum", fallback: "Weltraumkolonie" },
    farben: { akzent: "#9b7bff", grund: "#140c33", logo: ["#9b7bff", "#29e3ff", "#ff6bd6", "#3b3350", "#c9d4ff"] },
    worte: {
      S: ["tes.weltraum.S", "Kuppelstadt"], W: ["tes.weltraum.W", "Transitbahn"], M: ["tes.weltraum.M", "Observatorium"], L: ["tes.weltraum.L", "Kraterfeld"],
      bonus: ["tes.weltraum.bonus", "Energiekristall"], figur: ["tes.weltraum.figur", "Kolonist"]
    },
    symbol: "💎",
    // Plättchenbild (Hand/Stapel): kräftige Planfarben + Symbole
    plan: { L: "#8f84a8", S: "#eef1f8", W: "#2fe6ff", M: "#5d5674", iconS: "🏙️", iconM: "🔭" },
    welt: {
      himmel: ["#04020c", "#140c33", "#3b2a6e"],
      nebel: { farbe: "#241a48", nah: 30, fern: 115 },
      sonne: { farbe: "#efe8ff", staerke: 2.4, richtung: [-0.5, 1, 0.45] },
      himmelLicht: { oben: "#a99cff", unten: "#2a1838", staerke: 1.15 },
      wasser: null,
      meeresgrund: { farbe: "#2c2340", tiefe: -0.42 },
      voegel: false
    },
    boden: {
      L: { farbe: "#8f84a8", farbe2: "#71698d", hoehe: 0 },          // Kraterfeld: violetter Regolith
      Lrand: { farbe: "#5a4f78" },                                    // heller Staub rund um die Kuppeln
      W: { farbe: "#2fe6ff", farbe2: "#19b3e0", hoehe: -0.05 },       // Transitbahn: leuchtende Rinne
      S: { farbe: "#d9deea", farbe2: "#7fd9a8", hoehe: 0.16 },        // Kuppelstadt: Metallplatten, innen Gewächshaus-Grün
      M: { farbe: "#5d5674", farbe2: "#443e58", hoehe: 0.2 },         // Basaltplateau des Observatoriums
      sockel: "#4a4060", fuge: "#120a24"
    },
    modelle: {},
    bausteine: function (C) {
      var T = C.THREE, b = {};
      // Wohnkuppel: Ring, Glaskuppel, Schleuse
      var k = new T.Group();
      k.add(m(T, new T.CylinderGeometry(0.15, 0.16, 0.04, 16), mat(T, "#c9cfdc", { metalness: 0.5 }), 0, 0.02, 0));
      k.add(m(T, new T.SphereGeometry(0.14, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(T, "#bfefff", { transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0.3, emissive: "#3aa7c8", emissiveIntensity: 0.25 }), 0, 0.04, 0));
      k.add(m(T, new T.SphereGeometry(0.05, 8, 6), mat(T, "#6fd38f"), 0, 0.06, 0));
      k.add(m(T, new T.BoxGeometry(0.06, 0.06, 0.08), mat(T, "#9aa3b8", { metalness: 0.5 }), 0, 0.05, 0.15));
      b.kuppel = k;
      // Wohnmodul: liegender Zylinder mit Fensterband
      var md = new T.Group();
      md.add(m(T, new T.CylinderGeometry(0.06, 0.06, 0.22, 12), mat(T, "#e6e9f2", { metalness: 0.4 }), 0, 0.07, 0, 0, 0, Math.PI / 2));
      md.add(m(T, new T.CylinderGeometry(0.062, 0.062, 0.05, 12), mat(T, "#ff6bd6", { emissive: "#ff6bd6", emissiveIntensity: 0.4 }), 0, 0.07, 0, 0, 0, Math.PI / 2));
      md.add(m(T, new T.BoxGeometry(0.03, 0.03, 0.03), mat(T, "#666"), -0.08, 0.015, 0));
      md.add(m(T, new T.BoxGeometry(0.03, 0.03, 0.03), mat(T, "#666"), 0.08, 0.015, 0));
      b.modul = md;
      // Solarpaneel auf Stelze
      var so = new T.Group();
      so.add(m(T, new T.CylinderGeometry(0.008, 0.008, 0.12, 5), mat(T, "#888"), 0, 0.06, 0));
      so.add(m(T, new T.BoxGeometry(0.2, 0.01, 0.12), mat(T, "#2a3c8f", { metalness: 0.6, roughness: 0.3, emissive: "#1a2a6a", emissiveIntensity: 0.3 }), 0, 0.125, 0, -0.5, 0, 0));
      b.solar = so;
      // Felsbrocken
      var fe = new T.Mesh(new T.DodecahedronGeometry(0.08, 0), mat(T, "#5a5270", { flatShading: true, roughness: 0.95 }));
      fe.scale.set(1, 0.55, 0.85); fe.position.y = 0.02;
      b.fels = fe;
      // Kraterrand (flacher Ring)
      var kr = new T.Mesh(new T.TorusGeometry(0.16, 0.035, 6, 18), mat(T, "#a196bd", { flatShading: true }));
      kr.rotation.x = -Math.PI / 2; kr.scale.set(1, 1, 0.45);
      var krG = new T.Group(); krG.add(kr); b.krater = krG;
      // Energiekristall (Bonus)
      var kris = new T.Group(), km = mat(T, "#c58bff", { emissive: "#9b4dff", emissiveIntensity: 0.9, roughness: 0.2, flatShading: true, transparent: true, opacity: 0.9 });
      [[0, 0.16, 0, 0], [0.05, 0.1, 0.02, 0.5], [-0.045, 0.09, -0.02, -0.45]].forEach(function (p) { kris.add(m(T, new T.OctahedronGeometry(0.06, 0), km, p[0], p[1], p[2], 0, 0, p[3])); });
      kris.children[0].scale.set(0.8, 2, 0.8);
      b.kristall = kris;
      // Positionslicht (Belebung fertiger Kuppelstädte)
      var li = new T.Mesh(new T.SphereGeometry(0.025, 8, 6), new T.MeshBasicMaterial({ color: "#7dfcff" }));
      li.position.y = 0.2; b.licht = li;
      // Rover (fährt auf fertigen Bahnen und trägt Kolonisten), vorne = +z
      var ro = new T.Group(), rk = mat(T, "#f0f2f8", { metalness: 0.4 }), rad = mat(T, "#2b2b35");
      ro.add(m(T, new T.BoxGeometry(0.5, 0.16, 0.8), rk, 0, 0.26, 0));
      ro.add(m(T, new T.BoxGeometry(0.42, 0.14, 0.32), mat(T, "#7dfcff", { transparent: true, opacity: 0.6, emissive: "#29e3ff", emissiveIntensity: 0.4 }), 0, 0.41, 0.18));
      [[-0.29, 0.28], [0.29, 0.28], [-0.29, -0.28], [0.29, -0.28]].forEach(function (p) { ro.add(m(T, new T.CylinderGeometry(0.12, 0.12, 0.1, 12), rad, p[0], 0.12, p[1], 0, 0, Math.PI / 2)); });
      ro.add(m(T, new T.CylinderGeometry(0.01, 0.01, 0.3, 5), mat(T, "#999"), -0.18, 0.5, -0.3));
      ro.add(m(T, new T.ConeGeometry(0.09, 0.05, 10, 1, true), mat(T, "#ddd", { side: T.DoubleSide }), -0.18, 0.66, -0.3, Math.PI, 0, 0));
      b.rover = ro;
      return b;
    },
    kapazitaet: { fels: 900 },
    deko: [
      { art: "kuppel", wo: "S", n: [1, 2], skala: [0.9, 1.25], abstand: 0.22 },
      { art: "modul", wo: "S", n: [0, 2], skala: [0.9, 1.1], abstand: 0.18 },
      { art: "solar", wo: "Srand", n: [1, 2], skala: [0.85, 1.1], abstand: 0.16 },
      { art: "krater", wo: "L", n: [0, 2], skala: [0.7, 1.5], abstand: 0.35, flach: true },
      { art: "fels", wo: "L", n: [1, 3], skala: [0.6, 1.4], abstand: 0.18 },
      { art: "fels", wo: "Wrand", n: [0, 2], skala: [0.5, 0.9], abstand: 0.2 },
      { art: "solar", wo: "Lrand", n: [0, 1], skala: [0.8, 1], abstand: 0.2 }
    ],
    wahrzeichen: function (C) {
      var T = C.THREE, gr = new T.Group();
      var hell = mat(T, "#e9ecf5", { metalness: 0.45, roughness: 0.4 }), dunkel = mat(T, "#3a3550");
      gr.add(m(T, new T.CylinderGeometry(0.26, 0.3, 0.22, 20), hell, 0, 0.31, 0));
      gr.add(m(T, new T.CylinderGeometry(0.31, 0.31, 0.03, 20), dunkel, 0, 0.43, 0));
      var dreher = new T.Group(); dreher.position.y = 0.44; gr.add(dreher);
      dreher.add(m(T, new T.SphereGeometry(0.25, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hell, 0, 0, 0));
      dreher.add(m(T, new T.BoxGeometry(0.07, 0.2, 0.3), dunkel, 0, 0.16, 0.08, -0.5, 0, 0));
      var rohr = m(T, new T.CylinderGeometry(0.045, 0.06, 0.42, 12), mat(T, "#bfc7da", { metalness: 0.6 }), 0, 0.24, 0.18, -0.9, 0, 0);
      dreher.add(rohr);
      var glasMat = new T.MeshBasicMaterial({ color: "#9b7bff", transparent: true, opacity: 0 });
      var strahl = new T.Mesh(new T.CylinderGeometry(0.03, 0.12, 3.2, 10, 1, true), glasMat);
      strahl.position.set(0, 1.85, 0.95); strahl.rotation.x = -0.9 + Math.PI; dreher.add(strahl);
      var lampe = new T.Mesh(new T.SphereGeometry(0.035, 8, 6), new T.MeshStandardMaterial({ color: "#ff3b6b", emissive: "#ff3b6b", emissiveIntensity: 0.3 }));
      lampe.position.y = 0.72; gr.add(lampe);
      var an = 0, ziel = 0;
      gr.belebe = function (j) { ziel = j ? 1 : 0; };
      gr.update = function (zeit, dt) {
        an += (ziel - an) * Math.min(1, dt * 2);
        dreher.rotation.y = zeit * 0.25;
        glasMat.opacity = 0.22 * an;
        lampe.material.emissiveIntensity = 0.3 + an * (Math.sin(zeit * 5) > 0.3 ? 2.5 : 0.2);
      };
      return gr;
    },
    belebung: { licht: "licht", haus: "kuppel", fahrzeug: "rover", fahrzeugSkala: 0.32 },
    buehne: { rand: "#5d5674", mitte: "#8f84a8", deko: [
      { art: "kuppel", x: -1.6, z: -0.8, s: 2.2 }, { art: "modul", x: 1.7, z: -0.7, s: 2 }, { art: "solar", x: -0.5, z: -1.5, s: 1.8 }, { art: "kristall", x: 1.2, z: -1.4, s: 1.6 }] },
    // Sternenhimmel, Ringplanet und kreisende Satelliten
    extra: function (C) {
      var T = C.THREE, gr = new T.Group();
      var n = C.handy ? 500 : 1100, pos = new Float32Array(n * 3);
      for (var i = 0; i < n; i++) {
        var th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 0.92 + 0.08), r = 160;
        pos[i * 3] = Math.cos(th) * Math.sin(ph) * r; pos[i * 3 + 1] = Math.cos(ph) * r * 0.9 + 4; pos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * r;
      }
      var sg = new T.BufferGeometry(); sg.setAttribute("position", new T.BufferAttribute(pos, 3));
      var sterne = new T.Points(sg, new T.PointsMaterial({ color: "#ffffff", size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9 }));
      gr.add(sterne);
      var planet = new T.Group();
      planet.add(new T.Mesh(new T.SphereGeometry(14, 32, 16), new T.MeshStandardMaterial({ color: "#ff8fb3", emissive: "#5a2050", emissiveIntensity: 0.6, roughness: 0.9, fog: false })));
      var ring = new T.Mesh(new T.RingGeometry(18, 27, 48), new T.MeshBasicMaterial({ color: "#ffd9a0", transparent: true, opacity: 0.5, side: T.DoubleSide, fog: false }));
      ring.rotation.x = -1.2; planet.add(ring);
      planet.position.set(-70, 45, -110); gr.add(planet);
      var mond = new T.Mesh(new T.SphereGeometry(4, 20, 10), new T.MeshStandardMaterial({ color: "#c9d4ff", emissive: "#303a60", emissiveIntensity: 0.5, fog: false }));
      mond.position.set(80, 30, -90); gr.add(mond);
      var sats = [];
      for (var s = 0; s < 3; s++) {
        var sat = new T.Group();
        sat.add(m(T, new T.BoxGeometry(0.25, 0.25, 0.4), mat(T, "#e9ecf5", { metalness: 0.5 })));
        sat.add(m(T, new T.BoxGeometry(1.1, 0.02, 0.3), mat(T, "#2a3c8f", { emissive: "#1a2a6a", emissiveIntensity: 0.4 })));
        var bl = new T.Mesh(new T.SphereGeometry(0.05, 6, 4), new T.MeshBasicMaterial({ color: "#ff3b6b" })); bl.position.y = 0.18; sat.add(bl);
        sat.scale.setScalar(0.7); sat.userData = { r: 14 + s * 5, h: 3.5 + s * 1.2, w: 0.05 + s * 0.02, p: s * 2.1, bl: bl };
        gr.add(sat); sats.push(sat);
      }
      gr.update = function (zeit, dt, U) {
        sterne.rotation.y = zeit * 0.004;
        planet.rotation.y = zeit * 0.01;
        sats.forEach(function (sat) {
          var u = sat.userData, a = zeit * u.w + u.p;
          sat.position.set(U.mitte.x + Math.cos(a) * u.r, u.h, U.mitte.z + Math.sin(a) * u.r);
          sat.rotation.y = -a; u.bl.visible = Math.sin(zeit * 4 + u.p) > 0.5;
          sat.visible = U.mosaik < 0.8;
        });
      };
      return gr;
    },
    figur: {
      haltung: { S: "stehen", M: "stehen", W: "fahrzeug", L: "stehen" },
      // Kraterfeld: Fähnchen in Spielerfarbe neben der Figur (Claim abgesteckt)
      requisit: { L: function (C, farbe) {
        var T = C.THREE, gr = new T.Group();
        gr.add(m(T, new T.CylinderGeometry(0.008, 0.008, 0.5, 5), mat(T, "#dfe4f0", { metalness: 0.6 }), 0.2, 0.25, 0));
        gr.add(m(T, new T.BoxGeometry(0.16, 0.1, 0.005), mat(T, farbe, { emissive: farbe, emissiveIntensity: 0.3, side: T.DoubleSide }), 0.28, 0.44, 0));
        return gr;
      } },
      fahrzeugSkala: 0.3, fahrzeugDreh: 0, fahrzeugY: 0,
      // Funk-Headset: Bügel über den Kopf, Antenne mit Leuchtspitze
      accessoire: function (C) {
        var T = C.THREE, gr = new T.Group(), metall = mat(T, "#dfe4f0", { metalness: 0.6, roughness: 0.3 });
        var buegel = new T.Mesh(new T.TorusGeometry(0.14, 0.014, 6, 20, Math.PI), metall); buegel.position.y = -0.1; gr.add(buegel);
        [-1, 1].forEach(function (s) { gr.add(m(T, new T.CylinderGeometry(0.045, 0.045, 0.03, 12), mat(T, "#9b7bff"), s * 0.145, -0.11, 0, 0, 0, Math.PI / 2)); });
        gr.add(m(T, new T.CylinderGeometry(0.006, 0.006, 0.14, 5), metall, 0.15, 0.0, 0));
        gr.add(m(T, new T.SphereGeometry(0.022, 8, 6), new T.MeshStandardMaterial({ color: "#29e3ff", emissive: "#29e3ff", emissiveIntensity: 1 }), 0.15, 0.075, 0));
        return gr;
      }
    },
    klang: {
      legen: "sounds/ws-legen", figur: "sounds/is-figur", wertung: "sounds/is-wertung", fehler: "sounds/is-fehler",
      welle: "sounds/ws-summen", moewe: "sounds/ws-funk", musik: "sounds/ws-musik", ende: "sounds/is-ende"
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
