/* Sixth Straw — Skin „Pinguine“: Eislandschaft, Iglus, Eisschollen im Wasser.

   Ein Skin ist ein reines Beschreibungs-Objekt. Die 3D-Welt (welt3d.js) ruft die
   Bau-Funktionen mit einem Kontext ctx auf:
     ctx.THREE, ctx.scene, ctx.radius (Abstand der Basen), ctx.wasser (Radius der Mitte),
     ctx.teil(geo, matrix) → [geo, matrix] für ctx.verbinde([...]) (eine Geometrie daraus),
     ctx.m4(x, y, z, rx, ry, rz, sx, sy, sz) → Matrix4, ctx.layout (Reihen-/Platzmaße).
   Neue Skins: Datei nach diesem Muster anlegen, in index.html einbinden und in
   game.js unter SKINS eintragen — sonst nichts. */
(function (g) {
  "use strict";
  var S = g.SixthSkins = g.SixthSkins || {};
  // Ovale Schollen im Quadrat (2 × 2). Plätze lokal: 1–5 im Hufeisen, 6 = Mitte (Bruchkante).
  var OBEN = 0.2, SCH = { a: 2.35, b: 1.18 };
  var SLOTS = [[-1.72, 0.05], [-1.22, -0.62], [0, -0.85], [1.22, -0.62], [1.72, 0.05], [0, 0.22]];
  function mitte(r) { return [(r % 2 ? 1 : -1) * 2.62, (r < 2 ? -1 : 1) * 1.48]; }

  S.pinguine = {
    id: "pinguine",
    name: { key: "sixth.skin.pinguine", fallback: "Pinguine" },
    akzent: "#7cc8ff",
    // Wörter, die das Spiel je Skin einsetzt (i18n-Schlüssel + Fallback)
    worte: {
      figur: ["sixth.pg.figur", "Pinguin"], figuren: ["sixth.pg.figuren", "Pinguine"],
      strafe: ["sixth.pg.strafe", "Schneeflocken"], reihe: ["sixth.pg.reihe", "Scholle"],
      basis: ["sixth.pg.basis", "Iglu"], ueberlauf: ["sixth.pg.ueberlauf", "Die Scholle bricht!"]
    },
    klang: {
      wahl: "sounds/pg-wahl", aufdecken: "sounds/pg-aufdecken", lande: "sounds/pg-lande",
      bruch: "sounds/pg-bruch", jubel: "sounds/pg-jubel", aerger: "sounds/pg-aerger",
      wind: "sounds/pg-wind", musik: "sounds/pg-musik"
    },
    // Schild über jeder Figur: Grundfarbe je Strafpunktwert + Symbol
    schild: {
      farben: { 1: "#f4f9ff", 2: "#a9dcff", 3: "#ffe27a", 5: "#ffa24a", 7: "#ff5a5a" },
      schrift: "#0f2433",
      symbol: function (c, x, y, r) {          // Schneeflocke
        c.save(); c.translate(x, y); c.lineCap = "round"; c.lineWidth = Math.max(2, r * 0.22);
        for (var i = 0; i < 6; i++) {
          c.rotate(Math.PI / 3);
          c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -r);
          c.moveTo(0, -r * 0.55); c.lineTo(r * 0.28, -r * 0.8);
          c.moveTo(0, -r * 0.55); c.lineTo(-r * 0.28, -r * 0.8); c.stroke();
        }
        c.restore();
      },
      symbolFarbe: "#2b7fc0"
    },
    figurHoehe: 0.62,
    platz: function (r, p, L, THREE) { var c = mitte(r), q = SLOTS[p]; return new THREE.Vector3(c[0] + q[0], OBEN, c[1] + q[1]); },
    // zu kleine Figur wartet im Wasser vor der Scholle (außen)
    vorReihe: function (r, L, THREE) { var c = mitte(r); return new THREE.Vector3(c[0], 0.02, c[1] + (c[1] < 0 ? -1 : 1) * (SCH.b + 0.55)); },
    // Pinguine am Rand schauen zur Mitte (auf die gefährliche Stelle)
    blick: function (r, p) { var q = SLOTS[p]; return p === 5 ? 0 : Math.atan2(SLOTS[5][0] - q[0], SLOTS[5][1] - q[1]); },
    hut: true,   // Meeples bekommen eine Wollmütze in Spielerfarbe

    // ----- Welt: Himmel, Licht, Boden, Wasser, Deko, Schneefall -----
    umgebung: function (ctx) {
      var THREE = ctx.THREE, sc = ctx.scene, R = ctx.radius;
      var cv = document.createElement("canvas"); cv.width = 16; cv.height = 256;
      var c = cv.getContext("2d"), gr = c.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, "#5f9fd6"); gr.addColorStop(0.55, "#bfe0f5"); gr.addColorStop(1, "#eef7fc");
      c.fillStyle = gr; c.fillRect(0, 0, 16, 256);
      var himmel = new THREE.CanvasTexture(cv); himmel.colorSpace = THREE.SRGBColorSpace;
      sc.background = himmel;
      sc.fog = new THREE.Fog(0xdcecf6, R * 2.6, R * 7.5);

      sc.add(new THREE.HemisphereLight(0xe4f3ff, 0x8fb0c8, 1.5));
      var sonne = new THREE.DirectionalLight(0xfff1dc, 2.4);
      sonne.position.set(R * 0.9, R * 1.6, R * 0.6);
      sonne.castShadow = true;
      var sh = sonne.shadow, w = R + 6;
      sh.mapSize.set(ctx.handy ? 1024 : 2048, ctx.handy ? 1024 : 2048);
      sh.camera.left = -w; sh.camera.right = w; sh.camera.top = w; sh.camera.bottom = -w;
      sh.camera.near = 1; sh.camera.far = R * 5; sh.bias = -0.0008; sh.normalBias = 0.02;
      sc.add(sonne);

      // Schneeboden mit Hügeln am Rand und einem Loch für das Wasser in der Mitte
      var groesse = R * 14, seg = ctx.handy ? 70 : 110;
      var boden = new THREE.PlaneGeometry(groesse, groesse, seg, seg);
      boden.rotateX(-Math.PI / 2);
      var pos = boden.attributes.position, W = ctx.wasser;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z), y = 0;
        if (r < W + 0.3) y = -0.9 + Math.max(0, r - W + 0.3) * 2.6;
        else if (r > R + 7) {
          var k = Math.min(1, (r - R - 7) / (R * 1.5));
          y = k * (2.2 + Math.sin(x * 0.11) * 2.4 + Math.cos(z * 0.09 + 1) * 2.1 + Math.sin((x + z) * 0.05) * 3);
        } else y = Math.sin(x * 0.6) * Math.cos(z * 0.5) * 0.04;
        pos.setY(i, y);
      }
      boden.computeVertexNormals();
      var schnee = new THREE.Mesh(boden, new THREE.MeshStandardMaterial({ color: 0xf3f8fc, roughness: 0.92 }));
      schnee.receiveShadow = true;
      sc.add(schnee);

      // Wasser (leicht bewegte Farbe), Eisrand
      var wasserMat = new THREE.MeshStandardMaterial({ color: 0x1d6a98, roughness: 0.12, metalness: 0.25 });
      var wasser = new THREE.Mesh(new THREE.CircleGeometry(W + 0.35, 64), wasserMat);
      wasser.rotation.x = -Math.PI / 2; wasser.position.y = -0.06; wasser.receiveShadow = true;
      sc.add(wasser);
      var rand = new THREE.Mesh(new THREE.TorusGeometry(W + 0.32, 0.12, 6, 72),
        new THREE.MeshStandardMaterial({ color: 0xd8eefa, roughness: 0.3 }));
      rand.rotation.x = Math.PI / 2; rand.position.y = -0.02;
      sc.add(rand);

      // Kleine treibende Eisstücke im Wasser
      var stuecke = [], stueckGeo = new THREE.DodecahedronGeometry(0.22, 0);
      var eisMat = new THREE.MeshStandardMaterial({ color: 0xe6f6ff, roughness: 0.25, flatShading: true });
      for (var s = 0; s < 9; s++) {
        var m = new THREE.Mesh(stueckGeo, eisMat);
        var a = s * 2.4, rr = W - 0.5 - (s % 3) * 0.2;
        m.position.set(Math.cos(a) * rr, -0.02, Math.sin(a) * rr);
        m.scale.set(1 + (s % 2), 0.35, 0.8 + (s % 3) * 0.3);
        m.userData = { a: a, rr: rr, ph: s };
        sc.add(m); stuecke.push(m);
      }

      // Eisberge und Eisspitzen in der Ferne
      var bergMat = new THREE.MeshStandardMaterial({ color: 0xe9f5fc, roughness: 0.5, flatShading: true });
      var bergBlau = new THREE.MeshStandardMaterial({ color: 0xb6dcf2, roughness: 0.35, flatShading: true });
      for (var b = 0; b < 14; b++) {
        var ab = b / 14 * Math.PI * 2 + 0.3, rb = R * (3.3 + (b % 4) * 0.6);
        var berg = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), b % 3 ? bergMat : bergBlau);
        var gr2 = R * (0.35 + (b % 5) * 0.12);
        berg.scale.set(gr2 * 1.3, gr2 * (1.2 + (b % 3) * 0.5), gr2);
        berg.position.set(Math.cos(ab) * rb, gr2 * 0.4, Math.sin(ab) * rb);
        berg.rotation.y = b;
        sc.add(berg);
      }
      // Schneemänner-ähnliche Eiszapfen als Deko zwischen den Basen
      var zapfenGeo = new THREE.ConeGeometry(0.22, 1, 5);
      for (var zp = 0; zp < 24; zp++) {
        var az = zp / 24 * Math.PI * 2 + 0.13, rz = R + 4.2 + (zp % 3) * 1.1;
        var zap = new THREE.Mesh(zapfenGeo, bergBlau);
        var hz = 0.6 + (zp % 4) * 0.35;
        zap.scale.set(1, hz, 1); zap.position.set(Math.cos(az) * rz, hz / 2, Math.sin(az) * rz);
        zap.castShadow = true;
        sc.add(zap);
      }

      // Schneefall
      var anzahl = ctx.handy ? 350 : 800, feld = R * 3.2;
      var fg = new THREE.BufferGeometry(), fp = new Float32Array(anzahl * 3);
      for (var f = 0; f < anzahl; f++) {
        fp[f * 3] = (Math.random() - 0.5) * feld; fp[f * 3 + 1] = Math.random() * 14; fp[f * 3 + 2] = (Math.random() - 0.5) * feld;
      }
      fg.setAttribute("position", new THREE.BufferAttribute(fp, 3));
      var rund = ctx.textur("flocke", function (c, w, h) {
        var gr3 = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        gr3.addColorStop(0, "rgba(255,255,255,1)"); gr3.addColorStop(0.5, "rgba(255,255,255,.8)"); gr3.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = gr3; c.fillRect(0, 0, w, h);
      }, 32, 32);
      var flocken = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xffffff, map: rund, size: 0.12, transparent: true, opacity: 0.9, depthWrite: false }));
      sc.add(flocken);

      return {
        update: function (t, dt) {
          wasserMat.color.setHSL(0.565, 0.68, 0.33 + Math.sin(t * 0.7) * 0.015);
          stuecke.forEach(function (m) {
            var d = m.userData; d.a += dt * 0.03;
            m.position.set(Math.cos(d.a) * d.rr, -0.03 + Math.sin(t * 1.3 + d.ph) * 0.02, Math.sin(d.a) * d.rr);
            m.rotation.y += dt * 0.1;
          });
          var p = fg.attributes.position.array;
          for (var i = 0; i < anzahl; i++) {
            p[i * 3 + 1] -= dt * (0.6 + (i % 5) * 0.12);
            p[i * 3] += Math.sin(t * 0.6 + i) * dt * 0.15;
            if (p[i * 3 + 1] < 0) p[i * 3 + 1] = 14;
          }
          fg.attributes.position.needsUpdate = true;
        }
      };
    },

    // ----- Figur (Pinguin): Teile je Farbe, Ursprung unten Mitte, Blick nach +z -----
    figur: function (ctx) {
      var THREE = ctx.THREE, m = ctx.m4, kugel = new THREE.SphereGeometry(1, 14, 10);
      function k(x, y, z, sx, sy, sz, rz) { return ctx.teil(kugel, m(x, y, z, 0, 0, rz || 0, sx, sy, sz)); }
      var schnabel = new THREE.ConeGeometry(0.05, 0.12, 8);
      return [
        { farbe: 0x1c2433, rau: 0.55, teile: [
          k(0, 0.29, 0, 0.25, 0.29, 0.23), k(0, 0.55, 0.01, 0.16, 0.15, 0.15),
          k(0.245, 0.3, -0.01, 0.05, 0.17, 0.1, 0.28), k(-0.245, 0.3, -0.01, 0.05, 0.17, 0.1, -0.28),
          k(0, 0.08, -0.2, 0.08, 0.04, 0.08) ] },
        { farbe: 0xf5f8fc, rau: 0.6, teile: [
          k(0, 0.27, 0.11, 0.2, 0.24, 0.13), k(0, 0.55, 0.09, 0.11, 0.09, 0.08),
          k(0.06, 0.59, 0.13, 0.035, 0.035, 0.025), k(-0.06, 0.59, 0.13, 0.035, 0.035, 0.025) ] },
        { farbe: 0xff9a2e, rau: 0.45, teile: [
          ctx.teil(schnabel, m(0, 0.535, 0.2, Math.PI / 2, 0, 0, 1, 1, 1)),
          k(0.09, 0.02, 0.07, 0.075, 0.025, 0.11), k(-0.09, 0.02, 0.07, 0.075, 0.025, 0.11) ] },
        { farbe: 0x0a0c10, rau: 0.3, teile: [
          k(0.06, 0.595, 0.152, 0.017, 0.017, 0.012), k(-0.06, 0.595, 0.152, 0.017, 0.017, 0.012) ] }
      ];
    },

    // Verdeckte Figur (gewählt, noch nicht aufgedeckt): ein Eisblock
    deckel: function (ctx) {
      var THREE = ctx.THREE;
      var geo = new THREE.BoxGeometry(0.72, 0.84, 0.72, 1, 1, 1);
      geo.translate(0, 0.42, 0);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0xbfe6fb, roughness: 0.18, metalness: 0.05,
        emissive: 0x1d4f6b, emissiveIntensity: 0.25 }) };
    },
    // Figuren der anderen hinter ihrem Sichtschutz: nur Schneehügel (Anzahl ist öffentlich)
    verdeckt: function (ctx) {
      var THREE = ctx.THREE, geo = new THREE.SphereGeometry(0.26, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      geo.scale(1, 0.75, 1);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }) };
    },
    // Ein Strafpunkt auf dem Haufen: Schneeflocken-Kristall
    haufen: function (ctx) {
      var THREE = ctx.THREE, m = ctx.m4, stab = new THREE.BoxGeometry(0.2, 0.035, 0.04);
      var teile = [0, 1, 2].map(function (i) { return ctx.teil(stab, m(0, 0, 0, 0, i * Math.PI / 3, 0, 1, 1, 1)); });
      teile.push(ctx.teil(new THREE.OctahedronGeometry(0.05, 0), m(0, 0, 0, 0, 0, 0, 1, 0.6, 1)));
      return { geo: ctx.verbinde(teile), mat: new THREE.MeshStandardMaterial({ color: 0xe8f6ff, roughness: 0.2,
        emissive: 0x6fb8e8, emissiveIntensity: 0.35 }) };
    },

    // ----- Basis: Iglu, Eiswand (Sichtschutz), Fahne. Lokal: +z zeigt zur Mitte -----
    // L: Maße aus welt3d.js (wand {x,z,b,h,t}, iglu {x,z}, haufen {x,z}, meeple {x,z})
    basis: function (ctx, hex, L) {
      var THREE = ctx.THREE, gr = new THREE.Group(), farbe = new THREE.Color(hex);
      var schneeMat = new THREE.MeshStandardMaterial({ color: 0xf7fbff, roughness: 0.75, map: ctx.textur("iglu", igluTextur) });
      // Iglu
      var kuppel = new THREE.Mesh(new THREE.SphereGeometry(1.25, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), schneeMat);
      var gang = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 14, 1, false, -Math.PI / 2, Math.PI), schneeMat);
      gang.rotation.z = Math.PI / 2; gang.rotation.y = Math.PI / 2; gang.position.set(0, 0, 1.2);
      var tuer = new THREE.Mesh(new THREE.CircleGeometry(0.38, 16, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x1b2a38 }));
      tuer.position.set(0, 0.01, 1.66);
      var iglu = new THREE.Group(); iglu.add(kuppel, gang, tuer);
      iglu.position.set(L.iglu.x, 0, L.iglu.z); iglu.rotation.y = L.iglu.dreh || 0;
      // Fahne in Spielerfarbe
      var stange = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6), new THREE.MeshStandardMaterial({ color: 0x6b5a48 }));
      stange.position.set(0, 1.9, 0);
      var fahne = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.38, 6, 1), new THREE.MeshStandardMaterial({ color: farbe, side: THREE.DoubleSide, roughness: 0.6 }));
      fahne.position.set(0.31, 2.45, 0);
      iglu.add(stange, fahne);
      gr.add(iglu);

      // Eiswand aus Blöcken (blickdicht), oben ein Band in Spielerfarbe
      var W = L.wand, wand = new THREE.Group();
      var blockMat = new THREE.MeshStandardMaterial({ color: 0xcfeafb, roughness: 0.22, metalness: 0.02 });
      var blockMat2 = new THREE.MeshStandardMaterial({ color: 0xb3dcf4, roughness: 0.25 });
      var reihen = 3, spalten = 5, bh = W.h / reihen;
      for (var r = 0; r < reihen; r++) {
        var versatz = r % 2 ? 0.5 : 0, n = spalten + (r % 2 ? -1 : 0);
        for (var s = 0; s < n; s++) {
          var bw = W.b / spalten;
          var blk = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.97, bh * 0.95, W.t), (r + s) % 3 ? blockMat : blockMat2);
          blk.position.set(-W.b / 2 + bw * (s + 0.5 + versatz), bh * (r + 0.5), 0);
          blk.castShadow = true; blk.receiveShadow = true;
          wand.add(blk);
        }
      }
      var band = new THREE.Mesh(new THREE.BoxGeometry(W.b, 0.1, W.t + 0.04), new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.5, emissive: farbe, emissiveIntensity: 0.25 }));
      band.position.y = W.h + 0.05;
      wand.add(band);
      wand.position.set(W.x, 0, W.z);
      gr.add(wand);

      // Boden der Basis: festgetretener Schnee mit Rand in Spielerfarbe
      var platte = new THREE.Mesh(new THREE.CircleGeometry(L.platz, 40), new THREE.MeshStandardMaterial({ color: 0xe7f1f8, roughness: 0.95 }));
      platte.rotation.x = -Math.PI / 2; platte.position.y = 0.01; platte.receiveShadow = true;
      var ring = new THREE.Mesh(new THREE.RingGeometry(L.platz - 0.12, L.platz, 48), new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: 0.75 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
      gr.add(platte, ring);
      gr.traverse(function (o) { if (o.isMesh && o !== platte && o !== ring) { o.castShadow = true; o.receiveShadow = true; } });

      var t0 = Math.random() * 5;
      return {
        gruppe: gr,
        update: function (t) {
          var p = fahne.geometry.attributes.position;
          for (var i = 0; i < p.count; i++) {
            var x = p.getX(i) + 0.3;
            p.setZ(i, Math.sin(t * 4 + x * 7 + t0) * 0.06 * x);
          }
          p.needsUpdate = true;
        }
      };
    },

    // ----- Reihe: Eisscholle mit 5 Plätzen und der Gefahrenzone (6. Platz) -----
    // ----- Reihe: ovale Eisscholle. Platz 1–5 im Hufeisen am Rand, der 6. (Gefahrenzone) in der
    // Mitte — genau dort läuft die Bruchkante: kommt der sechste Pinguin, bricht sie unter ihm. -----
    reihe: function (ctx, index) {
      var THREE = ctx.THREE, gr = new THREE.Group(), oben = OBEN, dicke = 0.34, a = SCH.a, b = SCH.b;
      // Zickzack-Bruchkante quer durch die Mitte (beide Hälften teilen dieselben Punkte)
      var kante = [], n = 8;
      for (var i = 0; i <= n; i++) kante.push([i === 0 || i === n ? 0 : (i % 2 ? 0.11 : -0.09), -b + 2 * b * i / n]);
      function haelfte(seite) {
        var s = new THREE.Shape(), k, t;
        if (seite < 0) {
          s.moveTo(kante[0][0], kante[0][1]);
          for (k = 1; k <= n; k++) s.lineTo(kante[k][0], kante[k][1]);
          for (t = 1; t <= 24; t++) { var w = Math.PI / 2 + t / 24 * Math.PI; s.lineTo(Math.cos(w) * a, Math.sin(w) * b); }
        } else {
          s.moveTo(kante[n][0], kante[n][1]);
          for (k = n - 1; k >= 0; k--) s.lineTo(kante[k][0], kante[k][1]);
          for (t = 1; t <= 24; t++) { var w2 = -Math.PI / 2 + t / 24 * Math.PI; s.lineTo(Math.cos(w2) * a, Math.sin(w2) * b); }
        }
        var geo = new THREE.ExtrudeGeometry(s, { depth: dicke, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.07, bevelSegments: 2, curveSegments: 4 });
        geo.rotateX(Math.PI / 2); geo.translate(0, oben - 0.06, 0);   // Oberkante (mit Fase) = oben
        return geo;
      }
      var mat = new THREE.MeshStandardMaterial({ color: 0xeaf6fd, roughness: 0.35 });
      var linksG = new THREE.Group(), rechtsG = new THREE.Group();
      [[linksG, -1], [rechtsG, 1]].forEach(function (h) {
        var m = new THREE.Mesh(haelfte(h[1]), mat); m.castShadow = true; m.receiveShadow = true; h[0].add(m);
      });
      gr.add(linksG, rechtsG);

      // Platzmarken: 5 helle Ringe im Hufeisen, die Mitte rot schraffiert mit Warnzeichen
      var marken = [];
      for (var p = 0; p < 6; p++) {
        var gefahr = p === 5, q = SLOTS[p];
        var ring = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.34, 28),
          new THREE.MeshBasicMaterial({ color: gefahr ? 0xff3b30 : 0x7fb7da, transparent: true, opacity: gefahr ? 0.95 : 0.55 }));
        ring.rotation.x = -Math.PI / 2; ring.position.set(q[0], oben + 0.012, q[1]);
        (q[0] < 0 ? linksG : rechtsG).add(ring); marken.push(ring);
      }
      // Die rote Mitte liegt auf beiden Hälften: links und rechts je ein halber Kreis
      var warnTex = ctx.textur("warn", warnTextur);
      [[linksG, Math.PI / 2], [rechtsG, -Math.PI / 2]].forEach(function (h) {
        var halb = new THREE.Mesh(new THREE.CircleGeometry(0.26, 20, h[1], Math.PI), new THREE.MeshBasicMaterial({ map: warnTex, transparent: true }));
        halb.rotation.x = -Math.PI / 2; halb.position.set(SLOTS[5][0], oben + 0.011, SLOTS[5][1]);
        h[0].add(halb);
      });
      var dreieck = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.05, 3), new THREE.MeshStandardMaterial({ color: 0xffcc00, emissive: 0x553300 }));
      dreieck.position.set(0.45, oben + 0.03, SLOTS[5][1] + 0.05);
      rechtsG.add(dreieck);
      // Reihennummer am linken Ende
      var nr = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: ctx.zahlTextur(index + 1, "#0f3550"), transparent: true }));
      nr.rotation.x = -Math.PI / 2; nr.position.set(-a + 0.42, oben + 0.013, 0.05);
      linksG.add(nr);
      var c = mitte(index);
      gr.position.set(c[0], 0, c[1]);

      var gefahrStufe = 0, bruch = 0, wackel = Math.random() * 6;
      return {
        gruppe: gr,
        gefahr: function (stufe) { gefahrStufe = stufe; },
        brechen: function (k) { bruch = k; },
        update: function (t) {
          var schweb = Math.sin(t * 0.9 + wackel) * 0.025, bb = bruch;
          // Bruch in der Mitte: beide Hälften kippen nach außen weg und sinken
          linksG.position.set(-bb * 0.35, schweb - bb * 0.75, 0);  linksG.rotation.set(0, 0, bb * 0.55);
          rechtsG.position.set(bb * 0.35, schweb - bb * 0.75, 0); rechtsG.rotation.set(0, 0, -bb * 0.55);
          var puls = gefahrStufe ? 0.55 + Math.sin(t * 7) * 0.45 : 0.35;
          marken[5].material.opacity = puls;
          marken[5].scale.setScalar(gefahrStufe ? 1 + Math.sin(t * 7) * 0.08 : 1);
        }
      };
    },
    // Mütze für die Meeples (Spielerfarbe), Ursprung = Kopfoberkante
    accessoire: function (ctx, hex) {
      var THREE = ctx.THREE, g2 = new THREE.Group(), farbe = new THREE.Color(hex);
      var wolle = new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.95 });
      var weiss = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
      var kegel = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.24, 14), wolle);
      kegel.position.y = 0.1;
      var krempe = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.045, 8, 18), weiss);
      krempe.rotation.x = Math.PI / 2; krempe.position.y = -0.01;
      var bommel = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), weiss);
      bommel.position.y = 0.24;
      g2.add(kegel, krempe, bommel);
      return g2;
    },
    partikel: { bruch: 0xe6f6ff, platsch: 0x9fd6f5 }
  };

  function igluTextur(c, w, h) {
    c.fillStyle = "#f7fbff"; c.fillRect(0, 0, w, h);
    c.strokeStyle = "rgba(120,160,190,0.45)"; c.lineWidth = 3;
    var zeilen = 6;
    for (var z = 0; z <= zeilen; z++) {
      var y = z * h / zeilen;
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
      var n = 12, off = z % 2 ? w / n / 2 : 0;
      for (var i = 0; i < n; i++) {
        var x = off + i * w / n;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + h / zeilen); c.stroke();
      }
    }
  }
  function warnTextur(c, w, h) {
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h);
    c.strokeStyle = "#e0251b"; c.lineWidth = w / 10;
    for (var i = -w; i < w * 2; i += w / 4) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + w, h); c.stroke(); }
    c.globalCompositeOperation = "destination-in";
    c.beginPath(); c.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); c.fill();
  }
})(window);
