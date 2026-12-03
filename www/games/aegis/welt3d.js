/* Aegis — 3D-Welt (three.js r164, klassisch über assets/tisch3d/three-global.js).

   Zeigt nur an, rechnet nichts: liest den Stand der Simulation (sim.js) und
   spielt deren Ereignisse ab. Leistung:
     · Gegner, Lebensbalken, Geschosse und Wolken sind InstancedMeshes
       (ein Zeichenaufruf je Gegnertyp, egal wie viele unterwegs sind)
     · Einheiten bestehen aus 3 zusammengefügten Teilen (Körper, Waffe, Glanz),
       Geometrien je Typ einmal gebaut und geteilt
     · Partikel in EINEM Points-Objekt mit festem Budget (Ringpuffer)
     · Detailstufe: Inseln, die nicht im Blick sind, zeigen Einheiten als
       einfache Marker (LOD)
     · Effekt-Objekte (Lichtsäulen, Ringe, Blitze) kommen aus Pools */
(function (g) {
  "use strict";
  var THREE = g.THREE;

  var RANG_FARBEN = ["#cfd6e0", "#6fdc6f", "#4aa8ff", "#b46bff", "#ff9a2e", "#ff4d5e", "#ffd34d"];
  var SPIELER_FARBEN = ["#ff7a3c", "#b48cff", "#3cc6c0", "#ffd166", "#ff5a7a", "#7ad36b", "#5aa0ff", "#e0e0e0"];
  var MAX_PARTIKEL = 2400;

  function farbe(h) { return new THREE.Color(h); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // ---------- Geometrie-Baukasten: Teile mit Farbe zu EINER Geometrie ----------
  function zusammen(teile) {
    var pos = [], nor = [], col = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    teile.forEach(function (t) {
      var geo = t.geo.index ? t.geo.toNonIndexed() : t.geo.clone();
      e.set(t.rot[0], t.rot[1], t.rot[2]);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(t.pos[0], t.pos[1], t.pos[2]), q, new THREE.Vector3(t.sc[0], t.sc[1], t.sc[2]));
      geo.applyMatrix4(m);
      geo.computeVertexNormals();
      var p = geo.attributes.position.array, n = geo.attributes.normal.array, c = farbe(t.farbe);
      for (var i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
      for (var j = 0; j < p.length / 3; j++) col.push(c.r, c.g, c.b);
      geo.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  }
  function Bau() {
    var listen = { k: [], w: [], l: [] };
    function teil(liste, geo, f, pos, rot, sc) {
      listen[liste].push({ geo: geo, farbe: f, pos: pos || [0, 0, 0], rot: rot || [0, 0, 0], sc: typeof sc === "number" ? [sc, sc, sc] : (sc || [1, 1, 1]) });
    }
    return {
      k: function (geo, f, p, r, s) { teil("k", geo, f, p, r, s); },   // Körper
      w: function (geo, f, p, r, s) { teil("w", geo, f, p, r, s); },   // Waffe (bewegt sich beim Angriff)
      l: function (geo, f, p, r, s) { teil("l", geo, f, p, r, s); },   // Leuchtteil (unbeleuchtet)
      fertig: function () {
        return { k: listen.k.length ? zusammen(listen.k) : null, w: listen.w.length ? zusammen(listen.w) : null, l: listen.l.length ? zusammen(listen.l) : null };
      }
    };
  }
  var G = {
    box: function (x, y, z) { return new THREE.BoxGeometry(x, y, z); },
    kug: function (r, s) { return new THREE.IcosahedronGeometry(r, s == null ? 1 : s); },
    zyl: function (a, b, h, n) { return new THREE.CylinderGeometry(a, b, h, n || 10); },
    kegel: function (r, h, n) { return new THREE.ConeGeometry(r, h, n || 10); },
    ring: function (r, d, n, bogen) { return new THREE.TorusGeometry(r, d, 6, n || 18, bogen || Math.PI * 2); },
    okt: function (r) { return new THREE.OctahedronGeometry(r, 0); }
  };
  var HAUT = "#f1c9a5";

  // Grundfigur: Gewand, Kopf (Höhe ~0.8)
  function figur(b, gewand, kopf, breite) {
    breite = breite || 1;
    b.k(G.zyl(0.13 * breite, 0.24 * breite, 0.5, 10), gewand, [0, 0.25, 0]);
    b.k(G.zyl(0.1 * breite, 0.13 * breite, 0.12, 10), gewand, [0, 0.55, 0]);
    b.k(G.kug(0.13, 1), kopf || HAUT, [0, 0.69, 0]);
  }
  // Wenn die Waffe sich drehen soll, wird sie um den Schulterpunkt gebaut (Mesh liegt dort).
  var SCHULTER = [0.16, 0.5, 0];

  var FORMEN = {
    lanze: function (b) {
      figur(b, "#b8862e");
      b.k(G.zyl(0.2, 0.25, 0.08, 10), "#8d6a2a", [0, 0.06, 0]);
      b.k(G.kug(0.145, 1), "#d9b04a", [0, 0.73, 0], 0, [1, 0.8, 1]);
      b.k(G.box(0.03, 0.14, 0.22), "#c0392b", [0, 0.86, 0]);
      b.k(G.zyl(0.17, 0.17, 0.03, 16), "#d9b04a", [-0.21, 0.38, 0.05], [0, 0, Math.PI / 2]);
      b.k(G.okt(0.05), "#fff3c4", [-0.235, 0.38, 0.05]);
      b.w(G.zyl(0.018, 0.018, 0.85, 6), "#7a5a33", [0.18, 0.55, 0.12], [Math.PI / 2 - 0.35, 0, 0]);
      b.w(G.kegel(0.045, 0.16, 6), "#e8e8f0", [0.18, 0.72, 0.6], [Math.PI / 2 - 0.35, 0, 0]);
    },
    titan: function (b) {
      figur(b, "#7a4a2a");
      b.k(G.kegel(0.17, 0.26, 10), "#9a5a2a", [0, 0.8, -0.02]);
      b.k(G.box(0.1, 0.32, 0.08), "#5a3a22", [0.02, 0.45, -0.17], [0.3, 0, 0]);
      b.k(G.zyl(0.012, 0.012, 0.2, 4), "#e8d6b0", [0.05, 0.64, -0.2], [0.3, 0, 0]);
      b.k(G.zyl(0.012, 0.012, 0.2, 4), "#e8d6b0", [-0.01, 0.64, -0.2], [0.3, 0, 0]);
      b.w(G.ring(0.3, 0.022, 14, Math.PI), "#5a3418", [0, 0.45, 0.2], [0, Math.PI / 2, Math.PI / 2]);
      b.w(G.zyl(0.006, 0.006, 0.6, 3), "#f0f0f0", [0, 0.45, 0.2]);
      b.l(G.okt(0.05), "#ffb347", [0, 0.45, 0.32]);
    },
    glut: function (b) {
      b.k(G.kegel(0.27, 0.62, 12), "#a3301e", [0, 0.31, 0]);
      b.k(G.kug(0.12, 1), HAUT, [0, 0.67, 0]);
      b.k(G.kegel(0.16, 0.34, 10), "#5a1a12", [0, 0.9, 0], [0.15, 0, 0]);
      b.k(G.zyl(0.2, 0.2, 0.02, 14), "#5a1a12", [0, 0.76, 0]);
      b.k(G.box(0.08, 0.18, 0.08), "#f4d06f", [0, 0.36, 0.21]);
      b.l(G.kug(0.1, 1), "#ffb03a", [0.24, 0.62, 0.12]);
      b.l(G.kug(0.06, 0), "#fff1a8", [0.24, 0.62, 0.12]);
    },
    frost: function (b) {
      b.k(G.zyl(0.16, 0.22, 0.18, 8), "#9fb6c8", [0, 0.09, 0]);
      b.k(G.zyl(0.05, 0.07, 0.3, 6), "#c9dbe8", [0, 0.32, 0]);
      b.l(G.okt(0.2), "#bfefff", [0, 0.68, 0], 0, [1, 1.5, 1]);
      b.w(G.okt(0.06), "#e6fbff", [0.3, 0.68, 0], 0, [1, 1.8, 1]);
      b.w(G.okt(0.05), "#e6fbff", [-0.2, 0.76, 0.22], 0, [1, 1.8, 1]);
      b.w(G.okt(0.05), "#e6fbff", [-0.1, 0.62, -0.28], 0, [1, 1.8, 1]);
    },
    schlange: function (b) {
      figur(b, "#2f7a3a");
      b.k(G.kegel(0.15, 0.22, 8), "#1f5a2a", [0, 0.82, 0]);
      b.k(G.ring(0.2, 0.045, 16), "#6fdc4a", [0, 0.3, 0], [Math.PI / 2, 0, 0]);
      b.k(G.ring(0.17, 0.04, 16), "#6fdc4a", [0, 0.42, 0], [Math.PI / 2 + 0.2, 0, 0]);
      b.k(G.kug(0.06, 1), "#6fdc4a", [0.16, 0.5, 0.12], 0, [1, 0.8, 1.4]);
      b.w(G.zyl(0.016, 0.016, 0.9, 5), "#4a3a22", [0.24, 0.45, 0.05]);
      b.l(G.kug(0.055, 1), "#9dff6a", [0.24, 0.92, 0.05]);
    },
    donner: function (b) {
      b.k(G.kegel(0.25, 0.7, 10), "#4b2d7a", [0, 0.35, 0]);
      b.k(G.kug(0.12, 1), "#c9b6ff", [0, 0.74, 0]);
      b.k(G.kegel(0.05, 0.25, 4), "#ffd34d", [0.07, 0.95, 0], [0, 0, -0.3]);
      b.k(G.kegel(0.05, 0.25, 4), "#ffd34d", [-0.07, 0.95, 0], [0, 0, 0.3]);
      b.w(G.kug(0.07, 1), "#e6dcff", [0.28, 0.6, 0]);
      b.w(G.kug(0.07, 1), "#e6dcff", [-0.28, 0.6, 0]);
      b.l(G.kug(0.045, 0), "#fffbe0", [0.28, 0.6, 0]);
      b.l(G.kug(0.045, 0), "#fffbe0", [-0.28, 0.6, 0]);
    },
    herold: function (b) {
      figur(b, "#2a4f9a");
      b.k(G.zyl(0.15, 0.15, 0.05, 12), "#f5d36b", [0, 0.8, 0]);
      b.k(G.zyl(0.1, 0.12, 0.1, 12), "#2a4f9a", [0, 0.85, 0]);
      b.k(G.zyl(0.015, 0.015, 1.15, 5), "#8a6a3a", [-0.24, 0.55, -0.05]);
      b.w(G.box(0.36, 0.28, 0.015), "#f5d36b", [-0.06, 0.95, -0.05]);
      b.w(G.box(0.36, 0.06, 0.02), "#2a4f9a", [-0.06, 0.87, -0.05]);
      b.k(G.kegel(0.05, 0.22, 8), "#ffd34d", [0.18, 0.62, 0.14], [Math.PI / 2, 0, 0]);
    },
    brunnen: function (b) {
      b.k(G.zyl(0.3, 0.25, 0.22, 12), "#b6aa98", [0, 0.11, 0]);
      b.k(G.zyl(0.26, 0.26, 0.04, 12), "#4fb3ff", [0, 0.21, 0]);
      b.k(G.zyl(0.06, 0.08, 0.35, 8), "#cbbfae", [0, 0.38, 0]);
      b.k(G.zyl(0.16, 0.12, 0.06, 10), "#b6aa98", [0, 0.56, 0]);
      b.l(G.kug(0.1, 1), "#8fd8ff", [0, 0.75, 0]);
      b.w(G.kug(0.04, 0), "#d8f3ff", [0.14, 0.75, 0]);
      b.w(G.kug(0.035, 0), "#d8f3ff", [-0.1, 0.81, 0.1]);
    },
    bolzen: function (b) {
      b.k(G.box(0.5, 0.12, 0.5), "#6a5034", [0, 0.08, 0]);
      b.k(G.zyl(0.05, 0.05, 0.35, 6), "#5a4028", [0, 0.3, 0]);
      b.w(G.box(0.12, 0.12, 0.7), "#8a6a44", [0, 0.5, 0.05]);
      b.w(G.ring(0.28, 0.03, 12, Math.PI), "#3a3a44", [0, 0.5, 0.3], [Math.PI / 2, 0, 0]);
      b.w(G.kegel(0.04, 0.16, 5), "#d8d8e0", [0, 0.5, 0.46], [Math.PI / 2, 0, 0]);
      b.k(G.zyl(0.03, 0.03, 0.4, 5), "#5a4028", [0.2, 0.2, -0.15], [0, 0, 0.5]);
    },
    sturm: function (b) {
      figur(b, "#5fae8a");
      b.k(G.kegel(0.16, 0.24, 8), "#3c7a5e", [0, 0.84, 0]);
      b.k(G.ring(0.3, 0.02, 16), "#d6fff0", [0, 0.25, 0], [Math.PI / 2, 0, 0]);
      b.w(G.ring(0.24, 0.02, 12, Math.PI), "#e8f4ee", [0, 0.48, 0.18], [0, Math.PI / 2, Math.PI / 2]);
      b.l(G.kug(0.05, 0), "#c8fff0", [0.2, 0.62, 0.1]);
    },
    erdbrecher: function (b) {
      b.k(G.box(0.46, 0.42, 0.34), "#8a6a44", [0, 0.32, 0]);
      b.k(G.kug(0.15, 0), "#7a5a38", [0, 0.64, 0.02]);
      b.k(G.box(0.14, 0.34, 0.14), "#6a4a2a", [0.3, 0.3, 0]);
      b.k(G.box(0.14, 0.34, 0.14), "#6a4a2a", [-0.3, 0.3, 0]);
      b.k(G.box(0.14, 0.12, 0.16), "#5a3a1a", [0.12, 0.06, 0]);
      b.k(G.box(0.14, 0.12, 0.16), "#5a3a1a", [-0.12, 0.06, 0]);
      b.w(G.zyl(0.03, 0.03, 0.6, 5), "#5a4028", [0.3, 0.75, 0]);
      b.w(G.box(0.3, 0.18, 0.18), "#9a9aa4", [0.3, 1.02, 0]);
      b.l(G.kug(0.04, 0), "#ffb03a", [0.06, 0.66, 0.14]);
      b.l(G.kug(0.04, 0), "#ffb03a", [-0.06, 0.66, 0.14]);
    },
    glutwurm: function (b) {
      b.k(G.kug(0.24, 1), "#c23a22", [0, 0.24, -0.05], 0, [1, 0.85, 1.2]);
      b.k(G.zyl(0.09, 0.13, 0.35, 8), "#c23a22", [0, 0.48, 0.08], [0.4, 0, 0]);
      b.k(G.kug(0.13, 1), "#d84a2a", [0, 0.68, 0.18], 0, [1, 0.9, 1.3]);
      b.k(G.kegel(0.04, 0.15, 4), "#3a1a10", [0.07, 0.8, 0.12], [-0.4, 0, -0.2]);
      b.k(G.kegel(0.04, 0.15, 4), "#3a1a10", [-0.07, 0.8, 0.12], [-0.4, 0, 0.2]);
      b.k(G.box(0.4, 0.02, 0.16), "#8a2a18", [0.25, 0.42, -0.08], [0, 0.3, 0.5]);
      b.k(G.box(0.4, 0.02, 0.16), "#8a2a18", [-0.25, 0.42, -0.08], [0, -0.3, -0.5]);
      b.l(G.kug(0.05, 0), "#ffd34d", [0, 0.7, 0.34]);
    },
    eisgolem: function (b) {
      b.k(G.okt(0.3), "#9fd6f2", [0, 0.36, 0], 0, [1, 1.1, 0.8]);
      b.k(G.okt(0.16), "#c4ecff", [0, 0.74, 0]);
      b.k(G.okt(0.12), "#9fd6f2", [0.3, 0.42, 0], 0, [1, 1.6, 1]);
      b.k(G.okt(0.12), "#9fd6f2", [-0.3, 0.42, 0], 0, [1, 1.6, 1]);
      b.l(G.kug(0.035, 0), "#e6fbff", [0.06, 0.76, 0.13]);
      b.l(G.kug(0.035, 0), "#e6fbff", [-0.06, 0.76, 0.13]);
    },
    zeitweberin: function (b) {
      b.k(G.kegel(0.26, 0.62, 12), "#6a4a9a", [0, 0.31, 0]);
      b.k(G.kug(0.12, 1), HAUT, [0, 0.67, 0]);
      b.k(G.kegel(0.15, 0.08, 10), "#d7b3ff", [0, 0.8, 0]);
      b.w(G.ring(0.34, 0.015, 24), "#f0e0ff", [0, 0.5, 0], [Math.PI / 2, 0, 0]);
      b.w(G.box(0.07, 0.12, 0.07), "#ffe7a1", [0.34, 0.5, 0]);
      b.l(G.okt(0.06), "#fff1c8", [0, 0.95, 0]);
    },
    pestkessel: function (b) {
      b.k(G.kug(0.3, 1), "#3a3a3a", [0, 0.3, 0], 0, [1, 0.8, 1]);
      b.k(G.zyl(0.26, 0.26, 0.05, 12), "#6fcf4a", [0, 0.5, 0]);
      b.k(G.zyl(0.03, 0.03, 0.2, 4), "#3a3a3a", [0.2, 0.06, 0.2]);
      b.k(G.zyl(0.03, 0.03, 0.2, 4), "#3a3a3a", [-0.2, 0.06, 0.2]);
      b.k(G.zyl(0.03, 0.03, 0.2, 4), "#3a3a3a", [0, 0.06, -0.25]);
      b.l(G.kug(0.08, 0), "#9dff6a", [0.08, 0.58, 0]);
      b.l(G.kug(0.06, 0), "#9dff6a", [-0.1, 0.62, 0.06]);
      b.w(G.kug(0.05, 0), "#b6ff8a", [0, 0.75, 0]);
    },
    schmied: function (b) {
      figur(b, "#7a5236", "#e0b090", 1.15);
      b.k(G.box(0.3, 0.28, 0.03), "#3a2a20", [0, 0.32, 0.17]);
      b.k(G.box(0.36, 0.14, 0.22), "#4a4a52", [-0.3, 0.07, 0.1]);
      b.w(G.zyl(0.02, 0.02, 0.32, 5), "#6a4a2a", [0.24, 0.62, 0.08]);
      b.w(G.box(0.16, 0.09, 0.09), "#8a8a94", [0.24, 0.78, 0.08]);
      b.l(G.box(0.12, 0.03, 0.08), "#ff9a3a", [-0.3, 0.15, 0.1]);
    },
    rune: function (b) {
      b.k(G.box(0.36, 0.7, 0.18), "#6a7a8a", [0, 0.35, 0], [0, 0, 0.05]);
      b.k(G.box(0.42, 0.08, 0.24), "#5a6a7a", [0, 0.04, 0]);
      b.l(G.box(0.05, 0.36, 0.02), "#5ae8ff", [0, 0.4, 0.1]);
      b.l(G.box(0.2, 0.04, 0.02), "#5ae8ff", [0, 0.5, 0.1]);
      b.w(G.okt(0.07), "#9ff4ff", [0, 0.9, 0]);
    },
    schatz: function (b) {
      b.k(G.kug(0.26, 1), "#e8c547", [0, 0.24, 0], 0, [1, 0.75, 1.3]);
      b.k(G.kug(0.12, 1), "#3a2a10", [0, 0.24, 0.32]);
      b.k(G.box(0.02, 0.25, 0.6), "#a88a2a", [0, 0.38, 0]);
      for (var i = 0; i < 3; i++) {
        b.k(G.zyl(0.015, 0.015, 0.24, 3), "#3a2a10", [0.24, 0.1, -0.15 + i * 0.15], [0, 0, 1.0]);
        b.k(G.zyl(0.015, 0.015, 0.24, 3), "#3a2a10", [-0.24, 0.1, -0.15 + i * 0.15], [0, 0, -1.0]);
      }
      b.w(G.zyl(0.06, 0.06, 0.02, 10), "#ffd34d", [0, 0.58, 0], [Math.PI / 2, 0, 0]);
    },
    fluch: function (b) {
      b.k(G.kegel(0.25, 0.68, 10), "#3a1a4a", [0, 0.34, 0]);
      b.k(G.kug(0.12, 1), "#2a1030", [0, 0.72, 0]);
      b.k(G.kegel(0.15, 0.32, 8), "#3a1a4a", [0, 0.88, -0.03], [-0.3, 0, 0]);
      b.l(G.kug(0.03, 0), "#ff5ad0", [0.05, 0.73, 0.11]);
      b.l(G.kug(0.03, 0), "#ff5ad0", [-0.05, 0.73, 0.11]);
      b.w(G.ring(0.1, 0.02, 12), "#c43aff", [0.26, 0.55, 0.1]);
    },
    klinge: function (b) {
      figur(b, "#25222f", "#3a3550");
      b.k(G.box(0.3, 0.05, 0.03), "#c43a4a", [0, 0.66, 0.12]);
      b.w(G.box(0.025, 0.4, 0.06), "#d8d8e8", [0.2, 0.55, 0.12], [0.6, 0, 0]);
      b.w(G.box(0.025, 0.4, 0.06), "#d8d8e8", [-0.2, 0.55, 0.12], [0.6, 0, 0]);
    },
    wandler: function (b) {
      b.k(G.kug(0.26, 1), "#e07ad0", [0, 0.3, 0], 0, [1, 1.1, 1]);
      b.k(G.kug(0.17, 1), "#f0a6e4", [0, 0.62, 0]);
      b.l(G.kug(0.05, 0), "#ffffff", [0.06, 0.66, 0.14]);
      b.l(G.kug(0.05, 0), "#ffffff", [-0.06, 0.66, 0.14]);
      b.w(G.kug(0.07, 0), "#7ad0ff", [0.3, 0.5, 0]);
      b.w(G.kug(0.06, 0), "#ffd34d", [-0.28, 0.4, 0.1]);
      b.w(G.kug(0.06, 0), "#6fdc4a", [0, 0.82, -0.2]);
    },
    sternseherin: function (b) {
      b.k(G.kegel(0.25, 0.64, 12), "#2a3470", [0, 0.32, 0]);
      b.k(G.kug(0.12, 1), HAUT, [0, 0.68, 0]);
      b.k(G.zyl(0.2, 0.2, 0.02, 14), "#1a2050", [0, 0.78, 0]);
      b.k(G.kegel(0.13, 0.32, 10), "#2a3470", [0, 0.94, 0]);
      b.w(G.zyl(0.05, 0.07, 0.42, 8), "#c9a24a", [0.24, 0.72, 0.1], [-0.9, 0, 0]);
      b.l(G.okt(0.05), "#ffffff", [0, 1.12, 0]);
      b.l(G.okt(0.035), "#ffe28a", [-0.18, 0.4, 0.2]);
    },
    bannritter: function (b) {
      figur(b, "#c9d2e0", "#c9d2e0");
      b.k(G.kug(0.14, 1), "#dfe6f0", [0, 0.72, 0], 0, [1, 1.05, 1]);
      b.k(G.box(0.2, 0.02, 0.02), "#2a2a30", [0, 0.72, 0.13]);
      b.k(G.box(0.03, 0.18, 0.2), "#4a7aff", [0, 0.86, 0]);
      b.k(G.box(0.05, 0.36, 0.28), "#e8eef8", [-0.22, 0.36, 0.06]);
      b.l(G.box(0.02, 0.2, 0.04), "#7ab0ff", [-0.25, 0.36, 0.06]);
      b.w(G.box(0.04, 0.5, 0.06), "#f0f4ff", [0.2, 0.55, 0.12], [0.3, 0, 0]);
    },
    // Ersatz für noch nicht ausgearbeitete Einheiten (Lexikon-Vorschau)
    standard: function (b, d) {
      figur(b, d.farbe || "#888888");
      b.k(G.kegel(0.15, 0.24, 8), d.farbe || "#888888", [0, 0.85, 0]);
      b.l(G.okt(0.07), "#ffffff", [0.22, 0.55, 0.1]);
    }
  };
  // Lage der Waffen-/Leuchtteile (Mesh-Ursprung) je Form; dort dreht/wippt das Teil.
  var DREHPUNKT = {
    lanze: { w: SCHULTER, l: [0, 0, 0] }, titan: { w: [0, 0.45, 0.05], l: [0, 0.45, 0.32] }, glut: { w: [0, 0, 0], l: [0.24, 0.62, 0.12] },
    frost: { w: [0, 0.68, 0], l: [0, 0.68, 0] }, schlange: { w: [0.24, 0.45, 0], l: [0.24, 0.92, 0.05] },
    donner: { w: [0, 0.6, 0], l: [0, 0.6, 0] }, herold: { w: [-0.24, 0.95, -0.05], l: [0, 0, 0] },
    brunnen: { w: [0, 0.75, 0], l: [0, 0.75, 0] }, standard: { w: [0, 0, 0], l: [0, 0, 0] },
    bolzen: { w: [0, 0.5, 0], l: [0, 0, 0] }, sturm: { w: [0, 0.48, 0.1], l: [0, 0, 0] }, erdbrecher: { w: [0.3, 0.5, 0], l: [0, 0, 0] },
    glutwurm: { w: [0, 0, 0], l: [0, 0, 0] }, eisgolem: { w: [0, 0, 0], l: [0, 0, 0] }, zeitweberin: { w: [0, 0.5, 0], l: [0, 0.95, 0] },
    pestkessel: { w: [0, 0.75, 0], l: [0, 0.6, 0] }, schmied: { w: [0.24, 0.5, 0.08], l: [0, 0, 0] }, rune: { w: [0, 0.9, 0], l: [0, 0, 0] },
    schatz: { w: [0, 0.58, 0], l: [0, 0, 0] }, fluch: { w: [0.26, 0.55, 0.1], l: [0, 0, 0] }, klinge: { w: [0, 0.5, 0.1], l: [0, 0, 0] },
    wandler: { w: [0, 0.5, 0], l: [0, 0, 0] }, sternseherin: { w: [0.24, 0.6, 0.1], l: [0, 0, 0] }, bannritter: { w: [0.2, 0.4, 0.1], l: [0, 0, 0] }
  };

  // ======================================================================
  function create(canvas, cfg, opt) {
    opt = opt || {};
    var Sim = g.AegisSim;
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: (g.devicePixelRatio || 1) < 2, powerPreference: "high-performance" });
    var pr = Math.min(g.devicePixelRatio || 1, (g.innerWidth < 800 ? 1.75 : 2));
    renderer.setPixelRatio(pr);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(40, 1, 0.3, 400);
    var welt = new THREE.Group(); scene.add(welt);
    var T3D = g.BFTisch3D && THREE.GLTFLoader ? g.BFTisch3D.create(THREE, { GLTFLoader: THREE.GLTFLoader }) : null;
    var R = Sim.raster(cfg), P = Sim.pfad(cfg);
    var skin = null, skinId = null;

    // ---------- Materialien ----------
    var MAT = {
      vfarbe: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7, metalness: 0.05 }),
      glanz: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      add: function (f, o) { return new THREE.MeshBasicMaterial({ color: f, transparent: true, opacity: o == null ? 1 : o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }); },
      stein: new THREE.MeshStandardMaterial({ color: 0x8c8c8c, flatShading: true, roughness: 1 })
    };
    var rangMat = RANG_FARBEN.map(function (f) { return new THREE.MeshBasicMaterial({ color: f, toneMapped: false }); });
    var rangGlow = RANG_FARBEN.map(function (f) { return MAT.add(f, 0.5); });

    // ---------- Himmel, Licht, Wolken, Sterne ----------
    var himmelMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { oben: { value: farbe("#3d7ad6") }, mitte: { value: farbe("#a9d4ff") }, unten: { value: farbe("#f3e6d0") } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 oben; uniform vec3 mitte; uniform vec3 unten; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mitte, oben, pow(h, 0.6)) : mix(mitte, unten, pow(-h, 0.5)); gl_FragColor = vec4(c, 1.0); }"
    });
    var himmel = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 16), himmelMat);
    scene.add(himmel);
    var hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.3);
    var sonne = new THREE.DirectionalLight(0xffffff, 2.5);
    sonne.castShadow = true;
    sonne.shadow.mapSize.set(1024, 1024);
    var sc = sonne.shadow.camera; sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 60;
    sonne.shadow.bias = -0.0008;
    scene.add(hemi, sonne, sonne.target);

    var wolken = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }), 70);
    wolken.frustumCulled = false;
    scene.add(wolken);
    var wolkenDaten = [];
    (function () {
      var m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      for (var i = 0; i < 70; i++) {
        var a = (i / 70) * Math.PI * 2 + Math.sin(i * 12.9) * 0.4, r = 26 + (i * 37 % 70);
        var d = { a: a, r: r, y: -22 - (i * 13 % 9), s: 2.2 + (i * 7 % 5) * 0.6, v: 0.004 + (i % 5) * 0.001 };
        wolkenDaten.push(d);
        p.set(Math.cos(a) * r, d.y, Math.sin(a) * r); s.set(d.s * 1.8, d.s * 0.6, d.s);
        m.compose(p, q, s); wolken.setMatrixAt(i, m);
      }
    })();
    var sterne = (function () {
      var n = 900, pos = new Float32Array(n * 3);
      for (var i = 0; i < n; i++) {
        var u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = 250;
        pos[i * 3] = Math.sqrt(1 - u * u) * Math.cos(t) * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = Math.sqrt(1 - u * u) * Math.sin(t) * r;
      }
      var geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      var pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.3, sizeAttenuation: false, fog: false }));
      pts.visible = false; scene.add(pts);
      return pts;
    })();

    // ---------- Partikel (ein Ringpuffer) ----------
    var partikelTex = (function () {
      var c = document.createElement("canvas"); c.width = c.height = 64;
      var x = c.getContext("2d"), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.6)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    var PT = {
      pos: new Float32Array(MAX_PARTIKEL * 3), col: new Float32Array(MAX_PARTIKEL * 3),
      vel: new Float32Array(MAX_PARTIKEL * 3), basis: new Float32Array(MAX_PARTIKEL * 3),
      leben: new Float32Array(MAX_PARTIKEL), max: new Float32Array(MAX_PARTIKEL), schwer: new Float32Array(MAX_PARTIKEL), next: 0
    };
    var ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute("position", new THREE.BufferAttribute(PT.pos, 3).setUsage(THREE.DynamicDrawUsage));
    ptGeo.setAttribute("color", new THREE.BufferAttribute(PT.col, 3).setUsage(THREE.DynamicDrawUsage));
    var partikel = new THREE.Points(ptGeo, new THREE.PointsMaterial({ size: 0.22, map: partikelTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    partikel.frustumCulled = false;
    scene.add(partikel);
    var tmpC = new THREE.Color();
    var partikelFaktor = 1, wackelnAn = true;
    function funken(p, f, n, o) {
      o = o || {};
      n = Math.ceil(n * partikelFaktor);
      tmpC.set(f);
      var tempo = o.tempo || 2, hoch = o.hoch || 0, leben = o.leben || 0.7, schwer = o.schwer == null ? 4 : o.schwer;
      for (var i = 0; i < n; i++) {
        var k = PT.next; PT.next = (PT.next + 1) % MAX_PARTIKEL;
        var a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, r = Math.sqrt(1 - u * u), v = tempo * (0.4 + Math.random() * 0.6);
        PT.pos[k * 3] = p.x + (o.streu ? (Math.random() - 0.5) * o.streu : 0);
        PT.pos[k * 3 + 1] = p.y + (o.streuY ? Math.random() * o.streuY : 0);
        PT.pos[k * 3 + 2] = p.z + (o.streu ? (Math.random() - 0.5) * o.streu : 0);
        PT.vel[k * 3] = Math.cos(a) * r * v; PT.vel[k * 3 + 1] = Math.abs(u) * v * (o.nachOben ? 1.5 : 1) + hoch; PT.vel[k * 3 + 2] = Math.sin(a) * r * v;
        PT.basis[k * 3] = tmpC.r; PT.basis[k * 3 + 1] = tmpC.g; PT.basis[k * 3 + 2] = tmpC.b;
        PT.leben[k] = PT.max[k] = leben * (0.6 + Math.random() * 0.4);
        PT.schwer[k] = schwer;
      }
    }
    function partikelTick(dt) {
      for (var k = 0; k < MAX_PARTIKEL; k++) {
        if (PT.leben[k] <= 0) { PT.col[k * 3] = PT.col[k * 3 + 1] = PT.col[k * 3 + 2] = 0; continue; }
        PT.leben[k] -= dt;
        var f = Math.max(0, PT.leben[k] / PT.max[k]);
        PT.vel[k * 3 + 1] -= PT.schwer[k] * dt;
        PT.pos[k * 3] += PT.vel[k * 3] * dt; PT.pos[k * 3 + 1] += PT.vel[k * 3 + 1] * dt; PT.pos[k * 3 + 2] += PT.vel[k * 3 + 2] * dt;
        PT.col[k * 3] = PT.basis[k * 3] * f; PT.col[k * 3 + 1] = PT.basis[k * 3 + 1] * f; PT.col[k * 3 + 2] = PT.basis[k * 3 + 2] * f;
      }
      ptGeo.attributes.position.needsUpdate = true;
      ptGeo.attributes.color.needsUpdate = true;
    }

    // ---------- Effekt-Pools: Lichtsäulen, Druckwellen, Blitze ----------
    var effekte = [];
    var saeulenGeo = new THREE.CylinderGeometry(0.45, 0.45, 1, 16, 1, true);
    saeulenGeo.translate(0, 0.5, 0);
    var ringGeo = new THREE.RingGeometry(0.8, 1, 40);
    ringGeo.rotateX(-Math.PI / 2);
    var pool = { saeule: [], ring: [], blitz: [] };
    function ausPool(art) {
      var o = pool[art].pop();
      if (o) { o.visible = true; return o; }
      if (art === "saeule") o = new THREE.Mesh(saeulenGeo, MAT.add(0xffffff, 0.6));
      else if (art === "ring") o = new THREE.Mesh(ringGeo, MAT.add(0xffffff, 0.8));
      else {
        o = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(3 * 40), 3)),
          new THREE.LineBasicMaterial({ color: 0xd9c8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        o.frustumCulled = false;
      }
      o.userData.art = art;
      scene.add(o);
      return o;
    }
    function zurueck(o) { o.visible = false; scene.remove(o); if (pool[o.userData.art]) pool[o.userData.art].push(o); }
    function effekt(o, dauer, fn) { effekte.push({ o: o, t: 0, d: dauer, fn: fn }); }
    function saeule(p, f, hoch, dauer, breite) {
      var o = ausPool("saeule"); o.material.color.set(f); o.position.copy(p);
      effekt(o, dauer, function (k) {
        o.scale.set((breite || 1) * (1 - k * 0.6), hoch * Math.min(1, k * 5), (breite || 1) * (1 - k * 0.6));
        o.material.opacity = 0.7 * (1 - k);
      });
    }
    function welle(p, f, gross, dauer) {
      var o = ausPool("ring"); o.material.color.set(f); o.position.copy(p); o.position.y += 0.05;
      effekt(o, dauer, function (k) { var s = 0.2 + gross * k; o.scale.set(s, 1, s); o.material.opacity = 0.9 * (1 - k); });
    }
    function blitz(punkte) {
      var o = ausPool("blitz"), arr = o.geometry.attributes.position.array, n = 0;
      for (var i = 0; i < punkte.length - 1 && n < 39; i++) {
        var a = punkte[i], b = punkte[i + 1];
        for (var s = 0; s < 6 && n < 39; s++) {
          var k = s / 6, j = s === 0 ? 0 : 0.15;
          arr[n * 3] = lerp(a.x, b.x, k) + (Math.random() - 0.5) * j;
          arr[n * 3 + 1] = lerp(a.y, b.y, k) + (Math.random() - 0.5) * j;
          arr[n * 3 + 2] = lerp(a.z, b.z, k) + (Math.random() - 0.5) * j;
          n++;
        }
      }
      var l = punkte[punkte.length - 1];
      arr[n * 3] = l.x; arr[n * 3 + 1] = l.y; arr[n * 3 + 2] = l.z; n++;
      o.geometry.setDrawRange(0, n);
      o.geometry.attributes.position.needsUpdate = true;
      effekt(o, 0.22, function (k) { o.material.opacity = (1 - k) * (Math.random() * 0.5 + 0.5); });
    }
    function effekteTick(dt) {
      for (var i = effekte.length - 1; i >= 0; i--) {
        var e = effekte[i];
        e.t += dt;
        var k = Math.min(1, e.t / e.d);
        e.fn(k, dt);
        if (k >= 1) { effekte.splice(i, 1); if (e.o) zurueck(e.o); }
      }
    }

    // ---------- Geschosse (Instanzen, Farbe je Instanz) ----------
    var MAX_GESCHOSS = 300;
    var geschossMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.07, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), MAX_GESCHOSS);
    geschossMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    geschossMesh.frustumCulled = false;
    geschossMesh.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(geschossMesh);
    var geschosse = [];

    // ---------- Gegner (Instanzen je Typ) ----------
    var GEGNER_FORM = {
      laeufer: function (b, c) {
        b.k(G.kegel(0.42, 0.85, 8), c, [0, 0.42, 0]);
        b.k(G.kug(0.24, 1), "#2a2140", [0, 0.82, 0.02]);
        b.k(G.kug(0.05, 0), "#ffe36a", [0.08, 0.84, 0.21]);
        b.k(G.kug(0.05, 0), "#ffe36a", [-0.08, 0.84, 0.21]);
      },
      flitzer: function (b, c) {
        b.k(G.kug(0.36, 1), c, [0, 0.32, 0], 0, [1, 0.7, 1.3]);
        b.k(G.kegel(0.1, 0.36, 5), "#ffd0d8", [0.15, 0.55, -0.1], [-0.6, 0, 0.3]);
        b.k(G.kegel(0.1, 0.36, 5), "#ffd0d8", [-0.15, 0.55, -0.1], [-0.6, 0, -0.3]);
        b.k(G.kug(0.06, 0), "#fff7a0", [0.1, 0.38, 0.4]);
        b.k(G.kug(0.06, 0), "#fff7a0", [-0.1, 0.38, 0.4]);
      },
      panzer: function (b, c) {
        b.k(G.kug(0.48, 1), c, [0, 0.3, 0], 0, [1.1, 0.75, 1.25]);
        b.k(G.box(0.5, 0.2, 0.6), "#2e3d40", [0, 0.16, 0]);
        b.k(G.kug(0.18, 1), "#2e3d40", [0, 0.28, 0.55]);
        b.k(G.kegel(0.07, 0.2, 5), "#d0d8d8", [0, 0.68, 0], 0, [1, 1, 1]);
        b.k(G.kegel(0.06, 0.16, 5), "#d0d8d8", [0, 0.6, -0.3], [-0.5, 0, 0]);
      },
      dieb: function (b, c) {
        b.k(G.kegel(0.36, 0.7, 7), "#3a2a4a", [0, 0.35, 0]);
        b.k(G.kug(0.2, 1), "#2a1a30", [0, 0.72, 0]);
        b.k(G.kug(0.22, 1), c, [0, 0.42, -0.3], 0, [1, 1.1, 0.8]);
        b.k(G.kug(0.05, 0), "#ffe36a", [0.07, 0.74, 0.18]);
        b.k(G.kug(0.05, 0), "#ffe36a", [-0.07, 0.74, 0.18]);
      },
      irrlicht: function (b, c) {
        b.k(G.kug(0.3, 1), c, [0, 0.45, 0]);
        b.k(G.kug(0.15, 0), "#ffffff", [0, 0.45, 0.12]);
      }
    };
    var gegnerMesh = {};
    var dummy = new THREE.Object3D();
    Object.keys(GEGNER_FORM).forEach(function (t) {
      var b = Bau(), d = cfg.gegner[t];
      GEGNER_FORM[t](b, d.farbe);
      var geo = b.fertig().k, s = d.groesse / 0.42 * 0.85;
      geo.scale(s, s, s);
      var mat = t === "irrlicht" ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }) : MAT.vfarbe;
      var m = new THREE.InstancedMesh(geo, mat, 400);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = t !== "irrlicht";
      m.frustumCulled = false;
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.count = 0;
      scene.add(m);
      gegnerMesh[t] = m;
    });
    // Lebensbalken: Hintergrund + Füllung, zur Kamera gedreht
    var balkenGeo = new THREE.PlaneGeometry(1, 1);
    var balkenHG = new THREE.InstancedMesh(balkenGeo, new THREE.MeshBasicMaterial({ color: 0x1a1414, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false }), 600);
    var balkenFG = new THREE.InstancedMesh(balkenGeo, new THREE.MeshBasicMaterial({ toneMapped: false, depthWrite: false, transparent: true }), 600);
    [balkenHG, balkenFG].forEach(function (m) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.renderOrder = 5; m.count = 0; scene.add(m); });
    balkenFG.setColorAt(0, new THREE.Color(1, 1, 1));

    // ---------- Bosse (eigene Modelle) ----------
    var BOSS_FORM = {
      steinkoloss: function (b, c) {
        b.k(G.box(1.1, 1.0, 0.8), c, [0, 1.0, 0], [0, 0, 0.05]);
        b.k(G.kug(0.38, 0), "#6e6456", [0, 1.75, 0.05]);
        b.k(G.box(0.38, 0.9, 0.38), "#6e6456", [0.78, 0.9, 0], [0, 0, 0.25]);
        b.k(G.box(0.38, 0.9, 0.38), "#6e6456", [-0.78, 0.9, 0], [0, 0, -0.25]);
        b.k(G.box(0.36, 0.55, 0.4), "#5e5548", [0.28, 0.27, 0]);
        b.k(G.box(0.36, 0.55, 0.4), "#5e5548", [-0.28, 0.27, 0]);
        b.l(G.kug(0.07, 0), "#ffb03a", [0.13, 1.8, 0.37]);
        b.l(G.kug(0.07, 0), "#ffb03a", [-0.13, 1.8, 0.37]);
        b.l(G.box(0.3, 0.3, 0.05), "#ff7a2a", [0, 1.1, 0.42]);
      },
      nebelfuerstin: function (b, c) {
        b.k(G.kegel(0.7, 1.7, 12), c, [0, 0.85, 0]);
        b.k(G.kug(0.3, 1), "#e6ecff", [0, 1.9, 0]);
        b.k(G.kegel(0.12, 0.45, 5), "#cfd8ff", [0, 2.35, 0]);
        b.k(G.kegel(0.09, 0.35, 5), "#cfd8ff", [0.18, 2.25, 0], [0, 0, -0.4]);
        b.k(G.kegel(0.09, 0.35, 5), "#cfd8ff", [-0.18, 2.25, 0], [0, 0, 0.4]);
        b.l(G.kug(0.06, 0), "#5af0ff", [0.1, 1.95, 0.27]);
        b.l(G.kug(0.06, 0), "#5af0ff", [-0.1, 1.95, 0.27]);
        b.l(G.ring(0.85, 0.03, 30), "#bfe6ff", [0, 0.25, 0], [Math.PI / 2, 0, 0]);
      },
      schwarmmutter: function (b, c) {
        b.k(G.kug(0.9, 1), c, [0, 0.9, -0.3], 0, [1, 0.8, 1.3]);
        b.k(G.kug(0.45, 1), "#4f7a2a", [0, 1.0, 0.75]);
        for (var i = 0; i < 3; i++) {
          b.k(G.zyl(0.05, 0.05, 1.1, 5), "#2e4a18", [0.8, 0.4, 0.5 - i * 0.55], [0, 0, 0.9]);
          b.k(G.zyl(0.05, 0.05, 1.1, 5), "#2e4a18", [-0.8, 0.4, 0.5 - i * 0.55], [0, 0, -0.9]);
        }
        b.l(G.kug(0.22, 1), "#c6ff6a", [0, 1.4, -0.6]);
        b.l(G.kug(0.18, 1), "#c6ff6a", [0.35, 1.1, -0.9]);
        b.l(G.kug(0.08, 0), "#ff4a4a", [0.16, 1.1, 1.13]);
        b.l(G.kug(0.08, 0), "#ff4a4a", [-0.16, 1.1, 1.13]);
      },
      verschlinger: function (b, c) {
        b.k(G.kug(0.95, 1), c, [0, 1.0, 0], 0, [1, 1, 1.1]);
        b.k(G.kegel(0.95, 0.5, 12), "#3a0f1d", [0, 0.25, 0], [Math.PI, 0, 0]);
        for (var i = 0; i < 6; i++) {
          var a = (i / 6) * Math.PI - Math.PI / 2;
          b.k(G.kegel(0.09, 0.3, 4), "#f4eedc", [Math.sin(a) * 0.55, 0.95, 0.75 + Math.cos(a) * 0.1], [Math.PI, 0, 0]);
        }
        b.k(G.kegel(0.16, 0.6, 6), "#2a0a14", [0.55, 1.85, 0], [0, 0, -0.5]);
        b.k(G.kegel(0.16, 0.6, 6), "#2a0a14", [-0.55, 1.85, 0], [0, 0, 0.5]);
        b.l(G.kug(0.12, 1), "#ff2a4a", [0.3, 1.45, 0.78]);
        b.l(G.kug(0.12, 1), "#ff2a4a", [-0.3, 1.45, 0.78]);
      }
    };
    var bossGeo = {};
    function bossBauen(typ) {
      if (!bossGeo[typ]) {
        var b = Bau(), d = cfg.gegner.bosse[typ];
        (BOSS_FORM[typ] || BOSS_FORM.steinkoloss)(b, d.farbe);
        bossGeo[typ] = b.fertig();
      }
      var grp = new THREE.Group(), geo = bossGeo[typ], s = 0.75 * (cfg.gegner.bosse[typ].groesse || 1);
      var k = new THREE.Mesh(geo.k, MAT.vfarbe.clone()); k.castShadow = true; grp.add(k);
      k.material.transparent = true;
      if (geo.l) grp.add(new THREE.Mesh(geo.l, MAT.glanz));
      grp.scale.setScalar(s);
      grp.userData = { s: s, intro: 0, koerper: k };
      return grp;
    }

    // ---------- Einheiten ----------
    var einheitGeo = {};
    function einheitTeile(typ) {
      if (!einheitGeo[typ]) {
        var d = cfg.einheiten[typ], form = FORMEN[typ] ? typ : "standard", b = Bau();
        FORMEN[form](b, d);
        var t = b.fertig(), dp = DREHPUNKT[form];
        // Waffen-/Leuchtteile um ihren Drehpunkt verschieben (Mesh liegt dann am Drehpunkt)
        if (t.w) t.w.translate(-dp.w[0], -dp.w[1], -dp.w[2]);
        if (t.l) t.l.translate(-dp.l[0], -dp.l[1], -dp.l[2]);
        einheitGeo[typ] = { t: t, dp: dp, form: form };
      }
      return einheitGeo[typ];
    }
    var sockelGeo = new THREE.CylinderGeometry(0.36, 0.4, 0.1, 18);
    var sockelMat = new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.8, flatShading: true });
    var rangRingGeo = new THREE.TorusGeometry(0.38, 0.03, 6, 28); rangRingGeo.rotateX(Math.PI / 2);
    var punktGeo = {};
    function rangPunkte(r) {
      if (!punktGeo[r]) {
        var b = Bau();
        for (var i = 0; i < r; i++) {
          var a = (i - (r - 1) / 2) * 0.28;
          b.k(G.okt(0.055), "#ffffff", [Math.sin(a) * 0.42, 0.08, Math.cos(a) * 0.42]);
        }
        punktGeo[r] = b.fertig().k;
      }
      return punktGeo[r];
    }
    var haloGeo = new THREE.TorusGeometry(0.22, 0.025, 6, 24); haloGeo.rotateX(Math.PI / 2);
    var markerGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.5, 8); markerGeo.translate(0, 0.25, 0);
    var markerMats = {};

    function einheitBauen(e, detail) {
      var d = cfg.einheiten[e.t], root = new THREE.Group(), r = e.r;
      var sockel = new THREE.Mesh(sockelGeo, sockelMat); sockel.position.y = 0.05; sockel.receiveShadow = true; root.add(sockel);
      var ring = new THREE.Mesh(rangRingGeo, rangMat[r - 1]); ring.position.y = 0.1; root.add(ring);
      var pkt = new THREE.Mesh(rangPunkte(r), rangMat[r - 1]); pkt.position.y = 0.04; root.add(pkt);
      var fig = new THREE.Group(); fig.position.y = 0.1; root.add(fig);
      var ud = { u: e.u, r: r, t: e.t, fig: fig, waffe: null, licht: null, anim: 0, wink: 0, yaw: 0, pop: 0, stein: null, detail: detail };
      if (detail) {
        var teile = einheitTeile(e.t);
        var k = new THREE.Mesh(teile.t.k, MAT.vfarbe); k.castShadow = true; fig.add(k);
        if (teile.t.w) { var w = new THREE.Mesh(teile.t.w, MAT.vfarbe); w.position.fromArray(teile.dp.w); w.castShadow = true; fig.add(w); ud.waffe = w; }
        if (teile.t.l) { var l = new THREE.Mesh(teile.t.l, MAT.glanz); l.position.fromArray(teile.dp.l); fig.add(l); ud.licht = l; }
        ud.form = teile.form;
      } else {
        if (!markerMats[e.t]) markerMats[e.t] = new THREE.MeshStandardMaterial({ color: d.farbe, flatShading: true });
        fig.add(new THREE.Mesh(markerGeo, markerMats[e.t]));
        ud.form = "marker";
      }
      fig.scale.setScalar(0.9 + 0.07 * (r - 1));
      if (r >= 5) {
        var glow = new THREE.Mesh(saeulenGeo, rangGlow[r - 1]);
        glow.scale.set(0.85, 0.25 + (r - 5) * 0.1, 0.85); glow.position.y = 0.08; root.add(glow);
      }
      if (r >= 7) {
        var halo = new THREE.Mesh(haloGeo, rangMat[6]); halo.position.y = 1.08; fig.add(halo); ud.halo = halo;
      }
      root.userData = ud;
      return root;
    }

    // ---------- Inseln ----------
    var inseln = [], turm = null, n = 0, meinIdx = 0, fokus = 0;
    var feldGeo, markGeo, INSEL_RX, INSEL_RZ;
    function masse(c) {
      cfg = c; R = Sim.raster(cfg); P = Sim.pfad(cfg);
      feldGeo = new THREE.BoxGeometry(R.S * 0.92, 0.14, R.S * 0.92);
      markGeo = new THREE.PlaneGeometry(R.S * 0.9, R.S * 0.9); markGeo.rotateX(-Math.PI / 2);
      INSEL_RX = R.C * R.S / 2 + cfg.regeln.raster.pfadAbstand + 1.55;
      INSEL_RZ = R.Z * R.S / 2 + cfg.regeln.raster.pfadAbstand + 1.9;
    }
    masse(cfg);
    var TEAM_FARBEN = ["#ff5a5a", "#4a9aff", "#5ad46a", "#ffc94a"], modus = "solo";
    var TOP = 0.3;   // Oberkante der Insel (Gras)

    function zitterGeo(geo, staerke, seed) {
      var p = geo.attributes.position, v = new THREE.Vector3();
      for (var i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        var h = Math.sin(v.x * 3.1 + seed) * Math.cos(v.z * 2.7 + seed * 1.7) * Math.sin(v.y * 1.9 + seed * 0.3);
        p.setXYZ(i, v.x * (1 + h * staerke), v.y, v.z * (1 + h * staerke));
      }
      geo.computeVertexNormals();
      return geo;
    }
    function inselBauen(i, ins) {
      var grp = new THREE.Group(), mats = {
        gras: new THREE.MeshStandardMaterial({ color: skin.gras, flatShading: true, roughness: 0.95 }),
        fels: new THREE.MeshStandardMaterial({ color: skin.fels, flatShading: true, roughness: 1 }),
        fels2: new THREE.MeshStandardMaterial({ color: skin.fels2, flatShading: true, roughness: 1 }),
        pfad: new THREE.MeshStandardMaterial({ color: skin.pfad, flatShading: true, roughness: 0.9, emissive: skin.pfadGlanz, emissiveIntensity: skin.glut || skin.pfadGlanz !== "#000000" ? 0.6 : 0 }),
        feld: new THREE.MeshStandardMaterial({ color: skin.feld, flatShading: true, roughness: 0.8 }),
        rand: new THREE.MeshStandardMaterial({ color: skin.rand, flatShading: true, roughness: 0.9 })
      };
      // Oberseite (elliptisch, leicht unregelmäßig)
      var top = new THREE.Mesh(zitterGeo(new THREE.CylinderGeometry(1, 0.92, 0.6, 36, 1), 0.06, i * 3.3), mats.gras);
      top.scale.set(INSEL_RX, 1, INSEL_RZ); top.receiveShadow = true;
      grp.add(top);
      // Felsen darunter
      var unten = new THREE.Mesh(zitterGeo(new THREE.ConeGeometry(0.92, 1, 14, 3), 0.18, i * 1.7 + 2), mats.fels);
      unten.rotation.x = Math.PI; unten.scale.set(INSEL_RX, 5.5, INSEL_RZ); unten.position.y = -0.3 - 2.75;
      grp.add(unten);
      for (var k = 0; k < 4; k++) {
        var st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5 + (k % 2) * 0.3, 0), mats.fels2);
        var a = k * 1.7 + i;
        st.position.set(Math.cos(a) * INSEL_RX * 0.55, -2.2 - k * 0.6, Math.sin(a) * INSEL_RZ * 0.55);
        grp.add(st);
      }
      // Pfad
      var bw = 0.82;
      for (var s = 0; s < P.pts.length - 1; s++) {
        var a0 = P.pts[s], a1 = P.pts[s + 1], len = P.seg[s];
        var weg = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(a1[0] - a0[0]) + bw, 0.08, Math.abs(a1[1] - a0[1]) + bw), mats.pfad);
        weg.position.set((a0[0] + a1[0]) / 2, TOP + 0.02, (a0[1] + a1[1]) / 2);
        weg.receiveShadow = true;
        grp.add(weg);
        void len;
      }
      // Raster + Mauer
      var felder = [], marks = [];
      var sockel = new THREE.Mesh(new THREE.BoxGeometry(R.C * R.S + 0.3, 0.2, R.Z * R.S + 0.3), mats.rand);
      sockel.position.y = TOP + 0.04; sockel.receiveShadow = true; grp.add(sockel);
      for (var f = 0; f < R.n; f++) {
        var fp = Sim.feldPos(cfg, f);
        var feld = new THREE.Mesh(feldGeo, mats.feld);
        feld.position.set(fp[0], TOP + 0.16, fp[1]); feld.receiveShadow = true; feld.userData.f = f;
        grp.add(feld); felder.push(feld);
        var mk = new THREE.Mesh(markGeo, MAT.add(0xffffff, 0)); mk.position.set(fp[0], TOP + 0.245, fp[1]); mk.renderOrder = 2;
        grp.add(mk); marks.push(mk);
      }
      // Portal (Start) und Tor mit Lebenskristallen (Ende)
      var pA = P.pts[0], pE = P.pts[P.pts.length - 1];
      var portal = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.09, 8, 28), new THREE.MeshStandardMaterial({ color: 0x2a1a40, emissive: 0x8a4dff, emissiveIntensity: 1.4, flatShading: true }));
      portal.position.set(pA[0], TOP + 0.7, pA[1] + 0.35);
      grp.add(portal);
      var wirbel = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), MAT.add(0x6a3dff, 0.55));
      wirbel.position.copy(portal.position); grp.add(wirbel);
      var tor = new THREE.Group(); tor.position.set(pE[0], TOP, pE[1] + 0.45); grp.add(tor);
      var torSockel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.3, 8), mats.rand); torSockel.position.y = 0.15; tor.add(torSockel);
      var kristalle = [];
      // Spielerfarbe
      var pf = SPIELER_FARBEN[i % SPIELER_FARBEN.length];
      var kristallMat = new THREE.MeshStandardMaterial({ color: pf, emissive: pf, emissiveIntensity: 0.9, flatShading: true, transparent: true });
      for (var l = 0; l < Math.max(ins.leben, 1); l++) {
        var kr = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), kristallMat);
        kr.scale.set(1, 1.7, 1); kr.userData.a = (l / Math.max(ins.leben, 1)) * Math.PI * 2;
        tor.add(kr); kristalle.push(kr);
      }
      // Banner in Spielerfarbe
      var bannerMat = new THREE.MeshStandardMaterial({ color: modus === "team" ? TEAM_FARBEN[ins.team % 4] : pf, flatShading: true, side: THREE.DoubleSide });
      [-1, 1].forEach(function (sx) {
        var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 5), mats.rand);
        mast.position.set(sx * (R.C * R.S / 2 + 0.2), TOP + 0.8, -R.Z * R.S / 2 - 0.2);
        var tuch = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.6), bannerMat);
        tuch.position.set(sx * (R.C * R.S / 2 + 0.2) + 0.23, TOP + 1.3, -R.Z * R.S / 2 - 0.2);
        grp.add(mast, tuch);
      });
      // Lage im Kreis um den Turm
      var winkel = n === 1 ? Math.PI / 2 : Math.PI / 2 + (i / n) * Math.PI * 2;
      var radius = Math.max(INSEL_RZ + 5.5, n <= 2 ? 0 : (INSEL_RX + 1.6) / Math.sin(Math.PI / n));
      grp.position.set(Math.cos(winkel) * radius, 0, Math.sin(winkel) * radius);
      grp.rotation.y = Math.atan2(Math.cos(winkel), Math.sin(winkel));
      welt.add(grp);
      var I = {
        grp: grp, felder: felder, marks: marks, einheiten: new Array(R.n).fill(null), portal: portal, wirbel: wirbel, tor: tor,
        kristalle: kristalle, mats: mats, farbe: pf, winkel: winkel, radius: radius, sinken: 0, aus: false, kommandant: null, schild: null,
        schildText: "", basisY: 0
      };
      // Deko am Rand (Modelle aus der Sammlung)
      dekoSetzen(I, i);
      kommandantSetzen(I, ins);
      return I;
    }

    // Deko-Modelle: Pfade ausgeschrieben, damit das Veröffentlichen sie findet.
    var DEKO_URL = {
      "wa-deko-felszacke": "../../modelle/wa-deko-felszacke.glb", "kl-baum": "../../modelle/kl-baum.glb",
      "wa-deko-menhir": "../../modelle/wa-deko-menhir.glb", "wa-deko-windkiefer": "../../modelle/wa-deko-windkiefer.glb",
      "wa-deko-basaltzahn": "../../modelle/wa-deko-basaltzahn.glb", "wa-deko-toter-baum": "../../modelle/wa-deko-toter-baum.glb",
      "wa-deko-felshaufen": "../../modelle/wa-deko-felshaufen.glb", "wa-deko-seekiefer": "../../modelle/wa-deko-seekiefer.glb",
      "wa-deko-moosfels": "../../modelle/wa-deko-moosfels.glb", "wa-deko-saeulenstumpf": "../../modelle/wa-deko-saeulenstumpf.glb",
      "wa-turm": "../../modelle/wa-turm.glb"
    };
    var modellCache = {};
    function modell(name) {
      if (!modellCache[name]) modellCache[name] = new Promise(function (ok, nein) {
        if (!THREE.GLTFLoader || !DEKO_URL[name]) { nein(new Error("kein Modell " + name)); return; }
        new THREE.GLTFLoader().load(DEKO_URL[name], function (gl) {
          var sc = gl.scene, box = new THREE.Box3().setFromObject(sc), h = Math.max(0.01, box.max.y - box.min.y);
          var wrap = new THREE.Group(); sc.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
          wrap.add(sc); wrap.userData.h = h;
          wrap.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          ok(wrap);
        }, undefined, nein);
      });
      return modellCache[name].then(function (m) { return m.clone(true); });
    }
    function dekoSetzen(I, i) {
      var liste = skin.deko || [];
      if (!liste.length) return;
      var plaetze = [[-1, -1], [1, -1], [-1, 0.35], [1, 0.35], [-0.6, 1], [0.62, 1]];
      plaetze.forEach(function (p, k) {
        var name = liste[(k + i) % liste.length];
        modell(name).then(function (m) {
          var ziel = 0.9 + ((k * 7 + i) % 5) * 0.18;
          m.scale.setScalar(ziel / m.userData.h);
          m.position.set(p[0] * (INSEL_RX - 0.55), TOP - 0.02, p[1] * (INSEL_RZ - 0.7));
          m.rotation.y = k * 1.3 + i;
          I.grp.add(m);
        }).catch(function () {});
      });
      // Zwei Wachtürme an den inneren Ecken
      [-1, 1].forEach(function (sx) {
        modell("wa-turm").then(function (m) {
          m.scale.setScalar(1.7 / m.userData.h);
          m.position.set(sx * (INSEL_RX - 1.0), TOP - 0.02, -(INSEL_RZ - 1.25));
          I.grp.add(m);
        }).catch(function () {});
      });
    }

    // ---------- Kommandant (Meeple) + Namensschild ----------
    function schildMalen(I, ins) {
      var txt = ins.name + "|" + ins.leben + "|" + Math.floor(ins.mana) + "|" + (ins.aus ? 1 : 0);
      if (txt === I.schildText) return;
      I.schildText = txt;
      var c = I.schildCanvas, x = c.getContext("2d");
      x.clearRect(0, 0, c.width, c.height);
      x.fillStyle = "rgba(14,16,28,0.78)";
      var r = 26; x.beginPath(); x.moveTo(r, 0); x.arcTo(c.width, 0, c.width, c.height, r); x.arcTo(c.width, c.height, 0, c.height, r); x.arcTo(0, c.height, 0, 0, r); x.arcTo(0, 0, c.width, 0, r); x.fill();
      x.fillStyle = I.farbe; x.fillRect(18, 14, 10, c.height - 28);
      x.fillStyle = "#fff"; x.font = "700 40px system-ui, sans-serif"; x.textBaseline = "middle";
      x.fillText(String(ins.name).slice(0, 14), 44, 40);
      x.font = "600 34px system-ui, sans-serif";
      x.fillStyle = ins.aus ? "#888" : "#ff6b7a"; x.fillText((ins.aus ? "✝ " : "♥ ") + ins.leben, 44, 90);
      x.fillStyle = "#8fd8ff"; x.fillText("✦ " + Math.floor(ins.mana), 170, 90);
      I.schild.material.map.needsUpdate = true;
    }
    function kommandantSetzen(I, ins) {
      var c = document.createElement("canvas"); c.width = 360; c.height = 120;
      var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      var spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, toneMapped: false }));
      spr.scale.set(1.5, 0.5, 1); spr.renderOrder = 10;
      I.schildCanvas = c; I.schild = spr;
      var halter = new THREE.Group(); halter.position.set(0, TOP + 0.05, R.Z * R.S / 2 + 1.25);
      I.grp.add(halter);
      var podest = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.18, 10), I.mats.rand); podest.position.y = 0.09; halter.add(podest);
      var ring = new THREE.Mesh(rangRingGeo, new THREE.MeshBasicMaterial({ color: I.farbe, toneMapped: false })); ring.scale.setScalar(1.15); ring.position.y = 0.18; halter.add(ring);
      var figur = new THREE.Group(); figur.position.y = 0.18; halter.add(figur);
      spr.position.set(0, 1.85, 0); halter.add(spr);
      I.kommandant = { halter: halter, figur: figur, akt: null, t: 0, ziel: null };
      if (T3D && ins.figur) {
        T3D.stehend(ins.figur).then(function (m) {
          m.scale.multiplyScalar(1.45);
          m.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
          figur.add(m);
        }).catch(function () { ersatzFigur(figur, I.farbe); });
      } else ersatzFigur(figur, I.farbe);
      if (ins.bot) {   // Bots: kleine Antenne mit Leuchtkugel
        var ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 4), I.mats.rand); ant.position.y = 1.45; figur.add(ant);
        var kug = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0x5af0ff, toneMapped: false })); kug.position.y = 1.62; figur.add(kug);
      }
      schildMalen(I, ins);
    }
    function ersatzFigur(grp, f) {
      var b = Bau();
      b.k(G.zyl(0.2, 0.32, 0.7, 10), f, [0, 0.35, 0]);
      b.k(G.kug(0.2, 1), HAUT, [0, 0.9, 0]);
      grp.add(new THREE.Mesh(b.fertig().k, MAT.vfarbe));
    }
    // Reaktionen: "jubel" | "ducken" | "zeigen"
    function reagiere(i, art, zielInsel) {
      var I = inseln[i]; if (!I || !I.kommandant) return;
      var K = I.kommandant; K.akt = art; K.t = 0; K.ziel = zielInsel;
      if (art === "zeigen" && inseln[zielInsel]) {
        var p = inseln[zielInsel].grp.getWorldPosition(new THREE.Vector3());
        K.halter.worldToLocal(p);
        K.zielYaw = Math.atan2(p.x, p.z);
      }
    }
    // Flug von Insel zu Insel (Echo, Sabotage, wandernder Boss, Geschenke)
    var fliegerMat = { echo: MAT.add(0x7ae0ff, 0.9), sab: MAT.add(0xff5a6e, 0.9), gabe: MAT.add(0xffd34d, 0.9) };
    function flug(von, nach, typ, n, dauer, art, boss) {
      var A = inseln[von], B = inseln[nach];
      if (!A || !B) return;
      var start = A.grp.localToWorld(new THREE.Vector3(0, TOP + 1.2, 0));
      var ziel = B.grp.localToWorld(new THREE.Vector3(P.pts[0][0], TOP + 0.8, P.pts[0][1]));
      var farbeF = art === "sab" ? "#ff5a6e" : art === "gabe" ? "#ffd34d" : "#7ae0ff";
      for (var k = 0; k < Math.min(n || 1, 4); k++) {
        var geo = boss ? null : gegnerMesh[typ] && gegnerMesh[typ].geometry;
        var o = new THREE.Group();
        if (boss && bossGeo[typ]) o.add(new THREE.Mesh(bossGeo[typ].k, MAT.vfarbe)), o.scale.setScalar(0.4);
        else if (geo) o.add(new THREE.Mesh(geo, MAT.vfarbe));
        var hulle = new THREE.Mesh(new THREE.IcosahedronGeometry(boss ? 1.2 : 0.55, 1), fliegerMat[art] || fliegerMat.echo);
        hulle.position.y = 0.35; o.add(hulle);
        scene.add(o);
        (function (o, versatz) {
          var a0 = start.clone().add(new THREE.Vector3(versatz * 0.6, 0, 0));
          effekt(o, dauer + versatz * 0.15, function (k2) {
            var e = k2 < 0.5 ? 2 * k2 * k2 : 1 - Math.pow(-2 * k2 + 2, 2) / 2;
            o.position.lerpVectors(a0, ziel, e); o.position.y += Math.sin(k2 * Math.PI) * 7;
            o.rotation.y += 0.1;
            if (Math.random() < 0.7) funken(o.position, farbeF, 2, { tempo: 0.4, leben: 0.6, schwer: 0 });
            if (k2 >= 1) { funken(ziel, farbeF, 30, { tempo: 3, leben: 0.7 }); welle(ziel.clone().setY(ziel.y - 0.6), farbeF, 1.8, 0.5); }
          });
        })(o, k);
      }
    }
    function kommandantTick(I, dt, zeit) {
      var K = I.kommandant; if (!K) return;
      var f = K.figur;
      f.position.y = Math.sin(zeit * 2 + I.winkel) * 0.02;
      f.rotation.set(0, 0, 0); f.scale.set(1, 1, 1);
      if (!K.akt) return;
      K.t += dt;
      var t = K.t;
      if (K.akt === "jubel") {
        var hop = Math.abs(Math.sin(t * 7));
        f.position.y += hop * 0.45; f.rotation.y = t * 7; f.scale.set(1 - hop * 0.08, 1 + hop * 0.12, 1 - hop * 0.08);
        if (t > 1.8) K.akt = null;
      } else if (K.akt === "ducken") {
        var k = t < 0.15 ? t / 0.15 : t < 0.8 ? 1 : Math.max(0, 1 - (t - 0.8) / 0.4);
        f.scale.set(1 + k * 0.15, 1 - k * 0.38, 1 + k * 0.15); f.rotation.z = Math.sin(t * 40) * 0.05 * k;
        if (t > 1.2) K.akt = null;
      } else if (K.akt === "zeigen") {
        var z = Math.min(1, t * 4) * (t > 1.4 ? Math.max(0, 1 - (t - 1.4) * 3) : 1);
        f.rotation.x = -0.35 * z; f.rotation.y = (K.zielYaw || 0) * z;
        if (t > 1.8) K.akt = null;
      }
    }

    // ---------- Aegis-Turm in der Mitte ----------
    function turmBauen() {
      var grp = new THREE.Group(), stein = new THREE.MeshStandardMaterial({ color: skin.turm, flatShading: true, roughness: 0.6 });
      var gold = new THREE.MeshStandardMaterial({ color: 0xd9a93a, metalness: 0.6, roughness: 0.35, flatShading: true });
      var fels = new THREE.Mesh(zitterGeo(new THREE.ConeGeometry(3.4, 7, 12, 3), 0.15, 9), new THREE.MeshStandardMaterial({ color: skin.fels, flatShading: true }));
      fels.rotation.x = Math.PI; fels.position.y = -3.5; grp.add(fels);
      var platte = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.2, 0.5, 12), new THREE.MeshStandardMaterial({ color: skin.gras, flatShading: true }));
      platte.receiveShadow = true; grp.add(platte);
      var stufen = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 0.5, 12), stein); stufen.position.y = 0.45; grp.add(stufen);
      var saeule = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.3, 6.5, 12), stein); saeule.position.y = 3.9; saeule.castShadow = true; grp.add(saeule);
      for (var k = 0; k < 3; k++) {
        var rg = new THREE.Mesh(new THREE.TorusGeometry(1.1 - k * 0.08, 0.12, 6, 20), gold);
        rg.rotation.x = Math.PI / 2; rg.position.y = 1.4 + k * 2.4; grp.add(rg);
      }
      var krone = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.0, 0.7, 12), stein); krone.position.y = 7.4; grp.add(krone);
      // Schild: runde Scheibe mit Rand, Buckel und Blitz-Zeichen
      var schild = new THREE.Group(); schild.position.y = 10.3;
      var scheibe = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 0.22, 36), gold); scheibe.rotation.x = Math.PI / 2; schild.add(scheibe);
      var innen = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.26, 36), new THREE.MeshStandardMaterial({ color: 0x23406e, metalness: 0.3, roughness: 0.5 })); innen.rotation.x = Math.PI / 2; schild.add(innen);
      var buckel = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), gold); buckel.rotation.x = Math.PI / 2; buckel.position.z = 0.12; schild.add(buckel);
      var bf = new THREE.Shape(); bf.moveTo(0.15, 1.3); bf.lineTo(-0.35, 0.1); bf.lineTo(0.0, 0.1); bf.lineTo(-0.2, -1.2); bf.lineTo(0.4, 0.25); bf.lineTo(0.05, 0.25); bf.lineTo(0.35, 1.3);
      var blitzGeo = new THREE.ExtrudeGeometry(bf, { depth: 0.08, bevelEnabled: false });
      [1, -1].forEach(function (seite) {
        var bl = new THREE.Mesh(blitzGeo, new THREE.MeshBasicMaterial({ color: 0xffe28a, toneMapped: false }));
        bl.position.set(seite * 0.95, 0, seite * 0.13); if (seite < 0) bl.rotation.y = Math.PI; schild.add(bl);
        var bl2 = bl.clone(); bl2.position.x = -seite * 0.95; schild.add(bl2);
      });
      grp.add(schild);
      var glut = new THREE.Mesh(new THREE.SphereGeometry(2.6, 20, 14), MAT.add(0xffd98a, 0.12)); glut.position.y = 10.3; grp.add(glut);
      // Segmente: eines je Spieler
      var segmente = [], seg = new THREE.Group(); seg.position.y = 8.3; grp.add(seg);
      for (var i = 0; i < n; i++) {
        var bogen = (Math.PI * 2 / n) * 0.86;
        var m = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.16, 6, 24, bogen), new THREE.MeshBasicMaterial({ color: SPIELER_FARBEN[i % SPIELER_FARBEN.length], toneMapped: false }));
        m.rotation.x = Math.PI / 2;
        m.rotation.z = -(inseln[i] ? inseln[i].winkel : 0) - bogen / 2;
        seg.add(m); segmente.push(m);
      }
      scene.add(grp);
      return { grp: grp, schild: schild, segmente: segmente, glut: glut };
    }

    // ---------- Aufbau ----------
    function aufbauen(st, mein, skinCfg, id, cfgNeu) {
      if (cfgNeu) masse(cfgNeu);
      modus = st.modus || "solo";
      // altes wegräumen
      inseln.forEach(function (I) { welt.remove(I.grp); });
      if (turm) scene.remove(turm.grp);
      bosse.forEach(function (b) { scene.remove(b.grp); }); bosse.clear();
      inseln = []; n = st.inseln.length; meinIdx = Math.max(0, mein); fokus = meinIdx;
      skin = skinCfg; skinId = id;
      himmelMat.uniforms.oben.value.set(skin.himmel[0]); himmelMat.uniforms.mitte.value.set(skin.himmel[1]); himmelMat.uniforms.unten.value.set(skin.himmel[2]);
      scene.fog = new THREE.Fog(skin.nebel, skin.nebelWeite[0], skin.nebelWeite[1]);
      hemi.color.set(skin.hemi.oben); hemi.groundColor.set(skin.hemi.unten); hemi.intensity = skin.hemi.staerke;
      sonne.color.set(skin.sonne.farbe); sonne.intensity = skin.sonne.staerke;
      wolken.visible = !!skin.wolken; if (skin.wolken) wolken.material.color.set(skin.wolken);
      sterne.visible = !!skin.sterne;
      st.inseln.forEach(function (ins, i) { inseln.push(inselBauen(i, ins)); });
      turm = turmBauen();
      kamera("insel", meinIdx, true);
    }

    // ---------- Kamera ----------
    var cam = { modus: "insel", ziel: new THREE.Vector3(), pos: new THREE.Vector3(), zielSoll: new THREE.Vector3(), posSoll: new THREE.Vector3(), wackeln: 0, arenaYaw: 0 };
    var rand = { oben: 80, unten: 140, links: 10, rechts: 10 };
    var groesse = { w: 1, h: 1 };
    var vProj = new THREE.Vector3();
    function passt(punkte, box) {
      camera.updateMatrixWorld(); camera.updateProjectionMatrix();
      for (var i = 0; i < punkte.length; i++) {
        vProj.copy(punkte[i]).project(camera);
        if (vProj.x < box[0] || vProj.x > box[1] || vProj.y < box[2] || vProj.y > box[3] || vProj.z > 1) return false;
      }
      return true;
    }
    function einpassen(ziel, richtung, punkte) {
      var W = groesse.w, H = groesse.h;
      camera.setViewOffset(W, H, (rand.rechts - rand.links) / 2, (rand.unten - rand.oben) / 2, W, H);
      var bx = 1 - 2 * ((rand.links + rand.rechts) / 2) / W, by = 1 - 2 * ((rand.oben + rand.unten) / 2) / H;
      var box = [-bx, bx, -by, by], lo = 3, hi = 160, merkPos = camera.position.clone(), merkQ = camera.quaternion.clone();
      for (var k = 0; k < 22; k++) {
        var mid = (lo + hi) / 2;
        camera.position.copy(ziel).addScaledVector(richtung, mid); camera.lookAt(ziel);
        if (passt(punkte, box)) hi = mid; else lo = mid;
      }
      camera.position.copy(merkPos); camera.quaternion.copy(merkQ);
      return ziel.clone().addScaledVector(richtung, hi);
    }
    function inselPunkte(I) {
      var pts = [], hw = R.C * R.S / 2 + cfg.regeln.raster.pfadAbstand + 0.5, zi = -(R.Z * R.S / 2 + cfg.regeln.raster.pfadAbstand + 0.5), za = R.Z * R.S / 2 + 1.7;
      [[-hw, zi], [hw, zi], [-hw, za], [hw, za]].forEach(function (p) {
        pts.push(I.grp.localToWorld(new THREE.Vector3(p[0], TOP, p[1])));
        pts.push(I.grp.localToWorld(new THREE.Vector3(p[0], TOP + 0.9, p[1])));
      });
      pts.push(I.grp.localToWorld(new THREE.Vector3(0, TOP + 2.2, za - 0.4)));
      return pts;
    }
    // Kamera: zwei Ausgangsansichten (eigene Insel / ganze Arena), dazwischen stufenlos zoomen (cam.z 0…1,
    // unter 0 = näher heran), dazu Drehen (yaw/pitch) durch Ziehen. Die Ausgangsansichten werden eingepasst.
    cam.z = 0; cam.zSoll = 0; cam.yaw = 0; cam.pitch = 0; cam.preset = null;
    function vorlagen() {
      welt.updateMatrixWorld(true);
      var P = {};
      var pts = [];
      inseln.forEach(function (I) { pts = pts.concat(inselPunkte(I)); });
      pts.push(new THREE.Vector3(0, 12.5, 0));
      var I = inseln[fokus];
      var basisYaw = I ? I.winkel : Math.PI / 2;
      var el = 0.95;
      var dirA = new THREE.Vector3(Math.cos(basisYaw) * Math.cos(el), Math.sin(el), Math.sin(basisYaw) * Math.cos(el));
      var posA = einpassen(new THREE.Vector3(), dirA, pts);
      P.a = { ziel: new THREE.Vector3(), dir: dirA, dist: posA.length() };
      if (I) {
        var quer = groesse.w > groesse.h * 1.15;
        var ziel = I.grp.localToWorld(new THREE.Vector3(0, TOP, 0.2));
        // Hochkant: von außen auf die Insel. Quer: um 90° gedreht, damit das Raster die Breite nutzt.
        var lokal = quer ? new THREE.Vector3(-Math.cos(0.98), Math.sin(0.98), 0.12) : new THREE.Vector3(0, Math.sin(1.0), Math.cos(1.0));
        var dirI = lokal.applyQuaternion(I.grp.quaternion).normalize();
        var posI = einpassen(ziel, dirI, inselPunkte(I));
        P.i = { ziel: ziel, dir: dirI, dist: posI.distanceTo(ziel) };
      } else P.i = P.a;
      cam.preset = P;
    }
    var hilf = new THREE.Vector3(), hilf2 = new THREE.Vector3();
    function kameraSoll() {
      if (!cam.preset) return;
      var P = cam.preset, z = cam.z, t = Math.max(0, Math.min(1, z));
      t = t * t * (3 - 2 * t);
      cam.zielSoll.lerpVectors(P.i.ziel, P.a.ziel, t);
      var dist = P.i.dist + (P.a.dist - P.i.dist) * t;
      if (z < 0) dist *= 1 + z * 0.6;
      if (z > 1) dist *= 1 + (z - 1);
      hilf.copy(P.i.dir).lerp(P.a.dir, t).normalize();
      // eigene Drehung des Spielers
      var yaw0 = Math.atan2(hilf.z, hilf.x), el0 = Math.asin(Math.max(-1, Math.min(1, hilf.y)));
      var yaw = yaw0 + cam.yaw, el = Math.max(0.28, Math.min(1.45, el0 + cam.pitch));
      hilf2.set(Math.cos(yaw) * Math.cos(el), Math.sin(el), Math.sin(yaw) * Math.cos(el));
      cam.posSoll.copy(cam.zielSoll).addScaledVector(hilf2, dist);
      var modus = z >= 0.5 ? "arena" : "insel";
      if (modus !== cam.modus) { cam.modus = modus; detailAktualisieren(); schatten(); }
    }
    function schatten() {
      var arena = cam.modus === "arena" || !inseln[fokus];
      var mitte = arena ? new THREE.Vector3() : inseln[fokus].grp.position;
      var weit = arena ? 22 : 8;
      sc.left = -weit; sc.right = weit; sc.top = weit; sc.bottom = -weit; sc.updateProjectionMatrix();
      sonne.target.position.copy(mitte);
      sonne.position.copy(mitte).add(new THREE.Vector3(-8, 18, 6));
    }
    // modus "insel" (mit Index) oder "arena"; setzt die eigene Drehung zurück
    function kamera(modus, idx, sofort) {
      if (idx != null && inseln[idx]) fokus = idx;
      cam.zSoll = modus === "arena" ? 1 : 0;
      if (!sofort) { cam.yaw = 0; cam.pitch = 0; }
      vorlagen();
      if (sofort) cam.z = cam.zSoll;
      kameraSoll();
      if (sofort) { cam.ziel.copy(cam.zielSoll); cam.pos.copy(cam.posSoll); }
      cam.modus = cam.z >= 0.5 ? "arena" : "insel";
      detailAktualisieren(); schatten();
    }
    // Stufenlos zoomen (positiv = heraus)
    function zoom(d) { cam.zSoll = Math.max(-0.6, Math.min(1.35, cam.zSoll + d)); }
    function orbit(dx, dy) { cam.yaw += dx; cam.pitch = Math.max(-0.7, Math.min(0.5, cam.pitch + dy)); }
    function naechste(r) {
      if (!inseln.length) return;
      fokus = (fokus + r + inseln.length) % inseln.length;
      kamera("insel", fokus);
    }
    function wackeln(s) { if (wackelnAn) cam.wackeln = Math.max(cam.wackeln, s); }
    // Grafikstufe: Auflösung, Schatten, Partikelmenge
    function qualitaet(q, wackelnErlaubt) {
      wackelnAn = wackelnErlaubt !== false;
      var dpr = g.devicePixelRatio || 1;
      renderer.setPixelRatio(q === "niedrig" ? 1 : q === "mittel" ? Math.min(dpr, 1.25) : Math.min(dpr, g.innerWidth < 800 ? 1.75 : 2));
      sonne.castShadow = q !== "niedrig";
      partikelFaktor = q === "niedrig" ? 0.3 : q === "mittel" ? 0.6 : 1;
      wolken.count = q === "niedrig" ? 25 : 70;
      if (groesse.w > 1) groesseSetzen(groesse.w, groesse.h);
    }
    function groesseSetzen(w, h, r) {
      groesse.w = Math.max(1, w); groesse.h = Math.max(1, h);
      if (r) rand = r;
      renderer.setSize(groesse.w, groesse.h, false);
      camera.aspect = groesse.w / groesse.h;
      camera.updateProjectionMatrix();
      if (inseln.length) { vorlagen(); kameraSoll(); cam.ziel.copy(cam.zielSoll); cam.pos.copy(cam.posSoll); }
    }

    // Detailstufe: nur die Insel im Blick (und bei bis zu 2 Spielern alle) zeigt volle Figuren.
    function detailFuer(i) { return n <= 2 || (cam.modus === "insel" && i === fokus) || (cam.modus === "arena" && n <= 4); }
    function detailAktualisieren() {
      inseln.forEach(function (I, i) {
        var d = detailFuer(i);
        I.einheiten.forEach(function (u, f) {
          if (u && u.userData.detail !== d) { I.grp.remove(u); I.einheiten[f] = null; }
        });
      });
    }

    // ---------- Weltkoordinaten ----------
    var v3 = new THREE.Vector3();
    function weltPfad(i, s, y, out) {
      var p = Sim.pfadPos(cfg, s);
      out = out || new THREE.Vector3();
      out.set(p[0], TOP + (y || 0), p[1]);
      return inseln[i].grp.localToWorld(out);
    }
    function weltFeld(i, f, y, out) {
      var p = Sim.feldPos(cfg, f);
      out = out || new THREE.Vector3();
      out.set(p[0], TOP + 0.25 + (y || 0), p[1]);
      return inseln[i].grp.localToWorld(out);
    }

    // ---------- Einheiten abgleichen ----------
    function einheitenAbgleichen(st, dt, zeit) {
      st.inseln.forEach(function (ins, i) {
        var I = inseln[i]; if (!I) return;
        for (var f = 0; f < R.n; f++) {
          var e = ins.felder[f], u = I.einheiten[f];
          if (u && (!e || u.userData.u !== e.u || u.userData.r !== e.r)) {
            if (u !== zieh.obj) I.grp.remove(u);
            I.einheiten[f] = u = null;
          }
          if (e && !u) {
            u = einheitBauen(e, detailFuer(i));
            var fp = Sim.feldPos(cfg, f);
            u.position.set(fp[0], TOP + 0.23, fp[1]);
            u.userData.pop = 1;
            I.grp.add(u); I.einheiten[f] = u;
          }
          if (!u) continue;
          var ud = u.userData;
          // Versteinert
          if (e.st > 0 && !ud.stein) {
            ud.stein = new THREE.Mesh(markerGeo, MAT.stein); ud.stein.scale.set(1.5, 1.9, 1.5); u.add(ud.stein);
          } else if (!(e.st > 0) && ud.stein) { u.remove(ud.stein); ud.stein = null; }
          if (u === zieh.obj) continue;
          // Pop beim Erscheinen
          if (ud.pop > 0) { ud.pop = Math.max(0, ud.pop - dt * 3.2); var p = 1 - ud.pop; var s = p < 0.7 ? p / 0.7 * 1.2 : 1.2 - (p - 0.7) / 0.3 * 0.2; u.scale.setScalar(Math.max(0.01, s)); }
          else u.scale.setScalar(1);
          // Leerlauf + Angriff
          ud.anim = Math.max(0, ud.anim - dt * 4);
          var fig = ud.fig, a = ud.anim;
          fig.position.y = 0.1 + Math.sin(zeit * 2.2 + f * 1.3) * 0.02 + (ud.form === "frost" || ud.form === "brunnen" ? 0 : a * 0.05);
          fig.rotation.y += ((ud.yaw - fig.rotation.y + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 10);
          if (ud.waffe) {
            if (ud.form === "lanze") ud.waffe.rotation.x = -a * 1.1;
            else if (ud.form === "titan") ud.waffe.scale.z = 1 + a * 0.4;
            else if (ud.form === "frost") ud.waffe.rotation.y = zeit * (1.5 + a * 8);
            else if (ud.form === "donner") ud.waffe.rotation.y = zeit * (2 + a * 10);
            else if (ud.form === "herold") ud.waffe.rotation.y = Math.sin(zeit * 3 + f) * 0.35;
            else if (ud.form === "brunnen") { ud.waffe.rotation.y = zeit * 1.5; ud.waffe.position.y = 0.75 + Math.sin(zeit * 3) * 0.04; }
            else if (ud.form === "schlange") ud.waffe.rotation.z = -a * 0.5;
            else if (ud.form === "bolzen") ud.waffe.position.z = -a * 0.12;
            else if (ud.form === "sturm") ud.waffe.scale.z = 1 + a * 0.4;
            else if (ud.form === "erdbrecher" || ud.form === "schmied") ud.waffe.rotation.x = -a * 1.4;
            else if (ud.form === "zeitweberin" || ud.form === "wandler") ud.waffe.rotation.y = zeit * (1 + a * 6);
            else if (ud.form === "rune") { ud.waffe.rotation.y = zeit * 2; ud.waffe.position.y = 0.9 + Math.sin(zeit * 2.5) * 0.05; }
            else if (ud.form === "pestkessel") ud.waffe.position.y = 0.75 + ((zeit * 0.8 + f * 0.3) % 1) * 0.3;
            else if (ud.form === "schatz") ud.waffe.rotation.z = zeit * 3;
            else if (ud.form === "fluch") ud.waffe.rotation.y = zeit * 3;
            else if (ud.form === "klinge" || ud.form === "bannritter") ud.waffe.rotation.x = -a * 1.2;
            else if (ud.form === "sternseherin") ud.waffe.rotation.x = Math.sin(zeit * 0.7) * 0.15 - a * 0.2;
          }
          if (ud.licht) {
            var lp = 1 + Math.sin(zeit * 4 + f) * 0.08 + a * 0.6;
            ud.licht.scale.setScalar(lp);
            if (ud.form === "glut") ud.licht.position.y = 0.62 + Math.sin(zeit * 3 + f) * 0.04;
          }
          if (ud.halo) { ud.halo.rotation.y = zeit * 2; ud.halo.position.y = 1.08 + Math.sin(zeit * 2.5) * 0.04; }
        }
      });
    }

    // ---------- Gegner zeichnen ----------
    var bosse = new Map();
    var mtx = new THREE.Matrix4(), qq = new THREE.Quaternion(), vv = new THREE.Vector3(), ss = new THREE.Vector3(), cc = new THREE.Color();
    var achseY = new THREE.Vector3(0, 1, 0);
    var gegnerPos = new Map();   // id → Weltposition (für Geschosse/Effekte)
    function gegnerZeichnen(st, alpha, zeit) {
      var zaehler = {}, hb = 0;
      Object.keys(gegnerMesh).forEach(function (t) { zaehler[t] = 0; });
      gegnerPos.clear();
      var camQ = camera.quaternion, camR = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
      var gesehen = {};
      for (var k = 0; k < st.gegner.length; k++) {
        var gg = st.gegner[k], I = inseln[gg.i];
        if (!I) continue;
        var s = gg.ps + (gg.s - gg.ps) * alpha;
        var p = Sim.pfadPos(cfg, s);
        vv.set(p[0], TOP + 0.05, p[1]);
        I.grp.localToWorld(vv);
        var yaw = Math.atan2(p[2], p[3]) + I.grp.rotation.y;
        if (gg.b) {
          gesehen[gg.id] = 1;
          var B = bosse.get(gg.id);
          if (!B) { B = { grp: bossBauen(gg.t), intro: 0 }; scene.add(B.grp); bosse.set(gg.id, B); }
          B.intro = Math.min(1, B.intro + 0.012);
          var e = B.intro, sk = B.grp.userData.s * (e < 1 ? (1 - Math.pow(1 - e, 3)) * (1 + Math.sin(e * Math.PI) * 0.2) : 1);
          B.grp.scale.setScalar(Math.max(0.01, sk));
          B.grp.position.copy(vv); B.grp.position.y += Math.abs(Math.sin(zeit * 3)) * 0.06;
          B.grp.rotation.y = yaw;
          B.grp.userData.koerper.material.opacity = gg.un > 0 ? 0.35 : 1;
          gegnerPos.set(gg.id, vv.clone().setY(vv.y + 1.1));
          // Lebensbalken groß
          if (hb < 600) balken(hb++, vv, 2.3, 1.6, gg.hp / gg.max, true, camQ, camR);
          continue;
        }
        var m = gegnerMesh[gg.t]; if (!m) continue;
        var idx = zaehler[gg.t]++;
        if (idx >= 400) continue;
        var bob = Math.abs(Math.sin(zeit * (gg.t === "flitzer" ? 14 : 8) + gg.id));
        vv.y += gg.t === "irrlicht" ? Math.sin(zeit * 4 + gg.id) * 0.1 + 0.15 : bob * 0.06;
        qq.setFromAxisAngle(achseY, yaw);
        ss.set(1 - bob * 0.05, 1 + bob * 0.08, 1 - bob * 0.05);
        mtx.compose(vv, qq, ss);
        m.setMatrixAt(idx, mtx);
        // Farbe: verlangsamt bläulich, Gift grünlich, Treffer hell
        var blitzT = trefferBlitz.get(gg.id) || 0;
        cc.setRGB(1, 1, 1);
        if (gg.slT > 0) cc.setRGB(0.6, 0.85, 1.5);
        if (Object.keys(gg.gi).length) cc.setRGB(cc.r * 0.7, cc.g * 1.3, cc.b * 0.6);
        if (gg.e === 1) cc.setRGB(cc.r * 0.7, cc.g * 1.1, cc.b * 1.8);
        else if (gg.e === 2) cc.setRGB(cc.r * 1.8, cc.g * 0.6, cc.b * 0.6);
        if (gg.stT > 0) cc.setRGB(1.6, 1.9, 2.4);
        if (blitzT > 0) cc.setRGB(cc.r + blitzT * 3, cc.g + blitzT * 3, cc.b + blitzT * 3);
        m.setColorAt(idx, cc);
        gegnerPos.set(gg.id, vv.clone().setY(vv.y + 0.35));
        if (gg.hp < gg.max && hb < 600) balken(hb++, vv, 0.62, 0.95, gg.hp / gg.max, false, camQ, camR);
      }
      Object.keys(gegnerMesh).forEach(function (t) {
        var m = gegnerMesh[t]; m.count = Math.min(400, zaehler[t]);
        m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
      });
      balkenHG.count = balkenFG.count = hb;
      balkenHG.instanceMatrix.needsUpdate = balkenFG.instanceMatrix.needsUpdate = true;
      if (balkenFG.instanceColor) balkenFG.instanceColor.needsUpdate = true;
      bosse.forEach(function (B, id) { if (!gesehen[id]) { scene.remove(B.grp); bosse.delete(id); } });
    }
    var bp = new THREE.Vector3(), bs = new THREE.Vector3();
    function balken(k, pos, breite, hoehe, anteil, gross, camQ, camR) {
      var h = gross ? 0.14 : 0.08;
      bp.copy(pos); bp.y += hoehe;
      bs.set(breite, h, 1);
      mtx.compose(bp, camQ, bs); balkenHG.setMatrixAt(k, mtx);
      anteil = clamp(anteil, 0, 1);
      bp.addScaledVector(camR, -(1 - anteil) * breite / 2);
      bs.set(Math.max(0.001, breite * anteil), h * 0.7, 1);
      mtx.compose(bp, camQ, bs); balkenFG.setMatrixAt(k, mtx);
      cc.setHSL(anteil * 0.33, 0.9, 0.5); if (gross) cc.set("#ff3d6a");
      balkenFG.setColorAt(k, cc);
    }
    var trefferBlitz = new Map();

    // ---------- Geschosse ----------
    var GESCHOSS = {
      lanze: { f: "#ffe9a8", g: 1, d: 0.16 }, titan: { f: "#ffb347", g: 0.9, d: 0.14 }, glut: { f: "#ff7a2a", g: 2, d: 0.26, spur: "#ff9a3a" },
      frost: { f: "#bfefff", g: 1.3, d: 0.2, spur: "#bfefff" }, schlange: { f: "#7dff5a", g: 1.3, d: 0.22, spur: "#6fdc4a" },
      bolzen: { f: "#f0f0f0", g: 1.2, d: 0.14 }, sturm: { f: "#c8fff0", g: 0.7, d: 0.12, spur: "#c8fff0" }, erdbrecher: { f: "#b08a5a", g: 2, d: 0.28 },
      glutwurm: { f: "#ff6a2a", g: 1.8, d: 0.24, spur: "#ffb03a" }, eisgolem: { f: "#c4ecff", g: 1.4, d: 0.22, spur: "#e6fbff" },
      pestkessel: { f: "#9dff6a", g: 1.8, d: 0.3, spur: "#9dff6a" }, fluch: { f: "#d05aff", g: 1.2, d: 0.2, spur: "#c43aff" },
      klinge: { f: "#e8e8ff", g: 0.8, d: 0.1 }, wandler: { f: "#f0a6e4", g: 1, d: 0.18 }, sternseherin: { f: "#fff6c8", g: 1.1, d: 0.2, spur: "#c8d0ff" },
      bannritter: { f: "#9fc4ff", g: 1.1, d: 0.16 }
    };
    function schuss(i, f, zielId, typ, dauer) {
      var G2 = GESCHOSS[typ] || { f: cfg.einheiten[typ].farbe, g: 1, d: 0.18 };
      if (geschosse.length >= MAX_GESCHOSS) return;
      var von = weltFeld(i, f, 0.75);
      geschosse.push({ von: von, nach: (gegnerPos.get(zielId) || von).clone(), id: zielId, t: 0, d: dauer > 0 ? dauer : G2.d * 1.6, f: new THREE.Color(G2.f), g: G2.g * 1.7, spur: G2.spur || G2.f, typ: typ });
    }
    function geschosseTick(dt) {
      var n2 = 0;
      for (var i = geschosse.length - 1; i >= 0; i--) {
        var s = geschosse[i];
        s.t += dt;
        var ziel = gegnerPos.get(s.id); if (ziel) s.nach.copy(ziel);
        var k = Math.min(1, s.t / s.d);
        vv.lerpVectors(s.von, s.nach, k); vv.y += Math.sin(k * Math.PI) * 0.35;
        if (k >= 1) {
          trefferBlitz.set(s.id, 0.12);
          funken(vv, "#" + s.f.getHexString(), s.typ === "glut" ? 14 : 5, { tempo: s.typ === "glut" ? 3 : 1.6, leben: 0.4 });
          if (s.typ === "glut" || s.typ === "glutwurm") welle(vv.clone().setY(vv.y - 0.3), "#ff7a2a", 1.4, 0.35);
          else if (s.typ === "pestkessel") { welle(vv.clone().setY(vv.y - 0.3), "#9dff6a", 1.5, 0.5); funken(vv, "#9dff6a", 14, { tempo: 0.8, leben: 0.9, schwer: -0.5, streu: 1 }); }
          else if (s.typ === "erdbrecher") { welle(vv.clone().setY(vv.y - 0.3), "#c8a070", 1.3, 0.35); wackeln(0.08); }
          geschosse.splice(i, 1);
          continue;
        }
        if (s.spur) funken(vv, s.spur, 2, { tempo: 0.25, leben: 0.35, schwer: 0 });
        if (n2 < MAX_GESCHOSS) {
          ss.setScalar(s.g); mtx.compose(vv, qq.identity(), ss);
          geschossMesh.setMatrixAt(n2, mtx); geschossMesh.setColorAt(n2, s.f); n2++;
        }
      }
      geschossMesh.count = n2;
      geschossMesh.instanceMatrix.needsUpdate = true;
      if (geschossMesh.instanceColor) geschossMesh.instanceColor.needsUpdate = true;
    }

    // ---------- Ereignisse aus der Simulation ----------
    var hoerer = null;   // game.js: Ereignis → Ton/Hinweis
    function ereignisse(evs, st) {
      for (var k = 0; k < evs.length; k++) {
        var e = evs[k], I = inseln[e.i];
        var nah = e.i === fokus || cam.modus === "arena";
        if (e.t === "a") {
          var ins = st.inseln[e.i], ein = ins && ins.felder[e.f];
          if (!ein || !I) continue;
          var u = I.einheiten[e.f];
          if (u) {
            u.userData.anim = 1;
            var zp = gegnerPos.get(e.z);
            if (zp) { v3.copy(zp); u.worldToLocal(v3); u.userData.yaw = Math.atan2(v3.x, v3.z); }
          }
          if (!nah) continue;
          if (ein.t === "donner") {
            var pts = [weltFeld(e.i, e.f, 0.95)], z0 = gegnerPos.get(e.z);
            if (z0) pts.push(z0.clone());
            (e.k || []).forEach(function (id) { var q = gegnerPos.get(id); if (q) pts.push(q.clone()); });
            if (pts.length > 1) { blitz(pts); pts.slice(1).forEach(function (q) { funken(q, "#d9c8ff", 4, { tempo: 2, leben: 0.3 }); }); }
            trefferBlitz.set(e.z, 0.12);
          } else schuss(e.i, e.f, e.z, ein.t, e.d);
        } else if (e.t === "tod") {
          if (!I) continue;
          var tp = weltPfad(e.i, e.s, 0.4);
          var G3 = e.b ? cfg.gegner.bosse[e.typ] : cfg.gegner[e.typ];
          if (e.b) {
            funken(tp, G3.farbe, 120, { tempo: 5, leben: 1.2, nachOben: true });
            funken(tp, "#ffe28a", 80, { tempo: 4, leben: 1.4 });
            saeule(tp.clone().setY(tp.y - 0.4), "#ffe28a", 9, 1.4, 1.5);
            welle(tp.clone().setY(tp.y - 0.4), "#ffe28a", 5, 0.8);
            if (nah) wackeln(0.35);
          } else if (nah) funken(tp, G3.farbe, 10, { tempo: 2.2, leben: 0.5 });
        } else if (e.t === "neu") {
          if (!I) continue;
          var np = weltFeld(e.i, e.f, 0);
          welle(np, "#ffffff", 0.9, 0.4);
          funken(np, cfg.einheiten[st.inseln[e.i].felder[e.f].t].farbe, 16, { tempo: 1.5, leben: 0.6, nachOben: true, streu: 0.6 });
        } else if (e.t === "merge") {
          if (!I) continue;
          var mp = weltFeld(e.i, e.f, 0), rf = RANG_FARBEN[e.r - 1];
          saeule(mp, rf, 3 + e.r * 0.6, 0.9, 0.9);
          welle(mp, rf, 1.8 + e.r * 0.25, 0.55);
          funken(mp, rf, 30 + e.r * 10, { tempo: 2.5 + e.r * 0.2, leben: 0.9, nachOben: true, streu: 0.4 });
          funken(weltFeld(e.i, e.von, 0), rf, 12, { tempo: 1.5, leben: 0.5 });
          if (e.r >= 7) {
            saeule(mp, "#ffd34d", 16, 2.0, 1.6);
            welle(mp, "#ffd34d", 7, 1.1); welle(mp, "#ffffff", 4, 0.7);
            funken(mp, "#ffd34d", 220, { tempo: 6, leben: 1.6, nachOben: true });
            if (nah) wackeln(0.45);
            reagiere(e.i, "jubel");
          }
        } else if (e.t === "leck") {
          if (!I) continue;
          var kr = I.kristalle.find(function (x) { return x.visible; });
          if (kr) {
            kr.updateMatrixWorld(); funken(kr.getWorldPosition(new THREE.Vector3()), I.farbe, 60, { tempo: 4, leben: 0.9 });
          }
          reagiere(e.i, "ducken");
          if (nah) wackeln(e.b ? 0.5 : 0.3);
        } else if (e.t === "boss") {
          if (!I) continue;
          var pp = weltPfad(e.i, 0, 0);
          welle(pp, "#b46bff", 5, 1.2);
          funken(pp, "#2a1a40", 90, { tempo: 3, leben: 1.5, nachOben: true });
          saeule(pp, "#8a4dff", 10, 1.8, 1.4);
          if (nah) wackeln(0.4);
        } else if (e.t === "stein" || e.t === "fluch") {
          if (!I) continue;
          var sp = weltFeld(e.i, e.f, 0.3);
          funken(sp, e.t === "stein" ? "#b8b0a0" : "#c43a7a", 40, { tempo: 2.4, leben: 0.8, nachOben: true });
          welle(sp, e.t === "stein" ? "#b8b0a0" : "#ff3a8a", 1.4, 0.5);
          var bq = gegnerPos.get(e.von);
          if (bq) blitz([bq.clone(), sp.clone()]);
        } else if (e.t === "nebel" || e.t === "brut") {
          var nq = gegnerPos.get(e.id);
          if (nq) funken(nq, e.t === "nebel" ? "#cfe0ff" : "#c6ff6a", 50, { tempo: 2, leben: 1, streu: 1 });
        } else if (e.t === "mana") {
          if (!nah || !I) continue;
          funken(weltFeld(e.i, e.f, 0.8), "#6fc8ff", 8, { tempo: 1, hoch: 1.5, leben: 0.8, schwer: 0 });
        } else if (e.t === "flug") {
          flug(e.von, e.nach, e.typ, e.n, e.d, e.sab ? "sab" : "echo", e.boss);
          if (e.sab) reagiere(e.von, "zeigen", e.nach);
        } else if (e.t === "gabe" || e.t === "gabeE") {
          flug(e.von, e.nach, "irrlicht", 1, 1.2, "gabe");
          reagiere(e.von, "zeigen", e.nach);
        } else if (e.t === "schatz") {
          if (nah && I) funken(weltPfad(e.i, e.s, 0.5), "#ffd34d", 8, { tempo: 1.2, hoch: 1.2, leben: 0.7, schwer: 1 });
        } else if (e.t === "aus") {
          if (I) { I.aus = true; reagiere(e.i, "ducken"); }
          if (turm && turm.segmente[e.i]) turm.segmente[e.i].material.color.set("#2a2a30");
        }
        if (hoerer) hoerer(e, nah);
      }
    }

    // ---------- Ziehen (Verschmelzen) ----------
    var ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    var zieh = { obj: null, f: -1, ebene: new THREE.Plane() };
    function strahl(x, y) {
      var r = canvas.getBoundingClientRect();
      ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray;
    }
    function trefferFeld(x, y, i) {
      i = i == null ? meinIdx : i;
      var I = inseln[i]; if (!I) return -1;
      var hits = strahl(x, y).intersectObjects(I.felder, false);
      if (hits.length) return hits[0].object.userData.f;
      // Fangradius: nächstes Feld zum Schnittpunkt mit der Rasterebene
      var pl = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), I.grp.localToWorld(new THREE.Vector3(0, TOP + 0.25, 0)));
      var p = new THREE.Vector3();
      if (!ray.ray.intersectPlane(pl, p)) return -1;
      I.grp.worldToLocal(p);
      var best = -1, bd = (R.S * 0.75) * (R.S * 0.75);
      for (var f = 0; f < R.n; f++) {
        var fp = Sim.feldPos(cfg, f), dx = fp[0] - p.x, dz = fp[1] - p.z, dd = dx * dx + dz * dz;
        if (dd < bd) { bd = dd; best = f; }
      }
      return best;
    }
    function trefferInsel(x, y) {
      var hits = strahl(x, y).intersectObjects(inseln.map(function (I) { return I.grp; }), true);
      if (!hits.length) return -1;
      for (var o = hits[0].object; o; o = o.parent) {
        var k = inseln.findIndex(function (I) { return I.grp === o; });
        if (k >= 0) return k;
      }
      return -1;
    }
    function ziehStart(f) {
      var I = inseln[meinIdx], u = I && I.einheiten[f];
      if (!u) return false;
      zieh.obj = u; zieh.f = f;
      zieh.ebene.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), I.grp.localToWorld(new THREE.Vector3(0, TOP + 0.85, 0)));
      u.scale.setScalar(1.15);
      return true;
    }
    function ziehBewegen(x, y) {
      if (!zieh.obj) return;
      var p = new THREE.Vector3();
      if (!strahl(x, y).ray.intersectPlane(zieh.ebene, p)) return;
      var I = inseln[meinIdx];
      I.grp.worldToLocal(p);
      zieh.obj.position.set(p.x, TOP + 0.6, p.z);
      zieh.obj.userData.fig.rotation.z = Math.sin(performance.now() / 90) * 0.12;
    }
    function ziehEnde() {
      if (!zieh.obj) return;
      var u = zieh.obj, I = inseln[meinIdx], f = zieh.f, fp = Sim.feldPos(cfg, f);
      zieh.obj = null; zieh.f = -1;
      u.position.set(fp[0], TOP + 0.23, fp[1]); u.scale.setScalar(1); u.userData.fig.rotation.z = 0;
      if (I.einheiten[f] !== u) I.grp.remove(u);
    }
    // Felder markieren: { f: "#farbe" }
    function markiere(map) {
      var I = inseln[meinIdx]; if (!I) return;
      I.marks.forEach(function (m, f) {
        var col = map && map[f];
        m.userData.soll = col ? 0.55 : 0;
        if (col) m.material.color.set(col);
      });
    }
    function bildschirm(i, f) {
      if (!inseln[i]) return null;
      var p = weltFeld(i, f, 1.0).project(camera), r = canvas.getBoundingClientRect();
      return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
    }

    // ---------- Bild ----------
    var zeit = 0;
    function frame(st, alpha, dt) {
      dt = Math.min(dt, 0.1);
      zeit += dt;
      trefferBlitz.forEach(function (v, k) { if (v - dt <= 0) trefferBlitz.delete(k); else trefferBlitz.set(k, v - dt); });
      // Kamera nachführen (läuft auch in der Pause weiter)
      var jetzt = performance.now(), cdt = Math.min(0.1, (jetzt - (cam.letzt || jetzt)) / 1000); cam.letzt = jetzt;
      cam.z += (cam.zSoll - cam.z) * (1 - Math.exp(-cdt * 6));
      kameraSoll();
      var k = 1 - Math.exp(-cdt * 6);
      cam.ziel.lerp(cam.zielSoll, k); cam.pos.lerp(cam.posSoll, k);
      camera.position.copy(cam.pos);
      if (cam.wackeln > 0) {
        cam.wackeln = Math.max(0, cam.wackeln - dt);
        var w = cam.wackeln * 0.4;
        camera.position.x += (Math.random() - 0.5) * w; camera.position.y += (Math.random() - 0.5) * w;
      }
      camera.lookAt(cam.ziel);
      camera.updateMatrixWorld();
      // Inseln: Portal, Kristalle, Absinken, Kommandant
      inseln.forEach(function (I, i) {
        var ins = st && st.inseln[i];
        I.portal.rotation.z = zeit * 0.8;
        I.wirbel.rotation.z = -zeit * 2;
        if (ins) {
          I.kristalle.forEach(function (kr, l) {
            kr.visible = l < ins.leben;
            var a = kr.userData.a + zeit * 0.8;
            kr.position.set(Math.cos(a) * 0.32, 0.65 + Math.sin(zeit * 2 + l) * 0.06, Math.sin(a) * 0.32);
            kr.rotation.y = zeit * 2;
          });
          schildMalen(I, ins);
          if (ins.aus && !I.aus) I.aus = true;
        }
        if (I.aus) {
          I.sinken = Math.min(1, I.sinken + dt / 7);
          I.grp.position.y = -I.sinken * I.sinken * 9;
          var dunkel = 1 - I.sinken * 0.7;
          ["gras", "fels", "pfad", "feld", "rand"].forEach(function (key) {
            var m = I.mats[key]; if (!m.userData.basis) m.userData.basis = m.color.clone();
            m.color.copy(m.userData.basis).multiplyScalar(dunkel);
          });
        } else I.grp.position.y = Math.sin(zeit * 0.6 + I.winkel * 2) * 0.12;
        I.marks.forEach(function (m) {
          var soll = m.userData.soll || 0;
          m.material.opacity += (soll * (0.75 + Math.sin(zeit * 6) * 0.25) - m.material.opacity) * Math.min(1, dt * 12);
        });
        kommandantTick(I, dt, zeit);
      });
      if (turm) {
        turm.schild.rotation.y = zeit * 0.35;
        turm.schild.position.y = 10.3 + Math.sin(zeit * 0.9) * 0.15;
        turm.glut.material.opacity = 0.1 + Math.sin(zeit * 1.3) * 0.03;
      }
      if (wolken.visible) {
        wolkenDaten.forEach(function (d, i) {
          d.a += d.v * dt;
          vv.set(Math.cos(d.a) * d.r, d.y + Math.sin(zeit * 0.3 + i) * 0.3, Math.sin(d.a) * d.r);
          ss.set(d.s * 1.8, d.s * 0.6, d.s);
          mtx.compose(vv, qq.identity(), ss); wolken.setMatrixAt(i, mtx);
        });
        wolken.instanceMatrix.needsUpdate = true;
      }
      if (skin && skin.glut && Math.random() < 0.3 && inseln[fokus]) {
        funken(weltPfad(fokus, Math.random() * P.L, 0.05), "#ff6a1a", 1, { tempo: 0.4, hoch: 0.8, leben: 1.2, schwer: 0 });
      }
      if (st) {
        einheitenAbgleichen(st, dt, zeit);
        gegnerZeichnen(st, alpha, zeit);
      }
      geschosseTick(dt);
      effekteTick(dt);
      partikelTick(dt);
      renderer.render(scene, camera);
    }

    return {
      aufbauen: aufbauen, frame: frame, ereignisse: ereignisse, kamera: kamera, groesse: groesseSetzen,
      trefferFeld: trefferFeld, trefferInsel: trefferInsel, ziehStart: ziehStart, ziehBewegen: ziehBewegen, ziehEnde: ziehEnde,
      markiere: markiere, bildschirm: bildschirm, reagiere: reagiere, wackeln: wackeln, qualitaet: qualitaet,
      set hoerer(fn) { hoerer = fn; },
      get modus() { return cam.modus; }, get fokus() { return fokus; },
      drehen: function (d) { orbit(d, 0); }, zoom: zoom, orbit: orbit, naechste: naechste,
      get anzahl() { return inseln.length; },
      farbe: function (i) { return SPIELER_FARBEN[i % SPIELER_FARBEN.length]; },
      RANG_FARBEN: RANG_FARBEN, renderer: renderer, debug: { scene: scene, camera: camera, gegnerMesh: gegnerMesh, gegnerPos: gegnerPos }
    };
  }

  // Kleine Vorschau-Bühne für das Lexikon: dreht eine Einheit.
  function vorschau(canvas, cfg) {
    var r = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, g.devicePixelRatio || 1));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    var sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    cam.position.set(0, 1.0, 2.6); cam.lookAt(0, 0.45, 0);
    sc.add(new THREE.HemisphereLight(0xffffff, 0x554433, 2.2));
    var dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(2, 3, 2); sc.add(dl);
    var mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7 });
    var glanz = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    var grp = new THREE.Group(); sc.add(grp);
    var lauf = true;
    function zeige(typ) {
      while (grp.children.length) grp.remove(grp.children[0]);
      var d = cfg.einheiten[typ], form = FORMEN[typ] ? typ : "standard", b = Bau();
      FORMEN[form](b, d);
      var t = b.fertig(), dp = DREHPUNKT[form];
      if (t.k) grp.add(new THREE.Mesh(t.k, mat));
      if (t.w) grp.add(new THREE.Mesh(t.w, mat));
      if (t.l) grp.add(new THREE.Mesh(t.l, glanz));
      void dp;
      var sockel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.44, 0.08, 20), new THREE.MeshStandardMaterial({ color: d.farbe }));
      sockel.position.y = -0.04; grp.add(sockel);
    }
    function loop(t) {
      if (!lauf) return;
      var w = canvas.clientWidth || 200, h = canvas.clientHeight || 200;
      if (canvas.width !== Math.round(w * r.getPixelRatio())) { r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
      grp.rotation.y = t / 1400;
      r.render(sc, cam);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
    return { zeige: zeige, stopp: function () { lauf = false; r.dispose(); } };
  }

  g.AegisWelt = { create: create, vorschau: vorschau, RANG_FARBEN: RANG_FARBEN, SPIELER_FARBEN: SPIELER_FARBEN };
})(window);
