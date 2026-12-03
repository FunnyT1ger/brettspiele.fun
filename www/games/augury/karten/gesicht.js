/* Augury — Kartengesichter (Canvas). Eine Zeichenfunktion für 3D-Texturen
   (BFKarten.create({ vorderseite })) UND die HTML-Hand (als Bild-URL), damit
   beide gleich aussehen.

   Aufbau einer Karte:  Hintergrund (Bild aus karten/bilder.js oder Platzhalter-
   Verlauf mit großem, blassem Symbol) → Abdunklung zu den Ecken → Eckplaketten
   mit Wert und Farbsymbol (hell, kräftiger Kontrast, oben links + unten rechts)
   → bei Sonderkarten ein Namensband. Farben sind zusätzlich über die Form der
   Symbole unterscheidbar (Sonne/Mond/Stern/Wolke/Krummstab/Dunst/Blitz).

   AugurKarten.zeichne(c, w, h, id)      Vorderseite
   AugurKarten.rueckseite(c, w, h)       Rückseite (Vogelflug-Ornament + „AUGURY“)
   AugurKarten.url(id)                   Bild-URL (PNG) für die HTML-Hand, gecacht
   AugurKarten.symbol(c, art, x, y, s, farbe)  Symbol zeichnen (auch für HUD-Canvas)
   AugurKarten.beiAenderung(fn)          fn() wenn ein Bild nachgeladen wurde / Sprache wechselt */
