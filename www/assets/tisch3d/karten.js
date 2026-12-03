/* Gemeinsames Karten-Handling für die Kartentisch-Spiele (BFKarten).

   Fasst zusammen, was Durak, Hellhound, Texas Hold'em, Lacuna und LevelUp
   bisher jeweils selbst kopiert hatten: Canvas-Texturen, das Karten-Mesh
   (Box mit Vorder-/Rückseite), Aufräumen ohne geteilte Teile wegzuwerfen,
   den verdeckten Fächer der Mitspieler, Nachziehstapel, verstreute Ablage,
   Leuchten, Antippen per Strahl mit Fangradius und den 3D-Handfächer an der
   Kamera (Lacuna/LevelUp) mit Anheben beim Zeigen.

   Bewegungen (Flug, Austeilen, Umdrehen …) liegen in karten-anim.js
   (BFKartenAnim), das Ziehen aus einer HTML-Hand in karten-ziehen.js
   (BFKartenZiehen). Klassisches Skript wie tisch3d.js: läuft in ES-Modul-
   und klassischen Spielen.

     <script src="../../assets/tisch3d/karten.js?v=…"></script>

     const K = BFKarten.create(THREE, {
       masse: { b: 0.22, h: 0.305, d: 0.006 },
       vorderseite: BFKarten.franzoesisch,            // oder (c, w, h, karte, K) => { … }
       rueckseite: { grund: "#7d1d22", rand: "#f2d8a7", zeichen: "Д" },   // oder (c, w, h, K) => { … }
     });
     const m = K.karte({ r: 14, s: "h" });             // offen; K.karte(null) = verdeckt
     K.leeren(gruppe);

   Anleitung: LIESMICH.md, Abschnitt „Karten-Handling“. */
