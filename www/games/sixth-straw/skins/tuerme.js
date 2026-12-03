/* Sixth Straw — Skin „Türme“: Baustelle, Bauwagen als Basen, Bauzaun als Sichtschutz.
   Die Reihen sind Türme: die Figuren (Ziegel-Klötzchen) stapeln sich im Gerüst nach oben,
   der 6. Platz oben ist die Gefahrenzone. Strafpunkte = Trümmer. Überlauf: der Turm stürzt ein.
   Aufbau wie skins/pinguine.js; zusätzlich platz()/vorReihe() (senkrechte Reihen) und schildNeben. */
(function (g) {
  "use strict";
  var S = g.SixthSkins = g.SixthSkins || {}, H = S._h;
  var SOCKEL = 0.3, STAPEL = 0.6, ABSTAND = 2.35;
  function turmX(r) { return (r - 1.5) * ABSTAND; }

  S.tuerme = {
    id: "tuerme",
    name: { key: "sixth.skin.tuerme", fallback: "Türme (Baustelle)" },
    akzent: "#ffb020",
    zeichen: "🧱",
    worte: {
      figur: ["sixth.tm.figur", "Klotz"], figuren: ["sixth.tm.figuren", "Klötze"],
      strafe: ["sixth.tm.strafe", "Trümmer"], reihe: ["sixth.tm.reihe", "Turm"],
      basis: ["sixth.tm.basis", "Bauwagen"], ueberlauf: ["sixth.tm.ueberlauf", "Der Turm stürzt ein!"]
    },
    klang: {
      wahl: "sounds/tm-wahl", aufdecken: "sounds/tm-aufdecken", lande: "sounds/tm-lande",
      bruch: "sounds/tm-bruch", jubel: "sounds/tm-jubel", aerger: "sounds/tm-aerger",
      wind: "sounds/tm-baustelle", musik: "sounds/tm-musik"
    },
    schild: {
      farben: { 1: "#f6f6f2", 2: "#d9e3ea", 3: "#ffd23a", 5: "#ff9a2e", 7: "#ff4d3d" },
      schrift: "#1f1f1f",
      symbol: function (c, x, y, r) {          // Ziegelstein
        c.fillRect(x - r, y - r * 0.55, r * 2, r * 1.1);
      },
      symbolFarbe: "#8a3b1c"
    },
    figurHoehe: 0.56,
    bewegung: "huepfen",
    schildNeben: true,     // gestapelt: Schild seitlich statt darüber
    blickInReihe: 0,
    sinkt: 0,
    hut: true,
    partikel: { bruch: 0xb5a58c },
    platz: function (r, p, L, THREE) { return new THREE.Vector3(turmX(r), SOCKEL + p * STAPEL, 0); },
    vorReihe: function (r, L, THREE) { return new THREE.Vector3(turmX(r), 0.02, 1.6); },

    umgebung: function (ctx) {
      var THREE = ctx.THREE, sc = ctx.scene, R = ctx.radius, W = ctx.wasser;
      H.himmel(ctx, [[0, "#6aa6d8"], [0.6, "#c4dbe8"], [1, "#efe4cf"]], 0xe6dccb, 2.6, 7.5);
      H.licht(ctx, { oben: 0xf3f0e6, unten: 0x9a8566, hemi: 1.4, sonne: 0xfff0d6, staerke: 2.6, pos: [-0.8, 1.6, 0.7] });
      var sand = new THREE.Color(0xd2b483), erde = new THREE.Color(0xb08f62), beton = new THREE.Color(0xb9b6ae);
      H.boden(ctx, { huegel: 0.8, kantig: false, farbeVon: function (x, z, r, y, col) {
        if (r < W + 0.4) col.copy(beton).offsetHSL(0, 0, (Math.sin(x * 3) * Math.cos(z * 3)) * 0.02);
        else col.copy(sand).lerp(erde, 0.5 + 0.5 * Math.sin(x * 0.35 + Math.cos(z * 0.4) * 2));
        // Reifenspuren
        if (r > W + 1 && Math.abs(((Math.atan2(z, x) * 6 + r * 0.2) % 1)) < 0.04) col.lerp(new THREE.Color(0x8d7148), 0.4);
      } });
      // Betonrand um die Fläche in der Mitte
      var rand = new THREE.Mesh(new THREE.TorusGeometry(W + 0.35, 0.1, 6, 72), new THREE.MeshStandardMaterial({ color: 0x9b978d }));
      rand.rotation.x = Math.PI / 2; rand.position.y = 0.04; sc.add(rand);

      // Kräne (Mast + drehbarer Ausleger)
      var krane = [], gelb = new THREE.MeshStandardMaterial({ color: 0xf2b21b, roughness: 0.6, metalness: 0.2 });
      [[0.4, 2.6], [2.5, 3.0], [4.3, 2.8]].forEach(function (k, i) {
        var a = k[0], rr = R * k[1], hoehe = 14 + i * 3;
        var kran = new THREE.Group();
        var mast = new THREE.Mesh(new THREE.BoxGeometry(0.8, hoehe, 0.8), gelb); mast.position.y = hoehe / 2;
        var dreh = new THREE.Group(); dreh.position.y = hoehe;
        var arm = new THREE.Mesh(new THREE.BoxGeometry(14, 0.6, 0.6), gelb); arm.position.x = 4;
        var gegen = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: 0x777777 })); gegen.position.set(-2.6, -0.3, 0);
        var seil = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 6, 4), new THREE.MeshStandardMaterial({ color: 0x333333 })); seil.position.set(9, -3, 0);
        var last = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0xb04a2a })); last.position.set(9, -6.2, 0);
        dreh.add(arm, gegen, seil, last);
        kran.add(mast, dreh);
        kran.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
        sc.add(kran); krane.push({ dreh: dreh, v: 0.05 + i * 0.03 });
      });
      // Pylonen, Sandhaufen, Rohre, Container
      var pyl = H.streu(ctx, ctx.handy ? 24 : 40, W + 1.4, R * 2.2, 5, 4.6);
      var pylon = new THREE.ConeGeometry(0.16, 0.5, 10); pylon.translate(0, 0.25, 0);
      H.instanzen(ctx, pylon, new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.5 }), pyl.map(function (p) { return { x: p.x, z: p.z }; }));
      var haufen = H.streu(ctx, 12, R + 5, R * 3, 9, 4);
      H.instanzen(ctx, new THREE.ConeGeometry(1, 1, 9), new THREE.MeshStandardMaterial({ color: 0xc8a46c, roughness: 1, flatShading: true }),
        haufen.map(function (p) { var s = 1.5 + p.z1 * 2; return { x: p.x, y: s * 0.35, z: p.z, sx: s * 1.4, sy: s * 0.7, sz: s * 1.4 }; }));
      var cont = H.streu(ctx, 10, R + 6, R * 3.2, 13, 4);
      H.instanzen(ctx, new THREE.BoxGeometry(6, 2.6, 2.4).translate(0, 1.3, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.2 }),
        cont.map(function (p) { return { x: p.x, z: p.z, ry: p.a, farbe: [0x2f6db5, 0xc0392b, 0x2e8b57, 0xe67e22][Math.floor(p.z2 * 4)] }; }));
      var rohre = H.streu(ctx, 8, W + 2, R * 2, 17, 4.8);
      H.instanzen(ctx, new THREE.CylinderGeometry(0.35, 0.35, 3, 12), new THREE.MeshStandardMaterial({ color: 0x8e9aa4, metalness: 0.4, roughness: 0.5 }),
        rohre.map(function (p) { return { x: p.x, y: 0.35, z: p.z, rz: Math.PI / 2, ry: p.a }; }));
      // Staub
      var n = ctx.handy ? 120 : 260, pg = new THREE.BufferGeometry(), pp = new Float32Array(n * 3), feld = R * 2.4;
      for (var i = 0; i < n; i++) { pp[i * 3] = (Math.random() - 0.5) * feld; pp[i * 3 + 1] = Math.random() * 3; pp[i * 3 + 2] = (Math.random() - 0.5) * feld; }
      pg.setAttribute("position", new THREE.BufferAttribute(pp, 3));
      var weich = ctx.textur("staub", function (c, w, h) {
        var gr = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        gr.addColorStop(0, "rgba(220,200,160,.8)"); gr.addColorStop(1, "rgba(220,200,160,0)"); c.fillStyle = gr; c.fillRect(0, 0, w, h);
      }, 32, 32);
      sc.add(new THREE.Points(pg, new THREE.PointsMaterial({ map: weich, size: 0.3, transparent: true, depthWrite: false, opacity: 0.6 })));
      return {
        update: function (t, dt) {
          krane.forEach(function (k) { k.dreh.rotation.y += dt * k.v; });
          var a = pg.attributes.position.array;
          for (var j = 0; j < n; j++) { a[j * 3] += dt * 0.3; if (a[j * 3] > feld / 2) a[j * 3] = -feld / 2; }
          pg.attributes.position.needsUpdate = true;
        }
      };
    },

    // Ziegel-Klötzchen mit Augen und Füßen
    figur: function (ctx) {
      var THREE = ctx.THREE, m = ctx.m4, box = new THREE.BoxGeometry(1, 1, 1), kugel = new THREE.SphereGeometry(1, 10, 8);
      function b(x, y, z, sx, sy, sz) { return ctx.teil(box, m(x, y, z, 0, 0, 0, sx, sy, sz)); }
      function k(x, y, z, s, sz) { return ctx.teil(kugel, m(x, y, z, 0, 0, 0, s, s, sz || s)); }
      return [
        { farbe: 0xcf5a2e, rau: 0.85, teile: [b(0, 0.31, 0, 0.56, 0.46, 0.44)] },
        { farbe: 0xe8dccb, rau: 0.9, teile: [b(0, 0.27, 0, 0.575, 0.035, 0.455), b(0, 0.43, 0, 0.575, 0.03, 0.455)] },
        { farbe: 0x3b3b3b, rau: 0.6, teile: [b(0.13, 0.04, 0.04, 0.16, 0.08, 0.26), b(-0.13, 0.04, 0.04, 0.16, 0.08, 0.26)] },
        { farbe: 0xffffff, rau: 0.4, teile: [k(0.1, 0.36, 0.225, 0.07, 0.03), k(-0.1, 0.36, 0.225, 0.07, 0.03)] },
        { farbe: 0x111111, rau: 0.3, teile: [k(0.1, 0.36, 0.245, 0.032, 0.015), k(-0.1, 0.36, 0.245, 0.032, 0.015)] }
      ];
    },
    // Verdeckt gewählt: eine Holzkiste
    deckel: function (ctx) {
      var THREE = ctx.THREE, m = ctx.m4, box = new THREE.BoxGeometry(1, 1, 1), teile = [ctx.teil(box, m(0, 0.4, 0, 0, 0, 0, 0.74, 0.8, 0.74))];
      [-1, 1].forEach(function (s) { teile.push(ctx.teil(box, m(0, 0.4, s * 0.375, 0, 0, Math.PI / 4, 0.09, 1.0, 0.03))); });
      return { geo: ctx.verbinde(teile), mat: new THREE.MeshStandardMaterial({ color: 0xa8743f, roughness: 0.85 }) };
    },
    verdeckt: function (ctx) {
      var THREE = ctx.THREE, geo = new THREE.BoxGeometry(0.46, 0.34, 0.4); geo.translate(0, 0.17, 0);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0x4f6d8a, roughness: 0.9 }) };   // Plane über Paletten
    },
    // Trümmer: Bruchstück
    haufen: function (ctx) {
      var THREE = ctx.THREE, geo = new THREE.DodecahedronGeometry(0.1, 0); geo.scale(1.3, 0.8, 1);
      return { geo: geo, mat: new THREE.MeshStandardMaterial({ color: 0x9a8572, roughness: 0.95, flatShading: true }) };
    },

    // Bauwagen + Bauzaun mit Plane in Spielerfarbe
    basis: function (ctx, hex, L) {
      var THREE = ctx.THREE, gr = new THREE.Group(), farbe = new THREE.Color(hex);
      var wagen = new THREE.Group();
      var koerper = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.3, 1.4), new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.6 }));
      koerper.position.y = 1.0;
      var dach = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.7, 24, 1, false, -0.5, 1.0), new THREE.MeshStandardMaterial({ color: 0xe9e4da }));
      dach.rotation.z = Math.PI / 2; dach.position.y = 0.33; dach.scale.set(1, 1, 0.49);
      var tuer = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.95, 0.04), new THREE.MeshStandardMaterial({ color: 0xf0ede6 }));
      tuer.position.set(0.7, 0.92, 0.71);
      var fenster = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.04), new THREE.MeshStandardMaterial({ color: 0x24364a, roughness: 0.1, metalness: 0.4 }));
      fenster.position.set(-0.5, 1.15, 0.71);
      var radMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 });
      [[-0.8, 0.72], [0.8, 0.72], [-0.8, -0.72], [0.8, -0.72]].forEach(function (p) {
        var rad = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 14), radMat);
        rad.rotation.x = Math.PI / 2; rad.position.set(p[0], 0.3, p[1]); wagen.add(rad);
      });
      wagen.add(koerper, dach, tuer, fenster);
      wagen.position.set(L.iglu.x, 0, L.iglu.z); wagen.rotation.y = (L.iglu.dreh || 0) + Math.PI / 2;
      gr.add(wagen);

      // Bauzaun: Rahmen + undurchsichtige Plane mit Streifen in Spielerfarbe, Betonfüße
      var W = L.wand, zaun = new THREE.Group(), felder = 3, fb = W.b / felder;
      var plane = new THREE.MeshStandardMaterial({ map: ctx.textur("tm-plane-" + hex, function (c, w, h) {
        c.fillStyle = "#f4f1ea"; c.fillRect(0, 0, w, h);
        c.fillStyle = hex; c.fillRect(0, h * 0.68, w, h * 0.14);
        c.fillStyle = "#2b2b2b"; c.fillRect(0, h * 0.84, w, h * 0.05);
        c.strokeStyle = "rgba(0,0,0,.08)"; c.lineWidth = 2;
        for (var i = 0; i < w; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.stroke(); }
      }), roughness: 0.85, side: THREE.DoubleSide });
      var metall = new THREE.MeshStandardMaterial({ color: 0xaab2b8, metalness: 0.6, roughness: 0.4 });
      var beton = new THREE.MeshStandardMaterial({ color: 0x9c988f, roughness: 0.95 });
      for (var f = 0; f < felder; f++) {
        var x = -W.b / 2 + fb * (f + 0.5);
        var tuch = new THREE.Mesh(new THREE.PlaneGeometry(fb * 0.96, W.h - 0.2), plane);
        tuch.position.set(x, W.h / 2 + 0.1, 0); zaun.add(tuch);
        var rahmen = new THREE.Mesh(new THREE.BoxGeometry(fb * 0.98, W.h, 0.05), metall);
        rahmen.scale.set(1, 1, 1); rahmen.position.set(x, W.h / 2 + 0.05, -0.04); zaun.add(rahmen);
        var fuss = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.3), beton); fuss.position.set(x - fb / 2, 0.08, 0); zaun.add(fuss);
      }
      var fuss2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.3), beton); fuss2.position.set(W.b / 2, 0.08, 0); zaun.add(fuss2);
      zaun.position.set(W.x, 0, W.z);
      gr.add(zaun);

      var platte = new THREE.Mesh(new THREE.CircleGeometry(L.platz, 40), new THREE.MeshStandardMaterial({ color: 0xa69a86, roughness: 1 }));
      platte.rotation.x = -Math.PI / 2; platte.position.y = 0.01; platte.receiveShadow = true;
      var ring = new THREE.Mesh(new THREE.RingGeometry(L.platz - 0.12, L.platz, 48), new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: 0.75 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
      gr.add(platte, ring);
      gr.traverse(function (o) { if (o.isMesh && o !== platte && o !== ring) { o.castShadow = true; o.receiveShadow = true; } });
      return { gruppe: gr };
    },

    // Turm: Betonsockel + Gerüst, oben (6. Platz) rot-weißes Warnband und Rundumleuchte
    reihe: function (ctx, index) {
      var THREE = ctx.THREE, gr = new THREE.Group(), x = turmX(index);
      var sockel = new THREE.Mesh(new THREE.BoxGeometry(1.3, SOCKEL, 1.3), new THREE.MeshStandardMaterial({ color: 0xa9a59c, roughness: 0.95 }));
      sockel.position.y = SOCKEL / 2; sockel.receiveShadow = true; sockel.castShadow = true;
      var nr = H.nummer(ctx, index + 1, "#222222", 0.5);
      nr.position.set(0, SOCKEL / 2, 0.66);
      var basis = new THREE.Group(); basis.add(sockel, nr);
      var geruest = new THREE.Group();
      var rohr = new THREE.MeshStandardMaterial({ color: 0xd9822b, metalness: 0.4, roughness: 0.5 });
      var hoehe = SOCKEL + 6 * STAPEL + 0.1, e = 0.55;
      [[e, e], [-e, e], [e, -e], [-e, -e]].forEach(function (p) {
        var st = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, hoehe, 6), rohr);
        st.position.set(p[0], hoehe / 2, p[1]); geruest.add(st);
      });
      for (var l = 1; l <= 6; l++) {
        var y = SOCKEL + l * STAPEL - 0.02;
        [[0, e, 0], [0, -e, 0], [e, 0, 1], [-e, 0, 1]].forEach(function (q) {
          var quer = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, e * 2, 5), rohr);
          quer.rotation.z = Math.PI / 2; if (q[2]) quer.rotation.y = Math.PI / 2;
          quer.position.set(q[0], y, q[1]); geruest.add(quer);
        });
      }
      // Gefahrenzone: Warnband um die 6. Ebene + Rundumleuchte
      // offenes Band nur an den vier Seiten (oben/unten frei, damit man die Klötze sieht)
      var band = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.18, 4, 1, true),
        new THREE.MeshBasicMaterial({ map: ctx.textur("tm-warn", H.streifen("#ffffff", "#e0251b", false)), transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
      band.rotation.y = Math.PI / 4;
      band.position.y = SOCKEL + 5 * STAPEL + 0.05;
      var leuchte = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshStandardMaterial({ color: 0xff3020, emissive: 0xff2010, emissiveIntensity: 0.5 }));
      leuchte.position.set(e, hoehe + 0.08, e);
      geruest.add(band, leuchte);
      gr.add(basis, geruest);
      gr.position.x = x;
      var stufe = 0, bruch = 0;
      return {
        gruppe: gr,
        gefahr: function (s) { stufe = s; },
        brechen: function (k) { bruch = k; },
        update: function (t) {
          var b = bruch;
          geruest.rotation.z = -b * 1.25 + Math.sin(t * 30) * 0.02 * Math.min(1, b * 4) * (1 - b);
          geruest.position.y = -b * 0.4;
          geruest.position.x = b * 0.4;
          basis.position.y = Math.sin(t * 40) * 0.02 * Math.min(1, b * 5) * (1 - b);
          leuchte.material.emissiveIntensity = stufe ? (Math.sin(t * 10) > 0 ? 2.5 : 0.2) : 0.4;
          band.material.opacity = stufe ? 0.6 + Math.sin(t * 7) * 0.35 : 0.85;
        }
      };
    },

    // Bauhelm in Spielerfarbe
    accessoire: function (ctx, hex) {
      var THREE = ctx.THREE, h = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.35 });
      var schale = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat);
      var schirm = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.025, 20), mat);
      var kamm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.36), mat); kamm.position.y = 0.17;
      h.add(schale, schirm, kamm);
      h.userData.versatz = -0.03;
      return h;
    }
  };
})(window);