(function (g) {
  "use strict";
  var R = g.AugurRegeln;
  var PI = Math.PI;

  // Grundfarbe + Bildstil je Farbe (Platzhalter-Verlauf von hell nach dunkel).
  var STIL = {
    so: { von: "#ffd27a", bis: "#c4561b", tinte: "#8a3300", glanz: "#fff1c9" },   // Sonne: Gold/Orange
    mo: { von: "#dfe8f5", bis: "#3d5f93", tinte: "#21406f", glanz: "#f4f8ff" },   // Mond: Silber/Blau
    st: { von: "#8d6ad1", bis: "#1b1f5e", tinte: "#3b2a86", glanz: "#efe6ff" },   // Sterne: Violett/Dunkelblau
    wo: { von: "#c7d6d8", bis: "#2c8a8a", tinte: "#1d5f5f", glanz: "#effafa" },   // Wolken: Grau/Türkis
    seher: { von: "#f4dc94", bis: "#7a2620", tinte: "#6b1d16", glanz: "#fff6dc" },
    nebel: { von: "#e4e6ea", bis: "#6c7480", tinte: "#4b525c", glanz: "#f7f8fa" },
    omen: { von: "#3a3a3f", bis: "#0b0b0d", tinte: "#c8102e", glanz: "#ffffff" }
  };
  var ART_SYMBOL = { so: "sonne", mo: "mond", st: "stern", wo: "wolke", seher: "seher", nebel: "nebel", omen: "omen" };

  function tr(key, fallback) { var I = g.BFI18N; return I && I.t ? I.t(key, {}, fallback) : fallback; }
  function stilVon(id) { var k = R.info(id); return k.art === "zahl" ? STIL[k.farbe] : STIL[k.art]; }
  function symbolVon(id) { var k = R.info(id); return k.art === "zahl" ? ART_SYMBOL[k.farbe] : ART_SYMBOL[k.art]; }
  function name(id) {
    var k = R.info(id);
    if (k.art === "zahl") return tr("augur.suit." + k.farbe, k.farbe) + " " + k.wert;
    return tr("augur.card." + k.art, k.art);
  }

  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  // ----- Symbole (als Pfade, keine Emoji-Schrift → überall gleich) -----
  function symbol(c, art, x, y, s, farbe) {
    c.save();
    c.fillStyle = farbe; c.strokeStyle = farbe;
    c.lineCap = "round"; c.lineJoin = "round";
    var r = s / 2;
    if (art === "sonne") {
      c.beginPath(); c.arc(x, y, r * 0.5, 0, PI * 2); c.fill();
      for (var i = 0; i < 8; i++) {
        var a = i * PI / 4;
        c.beginPath();
        c.moveTo(x + Math.cos(a - 0.17) * r * 0.62, y + Math.sin(a - 0.17) * r * 0.62);
        c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        c.lineTo(x + Math.cos(a + 0.17) * r * 0.62, y + Math.sin(a + 0.17) * r * 0.62);
        c.closePath(); c.fill();
      }
    } else if (art === "mond") {
      c.beginPath();
      c.rect(x - s, y - s, s * 2, s * 2);
      c.arc(x + r * 0.42, y - r * 0.22, r * 0.78, 0, PI * 2, true);
      c.clip("evenodd");
      c.beginPath(); c.arc(x, y, r * 0.92, 0, PI * 2); c.fill();
    } else if (art === "stern") {
      c.beginPath();
      for (var k = 0; k < 10; k++) {
        var rad = k % 2 ? r * 0.42 : r, b = -PI / 2 + k * PI / 5;
        c[k ? "lineTo" : "moveTo"](x + Math.cos(b) * rad, y + Math.sin(b) * rad);
      }
      c.closePath(); c.fill();
    } else if (art === "wolke") {
      c.beginPath(); c.arc(x - r * 0.42, y + r * 0.12, r * 0.4, 0, PI * 2); c.fill();
      c.beginPath(); c.arc(x + r * 0.05, y - r * 0.18, r * 0.52, 0, PI * 2); c.fill();
      c.beginPath(); c.arc(x + r * 0.5, y + r * 0.15, r * 0.36, 0, PI * 2); c.fill();
      rr(c, x - r * 0.82, y + r * 0.05, r * 1.68, r * 0.46, r * 0.22); c.fill();
    } else if (art === "seher") {
      // Lituus: Stab mit eingerollter Krümme
      c.lineWidth = s * 0.11;
      c.beginPath();
      c.moveTo(x - r * 0.15, y + r * 0.95);
      c.lineTo(x - r * 0.15, y - r * 0.15);
      c.bezierCurveTo(x - r * 0.15, y - r * 0.9, x + r * 0.75, y - r * 0.95, x + r * 0.7, y - r * 0.35);
      c.bezierCurveTo(x + r * 0.66, y + r * 0.05, x + r * 0.15, y + r * 0.02, x + r * 0.2, y - r * 0.32);
      c.stroke();
    } else if (art === "nebel") {
      c.lineWidth = s * 0.1;
      for (var z = -1; z <= 1; z++) {
        var yy = y + z * r * 0.5, x0 = x - r * 0.85 + (z === 0 ? r * 0.15 : 0);
        c.beginPath(); c.moveTo(x0, yy);
        c.bezierCurveTo(x0 + r * 0.4, yy - r * 0.25, x0 + r * 0.6, yy + r * 0.25, x0 + r * 0.95, yy);
        c.bezierCurveTo(x0 + r * 1.2, yy - r * 0.2, x0 + r * 1.4, yy + r * 0.15, x0 + r * 1.6, yy);
        c.stroke();
      }
    } else if (art === "omen") {
      // Blitz aus heiterem Himmel
      c.beginPath();
      c.moveTo(x + r * 0.15, y - r);
      c.lineTo(x - r * 0.55, y + r * 0.12);
      c.lineTo(x - r * 0.02, y + r * 0.1);
      c.lineTo(x - r * 0.25, y + r);
      c.lineTo(x + r * 0.6, y - r * 0.2);
      c.lineTo(x + r * 0.05, y - r * 0.18);
      c.lineTo(x + r * 0.42, y - r);
      c.closePath(); c.fill();
    }
    c.restore();
  }

  // ----- Bilder (karten/bilder.js) -----
  var bilder = {}, horcher = [], urlCache = {};
  function bild(key) {
    var pfad = (g.AUGUR_BILDER || {})[key];
    if (!pfad) return null;
    var b = bilder[key];
    if (!b) {
      b = bilder[key] = new Image();
      b.onload = aenderung;
      b.onerror = function () { console.warn("[augur] Kartenbild fehlt:", pfad); };
      b.src = pfad;
    }
    return b.complete && b.naturalWidth ? b : null;
  }
  var aenderTimer = null;
  function aenderung() {
    clearTimeout(aenderTimer);
    aenderTimer = setTimeout(function () { urlCache = {}; horcher.forEach(function (fn) { try { fn(); } catch (e) {} }); }, 60);
  }
  function bildFuellen(c, b, w, h) {
    var s = Math.max(w / b.naturalWidth, h / b.naturalHeight);
    var bw = b.naturalWidth * s, bh = b.naturalHeight * s;
    c.drawImage(b, (w - bw) / 2, (h - bh) / 2, bw, bh);
  }

  // ----- Vorderseite -----
  function zeichne(c, w, h, id) {
    var k = R.info(id), st = stilVon(id), sym = symbolVon(id);
    var e = Math.round(w * 0.02), rad = Math.round(w * 0.08);
    c.clearRect(0, 0, w, h);
    c.save();
    rr(c, e, e, w - 2 * e, h - 2 * e, rad); c.clip();
    var b = bild(id);
    if (b) bildFuellen(c, b, w, h);
    else {
      var grd = c.createLinearGradient(0, 0, w * 0.4, h);
      grd.addColorStop(0, st.von); grd.addColorStop(1, st.bis);
      c.fillStyle = grd; c.fillRect(0, 0, w, h);
      // feine Ringe als Muster, damit der Platzhalter nicht flach wirkt
      c.globalAlpha = 0.12; c.strokeStyle = st.glanz; c.lineWidth = w * 0.01;
      for (var i = 1; i <= 6; i++) { c.beginPath(); c.arc(w / 2, h * 0.56, i * w * 0.11, 0, PI * 2); c.stroke(); }
      c.globalAlpha = 0.28;
      symbol(c, sym, w / 2, h * 0.56, w * 0.7, st.glanz);
      c.globalAlpha = 1;
    }
    // Abdunklung oben links / unten rechts, damit die Plaketten immer abgesetzt sind
    var v = c.createLinearGradient(0, 0, w, h);
    v.addColorStop(0, "rgba(0,0,0,.35)"); v.addColorStop(0.3, "rgba(0,0,0,0)");
    v.addColorStop(0.7, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.35)");
    c.fillStyle = v; c.fillRect(0, 0, w, h);
    c.restore();

    // Rahmen
    rr(c, e, e, w - 2 * e, h - 2 * e, rad);
    c.lineWidth = Math.max(2, w * 0.022); c.strokeStyle = k.art === "omen" ? "#c8102e" : "rgba(255,248,230,.9)"; c.stroke();

    // Eckplaketten
    ecke(c, w, h, k, st, sym, false);
    c.save(); c.translate(w, h); c.rotate(PI); ecke(c, w, h, k, st, sym, true); c.restore();

    // Sonderkarten: großes Symbol in der Mitte + Namensband
    if (k.art !== "zahl") {
      c.save();
      c.fillStyle = "rgba(255,250,238,.9)";
      c.beginPath(); c.arc(w / 2, h * 0.5, w * 0.2, 0, PI * 2); c.fill();
      symbol(c, sym, w / 2, h * 0.5, w * 0.3, st.tinte);
      var bandH = h * 0.08, by = h * 0.645;
      c.fillStyle = "rgba(20,14,10,.72)"; c.fillRect(w * 0.12, by, w * 0.76, bandH);
      c.fillStyle = "#fff6dc"; c.textAlign = "center"; c.textBaseline = "middle";
      c.font = "600 " + Math.round(bandH * 0.62) + "px Georgia, 'Times New Roman', serif";
      c.fillText(name(id).toUpperCase(), w / 2, by + bandH / 2 + 1, w * 0.72);
      c.restore();
    }
  }
  function ecke(c, w, h, k, st, sym, unten) {
    var pw = w * 0.3, ph = h * (k.art === "zahl" ? 0.3 : 0.22), px = w * 0.055, py = h * 0.04;   // Sonderkarten: Platz fürs Namensband
    c.fillStyle = "rgba(255,250,238,.94)";
    rr(c, px, py, pw, ph, w * 0.05); c.fill();
    c.lineWidth = 1.5; c.strokeStyle = "rgba(0,0,0,.25)"; c.stroke();
    var mx = px + pw / 2;
    if (k.art === "zahl") {
      c.fillStyle = st.tinte; c.textAlign = "center"; c.textBaseline = "middle";
      c.font = "bold " + Math.round(ph * (k.wert >= 10 ? 0.44 : 0.52)) + "px Georgia, 'Times New Roman', serif";
      c.fillText(String(k.wert), mx, py + ph * 0.32);
      symbol(c, sym, mx, py + ph * 0.74, pw * 0.56, st.tinte);
    } else {
      symbol(c, sym, mx, py + ph * 0.5, pw * 0.8, st.tinte);
    }
  }

  // ----- Rückseite: Vogelflug-Ornament + Schriftzug -----
  function vogel(c, x, y, s, a) {
    c.save(); c.translate(x, y); c.rotate(a);
    c.beginPath();
    c.moveTo(-s, 0); c.quadraticCurveTo(-s * 0.5, -s * 0.55, 0, 0.05 * s);
    c.quadraticCurveTo(s * 0.5, -s * 0.55, s, 0);
    c.quadraticCurveTo(s * 0.5, -s * 0.25, 0, s * 0.3);
    c.quadraticCurveTo(-s * 0.5, -s * 0.25, -s, 0);
    c.fill(); c.restore();
  }
  function rueckseite(c, w, h) {
    var e = Math.round(w * 0.02), rad = Math.round(w * 0.08);
    c.clearRect(0, 0, w, h);
    c.save();
    rr(c, e, e, w - 2 * e, h - 2 * e, rad); c.clip();
    var b = bild("rueckseite");
    if (b) bildFuellen(c, b, w, h);
    else {
      var grd = c.createRadialGradient(w / 2, h / 2, w * 0.1, w / 2, h / 2, h * 0.7);
      grd.addColorStop(0, "#2b2f6b"); grd.addColorStop(1, "#0e1030");
      c.fillStyle = grd; c.fillRect(0, 0, w, h);
      // Vogelzug: Ringe aus Vögeln um die Mitte, als würden sie kreisen
      c.fillStyle = "rgba(233,196,106,.55)";
      [[0.36, 14, 0.05], [0.27, 10, 0.042], [0.18, 7, 0.034]].forEach(function (ring, ri) {
        for (var i = 0; i < ring[1]; i++) {
          var a = i / ring[1] * PI * 2 + ri * 0.3;
          vogel(c, w / 2 + Math.cos(a) * w * ring[0], h / 2 + Math.sin(a) * h * ring[0] * 0.95, w * ring[2], a + PI / 2);
        }
      });
      // Eckvögel
      c.fillStyle = "rgba(233,196,106,.35)";
      [[0.15, 0.1], [0.85, 0.1], [0.15, 0.9], [0.85, 0.9]].forEach(function (p) { vogel(c, w * p[0], h * p[1], w * 0.05, 0); });
    }
    c.restore();
    rr(c, e, e, w - 2 * e, h - 2 * e, rad);
    c.lineWidth = w * 0.025; c.strokeStyle = "#e9c46a"; c.stroke();
    rr(c, e + w * 0.05, e + w * 0.05, w - 2 * e - w * 0.1, h - 2 * e - w * 0.1, rad * 0.6);
    c.lineWidth = w * 0.008; c.strokeStyle = "rgba(233,196,106,.6)"; c.stroke();
    c.fillStyle = "#0e1030"; c.fillRect(w * 0.18, h * 0.455, w * 0.64, h * 0.09);
    c.fillStyle = "#f2d891"; c.textAlign = "center"; c.textBaseline = "middle";
    c.font = "bold " + Math.round(w * 0.13) + "px Georgia, 'Times New Roman', serif";
    c.fillText("AUGURY", w / 2, h / 2 + 1, w * 0.62);
  }

  // ----- HTML-Hand: Bild-URL je Karte -----
  var URL_W = 200, URL_H = 280;
  var cv = null;
  function url(id) {
    if (urlCache[id]) return urlCache[id];
    cv = cv || document.createElement("canvas");
    cv.width = URL_W; cv.height = URL_H;
    zeichne(cv.getContext("2d"), URL_W, URL_H, id);
    return (urlCache[id] = cv.toDataURL("image/png"));
  }

  g.addEventListener && g.addEventListener("brettspiele-language-change", aenderung);

  g.AugurKarten = {
    STIL: STIL, zeichne: zeichne, rueckseite: rueckseite, url: url, symbol: symbol, name: name,
    symbolVon: symbolVon, stilVon: stilVon,
    beiAenderung: function (fn) { horcher.push(fn); },
    // alle Bilder vorab anstoßen (damit sie da sind, wenn die Karte erscheint)
    vorladen: function () { Object.keys(g.AUGUR_BILDER || {}).forEach(bild); }
  };
})(window);
