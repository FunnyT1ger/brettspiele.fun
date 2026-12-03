/* Sixth Straw — Skin „Weltraum-Fracht“: Asteroid mit Landeplattform, Hangars als Basen,
   Hangartore als Sichtschutz, die Reihen sind Frachtrampen. Die Figuren sind schwebende
   Fracht-Roboter, Strafpunkte = Schrott. Überlauf: die Rampe überlädt und fliegt auseinander.
   Aufbau wie skins/pinguine.js. */
(function (g) {
  "use strict";
  var S = g.SixthSkins = g.SixthSkins || {}, H = S._h;

  S.weltraum = {
    id: "weltraum",
    name: { key: "sixth.skin.weltraum", fallback: "Weltraum-Fracht (Asteroid)" },
    akzent: "#7af0ff",
    zeichen: "⚙",
    worte: {
      figur: ["sixth.wr.figur", "Roboter"], figuren: ["sixth.wr.figuren", "Roboter"],
      strafe: ["sixth.wr.strafe", "Schrott"], reihe: ["sixth.wr.reihe", "Rampe"],
      basis: ["sixth.wr.basis", "Hangar"], ueberlauf: ["sixth.wr.ueberlauf", "Überladung!"]
    },
    klang: {
      wahl: "sounds/wr-wahl", aufdecken: "sounds/wr-aufdecken", lande: "sounds/wr-lande",
      bruch: "sounds/wr-bruch", jubel: "sounds/wr-jubel", aerger: "sounds/wr-aerger",
      wind: "sounds/wr-funk", musik: "sounds/wr-musik"
    },
    schild: {
      farben: { 1: "#e9fbff", 2: "#a9eaff", 3: "#ffe066", 5: "#ff9e3d", 7: "#ff4f6d" },
      schrift: "#071a26",
      symbol: function (c, x, y, r) {          // Zahnrad
        c.save(); c.translate(x, y);
        c.beginPath();
        for (var i = 0; i < 16; i++) { var a = i / 16 * Math.PI * 2, rr = i % 2 ? r * 0.72 : r; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        c.closePath(); c.fill();
        c.globalCompositeOperation = "destination-out"; c.beginPath(); c.arc(0, 0, r * 0.32, 0, Math.PI * 2); c.fill();
        c.restore();
      },
      symbolFarbe: "#2b4a5c"
    },
    figurHoehe: 0.6,
    schwebe: 0.22,
    bewegung: "schweben",
    sinkt: 0.05,
    hut: true,
    partikel: { bruch: 0xffa13d },

    umgebung: function (ctx) {
      var THREE = ctx.THREE, sc = ctx.scene, R = ctx.radius, W = ctx.wasser;
      H.himmel(ctx, [[0, "#02030a"], [0.55, "#0b1030"], [0.85, "#2a1a4a"], [1, "#3c2550"]], 0x120f26, 3, 9);
      H.licht(ctx, { oben: 0xb4c4ff, unten: 0x4a3d60, hemi: 1.8, sonne: 0xf1f4ff, staerke: 3.4, pos: [-0.6, 1.4, 0.7] });
      var fuell = new THREE.DirectionalLight(0xb07cff, 0.8); fuell.position.set(R, R * 0.5, R); sc.add(fuell);
      // Asteroidenboden mit Kratern
      var krater = H.streu(ctx, 30, W + 3, R * 4, 21, 5).map(function (k) { return { x: k.x, z: k.z, r: 1.5 + k.z1 * 4 }; });
      var grau = new THREE.Color(0x6d6878), dunkel = new THREE.Color(0x48445a), platte = new THREE.Color(0x3a4150);
      H.boden(ctx, { huegel: 1.6, kantig: true, rau: 0.95,
        hoehe: function (x, z, r) {
          if (r < W + 0.6) return 0;
          var y = Math.sin(x * 0.5) * Math.cos(z * 0.45) * 0.08;
          if (r > R + 7) { var k = Math.min(1, (r - R - 7) / (R * 1.5)); y += k * (2 + Math.sin(x * 0.13) * 3 + Math.cos(z * 0.1) * 2.5); }
          krater.forEach(function (c) {
            var d = Math.hypot(x - c.x, z - c.z) / c.r;
            if (d < 1.3) y += d < 1 ? -(1 - d * d) * c.r * 0.18 : (1.3 - d) * c.r * 0.25;
          });
          return y;
        },
        farbeVon: function (x, z, r, y, col) {
          if (r < W + 0.6) col.copy(platte);
          else col.copy(grau).lerp(dunkel, 0.5 + 0.5 * Math.sin(x * 0.3 + z * 0.21));
        } });
      // Landeplattform in der Mitte: Leuchtring
      var ringMat = new THREE.MeshBasicMaterial({ color: 0x46e3ff });
      var ring = new THREE.Mesh(new THREE.TorusGeometry(W + 0.3, 0.06, 6, 96), ringMat);
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.03; sc.add(ring);
      var lichter = [];
      for (var i = 0; i < 24; i++) {
        var a = i / 24 * Math.PI * 2, l = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd34d }));
        l.position.set(Math.cos(a) * (W + 0.65), 0.06, Math.sin(a) * (W + 0.65)); sc.add(l); lichter.push(l);
      }
      // Sterne
      var n = ctx.handy ? 900 : 1800, sg = new THREE.BufferGeometry(), sp = new Float32Array(n * 3), rr = R * 9;
      for (var s = 0; s < n; s++) {
        var u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, q = Math.sqrt(1 - u * u);
        sp[s * 3] = q * Math.cos(th) * rr; sp[s * 3 + 1] = Math.abs(u) * rr * 0.9 + 5; sp[s * 3 + 2] = q * Math.sin(th) * rr;
      }
      sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
      sc.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false })));
      // Planet mit Ring
      var pt = ctx.textur("planet", function (c, w, h) {
        var gr = c.createLinearGradient(0, 0, 0, h);
        ["#f4a261", "#e76f51", "#f4d58d", "#c8553d", "#f2cc8f", "#e07a5f"].forEach(function (f, i, a) { gr.addColorStop(i / (a.length - 1), f); });
        c.fillStyle = gr; c.fillRect(0, 0, w, h);
      }, 64, 256);
      var planet = new THREE.Mesh(new THREE.SphereGeometry(R * 1.6, 40, 24), new THREE.MeshStandardMaterial({ map: pt, roughness: 0.9, fog: false }));
      planet.position.set(-R * 4.5, R * 2.6, -R * 5.5);
      var pring = new THREE.Mesh(new THREE.RingGeometry(R * 2.1, R * 3.0, 64), new THREE.MeshBasicMaterial({ color: 0xe9c99a, transparent: true, opacity: 0.45, side: THREE.DoubleSide, fog: false }));
      pring.position.copy(planet.position); pring.rotation.set(1.2, 0.3, 0.2);
      sc.add(planet, pring);
      // Schwebende Brocken
      var brocken = H.streu(ctx, ctx.handy ? 10 : 18, R + 4, R * 2.8, 31, 4).map(function (b) {
        var m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4 + b.z1 * 0.9, 0), new THREE.MeshStandardMaterial({ color: 0x7b7489, flatShading: true }));
        m.position.set(b.x, 3 + b.z2 * 5, b.z); m.castShadow = true; sc.add(m);
        return { m: m, y: m.position.y, ph: b.z3 * 6 };
      });
      // Antennenmasten
      var masten = H.streu(ctx, 8, R + 5, R * 2.2, 41, 4);
      H.instanzen(ctx, new THREE.CylinderGeometry(0.08, 0.12, 5, 6).translate(0, 2.5, 0), new THREE.MeshStandardMaterial({ color: 0x9aa4b2, metalness: 0.7, roughness: 0.3 }),
        masten.map(function (p) { return { x: p.x, z: p.z }; }));
      return {
        update: function (t) {
          planet.rotation.y = t * 0.01;
          lichter.forEach(function (l, i) { l.visible = Math.floor(t * 4 + i * 0.5) % 6 !== 0; });
          brocken.forEach(function (b) { b.m.position.y = b.y + Math.sin(t * 0.5 + b.ph) * 0.4; b.m.rotation.x = t * 0.1 + b.ph; b.m.rotation.y = t * 0.07; });
        }
      };
    },

    // Fracht-Roboter: Würfelkörper, leuchtendes Visier, Antenne, Düse unten
    figur: function (ctx) {
      var THREE = ctx.THREE, m = ctx.m4, box = new THREE.BoxGeometry(1, 1, 1), kugel = new THREE.SphereGeometry(1, 12, 8);
      function b(x, y, z, sx, sy, sz) { return ctx.teil(box, m(x, y, z, 0, 0, 0, sx, sy, sz)); }
      function k(x, y, z, sx, sy, sz) { return ctx.teil(kugel, m(x, y, z, 0, 0, 0, sx, sy, sz)); }
      var duese = new THREE.ConeGeometry(0.11, 0.14, 12);
      return [
        { farbe: 0xe6ebf0, rau: 0.35, metall: 0.25, leucht: 0x223344, leuchtStaerke: 0.6, teile: [b(0, 0.3, 0, 0.42, 0.38, 0.38), k(0, 0.5, 0, 0.17, 0.11, 0.17)] },
        { farbe: 0x1b2a38, rau: 0.15, metall: 0.3, teile: [b(0, 0.34, 0.19, 0.32, 0.14, 0.02),
          ctx.teil(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5), m(0.08, 0.66, 0, 0, 0, 0.2, 1, 1, 1)), b(-0.23, 0.27, 0, 0.05, 0.2, 0.12), b(0.23, 0.27, 0, 0.05, 0.2, 0.12)] },
        { farbe: 0x46e3ff, leucht: 0x46e3ff, leuchtStaerke: 1.6, rau: 0.3, teile: [k(0.07, 0.345, 0.2, 0.04, 0.035, 0.015), k(-0.07, 0.345, 0.2, 0.04, 0.035, 0.015), k(0.1, 0.77, 0, 0.03, 0.03, 0.03)] },
        { farbe: 0xff8a2b, leucht: 0xff6a10, leuchtStaerke: 1.4, rau: 0.4, teile: [ctx.teil(duese, m(0, 0.06, 0, Math.PI, 0, 0, 1, 1, 1))] },
        { farbe: 0xffc23a, rau: 0.5, metall: 0.2, teile: [b(0, 0.115, 0, 0.43, 0.035, 0.39)] }
      ];
    },
    // Verdeckt gewählt: Frachtkapsel
    deckel: function (ctx) {
      var THREE = ctx.THREE, geo = new THREE.CapsuleGeometry(0.33, 0.3, 6, 16); geo.translate(0, 0.66, 0);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0xe8ecf2, metalness: 0.6, roughness: 0.25, emissive: 0x1a5070, emissiveIntensity: 0.4 }) };
    },
    verdeckt: function (ctx) {
      var THREE = ctx.THREE, geo = new THREE.BoxGeometry(0.4, 0.3, 0.4); geo.translate(0, 0.15, 0);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0x5b6574, metalness: 0.5, roughness: 0.4 }) };
    },
    // Schrott: verbogenes Zahnrad
    haufen: function (ctx) {
      var THREE = ctx.THREE, m = ctx.m4;
      var geo = ctx.verbinde([ctx.teil(new THREE.TorusGeometry(0.07, 0.025, 5, 8), m(0, 0, 0, Math.PI / 2, 0, 0, 1, 1, 1)),
        ctx.teil(new THREE.BoxGeometry(0.16, 0.03, 0.04), m(0.03, 0.02, 0.02, 0, 0.6, 0, 1, 1, 1))]);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0x8c939c, metalness: 0.75, roughness: 0.45 }) };
    },

    // Hangar (Halbtonne) + Hangartor als Sichtschutz, Licht in Spielerfarbe
    basis: function (ctx, hex, L) {
      var THREE = ctx.THREE, gr = new THREE.Group(), farbe = new THREE.Color(hex);
      var metall = new THREE.MeshStandardMaterial({ color: 0x8e98a6, metalness: 0.7, roughness: 0.35 });
      var dunkel = new THREE.MeshStandardMaterial({ color: 0x2a313c, metalness: 0.5, roughness: 0.5 });
      var leucht = new THREE.MeshStandardMaterial({ color: farbe, emissive: farbe, emissiveIntensity: 1.2 });
      var hangar = new THREE.Group();
      var tonne = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.6, 24, 1, false, 0, Math.PI), metall);
      tonne.rotation.x = Math.PI / 2; tonne.rotation.y = Math.PI / 2;
      var rueck = new THREE.Mesh(new THREE.CircleGeometry(1.3, 24, 0, Math.PI), metall); rueck.position.z = -1.3; rueck.rotation.y = Math.PI;
      var tor = new THREE.Mesh(new THREE.CircleGeometry(1.2, 24, 0, Math.PI), dunkel); tor.position.z = 1.31;
      var streifen = new THREE.Mesh(new THREE.TorusGeometry(1.31, 0.04, 6, 32, Math.PI), leucht); streifen.position.z = 1.3;
      hangar.add(tonne, rueck, tor, streifen);
      hangar.position.set(L.iglu.x, 0, L.iglu.z); hangar.rotation.y = L.iglu.dreh || 0;
      gr.add(hangar);

      // Hangartor: Metallwand mit Warnstreifen und Lichtleiste in Spielerfarbe
      var W = L.wand, wand = new THREE.Group();
      var platte = new THREE.Mesh(new THREE.BoxGeometry(W.b, W.h, W.t * 0.6), metall);
      platte.position.y = W.h / 2;
      var warn = new THREE.Mesh(new THREE.PlaneGeometry(W.b, 0.26), new THREE.MeshStandardMaterial({ map: ctx.textur("wr-warn", H.streifen("#ffc400", "#1d1d1d", false)) }));
      warn.position.set(0, 0.2, W.t * 0.31);
      var leiste = new THREE.Mesh(new THREE.BoxGeometry(W.b, 0.08, W.t * 0.65), leucht);
      leiste.position.y = W.h - 0.04;
      wand.add(platte, warn, leiste);
      for (var i = 1; i < 4; i++) {
        var rippe = new THREE.Mesh(new THREE.BoxGeometry(0.06, W.h, W.t * 0.7), dunkel);
        rippe.position.set(-W.b / 2 + i * W.b / 4, W.h / 2, 0); wand.add(rippe);
      }
      wand.position.set(W.x, 0, W.z);
      gr.add(wand);

      var pad = new THREE.Mesh(new THREE.CircleGeometry(L.platz, 40), new THREE.MeshStandardMaterial({ color: 0x343b47, metalness: 0.4, roughness: 0.6 }));
      pad.rotation.x = -Math.PI / 2; pad.position.y = 0.02; pad.receiveShadow = true;
      var ring = new THREE.Mesh(new THREE.RingGeometry(L.platz - 0.12, L.platz, 48), new THREE.MeshBasicMaterial({ color: farbe }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
      gr.add(pad, ring);
      gr.traverse(function (o) { if (o.isMesh && o !== pad && o !== ring) { o.castShadow = true; o.receiveShadow = true; } });
      return { gruppe: gr, update: function (t) { leucht.emissiveIntensity = 1 + Math.sin(t * 2) * 0.3; } };
    },

    // Frachtrampe: Metallbahn mit Leuchtstreifen, 5 Landefelder, das 6. rot = Überladung
    reihe: function (ctx, index) {
      var THREE = ctx.THREE, L = ctx.layout, gr = new THREE.Group(), oben = L.oben;
      var bahn = new THREE.Group();
      var koerper = new THREE.Mesh(new THREE.BoxGeometry(L.reiheLaenge, 0.3, L.reiheBreite), new THREE.MeshStandardMaterial({ color: 0x4a5462, metalness: 0.6, roughness: 0.4 }));
      koerper.position.y = oben - 0.15; koerper.castShadow = true; koerper.receiveShadow = true;
      var kanteMat = new THREE.MeshStandardMaterial({ color: 0x46e3ff, emissive: 0x46e3ff, emissiveIntensity: 1.4 });
      [-1, 1].forEach(function (s) {
        var k = new THREE.Mesh(new THREE.BoxGeometry(L.reiheLaenge, 0.04, 0.05), kanteMat);
        k.position.set(0, oben + 0.01, s * (L.reiheBreite / 2 - 0.04)); bahn.add(k);
      });
      bahn.add(koerper);
      var felder = [];
      for (var p = 0; p < 6; p++) {
        var gefahr = p === 5;
        var feld = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.36, 6),
          new THREE.MeshBasicMaterial({ color: gefahr ? 0xff3b4f : 0x46e3ff, transparent: true, opacity: gefahr ? 0.95 : 0.6 }));
        feld.rotation.x = -Math.PI / 2; feld.position.set(L.platzX(p), oben + 0.012, 0);
        bahn.add(feld); felder.push(feld);
      }
      var warn = new THREE.Mesh(new THREE.CircleGeometry(0.25, 6), new THREE.MeshBasicMaterial({ map: ctx.textur("wr-ueber", H.streifen("#1d1d1d", "#ff3b4f", true)), transparent: true }));
      warn.rotation.x = -Math.PI / 2; warn.position.set(L.platzX(5), oben + 0.011, 0); bahn.add(warn);
      var nr = H.nummer(ctx, index + 1, "#7af0ff", 0.46);
      nr.rotation.x = -Math.PI / 2; nr.position.set(-L.reiheLaenge / 2 + 0.3, oben + 0.013, 0); bahn.add(nr);
      gr.add(bahn);
      var stufe = 0, bruch = 0;
      return {
        gruppe: gr,
        gefahr: function (s) { stufe = s; },
        brechen: function (k) { bruch = k; },
        update: function (t) {
          var b = bruch, ruetteln = Math.min(1, b * 6) * (1 - b);
          bahn.position.y = -b * 0.6 + Math.sin(t * 50) * 0.04 * ruetteln;
          bahn.rotation.x = b * 0.35; bahn.rotation.z = Math.sin(t * 37) * 0.02 * ruetteln;
          kanteMat.color.setHex(b > 0.02 ? 0xff3b4f : 0x46e3ff); kanteMat.emissive.setHex(b > 0.02 ? 0xff3b4f : 0x46e3ff);
          kanteMat.emissiveIntensity = 1.2 + Math.sin(t * 3 + index) * 0.3 + b * 2;
          felder[5].material.opacity = stufe ? 0.55 + Math.sin(t * 9) * 0.45 : 0.8;
          felder[5].scale.setScalar(stufe ? 1 + Math.sin(t * 9) * 0.1 : 1);
        }
      };
    },

    // Raumhelm: Glaskugel um den Kopf, Kragen in Spielerfarbe
    accessoire: function (ctx, hex) {
      var THREE = ctx.THREE, h = new THREE.Group();
      var glas = new THREE.Mesh(new THREE.SphereGeometry(0.27, 24, 16),
        new THREE.MeshStandardMaterial({ color: 0xcfefff, transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.2, depthWrite: false }));
      var kragen = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 20), new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), metalness: 0.5, roughness: 0.3 }));
      kragen.rotation.x = Math.PI / 2; kragen.position.y = -0.2;
      h.add(glas, kragen);
      h.userData.versatz = -0.2;   // umschließt den Kopf statt obendrauf zu sitzen
      return h;
    }
  };
})(window);
