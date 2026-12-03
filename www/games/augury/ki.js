/* Augury — KI-Gegner: einfache, nachvollziehbare Heuristik (ohne Vorausschau).

   Ansage:   Jede Karte bringt einen geschätzten Stichanteil (Seher fast sicher,
             hohe Trümpfe gut, hohe Farbkarten ordentlich, Nebel/Omen nichts).
             Summe runden; ist der Wert dem Geber verboten, den nächstbesten nehmen.
   Ausspiel: Braucht man noch Stiche → gewinnen wollen (als Letzter die billigste
             Karte, die reicht, sonst die stärkste). Braucht man keine → verlieren
             wollen (die stärkste Karte, die trotzdem verliert, loswerden).
   Omen:     Nach dem Ausspielen die Vorhersage in Richtung der neuen Schätzung schieben.

   Rein (kein DOM) — game.js ruft es für Bots und abwesende Spieler auf. */
(function (root) {
  "use strict";
  var R = root.AugurRegeln || (typeof require === "function" ? require("./logic.js") : null);

  // Geschätzter Anteil an einem Stich für eine Karte.
  function wert(id, trumpf, n) {
    var k = R.info(id);
    if (k.art === "seher") return 0.95;
    if (k.art !== "zahl") return 0;
    var viele = n >= 5 ? 0.8 : 1;           // mehr Mitspieler → mehr Gegenwehr
    if (trumpf && k.farbe === trumpf) return (k.wert >= 11 ? 0.9 : k.wert >= 8 ? 0.6 : k.wert >= 5 ? 0.35 : 0.2) * viele;
    var basis = trumpf ? 1 : 1.15;          // ohne Trumpf zählen hohe Farbkarten mehr
    return Math.min(0.95, (k.wert === 13 ? 0.65 : k.wert === 12 ? 0.4 : k.wert === 11 ? 0.2 : 0) * basis * viele);
  }
  function schaetze(hand, trumpf, n) {
    return hand.reduce(function (s, id) { return s + wert(id, trumpf, n); }, 0);
  }

  function ansage(hand, trumpf, n, istGeber, summe) {
    var karten = hand.length, roh = schaetze(hand, trumpf, n);
    var a = Math.max(0, Math.min(karten, Math.round(roh)));
    if (istGeber && a === R.verboteneAnsage(summe, karten)) {
      var hoch = a + 1 <= karten ? a + 1 : null, tief = a - 1 >= 0 ? a - 1 : null;
      if (hoch == null) a = tief; else if (tief == null) a = hoch;
      else a = roh >= a ? hoch : tief;
    }
    return a;
  }

  // Wie stark ist eine Karte in diesem Stich? (nur zum Sortieren)
  function staerke(id, stichKarten, trumpf) {
    var k = R.info(id), f = R.stichFarbe(stichKarten);
    if (k.art === "seher") return 100;
    if (k.art === "nebel") return -20;
    if (k.art === "omen") return -10;
    if (trumpf && k.farbe === trumpf) return 50 + k.wert;
    if (!f || k.farbe === f) return 20 + k.wert;
    return k.wert;
  }
  function gewinntJetzt(id, stichKarten, trumpf) {
    return R.gewinner(stichKarten.concat([id]), trumpf) === stichKarten.length;
  }

  // bedarf = Ansage − bisherige Stiche; n = Spielerzahl.
  function spielen(hand, stichKarten, trumpf, bedarf, n) {
    var legal = R.erlaubt(hand, stichKarten);
    var nachSt = function (a, b) { return staerke(a, stichKarten, trumpf) - staerke(b, stichKarten, trumpf); };
    legal.sort(nachSt);   // schwach → stark
    var schwach = legal[0], stark = legal[legal.length - 1];
    var letzter = stichKarten.length === n - 1;
    if (bedarf > 0) {
      if (!stichKarten.length) return stark;
      var sieger = legal.filter(function (id) { return gewinntJetzt(id, stichKarten, trumpf); });
      if (sieger.length) return letzter ? sieger[0] : sieger[sieger.length - 1];
      return schwach;     // kein Gewinn möglich: Ballast (Nebel zuerst) abwerfen
    }
    // Keine Stiche mehr gewollt.
    if (!stichKarten.length) return schwach;
    var verlierer = legal.filter(function (id) { return !gewinntJetzt(id, stichKarten, trumpf); });
    // Omen/Nebel aufheben, solange eine hohe Zahlenkarte gefahrlos weg kann.
    var zahl = verlierer.filter(R.istZahl);
    if (zahl.length) return zahl[zahl.length - 1];
    if (verlierer.length) return verlierer[verlierer.length - 1];
    return schwach;
  }

  function omenWahl(ansage, stiche, restHand, trumpf, n, karten, summe) {
    var ziel = stiche + Math.round(schaetze(restHand, trumpf, n));
    var opt = R.omenOptionen(ansage, karten, summe);
    // die Option, die dem Ziel am nächsten kommt (ändern ist Pflicht)
    var best = opt[0];
    opt.forEach(function (d) { if (Math.abs(ansage + d - ziel) < Math.abs(ansage + best - ziel)) best = d; });
    return best;
  }

  var API = { wert: wert, schaetze: schaetze, ansage: ansage, spielen: spielen, omenWahl: omenWahl };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.AugurKI = API;
})(typeof window !== "undefined" ? window : globalThis);