(function () {
  "use strict";
  if (window.BFKarten) return;

  var PI = Math.PI;

  function rundRechteck(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  // Zeilenumbruch für Kartentext (Hellhound-Karten).
  function textUmbruch(c, text, x, y, maxW, zeile, maxZeilen) {
    var woerter = String(text).split(/\s+/), z = "", zeilen = [];
    woerter.forEach(function (w) {
      var probe = z ? z + " " + w : w;
      if (c.measureText(probe).width > maxW && z) { zeilen.push(z); z = w; } else z = probe;
    });
    if (z) zeilen.push(z);
    if (zeilen.length > maxZeilen) { zeilen = zeilen.slice(0, maxZeilen); zeilen[maxZeilen - 1] += " …"; }
    zeilen.forEach(function (l, k) { c.fillText(l, x, y + k * zeile); });
  }

  // ===== Standard-Vorderseite: französisches Blatt (Look aus Durak) =====
  // Nimmt {r, s} (Durak) oder {rank, suit} (Hold'em); Rang 11–14 = B/D/K/A als J/Q/K/A.
  var SYMBOL = { s: "♠", h: "♥", d: "♦", c: "♣" };
  var RANG = { 11: "J", 12: "Q", 13: "K", 14: "A" };
  function rangText(r) { return RANG[r] || String(r); }
  function franzoesisch(c, w, h, karte) {
    var r = karte.r != null ? karte.r : karte.rank, s = karte.s != null ? karte.s : karte.suit;
    var rot = s === "h" || s === "d";
    c.fillStyle = "#f7f4ec"; rundRechteck(c, 4, 4, w - 8, h - 8, 18); c.fill();
    c.strokeStyle = "rgba(0,0,0,.25)"; c.lineWidth = 3; c.stroke();
    c.fillStyle = rot ? "#c33338" : "#1c2430";
    c.textAlign = "center"; c.textBaseline = "top";
    c.font = "bold " + Math.round(h * 0.17) + "px Georgia,serif";
    c.fillText(rangText(r), w * 0.17, h * 0.05);
    c.font = Math.round(h * 0.14) + "px Georgia,serif";
    c.fillText(SYMBOL[s], w * 0.17, h * 0.22);
    c.font = "bold " + Math.round(h * 0.42) + "px Georgia,serif";
    c.textBaseline = "middle";
    c.fillText(SYMBOL[s], w / 2, h * 0.56);
    c.save(); c.translate(w * 0.83, h * 0.95); c.rotate(PI);
    c.textBaseline = "top";
    c.font = "bold " + Math.round(h * 0.17) + "px Georgia,serif";
    c.fillText(rangText(r), 0, 0);
    c.restore();
  }

  // ===== Standard-Rückseite aus Einstellungen =====
  // grund: Farbe oder [von, bis] (Verlauf schräg) · rand/randBreite · einzug/radius ·
  // linien: { farbe, schritt, breite, kreuz (Rautengitter), innen (nur innerhalb des Rands) } ·
  // zeichen + zeichenFarbe + zeichenGroesse (Anteil der Breite) + schrift
  var RUECKEN = {
    grund: "#7d1d22", rand: "#f2d8a7", randBreite: 6, einzug: 4, radius: 18,
    linien: { farbe: "rgba(242,216,167,.45)", schritt: 14, breite: 3, kreuz: true, innen: true },
    zeichen: "", zeichenFarbe: null, zeichenGroesse: 0.36, schrift: "Georgia,serif"
  };
  function rueckenZeichnen(o) {
    return function (c, w, h) {
      var e = o.einzug;
      if (Array.isArray(o.grund)) {
        var g = c.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, o.grund[0]); g.addColorStop(1, o.grund[1]);
        c.fillStyle = g;
      } else c.fillStyle = o.grund;
      rundRechteck(c, e, e, w - 2 * e, h - 2 * e, o.radius); c.fill();
      if (o.rand) { c.strokeStyle = o.rand; c.lineWidth = o.randBreite; c.stroke(); }
      var L = o.linien;
      if (L) {
        c.save();
        if (L.innen) { rundRechteck(c, e + 12, e + 12, w - 2 * e - 24, h - 2 * e - 24, Math.max(4, o.radius - 8)); c.clip(); }
        c.strokeStyle = L.farbe; c.lineWidth = L.breite || 3;
        for (var i = -h; i < w + (L.kreuz ? h : 0); i += L.schritt) {
          if (L.kreuz) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + h, h); c.stroke(); }
          c.beginPath(); c.moveTo(i, h); c.lineTo(i + h, 0); c.stroke();
        }
        c.restore();
      }
      if (o.zeichen) {
        c.fillStyle = o.zeichenFarbe || o.rand || "#fff";
        c.font = "bold " + Math.round(w * o.zeichenGroesse) + "px " + o.schrift;
        c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText(o.zeichen, w / 2, h / 2);
      }
    };
  }

  function standardSchluessel(k) {
    if (k.r != null) return k.r + "" + k.s;
    if (k.rank != null) return k.rank + "" + k.suit;
    if (k.value != null) return "v" + k.value;
    if (k.id != null) return "id:" + k.id;
    return JSON.stringify(k);
  }

  function create(THREE, opts) {
    opts = opts || {};
    var M = Object.assign({ b: 0.22, h: 0.305, d: 0.006 }, opts.masse || {});
    var TEX = opts.textur || [160, 222];
    var RTEX = opts.rueckTextur || TEX;
    var RAU = Object.assign({ vorne: 0.5, hinten: 0.55, kante: 0.8 }, opts.rauheit || {});
    var KANTE = opts.kante != null ? opts.kante : 0xeeeae0;
    var SCHATTEN = opts.schatten !== false;
    var zeichneVorne = opts.vorderseite || franzoesisch;
    var schluessel = opts.schluessel || standardSchluessel;
    var zeichneHinten = typeof opts.rueckseite === "function" ? opts.rueckseite
      : rueckenZeichnen(Object.assign({}, RUECKEN, opts.rueckseite || {},
          { linien: opts.rueckseite && "linien" in opts.rueckseite
              ? (opts.rueckseite.linien && Object.assign({}, RUECKEN.linien, opts.rueckseite.linien))
              : RUECKEN.linien }));

    var geo = new THREE.BoxGeometry(M.b, M.d, M.h);
    var geteilteGeo = new Set([geo]);
    var texCache = new Map();          // schlüssel → Textur der Vorderseite
    var eigeneTex = new Set();         // alle Texturen dieser Bibliothek (werden nie mit weggeworfen)
    var rueckTex = null;
    var K;

    function textur(draw, w, h) {
      var cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      draw(cv.getContext("2d"), w, h);
      var t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }
    function vorderTextur(karte) {
      var key = schluessel(karte);
      var t = texCache.get(key);
      if (t) return t;
      t = textur(function (c, w, h) { c.clearRect(0, 0, w, h); zeichneVorne(c, w, h, karte, K); }, TEX[0], TEX[1]);
      texCache.set(key, t); eigeneTex.add(t);
      return t;
    }
    function rueckTextur() {
      if (!rueckTex) { rueckTex = textur(function (c, w, h) { zeichneHinten(c, w, h, K); }, RTEX[0], RTEX[1]); eigeneTex.add(rueckTex); }
      return rueckTex;
    }

    // Eine Karte = Box; Materialreihenfolge [+x, -x, +y (oben/Vorderseite), -y (unten/Rückseite), +z, -z].
    // Jede Karte hat eigene Materialien (Leuchten, Durchsichtigkeit … sind gefahrlos),
    // Geometrie und Texturen sind geteilt.
    // o.offen=false: Vorderseite verdeckt. o.obenauf: ohne Tiefentest (Hand an der Kamera, Stich über allem).
    function karte(info, o) {
      o = o || {};
      var offen = info && o.offen !== false;
      var kante = new THREE.MeshStandardMaterial({ color: KANTE, roughness: RAU.kante });
      var vorne = new THREE.MeshStandardMaterial({ map: offen ? vorderTextur(info) : rueckTextur(), roughness: offen ? RAU.vorne : RAU.hinten });
      var hinten = new THREE.MeshStandardMaterial({ map: rueckTextur(), roughness: RAU.hinten });
      var mats = [kante, kante, vorne, hinten, kante, kante];
      if (o.obenauf) [kante, vorne, hinten].forEach(function (m) { m.depthTest = false; m.depthWrite = false; });
      var m = new THREE.Mesh(geo, mats);
      var sch = o.schatten != null ? o.schatten : SCHATTEN;
      m.castShadow = sch; m.receiveShadow = sch;
      m.userData.karte = info || null;
      return m;
    }
    // Vorderseite tauschen (z. B. mitten im Umdrehen); null = verdeckt.
    function vorderseiteSetzen(mesh, info) {
      var v = mesh.material[2];
      v.map = info ? vorderTextur(info) : rueckTextur();
      v.needsUpdate = true;
      mesh.userData.karte = info || null;
    }

    // Leuchten der Vorderseite: farbe (Hex) + stärke; farbe null/0 = aus.
    function leuchten(mesh, farbe, staerke) {
      var v = mesh.material && mesh.material[2];
      if (!v || !v.emissive) return;
      v.emissive.setHex(farbe || 0x000000);
      v.emissiveIntensity = farbe ? (staerke == null ? 0.6 : staerke) : 0;
    }

    // Geometrie/Materialien eines Objekts freigeben. Geteilte Kartengeometrie und
    // Texturen (aus dem Cache dieser Bibliothek wie aus dem Spiel) bleiben, wie bisher.
    function entsorgen(obj) {
      obj.traverse(function (o) {
        if (o.geometry && !geteilteGeo.has(o.geometry)) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.dispose(); });
      });
    }
    // Alle Kinder entfernen; frei=false lässt sie unangetastet (z. B. weil sie weiterfliegen).
    function leeren(gruppe, frei) {
      while (gruppe.children.length) {
        var c = gruppe.children[gruppe.children.length - 1];
        gruppe.remove(c);
        if (frei !== false) entsorgen(c);
      }
    }
    // Eigene geteilte Geometrie anmelden, damit leeren() sie nicht wegwirft.
    function teilen(g) { geteilteGeo.add(g); return g; }

    // Verdeckter Fächer eines Mitspielers (Durak/Hellhound): Karten stehen hochkant
    // in der Gruppe am Platz. Baut nur neu, wenn sich die Anzahl ändert. → true, wenn neu gebaut.
    function faecherVerdeckt(gruppe, anzahl, o) {
      o = o || {};
      var max = o.max || 14, gezeigt = Math.min(anzahl || 0, max);
      var sig = gezeigt + ":" + max;
      if (gruppe.userData.bfkFaecher === sig) return false;
      gruppe.userData.bfkFaecher = sig;
      leeren(gruppe);
      var spreiz = Math.min(o.spreizung != null ? o.spreizung : 0.22, (o.breite || 1.4) / Math.max(1, gezeigt));
      for (var k = 0; k < gezeigt; k++) {
        var pivot = new THREE.Group();
        pivot.rotation.z = (k - (gezeigt - 1) / 2) * -spreiz;
        var m = karte(null);
        m.rotation.x = -PI / 2;
        m.position.set(0, M.h * (o.hoehe != null ? o.hoehe : 0.42), -k * (o.abstand != null ? o.abstand : 0.0035));
        pivot.add(m);
        gruppe.add(pivot);
      }
      return true;
    }

    // Nachziehstapel: verdeckte Karten übereinander (Gruppe steht an der Stapelposition).
    // o: max, start (Höhe der untersten), abstand, wackeln (feste Drehung je Karte),
    //    zufall (zufällige Drehung), umgedreht (Rückseite nach oben, Standard true),
    //    x/z (Versatz in der Gruppe), daten (userData jeder Karte). → Liste der Meshes.
    function stapel(gruppe, anzahl, o) {
      o = o || {};
      var n = Math.min(anzahl || 0, o.max || 24), liste = [];
      for (var k = 0; k < n; k++) {
        var m = karte(null);
        var dreh = (o.wackeln != null ? (k % 3 - 1) * o.wackeln : 0) + (o.zufall ? (Math.random() - 0.5) * o.zufall : 0);
        m.rotation.set(o.umgedreht === false ? 0 : PI, dreh, 0);
        m.position.set(o.x || 0, (o.start != null ? o.start : 0.01) + k * (o.abstand != null ? o.abstand : 0.0055), o.z || 0);
        if (o.daten) Object.assign(m.userData, o.daten);
        gruppe.add(m);
        liste.push(m);
      }
      return liste;
    }
    // Ablage: verdeckt, im goldenen Winkel leicht verstreut (Durak/Hellhound).
    function ablage(gruppe, anzahl, o) {
      o = o || {};
      var n = Math.min(anzahl || 0, o.max || 30), liste = [];
      var st = o.streuung != null ? o.streuung : 0.03;
      for (var k = 0; k < n; k++) {
        var m = karte(null);
        var a = (k * 2.399) % (PI * 2);
        m.rotation.set(PI, a, 0);
        m.position.set(Math.cos(a) * st, (o.start != null ? o.start : 0.004) + k * (o.abstand != null ? o.abstand : 0.004), Math.sin(a) * st);
        gruppe.add(m);
        liste.push(m);
      }
      return liste;
    }

    // ===== Antippen =====
    var strahl = new THREE.Raycaster(), ndc = new THREE.Vector2(), _v = new THREE.Vector3();
    function strahlSetzen(x, y, kamera, canvas) {
      var r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      strahl.setFromCamera(ndc, kamera);
      return r;
    }
    // Welches der ziele (Object3D) liegt unter dem Bildschirmpunkt (clientX/Y)?
    // Erst exakter Strahl (nächster Treffer), sonst das nächstgelegene Ziel im Umkreis
    // von o.radius Pixeln — Finger am Handy treffen selten genau.
    // o: radius, rekursiv (Kinder mittesten, z. B. Modelle), hoehe (Punkt über der Mitte für den Umkreis).
    // → Index in ziele oder -1.
    function treffer(x, y, kamera, canvas, ziele, o) {
      o = o || {};
      if (!canvas || !kamera || !ziele || !ziele.length) return -1;
      var r = strahlSetzen(x, y, kamera, canvas);
      if (!r) return -1;
      var hits = strahl.intersectObjects(ziele, !!o.rekursiv);
      if (hits.length) {
        for (var o3 = hits[0].object; o3; o3 = o3.parent) { var i = ziele.indexOf(o3); if (i >= 0) return i; }
      }
      var best = -1, bestD = o.radius || 0;
      ziele.forEach(function (z, i) {
        z.getWorldPosition(_v); if (o.hoehe) _v.y += o.hoehe; _v.project(kamera);
        var d = Math.hypot(r.left + (_v.x + 1) / 2 * r.width - x, r.top + (1 - _v.y) / 2 * r.height - y);
        if (d < bestD) { bestD = d; best = i; }
      });
      return best;
    }

    // ===== Eigene Hand als 3D-Fächer an der Kamera (Lacuna/LevelUp) =====
    // gruppe hängt an der Kamera und ist um o.kipp um X gekippt (das stellt das Spiel ein).
    // Karten liegen im Bogen, die gezeigte Karte hebt sich, richtet sich auf und wächst.
    // Getroffen wird gegen unsichtbare, ruhende Ersatzboxen — die angehobene Karte würde
    // sonst unter dem Zeiger wegrutschen und das Anheben flackern lassen.
    function hand(gruppe, o) {
      o = Object.assign({
        kipp: 1.15, skala: 1.25, renderBasis: 100, renderHover: 5000,
        anheben: 0.42, vor: 0.14, bogen: 0.62, spreizungMax: 1.3, proKarte: 0.155,
        radius: 0.95, y: -0.09, tiefe: 0.0018, wachsen: 0.3, aufrichten: 0.65, weich: 0.22
      }, o || {});
      var COS = Math.cos(o.kipp), SIN = Math.sin(o.kipp);
      // Fächer-Drehung um die lokale Bildschirm-Normale der gekippten Gruppe, nicht um Z.
      var ROLL = new THREE.Vector3(0, SIN, COS), XA = new THREE.Vector3(1, 0, 0);
      var qR = new THREE.Quaternion(), qT = new THREE.Quaternion();
      var hitGeo = teilen(new THREE.BoxGeometry(M.b * o.skala, M.d, M.h * o.skala));
      var api = { eintraege: [], hoverId: null };

      // karten: Liste; s.id(karte) → Kennung, s.leuchten(karte) → Hex oder null.
      api.setzen = function (karten, s) {
        s = s || {};
        var idVon = s.id || function (k) { return k.id; };
        leeren(gruppe);
        api.eintraege = [];
        var n = karten.length;
        var spreiz = Math.min(o.spreizungMax, o.proKarte * n);
        karten.forEach(function (k, i) {
          var t = n > 1 ? (i / (n - 1)) - 0.5 : 0, w = t * spreiz;
          var bow = o.bogen * (Math.cos(w) - 1);   // gewünschte Senke in Kamera-Y
          var bx = Math.sin(w) * o.radius, by = bow * COS + o.y, bz = -bow * SIN + i * o.tiefe;
          var pivot = new THREE.Group();
          pivot.position.set(bx, by, bz);
          pivot.quaternion.setFromAxisAngle(ROLL, -w);
          var m = karte(k, { obenauf: true, schatten: false });
          m.scale.setScalar(o.skala);
          // Zeichenreihenfolge statt Tiefe: Karte i liegt immer über i-1 (der Bogen ist in
          // der Tiefe V-förmig, die Mitte wäre sonst ganz hinten).
          m.renderOrder = o.renderBasis + i;
          var glut = s.leuchten && s.leuchten(k);
          if (glut) leuchten(m, glut, 0.6);
          pivot.add(m);
          gruppe.add(pivot);
          var hit = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
          hit.position.set(bx, by, bz);
          hit.quaternion.copy(pivot.quaternion);
          gruppe.add(hit);
          api.eintraege.push({ pivot: pivot, mesh: m, hitMesh: hit, karte: k, cardId: idVon(k), baseOrder: o.renderBasis + i,
            base: { x: bx, y: by, z: bz, rotZ: -w }, hoverT: 0 });
        });
        if (api.hoverId != null && !api.eintraege.some(function (e) { return e.cardId === api.hoverId; })) api.hoverId = null;
      };
      // Kennung der Karte unter dem Bildschirmpunkt oder null.
      api.ziel = function (x, y, kamera, canvas) {
        if (!api.eintraege.length || !canvas || !kamera) return null;
        if (!strahlSetzen(x, y, kamera, canvas)) return null;
        var hits = strahl.intersectObjects(api.eintraege.map(function (e) { return e.hitMesh; }), false);
        if (!hits.length) return null;
        var e = api.eintraege.find(function (e) { return e.hitMesh === hits[0].object; });
        return e ? e.cardId : null;
      };
      // Gezeigte Karte setzen; → true, wenn sich etwas geändert hat.
      api.hover = function (id) {
        if (id === undefined) id = null;
        if (api.hoverId === id) return false;
        api.hoverId = id;
        return true;
      };
      // In der Frame-Schleife: gleitet jede Karte zu ihrer Ruhe- bzw. Zeige-Pose.
      api.tick = function () {
        api.eintraege.forEach(function (e) {
          var ziel = e.cardId === api.hoverId ? 1 : 0;
          e.hoverT += (ziel - e.hoverT) * o.weich;
          if (Math.abs(e.hoverT - ziel) < 0.002) e.hoverT = ziel;
          var b = e.base, ht = e.hoverT;
          // „Nach oben im Bild“ (+ etwas zur Kamera) in die gekippte Gruppe umgerechnet.
          var dy = (o.anheben * COS + o.vor * SIN) * ht;
          var dz = (-o.anheben * SIN + o.vor * COS) * ht;
          e.pivot.position.set(b.x, b.y + dy, b.z + dz);
          qR.setFromAxisAngle(ROLL, b.rotZ * (1 - ht));
          qT.setFromAxisAngle(XA, -o.kipp * ht * o.aufrichten);
          e.pivot.quaternion.copy(qT).multiply(qR);
          e.pivot.scale.setScalar(1 + ht * o.wachsen);
          e.mesh.renderOrder = e.cardId === api.hoverId ? o.renderHover : e.baseOrder;
        });
      };
      return api;
    }

    K = {
      masse: M, geometrie: geo,
      karte: karte, vorderseiteSetzen: vorderseiteSetzen, vorderTextur: vorderTextur, rueckTextur: rueckTextur,
      textur: textur, rundRechteck: rundRechteck, textUmbruch: textUmbruch,
      leuchten: leuchten, entsorgen: entsorgen, leeren: leeren, teilen: teilen,
      faecherVerdeckt: faecherVerdeckt, stapel: stapel, ablage: ablage,
      treffer: treffer, hand: hand
    };
    return K;
  }

  window.BFKarten = {
    create: create,
    franzoesisch: franzoesisch,
    rueckseite: rueckenZeichnen,           // BFKarten.rueckseite({…}) → Zeichenfunktion
    rundRechteck: rundRechteck,
    textUmbruch: textUmbruch,
    symbol: SYMBOL, rangText: rangText
  };
})();
