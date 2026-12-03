/* Augury — Spielregeln ohne Darstellung (testbar mit node: tests/logic.test.mjs).

   Karten sind Kennungen (Strings):
     Zahlenkarten  "so01".."so13"  Sonne · "mo.." Mond · "st.." Sterne · "wo.." Wolken
     Seher         "se1".."se4"    der erste Seher gewinnt den Stich
     Nebel         "ne1".."ne4"    verliert immer; nur Nebel im Stich → der erste gewinnt
     Omen          "om1".."om4"    verliert; wer es spielt, darf seine Vorhersage einmal um ±1 ändern

   Alles hier ist rein (keine Zufälle außer über den übergebenen Zufallsgeber,
   kein DOM) — game.js (Host) ruft es auf, render3d.js weiß nichts davon. */
(function (root) {
  "use strict";

  var FARBEN = ["so", "mo", "st", "wo"];
  var SONDER = { se: "seher", ne: "nebel", om: "omen" };
  var DECKGROESSE = 64;

  function zwei(n) { return n < 10 ? "0" + n : String(n); }

  function deck() {
    var d = [];
    FARBEN.forEach(function (f) { for (var w = 1; w <= 13; w++) d.push(f + zwei(w)); });
    ["se", "ne", "om"].forEach(function (s) { for (var i = 1; i <= 4; i++) d.push(s + i); });
    return d;
  }

  // {id, art: "zahl"|"seher"|"nebel"|"omen", farbe, wert}
  var infoCache = {};
  function info(id) {
    if (infoCache[id]) return infoCache[id];
    var p = String(id).slice(0, 2), r;
    if (FARBEN.indexOf(p) >= 0) r = { id: id, art: "zahl", farbe: p, wert: parseInt(id.slice(2), 10) };
    else if (SONDER[p]) r = { id: id, art: SONDER[p], farbe: null, wert: 0, nr: parseInt(id.slice(2), 10) };
    else throw new Error("unbekannte Karte " + id);
    return (infoCache[id] = r);
  }
  function istZahl(id) { return info(id).art === "zahl"; }

  function mischen(arr, zufall) {
    var a = arr.slice(), z = zufall || Math.random;
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(z() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // ----- Pyramide -----
  function maxKarten(n) { return Math.floor(DECKGROESSE / n); }
  // modus: "voll" 1 → Max → 1 (Regel), "auf" nur 1 → Max, "kurz" in Zweierschritten hinauf und hinab.
  function rundenPlan(n, modus) {
    var max = maxKarten(n), auf = [], i;
    if (modus === "kurz") {
      for (i = 1; i <= max; i += 2) auf.push(i);
      if (auf[auf.length - 1] !== max) auf.push(max);
    } else for (i = 1; i <= max; i++) auf.push(i);
    if (modus === "auf") return auf;
    return auf.concat(auf.slice(0, -1).reverse());
  }

  // ----- Trumpf -----
  // Oberste Karte des Reststapels; Sonderkarte oder leerer Stapel → kein Trumpf.
  function trumpfVon(stapel) {
    var k = stapel && stapel.length ? stapel[0] : null;
    return { karte: k, farbe: k && istZahl(k) ? info(k).farbe : null };
  }

  // ----- Vorhersage -----
  // Welcher Wert ist dem Geber verboten? (Summe aller Ansagen darf nicht der Kartenzahl entsprechen)
  function verboteneAnsage(bisherigeSumme, karten) {
    var v = karten - bisherigeSumme;
    return v >= 0 && v <= karten ? v : null;
  }
  function ansageErlaubt(wert, karten, istGeber, bisherigeSumme) {
    if (typeof wert !== "number" || wert !== Math.floor(wert) || wert < 0 || wert > karten) return false;
    return !(istGeber && wert === verboteneAnsage(bisherigeSumme, karten));
  }

  // ----- Stich -----
  // Farbe des Stichs: die erste ausgespielte ZAHLENkarte (Sonderkarten davor zählen nicht).
  function stichFarbe(karten) {
    for (var i = 0; i < karten.length; i++) if (istZahl(karten[i])) return info(karten[i]).farbe;
    return null;
  }
  // Welche Handkarten darf man spielen? Farbe bedienen, Sonderkarten immer.
  function erlaubt(hand, stichKarten) {
    var f = stichFarbe(stichKarten || []);
    if (!f) return hand.slice();
    var kannBedienen = hand.some(function (k) { var i = info(k); return i.art === "zahl" && i.farbe === f; });
    if (!kannBedienen) return hand.slice();
    return hand.filter(function (k) { var i = info(k); return i.art !== "zahl" || i.farbe === f; });
  }
  function darfSpielen(hand, stichKarten, karte) { return erlaubt(hand, stichKarten).indexOf(karte) >= 0; }

  // Index der gewinnenden Karte in karten (Reihenfolge = Ausspielreihenfolge).
  function gewinner(karten, trumpf) {
    var i;
    for (i = 0; i < karten.length; i++) if (info(karten[i]).art === "seher") return i;
    var best = -1, farbe = stichFarbe(karten);
    if (farbe) {
      var hatTrumpf = trumpf && karten.some(function (k) { var x = info(k); return x.art === "zahl" && x.farbe === trumpf; });
      var ziel = hatTrumpf ? trumpf : farbe;
      for (i = 0; i < karten.length; i++) {
        var x = info(karten[i]);
        if (x.art === "zahl" && x.farbe === ziel && (best < 0 || x.wert > info(karten[best]).wert)) best = i;
      }
      return best;
    }
    // Keine Zahlenkarte, kein Seher: der erste Nebel gewinnt; nur Omen → das erste Omen
    // (irgendwer muss den Stich nehmen; Entscheidung siehe REGELN.md).
    for (i = 0; i < karten.length; i++) if (info(karten[i]).art === "nebel") return i;
    return 0;
  }

  // ----- Omen -----
  // Mögliche Änderungen der Vorhersage: −1 oder +1 (ändern ist Pflicht), solange sie in
  // 0 … Kartenzahl bleibt. summe (Summe ALLER aktuellen Vorhersagen): wie beim Ansagen darf
  // sie danach nicht der Kartenzahl entsprechen. Wäre ±1 deshalb verboten, darf stattdessen ±2
  // gewählt werden. Geht gar keine Änderung, bleibt nur [0] (Vorhersage bleibt).
  function omenOptionen(ansage, karten, summe) {
    var out = [];
    [-1, 1].forEach(function (d) {
      var erlaubt = function (x) { var n = ansage + x; return n >= 0 && n <= karten && (summe == null || x === 0 || summe + x !== karten); };
      if (erlaubt(d)) out.push(d);
      else if (erlaubt(2 * d)) out.push(2 * d);
    });
    return out.length ? out : [0];
  }
  function summeAnsagen(spieler) {
    return spieler.reduce(function (a, p) { return a + (p.ansage || 0); }, 0);
  }

  // ----- Wertung -----
  // Treffer: 10 + 5 je Stich. Daneben: −5 je Stich Abweichung.
  // Bonus +5: Runde ab 5 Karten, ursprünglich 0 angesagt, am Ende 0 angesagt, kein Stich.
  function wertung(ansage, stiche, karten, ursprung) {
    var p = ansage === stiche ? 10 + 5 * stiche : -5 * Math.abs(ansage - stiche);
    var bonus = karten >= 5 && (ursprung == null ? ansage : ursprung) === 0 && ansage === 0 && stiche === 0 ? 5 : 0;
    return { punkte: p + bonus, bonus: bonus, treffer: ansage === stiche };
  }

  // Austeilen: links vom Geber beginnend reihum. → { haende: [[…]…], stapel: […] }
  function austeilen(n, karten, geber, zufall) {
    var d = mischen(deck(), zufall), haende = [], i;
    for (i = 0; i < n; i++) haende.push([]);
    for (var r = 0; r < karten; r++) for (i = 1; i <= n; i++) haende[(geber + i) % n].push(d.pop());
    return { haende: haende, stapel: d.reverse() };   // stapel[0] = oberste Karte
  }

  var API = {
    FARBEN: FARBEN, DECKGROESSE: DECKGROESSE,
    deck: deck, info: info, istZahl: istZahl, mischen: mischen,
    maxKarten: maxKarten, rundenPlan: rundenPlan, trumpfVon: trumpfVon,
    verboteneAnsage: verboteneAnsage, ansageErlaubt: ansageErlaubt,
    stichFarbe: stichFarbe, erlaubt: erlaubt, darfSpielen: darfSpielen, gewinner: gewinner,
    omenOptionen: omenOptionen, summeAnsagen: summeAnsagen, wertung: wertung, austeilen: austeilen
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.AugurRegeln = API;
})(typeof window !== "undefined" ? window : globalThis);
