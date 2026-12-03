/* Tessera — Skin „Inselwelt“.

   Ein Skin beschreibt NUR das Aussehen; Regeln und Plättchen sind für alle Skins gleich.
   Felder (alle Skins gleich aufgebaut, neuer Skin = neue Datei + <script> in index.html):
     id, name, farben (Logo/Akzent), worte (i18n-Schlüssel der Begriffe), symbol (Bonus, Emoji für HUD)
     welt:   himmel/nebel/licht, wasser (Fläche über allem) oder null, meeresgrund
     boden:  je Gebietsart Farbe(n) + Höhe — daraus baut welt3d.js das Gelände jedes Plättchens
     modelle: GLB aus der gemeinsamen Sammlung (Pfad als ausgeschriebene Zeichenkette!), beim Laden auf
             Höhe 1 normiert (Fuß auf y=0) — skala in deko = Höhe in Welt-Einheiten (1 Plättchen = 2)
     bausteine(C): prozedurale Vorlagen für Instanzen { name: THREE.Group }
     deko:   was wo verteilt wird { art, wo, n:[min,max], skala:[a,b], dreh, y }
             wo: S (Siedlung innen), Srand, L (Land), Lrand (Land am Siedlungsrand), Wrand (Ufer eines Weges)
     wahrzeichen(C): Gruppe in der Plättchenmitte mit .belebe(an) und .update(zeit)
     belebung: was ein fertiges Gebiet bekommt (licht = Laternen an Häusern, fahrzeug = Modell auf Wegen)
     figur:  Haltung je Gebietsart (stehen/liegen/fahrzeug), requisit {Art: fn(C, farbe)} und accessoire(C) (optional)
     klang:  Studio-Töne (sounds/<name>) */
