/* Sixth Straw — Spielregeln (rein, ohne Browser und ohne 3D).

   Läuft im Browser (window.SixthLogic) und in Node (module.exports) — damit die Logik
   später unverändert auf einem Server laufen kann. Nur der Host ruft die verändernden
   Funktionen auf; alle anderen bekommen den fertigen Stand.

   Stand (st):
     modus "klassisch" | "angepasst", deck (Figurenzahl), ziel (Punktegrenze),
     spieler [{ id, name, fig, bot (0 = Mensch, 1 = leicht, 2 = mittel), punkte, genommen }]
     haende { id: [Nummern] }, wahl { id: Nummer }, reihen [[…] ×4],
     gespielt [Nummern, die in diesem Durchgang offen lagen], durchgang, zugNr (1…10),
     teil "waehlen" | "reihe" (wartet auf Reihenwahl von st.warteAuf) | "zeigen",
     aufdeck { zug, vorher (Reihen vor dem Zug), karten [{ id, n }] aufsteigend, schritte [], pos }
   Schritt: { art: "lege"|"ueberlauf"|"nimm", id, n, reihe, platz, genommen?, punkte? } */
(function (root) {
  "use strict";

  var REIHEN = 4, PLAETZE = 5, HAND = 10, ZIEL = 60;
  var MAX = { klassisch: 10, angepasst: 16 };

  // Strafpunkte einer Figur — es gilt die erste passende Regel.
  function strafe(n) {
    if (n === 66) return 7;
    var s = String(n);
    if (s.length > 1 && /^(\d)\1+$/.test(s)) return 5;   // Schnapszahl: 11, 22 … 99, 111 …
    if (n % 12 === 0) return 3;
    if (n % 6 === 0) return 2;
    return 1;
  }
  function summe(liste) { var s = 0; for (var i = 0; i < liste.length; i++) s += strafe(liste[i]); return s; }
  function deckGroesse(modus, spielerZahl) {
    return modus === "angepasst" ? spielerZahl * HAND + REIHEN : 104;
  }
  function maxSpieler(modus) { return MAX[modus] || MAX.klassisch; }

  // Zufall: im Browser Math.random, in Tests austauschbar.
  var zufall = Math.random;
  function mische(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(zufall() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // ----- Aufbau -----
  // spieler: [{ id, name, fig, bot }], opt: { modus, ziel }
  function neuesSpiel(spieler, opt) {
    opt = opt || {};
    var modus = opt.modus === "angepasst" ? "angepasst" : "klassisch";
    var st = {
      phase: "spiel", modus: modus, skin: opt.skin || "pinguine",
      deck: deckGroesse(modus, spieler.length), ziel: opt.ziel || ZIEL,
      spieler: spieler.map(function (p) {
        return { id: p.id, name: p.name, fig: p.fig || null, bot: p.bot || 0, punkte: 0, genommen: 0 };
      }),
      durchgang: 0, zug: 0
    };
    austeilen(st);
    return st;
  }
  function austeilen(st) {
    var stapel = [];
    for (var i = 1; i <= st.deck; i++) stapel.push(i);
    mische(stapel);
    st.haende = {};
    st.spieler.forEach(function (p) {
      st.haende[p.id] = stapel.splice(0, HAND).sort(function (a, b) { return a - b; });
    });
    st.reihen = [];
    for (var r = 0; r < REIHEN; r++) st.reihen.push([stapel.pop()]);
    st.gespielt = st.reihen.map(function (x) { return x[0]; });
    st.wahl = {};
    st.durchgang = (st.durchgang || 0) + 1;
    st.zugNr = 1;
    st.teil = "waehlen";
    st.warteAuf = null;
    st.aufdeck = null;
  }

  function spielerVon(st, id) {
    for (var i = 0; i < st.spieler.length; i++) if (st.spieler[i].id === id) return st.spieler[i];
    return null;
  }
  function ende(reihe) { return reihe[reihe.length - 1]; }
  // Reihe, an die n gehört (letzte Figur am nächsten darunter), oder -1.
  function zielReihe(reihen, n) {
    var best = -1, bestEnde = -1;
    for (var r = 0; r < reihen.length; r++) {
      var e = ende(reihen[r]);
      if (e < n && e > bestEnde) { best = r; bestEnde = e; }
    }
    return best;
  }
  function wartetAufWahl(st) {
    return st.spieler.filter(function (p) { return st.wahl[p.id] == null; }).map(function (p) { return p.id; });
  }

  // ----- Züge (nur Host) — geben true zurück, wenn sich etwas geändert hat -----
  function waehle(st, id, n) {
    if (st.teil !== "waehlen" || !st.haende[id] || st.wahl[id] != null) return false;
    if (st.haende[id].indexOf(n) < 0) return false;
    st.wahl[id] = n;
    if (wartetAufWahl(st).length === 0) aufdecken(st);
    return true;
  }
  function aufdecken(st) {
    var karten = st.spieler.map(function (p) { return { id: p.id, n: st.wahl[p.id] }; })
      .sort(function (a, b) { return a.n - b.n; });
    karten.forEach(function (k) {
      var h = st.haende[k.id];
      h.splice(h.indexOf(k.n), 1);
    });
    st.aufdeck = { zug: (st.zug = (st.zug || 0) + 1), vorher: JSON.parse(JSON.stringify(st.reihen)),
                   karten: karten, schritte: [], pos: 0, ab: 0 };
    st.wahl = {};
    st.teil = "zeigen";
    weiterLegen(st);
  }
  // Legt die aufgedeckten Figuren der Reihe nach, bis eine Reihenwahl nötig ist.
  function weiterLegen(st, wahlFuer) {
    var A = st.aufdeck;
    A.ab = A.schritte.length;   // ab hier neu (für die Animationsdauer)
    while (A.pos < A.karten.length) {
      var k = A.karten[A.pos], r = zielReihe(st.reihen, k.n), p = spielerVon(st, k.id);
      if (r < 0) {
        var gewaehlt = wahlFuer != null ? wahlFuer : (p && p.bot ? botReihe(st.reihen) : null);
        if (gewaehlt == null) { st.teil = "reihe"; st.warteAuf = k.id; return; }
        wahlFuer = null;
        var weg = st.reihen[gewaehlt];
        bestrafe(st, p, weg);
        A.schritte.push({ art: "nimm", id: k.id, n: k.n, reihe: gewaehlt, platz: 0, genommen: weg, punkte: summe(weg) });
        st.reihen[gewaehlt] = [k.n];
      } else if (st.reihen[r].length >= PLAETZE) {
        var voll = st.reihen[r];
        bestrafe(st, p, voll);
        A.schritte.push({ art: "ueberlauf", id: k.id, n: k.n, reihe: r, platz: 0, genommen: voll, punkte: summe(voll) });
        st.reihen[r] = [k.n];
      } else {
        st.reihen[r].push(k.n);
        A.schritte.push({ art: "lege", id: k.id, n: k.n, reihe: r, platz: st.reihen[r].length - 1 });
      }
      st.gespielt.push(k.n);
      A.pos++;
    }
    st.teil = "zeigen";
    st.warteAuf = null;
  }
  function bestrafe(st, p, liste) {
    if (!p) return;
    p.punkte += summe(liste);
    p.genommen += liste.length;
  }
  function reiheWaehlen(st, id, r) {
    if (st.teil !== "reihe" || st.warteAuf !== id || !(r >= 0 && r < REIHEN)) return false;
    weiterLegen(st, r);
    return true;
  }
  // Nach der Animation: nächster Zug, neuer Durchgang oder Spielende.
  function naechster(st) {
    if (st.teil !== "zeigen") return false;
    if (st.spieler.some(function (p) { return p.punkte >= st.ziel; })) { st.teil = "fertig"; return true; }
    var leer = st.spieler.every(function (p) { return !st.haende[p.id] || !st.haende[p.id].length; });
    if (leer) { austeilen(st); return true; }
    st.zugNr++;
    st.teil = "waehlen";
    st.aufdeck = null;
    return true;
  }
  function rangliste(st) {
    var l = st.spieler.slice().sort(function (a, b) { return a.punkte - b.punkte; });
    var best = l.length ? l[0].punkte : 0;
    return l.map(function (p) { return { id: p.id, name: p.name, punkte: p.punkte, sieger: p.punkte === best }; });
  }

  // ----- Dauer der Animation (Host wartet so lange, die 3D-Welt spielt in diesem Takt) -----
  var TAKT = { aufdecken: 1.6, lege: 1.0, ueberlauf: 3.4, nimm: 3.0, rest: 0.8 };
  function animDauer(schritte, mitAufdecken) {
    var t = (mitAufdecken ? TAKT.aufdecken : 0) + TAKT.rest;
    (schritte || []).forEach(function (s) { t += TAKT[s.art] || 1; });
    return t;
  }

  // ----- Bots -----
  function botReihe(reihen) {
    var best = 0, bestWert = Infinity;
    reihen.forEach(function (r, i) {
      var w = summe(r) * 10 + r.length;
      if (w < bestWert) { bestWert = w; best = i; }
    });
    return best;
  }
  // Wahrscheinlichkeit, dass mindestens k von m Mitspielern je mit Chance p in die Lücke legen.
  function mindestens(k, m, p) {
    if (k <= 0) return 1;
    if (k > m) return 0;
    var s = 0, c = 1;
    for (var i = 0; i <= m; i++) {
      if (i > 0) c = c * (m - i + 1) / i;
      if (i >= k) s += c * Math.pow(p, i) * Math.pow(1 - p, m - i);
    }
    return s;
  }
  // Risiko je Figur der Hand (kleiner = besser).
  function risiken(st, id) {
    var hand = st.haende[id] || [], bekannt = {};
    hand.forEach(function (n) { bekannt[n] = 1; });
    (st.gespielt || []).forEach(function (n) { bekannt[n] = 1; });
    st.reihen.forEach(function (r) { r.forEach(function (n) { bekannt[n] = 1; }); });
    var unbekannt = [];
    for (var i = 1; i <= st.deck; i++) if (!bekannt[i]) unbekannt.push(i);
    var andere = st.spieler.length - 1, U = Math.max(1, unbekannt.length);
    var billig = Math.min.apply(null, st.reihen.map(summe));
    return hand.map(function (n) {
      var r = zielReihe(st.reihen, n);
      if (r < 0) return { n: n, risiko: billig + 0.4 };
      var e = ende(st.reihen[r]), luecke = 0;
      unbekannt.forEach(function (u) { if (u > e && u < n) luecke++; });
      var frei = PLAETZE - st.reihen[r].length;          // so viele passen noch vor uns hinein
      var p = Math.min(1, luecke / U);
      var gefahr = mindestens(frei, andere, p);
      var last = summe(st.reihen[r]) + Math.max(0, frei < PLAETZE ? 1 : 0);
      return { n: n, risiko: gefahr * last + (n - e) * 0.004 };
    });
  }
  function botWahl(st, id, stufe) {
    var hand = st.haende[id] || [];
    if (!hand.length) return null;
    var liste = risiken(st, id).sort(function (a, b) { return a.risiko - b.risiko; });
    if (stufe <= 1) {
      if (zufall() < 0.45) return hand[Math.floor(zufall() * hand.length)];
      var sicher = liste.filter(function (x) { return x.risiko < 1; });
      var aus = sicher.length ? sicher : liste.slice(0, 3);
      return aus[Math.floor(zufall() * aus.length)].n;
    }
    // mittel: die sicherste, bei Gleichstand zufällig
    var gleich = liste.filter(function (x) { return x.risiko - liste[0].risiko < 0.02; });
    return gleich[Math.floor(zufall() * gleich.length)].n;
  }

  var api = {
    REIHEN: REIHEN, PLAETZE: PLAETZE, HAND: HAND, ZIEL: ZIEL, TAKT: TAKT,
    strafe: strafe, summe: summe, deckGroesse: deckGroesse, maxSpieler: maxSpieler,
    neuesSpiel: neuesSpiel, austeilen: austeilen, zielReihe: zielReihe, wartetAufWahl: wartetAufWahl,
    waehle: waehle, reiheWaehlen: reiheWaehlen, naechster: naechster, rangliste: rangliste,
    animDauer: animDauer, botWahl: botWahl, botReihe: botReihe, risiken: risiken,
    setzeZufall: function (f) { zufall = f || Math.random; }
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SixthLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
