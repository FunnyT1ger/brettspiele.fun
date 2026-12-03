/* Sixth Straw — Skin „Bienen“: Blumenwiese, Bienenstöcke als Basen, Hecken als Sichtschutz,
   die Reihen sind Honigwaben. Strafpunkte = Stiche. Überlauf: die Wabe bricht auseinander.
   Aufbau wie skins/pinguine.js (Beschreibung der Schnittstelle dort). */
(function (g) {
  "use strict";
  var S = g.SixthSkins = g.SixthSkins || {}, H = S._h;
  var WACHS = 0xe9b13c, HONIG = 0xf2a516;

  S.bienen = {
    id: "bienen",
    name: { key: "sixth.skin.bienen", fallback: "Bienen (Blumenwiese)" },
    akzent: "#ffc93c",
    zeichen: "🐝",
    worte: {
      figur: ["sixth.bn.figur", "Biene"], figuren: ["sixth.bn.figuren", "Bienen"],
      strafe: ["sixth.bn.strafe", "Stiche"], reihe: ["sixth.bn.reihe", "Wabe"],
      basis: ["sixth.bn.basis", "Bienenstock"], ueberlauf: ["sixth.bn.ueberlauf", "Die Wabe bricht!"]
    },
    klang: {
      wahl: "sounds/bn-wahl", aufdecken: "sounds/bn-aufdecken", lande: "sounds/bn-lande",
      bruch: "sounds/bn-bruch", jubel: "sounds/bn-jubel", aerger: "sounds/bn-aerger",
      wind: "sounds/bn-summen", musik: "sounds/bn-musik"
    },
    schild: {
      farben: { 1: "#fffbea", 2: "#ffe9a3", 3: "#ffcf4a", 5: "#ff9b3d", 7: "#ff5a4a" },
      schrift: "#3a2600",
      symbol: function (c, x, y, r) {          // Stachel
        c.save(); c.translate(x, y);
        c.beginPath(); c.moveTo(-r * 0.55, -r * 0.7); c.lineTo(r * 0.55, -r * 0.7); c.lineTo(0, r); c.closePath(); c.fill();
        c.restore();
      },
      symbolFarbe: "#3a2600"
    },
    figurHoehe: 0.58,
    schwebe: 0.34,        // Bienen schweben über ihrer Zelle
    bewegung: "fliegen",
    hut: true,
    partikel: { bruch: 0xf2b21c },

    umgebung: function (ctx) {
      var THREE = ctx.THREE, sc = ctx.scene, R = ctx.radius, W = ctx.wasser;
      H.himmel(ctx, [[0, "#4aa3e8"], [0.6, "#a9dcf7"], [1, "#fff6d6"]], 0xe8f3e0, 2.8, 8);
      H.licht(ctx, { oben: 0xfff6dd, unten: 0x5c8a3a, hemi: 1.5, sonne: 0xfff0c8, staerke: 2.7, pos: [0.7, 1.5, 0.9] });
      var gruen = new THREE.Color(0x6cbf45), dunkel = new THREE.Color(0x4f9a31), lichtung = new THREE.Color(0x8fcf5a);
      H.boden(ctx, { huegel: 1.3, farbeVon: function (x, z, r, y, col) {
        if (r < W + 0.6) col.copy(lichtung).lerp(new THREE.Color(0xa58b5a), Math.max(0, 1 - (W + 0.6 - r) / 0.8) * 0.25);
        else col.copy(gruen).lerp(dunkel, 0.5 + 0.5 * Math.sin(x * 0.7 + Math.cos(z * 0.5) * 2));
        if (y > 1.5) col.lerp(new THREE.Color(0x3f7f2a), Math.min(1, (y - 1.5) / 4));
      } });
      // Steinkranz um die Lichtung
      var steine = [];
      for (var i = 0; i < 40; i++) { var a = i / 40 * Math.PI * 2; steine.push({ x: Math.cos(a) * (W + 0.5), y: 0.05, z: Math.sin(a) * (W + 0.5), s: 0.18 + (i % 3) * 0.06, ry: i }); }
      H.instanzen(ctx, new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xb8b2a2, roughness: 0.9, flatShading: true }), steine);

      // Blumen: Stängel + Blüte in vielen Farben
      var n = ctx.handy ? 220 : 480, orte = H.streu(ctx, n, W + 1.6, R * 3, 7, 4.6);
      var stiel = new THREE.CylinderGeometry(0.02, 0.025, 1, 5); stiel.translate(0, 0.5, 0);
      var bluete = new THREE.SphereGeometry(1, 8, 5); bluete.scale(1, 0.45, 1);
      var BL = [0xff5d8f, 0xffd23f, 0xffffff, 0xb07cff, 0xff8a3d, 0x5ec8ff];
      H.instanzen(ctx, stiel, new THREE.MeshStandardMaterial({ color: 0x3d8a2a }), orte.map(function (o) {
        return { x: o.x, z: o.z, sx: 1, sz: 1, sy: 0.25 + o.z1 * 0.35 }; }), false);
      H.instanzen(ctx, bluete, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), orte.map(function (o) {
        return { x: o.x, y: 0.25 + o.z1 * 0.35, z: o.z, s: 0.08 + o.z2 * 0.06, farbe: BL[Math.floor(o.z3 * BL.length)] }; }), false);
      // Bäume (Stamm + Kronen)
      var baeume = H.streu(ctx, ctx.handy ? 14 : 24, R + 6, R * 3.6, 11, 5);
      H.instanzen(ctx, new THREE.CylinderGeometry(0.22, 0.32, 2.4, 7).translate(0, 1.2, 0), new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.9 }),
        baeume.map(function (b) { return { x: b.x, z: b.z, s: 1 + b.z1 * 0.6 }; }));
      var krone = new THREE.IcosahedronGeometry(1, 1);
      H.instanzen(ctx, krone, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }),
        baeume.map(function (b) { var s = 1 + b.z1 * 0.6; return { x: b.x, y: 2.9 * s, z: b.z, s: 1.4 * s, farbe: b.z2 > 0.5 ? 0x4c9b34 : 0x5aae3c }; }));
      // Pollen in der Luft
      var anzahl = ctx.handy ? 160 : 360, feld = R * 2.6;
      var pg = new THREE.BufferGeometry(), pp = new Float32Array(anzahl * 3);
      for (var p = 0; p < anzahl; p++) { pp[p * 3] = (Math.random() - 0.5) * feld; pp[p * 3 + 1] = 0.3 + Math.random() * 4; pp[p * 3 + 2] = (Math.random() - 0.5) * feld; }
      pg.setAttribute("position", new THREE.BufferAttribute(pp, 3));
      var rund = ctx.textur("pollen", function (c, w, h) {
        var gr = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        gr.addColorStop(0, "rgba(255,240,140,1)"); gr.addColorStop(1, "rgba(255,240,140,0)"); c.fillStyle = gr; c.fillRect(0, 0, w, h);
      }, 32, 32);
      sc.add(new THREE.Points(pg, new THREE.PointsMaterial({ map: rund, size: 0.12, transparent: true, depthWrite: false })));
      return {
        update: function (t, dt) {
          var a = pg.attributes.position.array;
          for (var i = 0; i < anzahl; i++) {
            a[i * 3] += Math.sin(t * 0.4 + i) * dt * 0.2; a[i * 3 + 1] += Math.sin(t * 0.7 + i * 1.3) * dt * 0.1; a[i * 3 + 2] += Math.cos(t * 0.3 + i) * dt * 0.2;
          }
          pg.attributes.position.needsUpdate = true;
        }
      };
    },

    figur: function (ctx) {
      var THREE = ctx.THREE, m = ctx.m4, kugel = new THREE.SphereGeometry(1, 14, 10);
      function k(x, y, z, sx, sy, sz, rx, ry, rz) { return ctx.teil(kugel, m(x, y, z, rx || 0, ry || 0, rz || 0, sx, sy, sz)); }
      var ring = new THREE.TorusGeometry(1, 0.16, 8, 20);
      var stab = new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5);
      var stachel = new THREE.ConeGeometry(0.035, 0.12, 8);
      return [
        { farbe: 0xffc21a, rau: 0.5, teile: [k(0, 0.3, -0.02, 0.2, 0.19, 0.27)] },
        { farbe: 0x231a10, rau: 0.55, teile: [
          ctx.teil(ring, m(0, 0.3, 0.02, 0, 0, 0, 0.198, 0.19, 0.2)), ctx.teil(ring, m(0, 0.3, -0.12, 0, 0, 0, 0.18, 0.17, 0.2)),
          k(0, 0.36, 0.26, 0.15, 0.14, 0.13),
          ctx.teil(stachel, m(0, 0.28, -0.33, -Math.PI / 2, 0, 0, 1, 1, 1)),
          ctx.teil(stab, m(0.05, 0.5, 0.32, 0.5, 0, -0.35, 1, 1, 1)), ctx.teil(stab, m(-0.05, 0.5, 0.32, 0.5, 0, 0.35, 1, 1, 1)),
          k(0.08, 0.58, 0.37, 0.025, 0.025, 0.025), k(-0.08, 0.58, 0.37, 0.025, 0.025, 0.025) ] },
        { farbe: 0xffffff, rau: 0.4, teile: [k(0.06, 0.39, 0.36, 0.045, 0.05, 0.03), k(-0.06, 0.39, 0.36, 0.045, 0.05, 0.03)] },
        { farbe: 0x111111, rau: 0.3, teile: [k(0.06, 0.39, 0.385, 0.02, 0.025, 0.012), k(-0.06, 0.39, 0.385, 0.02, 0.025, 0.012)] },
        { farbe: 0xe9f6ff, rau: 0.2, durchsicht: 0.6, doppelseitig: true, teile: [
          k(0.17, 0.5, -0.02, 0.2, 0.025, 0.11, 0, 0.3, 0.45), k(-0.17, 0.5, -0.02, 0.2, 0.025, 0.11, 0, -0.3, -0.45)] }
      ];
    },
    // Verdeckt gewählt: eine verschlossene Wachszelle
    deckel: function (ctx) {
      var THREE = ctx.THREE, geo = new THREE.CylinderGeometry(0.42, 0.42, 0.8, 6);
      geo.translate(0, 0.4, 0);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0xf0c050, roughness: 0.45, emissive: 0x5a3a00, emissiveIntensity: 0.2 }) };
    },
    verdeckt: function (ctx) {
      var THREE = ctx.THREE, geo = new THREE.CylinderGeometry(0.22, 0.24, 0.26, 6); geo.translate(0, 0.13, 0);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: WACHS, roughness: 0.5 }) };
    },
    // Ein Stich (Strafpunkt): kleiner Stachel
    haufen: function (ctx) {
      var THREE = ctx.THREE, m = ctx.m4;
      var geo = ctx.verbinde([ctx.teil(new THREE.ConeGeometry(0.05, 0.2, 7), m(0, 0, 0, 0, 0, Math.PI / 2, 1, 1, 1)),
        ctx.teil(new THREE.SphereGeometry(0.045, 8, 6), m(-0.09, 0, 0, 0, 0, 0, 1, 1, 1))]);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0x2b2116, roughness: 0.4, emissive: 0x3a2a00, emissiveIntensity: 0.3 }) };
    },

    // Bienenstock (gestapelte Kästen mit Dach in Spielerfarbe) + Hecke als Sichtschutz
    basis: function (ctx, hex, L) {
      var THREE = ctx.THREE, gr = new THREE.Group(), farbe = new THREE.Color(hex);
      var holz = new THREE.MeshStandardMaterial({ color: 0xf4ead2, roughness: 0.8 });
      var holz2 = new THREE.MeshStandardMaterial({ color: 0xe2d1a8, roughness: 0.8 });
      var stock = new THREE.Group();
      for (var i = 0; i < 3; i++) {
        var kasten = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 1.3), i % 2 ? holz2 : holz);
        kasten.position.y = 0.35 + i * 0.57; stock.add(kasten);
      }
      var fuss = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 1.5), new THREE.MeshStandardMaterial({ color: 0x8a6a45 }));
      fuss.position.y = 0.04; stock.add(fuss);
      var dach = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1.25, 0.6, 4, 1), new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.6 }));
      dach.rotation.y = Math.PI / 4; dach.position.y = 2.05; dach.scale.set(1, 1, 0.9); stock.add(dach);
      var flugloch = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.05), new THREE.MeshBasicMaterial({ color: 0x2a1a08 }));
      flugloch.position.set(0, 0.2, 0.66); stock.add(flugloch);
      stock.position.set(L.iglu.x, 0, L.iglu.z); stock.rotation.y = L.iglu.dreh || 0;
      gr.add(stock);

      // Hecke: Kasten mit Blätterbuckeln, Blüten in Spielerfarbe
      var W = L.wand, hecke = new THREE.Group();
      var laub = new THREE.MeshStandardMaterial({ color: 0x3f8f2c, roughness: 0.9, flatShading: true });
      var kern = new THREE.Mesh(new THREE.BoxGeometry(W.b, W.h * 0.92, W.t + 0.1), laub);
      kern.position.y = W.h * 0.46; hecke.add(kern);
      var bg = new THREE.IcosahedronGeometry(0.3, 0), bl = [];
      for (var b = 0; b < 26; b++) {
        var x = -W.b / 2 + (b % 13 + 0.5) * W.b / 13, oben = b >= 13;
        var bu = new THREE.Mesh(bg, laub);
        bu.position.set(x, oben ? W.h * 0.92 : W.h * (0.25 + (b % 3) * 0.2), oben ? 0 : (b % 2 ? 1 : -1) * (W.t / 2 + 0.05));
        bu.scale.setScalar(0.8 + (b * 7 % 5) * 0.1); hecke.add(bu);
        if (b % 2 === 0) bl.push(new THREE.Vector3(x + 0.1, W.h * (0.3 + (b % 5) * 0.12), W.t / 2 + 0.17));
      }
      var bm = new THREE.MeshStandardMaterial({ color: farbe, emissive: farbe, emissiveIntensity: 0.25 });
      bl.forEach(function (p) { var s = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), bm); s.position.copy(p); hecke.add(s); });
      hecke.position.set(W.x, 0, W.z);
      gr.add(hecke);

      var platte = new THREE.Mesh(new THREE.CircleGeometry(L.platz, 40), new THREE.MeshStandardMaterial({ color: 0x86c95a, roughness: 0.95 }));
      platte.rotation.x = -Math.PI / 2; platte.position.y = 0.01; platte.receiveShadow = true;
      var ring = new THREE.Mesh(new THREE.RingGeometry(L.platz - 0.12, L.platz, 48), new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: 0.75 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
      gr.add(platte, ring);
      gr.traverse(function (o) { if (o.isMesh && o !== platte && o !== ring) { o.castShadow = true; o.receiveShadow = true; } });
      return { gruppe: gr };
    },

    // Wabe: Reihe aus 6 Sechseck-Zellen, die 6. ist rot gestreift (Gefahrenzone)
    reihe: function (ctx, index) {
      var THREE = ctx.THREE, L = ctx.layout, gr = new THREE.Group();
      var r = 0.645, oben = L.oben, hoch = 0.32;
      var wachs = new THREE.MeshStandardMaterial({ color: WACHS, roughness: 0.45 });
      var honig = new THREE.MeshStandardMaterial({ color: HONIG, roughness: 0.15, emissive: 0x7a4300, emissiveIntensity: 0.35 });
      var gefahrMat = new THREE.MeshBasicMaterial({ map: ctx.textur("bn-warn", H.streifen("#ffe8a0", "#e0251b", false)), transparent: true });
      var zellen = [];
      for (var p = 0; p < 6; p++) {
        var z = new THREE.Group();
        var prisma = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.96, hoch, 6), wachs);
        prisma.position.y = oben - hoch / 2; prisma.castShadow = true; prisma.receiveShadow = true;
        var inhalt = new THREE.Mesh(new THREE.CircleGeometry(r * 0.78, 6), p === 5 ? gefahrMat : honig);
        inhalt.rotation.x = -Math.PI / 2; inhalt.rotation.z = Math.PI / 2; inhalt.position.y = oben + 0.004;
        z.add(prisma, inhalt);
        z.position.x = L.platzX(p);
        gr.add(z); zellen.push({ g: z, inhalt: inhalt, wackel: Math.random() * 6 });
      }
      // Rahmen aus Wachs um die Wabe
      var rahmen = new THREE.Mesh(new THREE.BoxGeometry(L.reiheLaenge + 0.2, 0.14, 0.18), wachs);
      [-1, 1].forEach(function (s) { var m = rahmen.clone(); m.position.set(0, oben - 0.25, s * r * 0.95); gr.add(m); });
      var nr = H.nummer(ctx, index + 1, "#5a3500", 0.42);
      nr.rotation.x = -Math.PI / 2; nr.position.set(L.platzX(0) - 0.95, oben - 0.05, 0);
      gr.add(nr);
      var stufe = 0, bruch = 0;
      return {
        gruppe: gr,
        gefahr: function (s) { stufe = s; },
        brechen: function (k) { bruch = k; },
        update: function (t) {
          zellen.forEach(function (z, i) {
            var k = Math.max(0, Math.min(1, bruch * 1.6 - (5 - i) * 0.1));
            z.g.position.y = -k * 1.6 + Math.sin(t * 1.2 + i) * 0.01;
            z.g.rotation.z = k * (i % 2 ? 0.9 : -0.7); z.g.rotation.x = k * 0.5;
          });
          var g6 = zellen[5].inhalt;
          g6.scale.setScalar(stufe ? 1 + Math.sin(t * 7) * 0.08 : 1);
        }
      };
    },

    // Imkerhut mit Schleier, Hutband in Spielerfarbe
    accessoire: function (ctx, hex) {
      var THREE = ctx.THREE, h = new THREE.Group();
      var stroh = new THREE.MeshStandardMaterial({ color: 0xf1e4bf, roughness: 0.9 });
      var krempe = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.03, 24), stroh);
      var kopf = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.16, 18), stroh);
      kopf.position.y = 0.09;
      var band = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.045, 18), new THREE.MeshStandardMaterial({ color: new THREE.Color(hex) }));
      band.position.y = 0.04;
      var schleier = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.32, 24, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x2b2b2b, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }));
      schleier.position.y = -0.17;
      h.add(krempe, kopf, band, schleier);
      return h;
    }
  };
})(window);