(function (g) {
  "use strict";
  var S = g.TesseraSkins = g.TesseraSkins || {};

  S.insel = {
    id: "insel",
    name: { key: "tes.skin.insel", fallback: "Inselwelt" },
    farben: { akzent: "#22b8c8", grund: "#0b3a52", logo: ["#22b8c8", "#ffd27a", "#ff8a78", "#2a6fb6", "#8fd16f"] },
    worte: {
      S: ["tes.insel.S", "Riffdorf"], W: ["tes.insel.W", "Bootsroute"], M: ["tes.insel.M", "Leuchtturm"], L: ["tes.insel.L", "Lagune"],
      bonus: ["tes.insel.bonus", "Perle"], figur: ["tes.insel.figur", "Insulaner"]
    },
    symbol: "⚪",
    // Plättchenbild (Hand/Stapel): kräftige Planfarben + Symbole
    plan: { L: "#7fe6d6", S: "#f6dc9c", W: "#1f63ad", M: "#b9c1c6", iconS: "🛖", iconM: "🗼", iconB: "🦪" },
    welt: {
      himmel: ["#58b9ec", "#bfe9fb", "#f4fbff"],     // oben, Mitte, Horizont
      nebel: { farbe: "#cdeefa", nah: 26, fern: 95 },
      sonne: { farbe: "#fff0d2", staerke: 2.7, richtung: [0.55, 1, 0.35] },
      himmelLicht: { oben: "#d8f4ff", unten: "#2f7b8f", staerke: 1.25 },
      wasser: { farbe: "#62d8e6", tief: "#0d4c78", deckkraft: 0.5, hoehe: 0 },
      meeresgrund: { farbe: "#0f4466", tiefe: -1.5 }
    },
    boden: {
      L: { farbe: "#7fe6d6", farbe2: "#4fcfc4", hoehe: -0.09 },      // Lagune: heller Sandgrund unter flachem Wasser
      Lrand: { farbe: "#ff9d8c" },                                    // Riffkante rund um die Dörfer
      W: { farbe: "#1a55a0", farbe2: "#2268b5", hoehe: -0.24 },      // Bootsroute: tiefe Fahrrinne
      S: { farbe: "#f3dca4", farbe2: "#8fcf6c", hoehe: 0.2 },       // Dorfinsel: Strand, innen Gras
      M: { farbe: "#a9b1b6", farbe2: "#7d878c", hoehe: 0.22 },       // Felseninsel des Leuchtturms
      sockel: "#d6c28f", fuge: "#0e3a52"
    },
    modelle: {
      palme: "../../modelle/wa-deko-palme.glb",
      koralle: "../../modelle/wa-deko-koralle.glb",
      boot: "../../modelle/kl-schiff.glb"
    },
    bausteine: function (C) {
      var T = C.THREE, b = {};
      function mat(farbe, o) { return new T.MeshStandardMaterial(Object.assign({ color: farbe, roughness: 0.8 }, o || {})); }
      function m(geo, material, x, y, z, rx, ry, rz) { var me = new T.Mesh(geo, material); me.position.set(x || 0, y || 0, z || 0); me.rotation.set(rx || 0, ry || 0, rz || 0); return me; }
      // Pfahlhütte: Pfähle, Hütte, Strohdach
      var h = new T.Group(), holz = mat("#8a5a32"), wand = mat("#e9c98c"), dach = mat("#c79a3e", { flatShading: true });
      [[-0.07, -0.07], [0.07, -0.07], [-0.07, 0.07], [0.07, 0.07]].forEach(function (p) { h.add(m(new T.CylinderGeometry(0.012, 0.012, 0.1, 5), holz, p[0], 0.05, p[1])); });
      h.add(m(new T.BoxGeometry(0.19, 0.11, 0.17), wand, 0, 0.15, 0));
      h.add(m(new T.ConeGeometry(0.17, 0.14, 4), dach, 0, 0.27, 0, 0, Math.PI / 4, 0));
      h.add(m(new T.BoxGeometry(0.05, 0.07, 0.01), holz, 0, 0.13, 0.086));
      b.huette = h;
      // Boje: rot-weiß, schwimmt
      var bo = new T.Group();
      bo.add(m(new T.CylinderGeometry(0.035, 0.045, 0.07, 8), mat("#e8443a"), 0, 0.02, 0));
      bo.add(m(new T.ConeGeometry(0.03, 0.06, 8), mat("#ffffff"), 0, 0.085, 0));
      b.boje = bo;
      // Sandbank in der Lagune
      var sb = new T.Mesh(new T.SphereGeometry(0.22, 10, 6), mat("#f2dfa8"));
      sb.scale.set(1, 0.18, 0.7); sb.position.y = -0.03;
      b.sandbank = sb;
      // Perle in offener Muschel (Bonussymbol)
      var pe = new T.Group(), schale = mat("#f6c4b8", { flatShading: true, side: T.DoubleSide });
      var unten = m(new T.SphereGeometry(0.09, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), schale, 0, 0.09, 0);
      var oben = m(new T.SphereGeometry(0.09, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), schale, 0, 0.09, -0.02, -0.9, 0, 0);
      pe.add(unten, oben);
      pe.add(m(new T.SphereGeometry(0.045, 14, 10), mat("#fbf7f0", { roughness: 0.15, metalness: 0.35, emissive: "#3a3540" }), 0, 0.11, 0.01));
      b.perle = pe;
      // Laterne (Belebung fertiger Dörfer)
      var la = new T.Mesh(new T.SphereGeometry(0.028, 8, 6), new T.MeshBasicMaterial({ color: "#ffd36b" }));
      la.position.y = 0.2;
      b.laterne = la;
      // Stein am Ufer
      var st = new T.Mesh(new T.DodecahedronGeometry(0.08, 0), mat("#9aa2a6", { flatShading: true }));
      st.scale.set(1, 0.6, 0.9);
      b.stein = st;
      return b;
    },
    deko: [
      { art: "huette", wo: "S", n: [1, 3], skala: [0.85, 1.15], abstand: 0.2 },
      { art: "palme", wo: "Srand", n: [1, 3], skala: [0.45, 0.65], abstand: 0.16 },
      { art: "palme", wo: "L", n: [0, 1], skala: [0.32, 0.42], abstand: 0.3 },
      { art: "sandbank", wo: "L", n: [0, 2], skala: [0.6, 1.3], abstand: 0.3, flach: true },
      { art: "koralle", wo: "Lrand", n: [1, 3], skala: [0.1, 0.16], abstand: 0.12, y: -0.1 },
      { art: "koralle", wo: "L", n: [0, 2], skala: [0.08, 0.12], abstand: 0.2, y: -0.1 },
      { art: "boje", wo: "Wrand", n: [1, 2], skala: [0.9, 1.1], abstand: 0.3, wasser: true },
      { art: "stein", wo: "Srand", n: [0, 2], skala: [0.7, 1.3], abstand: 0.1 }
    ],
    wahrzeichen: function (C) {
      var T = C.THREE, gr = new T.Group();
      function mat(farbe, o) { return new T.MeshStandardMaterial(Object.assign({ color: farbe, roughness: 0.6 }, o || {})); }
      var weiss = mat("#f7f4ee"), rot = mat("#d8443a"), dunkel = mat("#2c3a44");
      var hoehe = 0.95, teile = 5;
      for (var i = 0; i < teile; i++) {
        var r0 = 0.15 - i * 0.012, r1 = 0.15 - (i + 1) * 0.012;
        var ring = new T.Mesh(new T.CylinderGeometry(r1, r0, hoehe / teile, 14), i % 2 ? rot : weiss);
        ring.position.y = 0.2 + hoehe / teile * (i + 0.5); ring.castShadow = true;
        gr.add(ring);
      }
      var balkon = new T.Mesh(new T.CylinderGeometry(0.13, 0.13, 0.03, 14), dunkel); balkon.position.y = 0.2 + hoehe; gr.add(balkon);
      var glasMat = new T.MeshStandardMaterial({ color: "#fff6c8", emissive: "#ffcf5a", emissiveIntensity: 0.4, roughness: 0.2 });
      var glas = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 0.12, 12), glasMat); glas.position.y = 0.2 + hoehe + 0.08; gr.add(glas);
      var kappe = new T.Mesh(new T.ConeGeometry(0.1, 0.1, 12), rot); kappe.position.y = 0.2 + hoehe + 0.19; gr.add(kappe);
      // Lichtkegel — erst wenn der Leuchtturm „fertig“ ist
      var strahlMat = new T.MeshBasicMaterial({ color: "#fff3b0", transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
      var strahl = new T.Mesh(new T.ConeGeometry(0.35, 2.4, 16, 1, true), strahlMat);
      strahl.rotation.z = Math.PI / 2; strahl.position.x = 1.2;
      var dreher = new T.Group(); dreher.position.y = 0.2 + hoehe + 0.08; dreher.add(strahl); gr.add(dreher);
      var an = 0, ziel = 0;
      gr.belebe = function (j) { ziel = j ? 1 : 0; };
      gr.update = function (zeit, dt) {
        an += (ziel - an) * Math.min(1, dt * 2);
        dreher.rotation.y = zeit * 0.9;
        strahlMat.opacity = 0.28 * an;
        glasMat.emissiveIntensity = 0.4 + an * 2.2 + Math.sin(zeit * 3) * 0.1 * an;
      };
      return gr;
    },
    belebung: { licht: "laterne", fahrzeug: "boot", fahrzeugSkala: 0.32 },
    figur: {
      haltung: { S: "stehen", M: "stehen", W: "fahrzeug", L: "stehen" },
      // Lagune: Schwimmring (rot-weiß) um den Bauch
      requisit: { L: function (C) {
        var T = C.THREE, gr = new T.Group();
        for (var i = 0; i < 8; i++) {
          var seg = new T.Mesh(new T.TorusGeometry(0.16, 0.055, 8, 6, Math.PI / 4), new T.MeshStandardMaterial({ color: i % 2 ? "#ffffff" : "#e8443a", roughness: 0.5 }));
          seg.rotation.set(Math.PI / 2, 0, i * Math.PI / 4); gr.add(seg);
        }
        gr.position.y = 0.2; return gr;
      } },
      // Strohhut — sitzt oben auf dem Kopf jedes Meeples, das Grundmodell bleibt unverändert
      accessoire: function (C) {
        var T = C.THREE, gr = new T.Group(), stroh = new T.MeshStandardMaterial({ color: "#e8c56a", roughness: 0.9 });
        var krempe = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.02, 18), stroh);
        var kopf = new T.Mesh(new T.CylinderGeometry(0.09, 0.11, 0.09, 14), stroh); kopf.position.y = 0.05;
        var band = new T.Mesh(new T.CylinderGeometry(0.111, 0.111, 0.025, 14), new T.MeshStandardMaterial({ color: "#d8443a" })); band.position.y = 0.025;
        gr.add(krempe, kopf, band);
        return gr;
      }
    },
    klang: {
      legen: "sounds/is-legen", figur: "sounds/is-figur", wertung: "sounds/is-wertung", fehler: "sounds/is-fehler",
      welle: "sounds/is-welle", moewe: "sounds/is-moewe", musik: "sounds/is-musik", ende: "sounds/is-ende"
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
