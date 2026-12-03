/* =============================================================================
 * SKAT — Regeln (Teil 1) + Oberfläche (Teil 2) in EINER Datei.
 * (Der Testing-Server liefert je Spiel nur die festen Dateinamen aus, darum keine
 *  eigene rules.js — siehe CLAUDE.md.)
 *
 * Teil 1 (SkatRegeln) ist rein: kein DOM, kein Netz, in Node testbar
 *   node -e "const R=require('./game.js'); …"
 * Teil 2 verdrahtet BFRaum (Regel 10), BFKartenHand, BFAnsicht, BFKlapp.
 * Host-autoritativ: nur der Host ruft R.reduce(...) und verteilt den Stand;
 * Gäste schicken Züge (kit.send). Bots treibt nur der Host (hostTick).
 * ============================================================================= */
(function (root) {
  'use strict';

  /* ── Karten ──────────────────────────────────────────────────────────────── */
  // Karte = Text: Farbe (c=Kreuz, s=Pik, h=Herz, d=Karo) + Rang (7 8 9 10 J Q K A), z. B. "cJ", "h10".
  var FARBEN = ['c', 's', 'h', 'd'];
  var RAENGE = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  var AUGEN = { '7': 0, '8': 0, '9': 0, '10': 10, 'J': 2, 'Q': 3, 'K': 4, 'A': 11 };
  var GRUND = { c: 12, s: 11, h: 10, d: 9, grand: 24 };
  var NORMAL = { '7': 1, '8': 2, '9': 3, 'Q': 4, 'K': 5, '10': 6, 'A': 7 };          // Farbfolge in Farb-/Grandspiel
  var NULLR = { '7': 0, '8': 1, '9': 2, '10': 3, 'J': 4, 'Q': 5, 'K': 6, 'A': 7 };     // Null-Folge
  var BUBE = { c: 4, s: 3, h: 2, d: 1 };
  var NULLWERT = { normal: 23, hand: 35, ouvert: 46, ouvertHand: 59, revolution: 92 };

  var DECK = [];
  FARBEN.forEach(function (f) { RAENGE.forEach(function (r) { DECK.push(f + r); }); });

  function farbe(k) { return k[0]; }
  function rang(k) { return k.slice(1); }
  function augen(k) { return AUGEN[rang(k)]; }
  function summeAugen(l) { var s = 0; (l || []).forEach(function (k) { s += augen(k); }); return s; }
  function istBube(k) { return rang(k) === 'J'; }

  // Spiel = { typ: 'farbe'|'grand'|'null'|'ramsch', trumpf, hand, schneider, schwarz, ouvert, revolution }
  function istTrumpf(k, sp) {
    if (!sp || sp.typ === 'null') return false;
    if (istBube(k)) return true;
    return sp.typ === 'farbe' && farbe(k) === sp.trumpf;
  }
  // „Bedienfarbe“: Trumpf = 'T', sonst die Farbe.
  function bedien(k, sp) { return istTrumpf(k, sp) ? 'T' : farbe(k); }
  function staerke(k, sp) {
    if (sp.typ === 'null') return NULLR[rang(k)];
    if (istBube(k)) return 200 + BUBE[farbe(k)];
    if (istTrumpf(k, sp)) return 100 + NORMAL[rang(k)];
    return NORMAL[rang(k)];
  }
  function erlaubt(hand, stich, sp) {
    if (!stich || !stich.length) return hand.slice();
    var f = bedien(stich[0].karte, sp);
    var gleich = hand.filter(function (k) { return bedien(k, sp) === f; });
    return gleich.length ? gleich : hand.slice();
  }
  // Index der gewinnenden Karte im Stich [{id,karte}].
  function stichBest(stich, sp) {
    var best = 0, f = bedien(stich[0].karte, sp);
    for (var i = 1; i < stich.length; i++) {
      var a = stich[best].karte, b = stich[i].karte;
      var ta = bedien(a, sp) === 'T', tb = bedien(b, sp) === 'T';
      if (tb && !ta) best = i;
      else if (tb === ta && bedien(b, sp) === bedien(a, sp) && staerke(b, sp) > staerke(a, sp)) best = i;
      else if (!ta && !tb && bedien(a, sp) !== f && bedien(b, sp) === f) best = i;
    }
    return best;
  }
  // Sortierung für die Hand: Buben, dann Trumpf, dann Farben (abwechselnd schwarz/rot).
  function sortiere(hand, sp) {
    sp = sp || { typ: 'grand' };
    var reihe = { c: 0, h: 1, s: 2, d: 3 };
    function key(k) {
      if (sp.typ !== 'null' && istBube(k)) return 1000 - BUBE[farbe(k)];
      if (sp.typ === 'farbe' && farbe(k) === sp.trumpf) return 2000 - NORMAL[rang(k)];
      var f = 3000 + reihe[farbe(k)] * 100;
      return f - (sp.typ === 'null' ? NULLR[rang(k)] : (istBube(k) ? 8 : NORMAL[rang(k)]));
    }
    return hand.slice().sort(function (a, b) { return key(a) - key(b); });
  }

  /* ── Spielwert ───────────────────────────────────────────────────────────── */
  function spitzenFolge(sp) {
    var f = ['cJ', 'sJ', 'hJ', 'dJ'];
    if (sp.typ === 'farbe') ['A', '10', 'K', 'Q', '9', '8', '7'].forEach(function (r) { f.push(sp.trumpf + r); });
    return f;
  }
  // Spitzen („mit/ohne n“) aus den 12 Karten des Alleinspielers (Hand + Skat).
  function spitzen(karten, sp) {
    var folge = spitzenFolge(sp), mit = karten.indexOf(folge[0]) >= 0, n = 0;
    while (n < folge.length && (karten.indexOf(folge[n]) >= 0) === mit) n++;
    return { mit: mit, n: n };
  }
  function nullWert(sp) {
    if (sp.revolution) return NULLWERT.revolution;
    return sp.ouvert ? (sp.hand ? NULLWERT.ouvertHand : NULLWERT.ouvert) : (sp.hand ? NULLWERT.hand : NULLWERT.normal);
  }
  function grundwert(sp) { return sp.typ === 'grand' ? GRUND.grand : GRUND[sp.trumpf]; }
  // Wert eines Spiels vor dem Spielen (ohne Schneider/Schwarz, die erst am Ende feststehen).
  function ansageWert(sp, karten12) {
    if (sp.typ === 'null') return nullWert(sp);
    // Angesagter Schneider/Schwarz muss erreicht werden → zählt doppelt (erreicht + angesagt).
    var st = 1 + spitzen(karten12, sp).n + (sp.hand ? 1 : 0) + (sp.schneider ? 2 : 0) + (sp.schwarz ? 2 : 0) + (sp.ouvert ? 1 : 0);
    return grundwert(sp) * st;
  }
  var REIZWERTE = (function () {
    var s = {};
    [9, 10, 11, 12, 24].forEach(function (g) { for (var m = 2; m <= 18; m++) if (g * m >= 18) s[g * m] = 1; });
    [23, 35, 46, 59, 92].forEach(function (v) { s[v] = 1; });
    return Object.keys(s).map(Number).sort(function (a, b) { return a - b; }).filter(function (v) { return v <= 264; });
  })();
  function naechsterReiz(w) { for (var i = 0; i < REIZWERTE.length; i++) if (REIZWERTE[i] > w) return REIZWERTE[i]; return null; }

  /* ── Hilfen am Stand ─────────────────────────────────────────────────────── */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function sp(st, id) { for (var i = 0; i < st.spieler.length; i++) if (st.spieler[i].id === id) return st.spieler[i]; return null; }
  function mischen(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function aktivIds(st) {
    var n = st.spieler.length, g = st.geber, out = [];
    for (var i = 1; i <= 3; i++) out.push(st.spieler[(g + i) % n].id);   // Vorhand, Mittelhand, Hinterhand
    return out;
  }
  function log(st, e) { st.log = st.log || []; e.n = (st.logN = (st.logN || 0) + 1); st.log.push(e); if (st.log.length > 80) st.log.shift(); }

  var STD_REGELN = { kontra: true, ramsch: false, schieberamsch: false, jungfrau: true, durchmarsch: true,
    bock: false, ramschRunde: false, revolution: false, seeger: false, verlorenEinfach: false, spiele: 12 };

  /* ── Start ───────────────────────────────────────────────────────────────── */
  // spieler = [{id,name,bot,fig,stuhl}] in Sitzreihenfolge (3 oder 4).
  function startState(spieler, regeln) {
    var R = Object.assign({}, STD_REGELN, regeln || {});
    if (!R.ramsch) { R.schieberamsch = false; }
    var st = {
      phase: 'spiel', regeln: R,
      spieler: spieler.map(function (p) { return { id: p.id, name: p.name, bot: !!p.bot, fig: p.fig || null, stuhl: p.stuhl || null, punkte: 0, gew: 0, verl: 0 }; }),
      geber: Math.floor(Math.random() * spieler.length), nr: 0, sonder: [], liste: [], log: [], logN: 0
    };
    st.geber = (st.geber + st.spieler.length - 1) % st.spieler.length;   // neuesSpiel rückt eins weiter
    return neuesSpiel(st, true);
  }

  function neuesSpiel(st, zaehlt) {
    var n = st.spieler.length;
    st.geber = (st.geber + 1) % n;
    if (zaehlt) st.nr += 1;
    var mod = st.sonderJetzt && !zaehlt ? st.sonderJetzt : (st.sonder.shift() || { bock: 0, ramsch: false });
    st.sonderJetzt = mod;
    var deck = mischen(DECK), ids = aktivIds(st), haende = {};
    ids.forEach(function (id, i) { haende[id] = deck.slice(i * 10, i * 10 + 10); });
    st.s = {
      stufe: 'reizen', aktiv: ids, haende: haende, skat: deck.slice(30, 32), skatAnfang: deck.slice(30, 32),
      reiz: { stufe: 1, sager: ids[1], hoerer: ids[0], wert: 0, dran: 'sager', gesagt: {}, passe: {} },
      reizwert: 0, allein: null, spiel: null, kontra: 0, stich: [], stichNr: 0, gewonnen: {}, stichZahl: {},
      letzter: null, dran: ids[1], bock: mod.bock || 0, pflichtRamsch: !!mod.ramsch, ergebnis: null, weiter: {}
    };
    ids.forEach(function (id) { st.s.gewonnen[id] = []; st.s.stichZahl[id] = 0; });
    log(st, { typ: 'neu', nr: st.nr, geber: st.spieler[st.geber].id, bock: st.s.bock, ramsch: st.s.pflichtRamsch });
    if (st.s.pflichtRamsch) starteRamsch(st);
    return st;
  }

  function starteRamsch(st) {
    var s = st.s;
    s.spiel = { typ: 'ramsch' }; s.allein = null; s.reizwert = 0;
    if (st.regeln.schieberamsch) { s.stufe = 'schieben'; s.schieben = { pos: 0, mal: 0, auf: false }; s.dran = s.aktiv[0]; }
    else { s.stufe = 'stiche'; s.dran = s.aktiv[0]; }
    log(st, { typ: 'ramsch' });
  }

  /* ── Wer ist dran? (für Oberfläche und Bots) ─────────────────────────────── */
  function amZug(st) {
    if (!st || st.phase !== 'spiel' || !st.s) return [];
    var s = st.s;
    if (s.stufe === 'abrechnung') return s.aktiv.concat(st.spieler.length === 4 ? [st.spieler[st.geber].id] : []).filter(function (id) { return !s.weiter[id]; });
    if (s.stufe === 'reizen') return [s.reiz.dran === 'sager' ? s.reiz.sager : s.reiz.hoerer];
    if (s.stufe === 'stiche' && s.stich.length === 3) return [];
    return s.dran ? [s.dran] : [];
  }

  /* ── Züge (nur der Host) ─────────────────────────────────────────────────── */
  function reduce(st0, op, von) {
    if (!st0 || st0.phase !== 'spiel' || !op) return st0;
    var st = clone(st0), s = st.s, ok = false;
    try {
      switch (op.t) {
        case 'sagen': case 'ja': case 'passe': ok = reizZug(st, op, von); break;
        case 'hand': case 'skat': ok = skatWahl(st, op, von); break;
        case 'druecken': ok = druecken(st, op, von); break;
        case 'ansage': ok = ansage(st, op, von); break;
        case 'revolution': ok = revolutionTausch(st, op, von); break;
        case 'schieben': case 'grandHand': ok = schiebZug(st, op, von); break;
        case 'kontra': case 're': ok = kontraZug(st, op, von); break;
        case 'karte': ok = karteSpielen(st, op, von); break;
        case 'abraeumen': ok = von === 'host' && abraeumen(st); break;
        case 'weiter': ok = weiter(st, von, op.alle); break;
        case 'aufgeben': ok = aufgeben(st, von); break;
      }
    } catch (e) { if (typeof console !== 'undefined') console.warn('[skat] Zug abgelehnt', op, e); ok = false; }
    return ok ? st : st0;
  }

  // Reizen: Mittelhand sagt Vorhand, dann sagt Hinterhand dem Sieger. Hören = „ja“.
  function reizZug(st, op, von) {
    var s = st.s, r = s.reiz;
    if (s.stufe !== 'reizen') return false;
    var wer = r.dran === 'sager' ? r.sager : r.hoerer;
    if (von !== wer) return false;
    if (r.dran === 'sager') {
      if (op.t === 'sagen') {
        if (REIZWERTE.indexOf(op.wert) < 0 || op.wert <= r.wert) return false;
        r.wert = op.wert; r.gesagt[von] = op.wert;
        log(st, { typ: 'sagt', id: von, wert: op.wert });
        if (r.stufe === 3) return reizEnde(st, von);
        r.dran = 'hoerer'; s.dran = r.hoerer; return true;
      }
      if (op.t !== 'passe') return false;
      r.passe[von] = true; log(st, { typ: 'passe', id: von });
      return reizWeiter(st, r.hoerer);
    }
    // Hörer
    if (op.t === 'ja') { r.gesagt[von] = r.wert; log(st, { typ: 'ja', id: von, wert: r.wert }); r.dran = 'sager'; s.dran = r.sager; return true; }
    if (op.t !== 'passe') return false;
    r.passe[von] = true; log(st, { typ: 'passe', id: von });
    return reizWeiter(st, r.sager);
  }
  function reizWeiter(st, sieger) {
    var s = st.s, r = s.reiz;
    if (r.stufe === 1) {
      r.stufe = 2; r.sager = s.aktiv[2]; r.hoerer = sieger; r.dran = 'sager'; s.dran = r.sager; return true;
    }
    if (r.stufe === 2) {
      if (r.wert > 0) return reizEnde(st, sieger);
      // Niemand hat gesagt: der Übriggebliebene darf 18 spielen oder passen.
      if (r.passe[sieger]) return allePassen(st);
      r.stufe = 3; r.sager = sieger; r.hoerer = null; r.dran = 'sager'; s.dran = sieger; return true;
    }
    return allePassen(st);
  }
  function reizEnde(st, id) {
    var s = st.s;
    s.allein = id; s.reizwert = s.reiz.wert; s.stufe = 'skat'; s.dran = id;
    log(st, { typ: 'allein', id: id, wert: s.reizwert });
    return true;
  }
  function allePassen(st) {
    if (st.regeln.ramsch) { starteRamsch(st); return true; }
    var s = st.s;
    s.stufe = 'abrechnung'; s.dran = null;
    s.ergebnis = { eingepasst: true, punkte: {} };
    log(st, { typ: 'eingepasst' });
    return true;
  }

  function skatWahl(st, op, von) {
    var s = st.s;
    if (s.stufe !== 'skat' || von !== s.allein) return false;
    if (op.t === 'hand') { s.hand = true; s.stufe = 'ansage'; log(st, { typ: 'hand', id: von }); return true; }
    s.hand = false; s.haende[von] = s.haende[von].concat(s.skat); s.skat = []; s.stufe = 'druecken';
    log(st, { typ: 'aufgenommen', id: von });
    return true;
  }
  function nimmZwei(st, von, karten, ohneBuben) {
    var h = st.s.haende[von];
    if (!Array.isArray(karten) || karten.length !== 2 || karten[0] === karten[1]) return false;
    if (karten.some(function (k) { return h.indexOf(k) < 0; })) return false;
    if (ohneBuben && karten.some(istBube)) return false;
    st.s.haende[von] = h.filter(function (k) { return karten.indexOf(k) < 0; });
    st.s.skat = karten.slice();
    return true;
  }
  function druecken(st, op, von) {
    var s = st.s;
    if (s.stufe === 'schieben') {
      if (von !== s.dran || !s.schieben.auf) return false;
      if (!nimmZwei(st, von, op.karten, true)) return false;
      s.schieben.mal += 1; s.schieben.auf = false;
      log(st, { typ: 'geschoben', id: von, auf: true });
      return schiebNaechster(st);
    }
    if (s.stufe !== 'druecken' || von !== s.allein) return false;
    if (!nimmZwei(st, von, op.karten, false)) return false;
    s.stufe = 'ansage';
    log(st, { typ: 'gedrueckt', id: von });
    return true;
  }
  // Prüft eine Ansage; liefert das bereinigte Spiel oder null.
  function pruefeAnsage(st, a) {
    var s = st.s;
    if (!a || ['farbe', 'grand', 'null'].indexOf(a.typ) < 0) return null;
    var g = { typ: a.typ, hand: !!s.hand };
    if (a.typ === 'farbe') { if (FARBEN.indexOf(a.trumpf) < 0) return null; g.trumpf = a.trumpf; }
    if (a.typ === 'null') {
      g.ouvert = !!a.ouvert;
      if (a.revolution) { if (!st.regeln.revolution || !g.hand) return null; g.revolution = true; g.ouvert = true; }
      if (nullWert(g) < s.reizwert) return null;   // Null kann man nicht überreizen ansagen
      return g;
    }
    // Ansagen nur bei Handspielen; Ouvert schließt Schneider und Schwarz ein, Schwarz schließt Schneider ein.
    if (g.hand) {
      g.ouvert = !!a.ouvert; g.schwarz = !!a.schwarz || g.ouvert; g.schneider = !!a.schneider || g.schwarz;
    }
    return g;
  }
  function ansage(st, op, von) {
    var s = st.s;
    if (s.stufe !== 'ansage' || von !== s.allein) return false;
    var g = pruefeAnsage(st, op.spiel);
    if (!g) return false;
    s.spiel = g;
    log(st, { typ: 'ansage', id: von, spiel: g });
    if (g.revolution) {
      s.stufe = 'revolution';
      s.dran = s.aktiv.filter(function (id) { return id !== s.allein; })[0];
      return true;
    }
    s.stufe = 'stiche'; s.dran = s.aktiv[0];
    return true;
  }
  // Revolution: der erste Gegenspieler verteilt die 20 Gegenspieler-Karten neu (je 10).
  function revolutionTausch(st, op, von) {
    var s = st.s;
    if (s.stufe !== 'revolution' || von !== s.dran) return false;
    var geg = s.aktiv.filter(function (id) { return id !== s.allein; });
    var pool = s.haende[geg[0]].concat(s.haende[geg[1]]);
    var meine = op.hand;
    if (!Array.isArray(meine) || meine.length !== 10) return false;
    if (meine.some(function (k) { return pool.indexOf(k) < 0; })) return false;
    if (meine.filter(function (k, i) { return meine.indexOf(k) === i; }).length !== 10) return false;
    s.haende[geg[0]] = meine.slice();
    s.haende[geg[1]] = pool.filter(function (k) { return meine.indexOf(k) < 0; });
    log(st, { typ: 'revolution', id: von });
    s.stufe = 'stiche'; s.dran = s.aktiv[0];
    return true;
  }
  // Schieberamsch: Grand Hand ansagen, oder Skat (mit/ohne Aufnehmen) weiterschieben.
  function schiebZug(st, op, von) {
    var s = st.s;
    if (s.stufe !== 'schieben' || von !== s.dran || s.schieben.auf) return false;
    if (op.t === 'grandHand') {
      s.allein = von; s.hand = true; s.reizwert = 0;
      s.spiel = { typ: 'grand', hand: true, schneider: false, schwarz: false, ouvert: false };
      s.stufe = 'stiche'; s.dran = s.aktiv[0]; s.schieben = null;
      log(st, { typ: 'ansage', id: von, spiel: s.spiel });
      return true;
    }
    if (op.aufnehmen) {
      s.haende[von] = s.haende[von].concat(s.skat); s.skat = []; s.schieben.auf = true;
      log(st, { typ: 'aufgenommen', id: von });
      return true;
    }
    log(st, { typ: 'geschoben', id: von, auf: false });
    return schiebNaechster(st);
  }
  function schiebNaechster(st) {
    var s = st.s;
    s.schieben.pos += 1;
    if (s.schieben.pos >= 3) { s.stufe = 'stiche'; s.dran = s.aktiv[0]; }
    else s.dran = s.aktiv[s.schieben.pos];
    return true;
  }
  // Kontra: Gegenspieler, solange der erste Stich läuft und sie selbst noch keine Karte gelegt haben.
  // Re: Alleinspieler nach Kontra, solange der erste Stich läuft.
  function kontraMoeglich(st, id) {
    var s = st.s;
    if (!st.regeln.kontra || !s || s.stufe !== 'stiche' || !s.allein || s.stichNr > 0 || s.stich.length === 3) return null;
    if (s.spiel.typ === 'ramsch') return null;
    var gelegt = s.stich.some(function (x) { return x.id === id; });
    if (id !== s.allein && s.kontra === 0 && !gelegt && s.aktiv.indexOf(id) >= 0) return 'kontra';
    if (id === s.allein && s.kontra === 1) return 're';
    return null;
  }
  function kontraZug(st, op, von) {
    var s = st.s, m = kontraMoeglich(st, von);
    if (m !== op.t) return false;
    s.kontra += 1; s.kontraVon = s.kontraVon || von;
    log(st, { typ: op.t, id: von });
    return true;
  }

  function karteSpielen(st, op, von) {
    var s = st.s;
    if (s.stufe !== 'stiche' || von !== s.dran || s.stich.length >= 3) return false;
    var h = s.haende[von];
    if (h.indexOf(op.karte) < 0) return false;
    if (erlaubt(h, s.stich, s.spiel).indexOf(op.karte) < 0) return false;
    s.haende[von] = h.filter(function (k) { return k !== op.karte; });
    s.stich.push({ id: von, karte: op.karte });
    if (s.stich.length < 3) { s.dran = s.aktiv[(s.aktiv.indexOf(von) + 1) % 3]; return true; }
    var w = s.stich[stichBest(s.stich, s.spiel)].id;
    s.stichSieger = w; s.dran = null;
    return true;   // liegt kurz offen, der Host räumt mit „abraeumen“ ab
  }
  function abraeumen(st) {
    var s = st.s;
    if (s.stufe !== 'stiche' || s.stich.length !== 3) return false;
    var w = s.stichSieger;
    s.stich.forEach(function (x) { s.gewonnen[w].push(x.karte); });
    s.stichZahl[w] += 1; s.stichNr += 1;
    s.letzter = { karten: s.stich, sieger: w };
    s.stich = []; s.stichSieger = null;
    // Null verloren, sobald der Alleinspieler einen Stich bekommt.
    if (s.spiel.typ === 'null' && w === s.allein) return abrechnen(st);
    // Schwarz angesagt: verloren, sobald die Gegner einen Stich haben.
    if (s.spiel.schwarz && w !== s.allein) return abrechnen(st);
    if (s.stichNr >= 10) {
      if (s.spiel.typ === 'ramsch') { s.gewonnen[w] = s.gewonnen[w].concat(s.skat); s.skatAnRamsch = w; }
      return abrechnen(st);
    }
    s.dran = w;
    return true;
  }
  function aufgeben(st, von) {   // Alleinspieler gibt das Spiel verloren (nur Farbe/Grand, vor dem 1. Stich)
    var s = st.s;
    if (s.stufe !== 'stiche' || von !== s.allein || s.spiel.typ === 'null' || s.stichNr > 0 || s.stich.length) return false;
    s.aufgegeben = true;
    return abrechnen(st);
  }

  /* ── Abrechnung ─────────────────────────────────────────────────────────── */
  function abrechnen(st) {
    var s = st.s, R = st.regeln, e = { punkte: {}, faktor: 1, bock: s.bock || 0, kontra: s.kontra };
    var mult = Math.pow(2, s.bock || 0);
    if (s.spiel.typ === 'ramsch') {
      var aug = {}; s.aktiv.forEach(function (id) { aug[id] = summeAugen(s.gewonnen[id]); });
      e.ramsch = true; e.augen = aug; e.schiebe = s.schieben ? s.schieben.mal : 0;
      var alle = s.aktiv.filter(function (id) { return s.stichZahl[id] === 10; })[0];
      var faktor = mult * Math.pow(2, e.schiebe);
      if (alle && R.durchmarsch) {
        e.durchmarsch = alle; e.punkte[alle] = 120 * faktor;
      } else {
        var max = Math.max.apply(null, s.aktiv.map(function (id) { return aug[id]; }));
        var jf = R.jungfrau ? s.aktiv.filter(function (id) { return s.stichZahl[id] === 0; }).length : 0;
        e.jungfrau = jf;
        faktor *= Math.pow(2, jf);
        e.verlierer = s.aktiv.filter(function (id) { return aug[id] === max; });
        e.verlierer.forEach(function (id) { e.punkte[id] = -max * faktor; });
      }
      e.faktor = faktor;
    } else {
      var A = s.allein, sp_ = s.spiel;
      var skatFuerAllein = s.skat;   // gedrückt bzw. (Hand) der Original-Skat
      var aAug = summeAugen(s.gewonnen[A]) + summeAugen(skatFuerAllein);
      var aSt = s.stichZahl[A], gesamtSt = s.stichNr;
      e.allein = A; e.spiel = sp_; e.augenAllein = aAug; e.augenGegner = 120 - aAug; e.reizwert = s.reizwert;
      var gew, wert;
      if (sp_.typ === 'null') {
        gew = aSt === 0 && !s.aufgegeben; wert = nullWert(sp_);
      } else {
        // Spitzen aus den Karten, die der Alleinspieler zu Beginn hatte (Hand + Skat).
        var karten12 = anfangsKarten(st, A);
        var spz = spitzen(karten12, sp_);
        var alleStiche = gesamtSt === 10 || s.aufgegeben;
        var gegSt = gesamtSt - aSt;
        var schneider = aAug >= 90 || (alleStiche && aAug <= 30);
        var schwarz = (gesamtSt === 10 && (aSt === 10 || aSt === 0));
        if (s.aufgegeben) { schneider = false; schwarz = false; }
        gew = aAug >= 61;
        if (sp_.schneider) gew = gew && aAug >= 90;
        if (sp_.schwarz) gew = aSt === 10 && gegSt === 0;
        if (s.aufgegeben) gew = false;
        var stufen = 1 + spz.n + (sp_.hand ? 1 : 0) + (schneider ? 1 : 0) + (sp_.schneider ? 1 : 0)
          + (schwarz ? 1 : 0) + (sp_.schwarz ? 1 : 0) + (sp_.ouvert ? 1 : 0);
        // Angesagter Schwarz, abgebrochen (Gegner haben einen Stich): Schwarz/Schneider nicht erreicht, Ansage zählt.
        wert = grundwert(sp_) * stufen;
        e.spitzen = spz; e.stufen = stufen; e.schneider = schneider; e.schwarz = schwarz;
        if (wert < s.reizwert) {   // überreizt
          e.ueberreizt = true; gew = false;
          wert = grundwert(sp_) * Math.ceil(s.reizwert / grundwert(sp_));
        }
        e.sechzig = aAug === 60;
      }
      e.gewonnen = gew; e.wert = wert;
      var kmult = Math.pow(2, s.kontra || 0);
      var p = gew ? wert : -(R.verlorenEinfach ? 1 : 2) * wert;
      p = p * kmult * mult;
      e.faktor = kmult * mult;
      if (R.seeger) {
        e.seeger = true;
        p += gew ? 50 : -50;
        if (!gew) st.spieler.forEach(function (x) { if (x.id !== A) e.punkte[x.id] = (st.spieler.length === 4 ? 30 : 40); });
      }
      e.punkte[A] = p;
    }
    // Spielerkonten
    st.spieler.forEach(function (x) {
      var d = e.punkte[x.id] || 0; x.punkte += d;
    });
    if (e.allein) { var ap = sp(st, e.allein); if (e.gewonnen) ap.gew += 1; else ap.verl += 1; }
    // Bockrunden auslösen
    if (R.bock) {
      var grund = [];
      if (!e.ramsch) {
        if (e.sechzig) grund.push('sechzig');
        if (s.kontra > 0) grund.push('kontra');
        if (e.spiel.typ === 'grand' && e.spiel.hand) grund.push('grandHand');
        if (e.wert >= 100) grund.push('hundert');
      }
      if (grund.length) {
        e.bockNeu = grund;
        var n = st.spieler.length, k;
        for (k = 0; k < n; k++) { st.sonder[k] = st.sonder[k] || { bock: 0, ramsch: false }; st.sonder[k].bock += 1; }
        if (R.ramschRunde && R.ramsch) {
          // Nach der Bockrunde folgt eine Ramschrunde (jeder gibt einmal).
          var letzterBock = 0; st.sonder.forEach(function (x, i) { if (x.bock > 0) letzterBock = i; });
          for (k = 0; k < n; k++) {
            var idx = letzterBock + 1 + k;
            st.sonder[idx] = st.sonder[idx] || { bock: 0, ramsch: false };
            st.sonder[idx].ramsch = true;
          }
          for (k = 0; k < st.sonder.length; k++) if (!st.sonder[k]) st.sonder[k] = { bock: 0, ramsch: false };
        }
      }
    }
    s.ergebnis = e; s.stufe = 'abrechnung'; s.dran = null; s.weiter = {};
    st.liste.push({ nr: st.nr, geber: st.spieler[st.geber].id, typ: s.spiel.typ, spiel: s.spiel, allein: e.allein || null,
      gewonnen: e.gewonnen, wert: e.wert || 0, punkte: e.punkte, bock: s.bock || 0, kontra: s.kontra || 0,
      augen: e.ramsch ? null : e.augenAllein, stand: st.spieler.map(function (x) { return x.punkte; }) });
    log(st, { typ: 'ende', e: { allein: e.allein, gewonnen: e.gewonnen, wert: e.wert, ramsch: e.ramsch, punkte: e.punkte } });
    return true;
  }
  // Karten, die der Alleinspieler nach dem Reizen insgesamt hatte (Hand + Skat).
  function anfangsKarten(st, A) {
    var s = st.s, alle = s.haende[A].concat(s.gewonnen[A]).concat(s.skat);
    // gewonnene Stiche enthalten auch Gegnerkarten → aus dem Startblatt rekonstruieren
    return (s.startBlatt && s.startBlatt[A]) ? s.startBlatt[A].concat(s.skatAnfang) : alle;
  }

  function weiter(st, von, alle) {
    var s = st.s;
    if (s.stufe !== 'abrechnung') return false;
    if (alle && von === 'host') s.weiter = { _alle: true };
    else s.weiter[von] = true;
    var menschen = st.spieler.filter(function (x) { return !x.bot && !x.weg; });
    var fertig = s.weiter._alle || menschen.every(function (x) { return s.weiter[x.id]; });
    if (!fertig) return true;
    var zaehlt = !(s.ergebnis && s.ergebnis.eingepasst);
    if (zaehlt && st.nr >= st.regeln.spiele) return spielEnde(st);
    neuesSpiel(st, zaehlt);
    merkeStart(st);
    return true;
  }
  function spielEnde(st) {
    st.phase = 'ende';
    var max = Math.max.apply(null, st.spieler.map(function (x) { return x.punkte; }));
    st.ende = {
      titel: { key: 'skat.end.title', fallback: 'Endstand' },
      text: { key: 'skat.end.winner', fallback: '🏆 {name}', vars: { name: st.spieler.filter(function (x) { return x.punkte === max; }).map(function (x) { return x.name; }).join(' & ') } },
      zeilen: st.spieler.slice().sort(function (a, b) { return b.punkte - a.punkte; }).map(function (x) { return { name: x.name, wert: x.punkte, sieger: x.punkte === max }; })
    };
    return true;
  }
  // Startblatt aller merken (für die Spitzen des Alleinspielers).
  function merkeStart(st) {
    var s = st.s; s.startBlatt = {};
    Object.keys(s.haende).forEach(function (id) { s.startBlatt[id] = s.haende[id].slice(); });
    return st;
  }

  /* ── Bots ────────────────────────────────────────────────────────────────── */
  function zaehle(h, f) { return h.filter(f).length; }
  // Stärke einer Hand für ein Spiel (grobe Heuristik).
  function farbStaerke(h, t) {
    var g = { typ: 'farbe', trumpf: t }, sc = 0, tr = 0;
    h.forEach(function (k) {
      if (istBube(k)) { sc += { c: 3, s: 2.5, h: 2, d: 1.8 }[farbe(k)]; tr++; return; }
      if (farbe(k) === t) { tr++; sc += rang(k) === 'A' ? 2 : rang(k) === '10' ? 1.5 : rang(k) === 'K' || rang(k) === 'Q' ? 1 : 0.8; return; }
      if (rang(k) === 'A') sc += 1.6;
      else if (rang(k) === '10' && h.indexOf(farbe(k) + 'A') >= 0) sc += 0.9;
      else if (rang(k) === 'K' && h.indexOf(farbe(k) + 'A') >= 0) sc += 0.3;
    });
    FARBEN.forEach(function (f) { if (f !== t && !h.some(function (k) { return !istBube(k) && farbe(k) === f; })) sc += 0.6; });
    return { sc: sc, tr: tr, spiel: g };
  }
  function grandStaerke(h) {
    var sc = 0, buben = zaehle(h, istBube), asse = zaehle(h, function (k) { return rang(k) === 'A'; });
    h.forEach(function (k) {
      if (istBube(k)) { sc += { c: 3.2, s: 2.8, h: 2.3, d: 2 }[farbe(k)]; return; }
      if (rang(k) === 'A') sc += 2.2;
      else if (rang(k) === '10' && h.indexOf(farbe(k) + 'A') >= 0) sc += 1.8;
      else if (rang(k) === 'K' && h.indexOf(farbe(k) + 'A') >= 0 && h.indexOf(farbe(k) + '10') >= 0) sc += 1;
    });
    return { sc: sc, buben: buben, asse: asse };
  }
  function nullSicher(h) {
    var schlecht = 0;
    FARBEN.forEach(function (f) {
      var ks = h.filter(function (k) { return farbe(k) === f; }).map(function (k) { return NULLR[rang(k)]; }).sort(function (a, b) { return a - b; });
      ks.forEach(function (r, i) { if (r > 2 * i + 1) schlecht++; });
    });
    return schlecht;
  }
  function spielbar(h, g) {
    if (g.typ === 'farbe') { var f = farbStaerke(h, g.trumpf); return f.tr >= 5 && f.sc >= 9 || f.tr >= 6 && f.sc >= 7.5; }
    if (g.typ === 'grand') { var x = grandStaerke(h); return x.buben >= 2 && x.sc >= 11.5 && (h.indexOf('cJ') >= 0 || x.buben >= 3); }
    if (g.typ === 'null') return nullSicher(h) === 0;
    return false;
  }
  function botMaxReiz(h) {
    var best = 0;
    FARBEN.forEach(function (t) {
      var g = { typ: 'farbe', trumpf: t };
      if (!spielbar(h, g)) return;
      var z = spitzen(h, g); var n = z.mit ? z.n : Math.min(z.n, 1);
      best = Math.max(best, GRUND[t] * (n + 1));
    });
    if (spielbar(h, { typ: 'grand' })) { var z2 = spitzen(h, { typ: 'grand' }); best = Math.max(best, 24 * ((z2.mit ? z2.n : Math.min(z2.n, 1)) + 1)); }
    if (spielbar(h, { typ: 'null' })) best = Math.max(best, 23);
    return best;
  }
  // Bot drückt 2 Karten und wählt das Spiel (12 Karten auf der Hand).
  function botDrueckenUndSpiel(h12, reizwert) {
    var kand = FARBEN.map(function (t) { return { typ: 'farbe', trumpf: t }; }).concat([{ typ: 'grand' }, { typ: 'null' }]);
    var best = null;
    kand.forEach(function (g) {
      var weg = botWegwerfen(h12, g), rest = h12.filter(function (k) { return weg.indexOf(k) < 0; });
      var wert = g.typ === 'null' ? 23 : ansageWert(g, h12);
      if (wert < reizwert) return;
      var sc;
      if (g.typ === 'null') sc = nullSicher(rest) === 0 ? 30 : -10 * nullSicher(rest);
      else if (g.typ === 'grand') { var x = grandStaerke(rest); sc = x.sc - 13 + (x.buben >= 2 ? 0 : -5); }
      else { var f = farbStaerke(rest, g.trumpf); sc = f.sc - 10.5 + (f.tr - 5) * 1.2; }
      sc += summeAugen(weg) * 0.05;
      if (!best || sc > best.sc) best = { sc: sc, g: g, weg: weg };
    });
    if (!best) {   // nichts reicht: höchstes Farbspiel/Grand (wird wohl überreizt)
      var g2 = { typ: 'grand' };
      best = { g: g2, weg: botWegwerfen(h12, g2) };
    }
    return best;
  }
  function botWegwerfen(h, g) {
    var bewertet = h.map(function (k) {
      var v;
      if (g.typ === 'null') {
        var gleiche = h.filter(function (x) { return farbe(x) === farbe(k); }).length;
        v = NULLR[rang(k)] * 2 + (gleiche <= 2 ? 3 : 0);
      } else {
        if (istTrumpf(k, g) || rang(k) === 'A') v = -100;
        else {
          var f = farbe(k), inFarbe = h.filter(function (x) { return !istTrumpf(x, g) && farbe(x) === f; }).length;
          var hatAss = h.indexOf(f + 'A') >= 0;
          v = augen(k) + (inFarbe === 1 ? 6 : inFarbe === 2 ? 3 : 0) - (hatAss && rang(k) === '10' ? 9 : 0);
        }
      }
      return { k: k, v: v };
    }).sort(function (a, b) { return b.v - a.v; });
    return [bewertet[0].k, bewertet[1].k];
  }
  // Spielwahl nach dem Drücken (10 Karten auf der Hand, Skat liegt fest).
  function botAnsage(h, skat, reizwert, hand) {
    var best = null, notfall = null;
    FARBEN.map(function (t) { return { typ: 'farbe', trumpf: t, hand: hand }; }).concat([{ typ: 'grand', hand: hand }, { typ: 'null', hand: hand }]).forEach(function (g) {
      var wert = ansageWert(g, h.concat(skat)), sc;
      if (g.typ === 'null') sc = nullSicher(h) === 0 ? 30 : -10 * nullSicher(h);
      else if (g.typ === 'grand') { var x = grandStaerke(h); sc = x.sc - 13 + (x.buben >= 2 ? 0 : -5); }
      else { var f = farbStaerke(h, g.trumpf); sc = f.sc - 10.5 + (f.tr - 5) * 1.2; }
      if (g.typ !== 'null' && (!notfall || wert > notfall.wert)) notfall = { g: g, wert: wert };
      if (wert < reizwert) return;
      if (!best || sc > best.sc) best = { sc: sc, g: g };
    });
    var g = (best || notfall).g;
    return { typ: g.typ, trumpf: g.trumpf };
  }
  function gespielteKarten(s) {
    var l = [];
    Object.keys(s.gewonnen).forEach(function (id) { l = l.concat(s.gewonnen[id]); });
    s.stich.forEach(function (x) { l.push(x.karte); });
    return l;
  }
  function botKarte(st, id) {
    var s = st.s, g = s.spiel, h = s.haende[id], stich = s.stich, L = erlaubt(h, stich, g);
    if (L.length === 1) return L[0];
    var wennGelegt = function (k) { var t = stich.concat([{ id: id, karte: k }]); return t[stichBest(t, g)].id; };
    var nachSt = function (a, b) { return staerke(a, g) - staerke(b, g); };
    var istAllein = id === s.allein;
    var partner = function (x) { return g.typ !== 'ramsch' && !istAllein && x !== s.allein; };
    var letzter = stich.length === 2;
    if (g.typ === 'ramsch' || (g.typ === 'null' && istAllein)) {
      if (!stich.length) {
        return L.slice().sort(function (a, b) { return (staerke(a, g) + (istTrumpf(a, g) ? 50 : 0)) - (staerke(b, g) + (istTrumpf(b, g) ? 50 : 0)); })[0];
      }
      var drunter = L.filter(function (k) { return wennGelegt(k) !== id; });
      if (drunter.length) return drunter.sort(function (a, b) { return (augen(b) * 2 + staerke(b, g)) - (augen(a) * 2 + staerke(a, g)); })[0];
      if (letzter) return L.slice().sort(function (a, b) { return (augen(a) - augen(b)) || (staerke(b, g) - staerke(a, g)); })[0];
      return L.slice().sort(nachSt)[0];
    }
    if (g.typ === 'null') {   // Gegenspieler im Null: Alleinspieler soll stechen
      if (!stich.length) return L.slice().sort(nachSt)[0];
      var allLag = stich.some(function (x) { return x.id === s.allein; });
      var w = stich[stichBest(stich, g)];
      if (allLag && w.id === s.allein) {
        var unter = L.filter(function (k) { return wennGelegt(k) === s.allein; });
        if (unter.length) return unter.sort(nachSt)[unter.length - 1];
      }
      return L.slice().sort(nachSt)[0];
    }
    // Farbspiel / Grand
    var weg = gespielteKarten(s);
    var trumpfDraussen = DECK.filter(function (k) { return istTrumpf(k, g) && weg.indexOf(k) < 0 && h.indexOf(k) < 0; }).length;
    var meineT = h.filter(function (k) { return istTrumpf(k, g); }).sort(nachSt);
    var seite = h.filter(function (k) { return !istTrumpf(k, g); });
    var hoechsteDraussen = function (f) {   // stärkste noch nicht gespielte fremde Karte der Bedienfarbe
      var r = DECK.filter(function (k) { return bedien(k, g) === f && weg.indexOf(k) < 0 && h.indexOf(k) < 0; }).sort(nachSt);
      return r.length ? r[r.length - 1] : null;
    };
    var istHoechste = function (k) { var x = hoechsteDraussen(bedien(k, g)); return !x || staerke(k, g) > staerke(x, g); };
    if (!stich.length) {
      if (istAllein) {
        if (meineT.length && trumpfDraussen > 0) {
          var top = meineT[meineT.length - 1];
          if (istHoechste(top)) return top;
          if (meineT.length >= 4 || meineT.length > trumpfDraussen) return meineT[0];
        }
        var asse = seite.filter(function (k) { return istHoechste(k); }).sort(function (a, b) { return augen(b) - augen(a); });
        if (asse.length) return asse[0];
        if (seite.length) return seite.slice().sort(function (a, b) { return augen(a) - augen(b) || nachSt(a, b); })[0];
        return meineT[0];
      }
      var sichere = seite.filter(istHoechste).sort(function (a, b) { return augen(b) - augen(a); });
      if (sichere.length) return sichere[0];
      if (seite.length) {
        // kurze Farbe, niedrige Karte, keine blanke Zehn anspielen
        var kurz = seite.slice().sort(function (a, b) {
          var na = seite.filter(function (x) { return farbe(x) === farbe(a); }).length, nb = seite.filter(function (x) { return farbe(x) === farbe(b); }).length;
          return (augen(a) >= 10 ? 20 : 0) + na * 2 + augen(a) * 0.2 - ((augen(b) >= 10 ? 20 : 0) + nb * 2 + augen(b) * 0.2);
        });
        return kurz[0];
      }
      return meineT[0];
    }
    var wjetzt = stich[stichBest(stich, g)].id;
    var partnerVorn = partner(wjetzt) && wjetzt !== id;
    var alleinGelegt = istAllein || stich.some(function (x) { return x.id === s.allein; });
    var stichAugen = summeAugen(stich.map(function (x) { return x.karte; }));
    var gewinner = L.filter(function (k) { return wennGelegt(k) === id; }).sort(nachSt);
    var billig = function (l) { return l.slice().sort(function (a, b) { return (augen(a) + (istTrumpf(a, g) ? 5 : 0)) - (augen(b) + (istTrumpf(b, g) ? 5 : 0)) || nachSt(a, b); })[0]; };
    if (partnerVorn) {
      if (letzter || alleinGelegt) {   // schmieren
        return L.slice().sort(function (a, b) {
          var va = augen(a) - (istTrumpf(a, g) ? 15 : 0) - (rang(a) === 'A' && !letzter ? 3 : 0);
          var vb = augen(b) - (istTrumpf(b, g) ? 15 : 0) - (rang(b) === 'A' && !letzter ? 3 : 0);
          return vb - va;
        })[0];
      }
      return billig(L);
    }
    if (gewinner.length) {
      if (letzter) {
        var bill = gewinner[0];
        if (stichAugen >= 3 || !istTrumpf(bill, g) || !istBube(bill)) return bill;
        return billig(L);
      }
      var hoch = gewinner[gewinner.length - 1];
      if (istHoechste(hoch) || stichAugen >= 10) return hoch;
      var nichtT = gewinner.filter(function (k) { return !istTrumpf(k, g); });
      if (nichtT.length) return nichtT[nichtT.length - 1];
      return stichAugen >= 4 ? gewinner[0] : billig(L);
    }
    return billig(L);
  }
  function botKontra(st, id) {
    var s = st.s, h = s.haende[id], g = s.spiel, m = kontraMoeglich(st, id);
    if (!m) return null;
    var tr = h.filter(function (k) { return istTrumpf(k, g); }).length, buben = zaehle(h, istBube);
    var asse = zaehle(h, function (k) { return rang(k) === 'A' && !istTrumpf(k, g); });
    if (m === 'kontra') {
      if (g.typ === 'null') return null;
      if (g.typ === 'grand' ? (buben >= 2 && asse >= 2) : (tr >= 4 && buben >= 2 && asse >= 1)) return { t: 'kontra' };
      return null;
    }
    if (m === 're' && g.typ !== 'null') { if (buben >= 3 && tr >= 7) return { t: 're' }; }
    return null;
  }
  // Ein Zug für Bot `id` — oder null.
  function botZug(st, id) {
    if (!st || st.phase !== 'spiel') return null;
    var s = st.s;
    if (s.stufe === 'abrechnung') return s.weiter[id] ? null : { t: 'weiter' };
    if (s.stufe === 'stiche' && s.stich.length < 3) {
      var k = botKontra(st, id);
      if (k && (s.dran === id || s.allein === id)) return k;
    }
    if (amZug(st).indexOf(id) < 0) return null;
    var h = s.haende[id];
    switch (s.stufe) {
      case 'reizen': {
        var r = s.reiz, max = botMaxReiz(h);
        if (r.dran === 'sager') { var nx = naechsterReiz(r.wert); return nx && nx <= max ? { t: 'sagen', wert: nx } : { t: 'passe' }; }
        return r.wert <= max ? { t: 'ja' } : { t: 'passe' };
      }
      case 'skat': return { t: 'skat' };
      case 'druecken': return { t: 'druecken', karten: botDrueckenUndSpiel(h, s.reizwert).weg };
      case 'ansage': return { t: 'ansage', spiel: botAnsage(h, s.skat, s.reizwert, !!s.hand) };
      case 'revolution': return { t: 'revolution', hand: h.slice() };
      case 'schieben': {
        if (s.schieben.auf) {
          var nb = h.filter(function (x) { return !istBube(x); }).sort(function (a, b) { return augen(b) - augen(a) || staerke(b, { typ: 'grand' }) - staerke(a, { typ: 'grand' }); });
          return { t: 'druecken', karten: [nb[0], nb[1]] };
        }
        var gs = grandStaerke(h);
        if (gs.buben >= 3 && gs.sc >= 16) return { t: 'grandHand' };
        return { t: 'schieben', aufnehmen: false };
      }
      case 'stiche': return { t: 'karte', karte: botKarte(st, id) };
    }
    return null;
  }

  var API = {
    DECK: DECK, FARBEN: FARBEN, AUGEN: AUGEN, GRUND: GRUND, REIZWERTE: REIZWERTE, STD_REGELN: STD_REGELN,
    farbe: farbe, rang: rang, augen: augen, summeAugen: summeAugen, istBube: istBube, istTrumpf: istTrumpf,
    erlaubt: erlaubt, stichBest: stichBest, sortiere: sortiere, spitzen: spitzen, nullWert: nullWert,
    grundwert: grundwert, ansageWert: ansageWert, naechsterReiz: naechsterReiz, pruefeAnsage: pruefeAnsage,
    kontraMoeglich: kontraMoeglich, amZug: amZug, sp: sp, aktivIds: aktivIds,
    startState: function (sp_, r) { return merkeStart(startState(sp_, r)); }, reduce: reduce, botZug: botZug, botMaxReiz: botMaxReiz
  };
  root.SkatRegeln = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);

/* =============================================================================
 * Teil 2 — Oberfläche & Verdrahtung (nur im Browser)
 * ============================================================================= */
(function () {
  'use strict';
  if (typeof document === 'undefined' || !window.BFRaum) return;
  var GAME = 'skat';
  var R = window.SkatRegeln;
  var $ = function (id) { return document.getElementById(id); };
  var I18N = window.BFI18N || null;
  var tr = function (k, v, f) { return I18N ? I18N.t(k, v || {}, f == null ? k : f) : (f == null ? k : f); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var KIT3D = window.BFTisch3D || { figuren: [], stuehle: [] };
  var pickId = function (list, v) { return list.indexOf(v) >= 0 ? v : null; };
  var SYM = { c: '♣', s: '♠', h: '♥', d: '♦' };

  // Oberflächen-Zustand (nicht Spielzustand)
  var ui = { auswahl: [], ansage: null, reizWahl: null, schluessel: '' };

  /* ── Sonderregeln: je eine Checkbox in der Lobby ─────────────────────────── */
  var REGELN = [
    { id: 'kontra', std: true }, { id: 'ramsch', std: false }, { id: 'schieberamsch', std: false },
    { id: 'jungfrau', std: true }, { id: 'durchmarsch', std: true }, { id: 'bock', std: false },
    { id: 'ramschRunde', std: false }, { id: 'revolution', std: false }, { id: 'seeger', std: false },
    { id: 'verlorenEinfach', std: false }
  ];
  var felder = [{ id: 'spiele', typ: 'auswahl', label: { key: 'skat.opt.spiele', fallback: 'Anzahl Spiele' }, wert: '12',
    optionen: [6, 9, 12, 18, 24, 36].map(function (n) { return { wert: String(n), text: { key: 'skat.opt.spieleN', fallback: n + ' Spiele', vars: { n: n } } }; }) }]
    .concat(REGELN.map(function (r) { return { id: r.id, typ: 'schalter', wert: r.std, label: { key: 'skat.opt.' + r.id, fallback: r.id },
      info: { key: 'skat.opt.' + r.id + '.info', fallback: '' } }; }));

  function regelnAusLobby(f) {
    var r = {};
    REGELN.forEach(function (x) { r[x.id] = f && f[x.id] != null ? !!f[x.id] : x.std; });
    r.spiele = Math.max(1, Number((f && f.spiele) || 12) || 12);
    return r;
  }

  /* ── Startzustand aus der Lobby (Host) ───────────────────────────────────── */
  function buildStart(lobby) {
    var genutzt = {}, spieler = [];
    lobby.spieler.slice(0, 3).forEach(function (p) {
      var f = pickId(KIT3D.figuren, p.figur); if (f) genutzt[f] = 1;
      spieler.push({ id: p.id, name: p.name, bot: false, fig: f, stuhl: pickId(KIT3D.stuehle, p.stuhl) });
    });
    var bots = 3 - spieler.length;   // immer auf genau 3 auffüllen
    for (var i = 0; spieler.length < 3 && i < bots; i++) {
      var frei = KIT3D.figuren.filter(function (f) { return !genutzt[f]; });
      var fig = frei.length ? frei[Math.floor(Math.random() * frei.length)] : (KIT3D.figuren[0] || null);
      if (fig) genutzt[fig] = 1;
      var stuhl = (KIT3D.stuhlZuFigur && KIT3D.stuhlZuFigur[fig]) || (KIT3D.stuehle[0] || null);
      spieler.push({ id: 'bot' + i, name: tr('menu.bot', {}, 'Bot') + ' ' + (i + 1), bot: true, fig: fig, stuhl: stuhl });
    }
    return R.startState(spieler, regelnAusLobby(lobby.felder));
  }

  /* ── Netz-Paket ──────────────────────────────────────────────────────────── */
  var raum = window.BFRaum.start({
    spiel: GAME, element: $('menu'),
    menu: {
      rahmen: 'karte',
      titel: { key: 'skat.title', fallback: 'Skat' },
      untertitel: { key: 'skat.subtitle', fallback: 'Reizen, drücken, Stiche machen – mit allen Sonderregeln.' },
      logo: './button.svg', akzent: '#3fae7a',
      figur: true, stuhl: true,
      bots: { min: 0, max: 2, wert: 2 },   // Skat = genau 3 Spieler; fehlende füllt buildStart mit Bots auf
      felder: felder
    },
    regeln: function () { return regelnHtml(); },
    onStart: function (lobby, kit) { kit.setState(buildStart(lobby)); },
    onOp: function (op, von, kit) { kit.setState(R.reduce(kit.state, op, von)); },
    onState: function (st) { render(st); if (raum.istHost && raum.istHost()) planeHostTick(st); },
    onPlayers: function (liste, kit) { anwesend = {}; liste.forEach(function (p) { anwesend[p.id] = true; }); render(kit.state); if (kit.host) planeHostTick(kit.state); }
  });
  var anwesend = {};

  function istSpiel(st) { return !!st && st.phase === 'spiel' && !!st.s; }
  function me() { return raum.kit ? raum.kit.me.id : null; }
  function istHost() { return !!(raum.kit && raum.kit.host); }
  function zug(op) {
    var kit = raum.kit; if (!kit) return;
    if (kit.host) kit.setState(R.reduce(kit.state, op, kit.me.id));
    else kit.send(op);
  }

  /* ── Host: Bots, Stich abräumen, abwesende Spieler vertreten ─────────────── */
  var tickT = null;
  function planeHostTick(st) {
    clearTimeout(tickT);
    if (!istSpiel(st) || !istHost()) return;
    var s = st.s, d = 750;
    if (s.stufe === 'stiche' && s.stich.length === 3) d = 1300;
    else if (s.stufe === 'stiche') d = 650;
    else if (s.stufe === 'abrechnung') d = 1500;
    tickT = setTimeout(hostTick, d);
  }
  var wartetSeit = {};
  function hostTick() {
    var kit = raum.kit; if (!kit || !kit.host) return;
    var st = kit.state; if (!istSpiel(st)) return;
    var s = st.s;
    if (s.stufe === 'stiche' && s.stich.length === 3) { kit.setState(R.reduce(st, { t: 'abraeumen' }, 'host')); return; }
    // Bots (und Spieler, die seit 20 s weg sind und am Zug wären)
    var jetzt = Date.now(), spaeter = false;
    for (var i = 0; i < st.spieler.length; i++) {
      var p = st.spieler[i], vertreten = false;
      if (!p.bot) {
        if (anwesend[p.id] || p.id === kit.me.id) { delete wartetSeit[p.id]; continue; }
        if (R.amZug(st).indexOf(p.id) < 0) continue;
        wartetSeit[p.id] = wartetSeit[p.id] || jetzt;
        if (jetzt - wartetSeit[p.id] < 20000) { spaeter = true; continue; }
        vertreten = true;
      }
      var z = R.botZug(st, p.id);
      if (z) { var n = R.reduce(st, z, p.id); if (n !== st) { kit.setState(n); return; } }
    }
    if (spaeter) tickT = setTimeout(hostTick, 2000);
  }

  /* ── Texte ───────────────────────────────────────────────────────────────── */
  function nameVon(st, id) { var p = R.sp(st, id); return p ? p.name : '?'; }
  function rangTxt(r) { return { J: tr('skat.rank.J', {}, 'B'), Q: tr('skat.rank.Q', {}, 'D'), K: tr('skat.rank.K', {}, 'K'), A: tr('skat.rank.A', {}, 'A') }[r] || r; }
  function karteTxt(k) { return SYM[R.farbe(k)] + rangTxt(R.rang(k)); }
  function farbName(f) { return tr('skat.suit.' + f, {}, { c: 'Kreuz', s: 'Pik', h: 'Herz', d: 'Karo' }[f]); }
  function spielName(g) {
    if (!g) return '';
    var t;
    if (g.typ === 'ramsch') return tr('skat.game.ramsch', {}, 'Ramsch');
    if (g.typ === 'farbe') t = farbName(g.trumpf);
    else if (g.typ === 'grand') t = tr('skat.game.grand', {}, 'Grand');
    else t = g.revolution ? tr('skat.game.revolution', {}, 'Revolution') : tr('skat.game.null', {}, 'Null');
    var z = [];
    if (g.hand && !g.revolution) z.push(tr('skat.hand', {}, 'Hand'));
    if (g.ouvert && !g.revolution) z.push(tr('skat.ouvert', {}, 'Ouvert'));
    else if (g.schwarz) z.push(tr('skat.schwarzAng', {}, 'Schwarz angesagt'));
    else if (g.schneider) z.push(tr('skat.schneiderAng', {}, 'Schneider angesagt'));
    return t + (z.length ? ' ' + z.join(' ') : '');
  }
  function rolle(st, id) {
    var s = st.s, i = s.aktiv.indexOf(id);
    if (i < 0) return tr('skat.role.out', {}, 'Geber (setzt aus)');
    return [tr('skat.role.v', {}, 'Vorhand'), tr('skat.role.m', {}, 'Mittelhand'), tr('skat.role.h', {}, 'Hinterhand')][i];
  }

  /* ── Rendern ─────────────────────────────────────────────────────────────── */
  function render(st) {
    var imSpiel = istSpiel(st);
    $('gameScreen').classList.toggle('hidden', !imSpiel);
    var ich = me();
    if (window.Skat3D) window.Skat3D.sync(tischDaten(st, ich));
    if (!imSpiel) { ui.auswahl = []; ui.ansage = null; return; }
    var s = st.s;
    // Auswahl zurücksetzen, wenn eine neue Stufe/ein neues Spiel beginnt.
    var sch = st.nr + '|' + s.stufe + '|' + (s.schieben ? s.schieben.pos + ':' + s.schieben.auf : '') + '|' + (st.logN || 0) * (s.stufe === 'stiche' ? 0 : 1);
    if (sch.split('|').slice(0, 3).join('|') !== ui.schluessel.split('|').slice(0, 3).join('|')) { ui.auswahl = []; ui.reizWahl = null; if (s.stufe !== 'ansage') ui.ansage = null; }
    ui.schluessel = sch;
    $('roomOut').textContent = raum.kit ? window.BFNetz.zeige(raum.kit.room) : '—';
    renderSpieler(st, ich);
    renderBanner(st, ich);
    renderAktionen(st, ich);
    renderHand(st, ich);
    renderStich2D(st);
    renderListe(st);
    renderLetzter(st);
    renderVerlauf(st);
    $('regelnAktiv').innerHTML = aktiveRegelnHtml(st.regeln);
    if (klapp) klapp.aktualisiere();
  }

  function tischDaten(st, ich) {
    var kit = raum.kit;
    var rangText = { J: rangTxt('J'), Q: rangTxt('Q'), K: rangTxt('K'), A: rangTxt('A') };
    if (istSpiel(st)) {
      var s = st.s, haende = {};
      Object.keys(s.haende).forEach(function (id) { haende[id] = s.haende[id].length; });
      var dran = R.amZug(st);
      return {
        players: st.spieler.map(function (p) { return { id: p.id, name: p.name, fig: p.fig, stuhl: p.stuhl, sub: schildText(st, p) }; }),
        me: ich, playing: true, dran: s.stufe === 'abrechnung' ? null : dran[0] || null, stich: s.stich, stichSieger: s.stich.length === 3 ? s.stichSieger : null,
        letzterSieger: s.letzter ? s.letzter.sieger : null, skatN: s.skat.length && s.stufe !== 'abrechnung' ? s.skat.length : 0, haende: haende, rangText: rangText
      };
    }
    if (!kit) return { players: [], me: null, playing: false, rangText: rangText };
    var looks = (st && st.lobby && st.lobby.looks) || {};
    return { players: kit.players().map(function (p) { return { id: p.id, name: p.name,
        fig: pickId(KIT3D.figuren, (looks[p.id] || {}).figur), stuhl: pickId(KIT3D.stuehle, (looks[p.id] || {}).stuhl), sub: '' }; }),
      me: kit.me.id, playing: false, rangText: rangText };
  }
  function schildText(st, p) {
    var s = st.s, teile = [String(p.punkte)];
    if (s.allein === p.id) teile.push('★');
    if (s.aktiv.indexOf(p.id) < 0) teile.push('🃏');
    return teile.join(' · ');
  }

  function renderSpieler(st, ich) {
    var s = st.s, dran = R.amZug(st);
    $('playersList').innerHTML = st.spieler.map(function (p) {
      var aktiv = s.aktiv.indexOf(p.id) >= 0;
      var cls = 'item skat-pl' + (p.id === ich ? ' me' : '') + (dran.indexOf(p.id) >= 0 && s.stufe !== 'abrechnung' ? ' aktiv' : '')
        + (s.allein === p.id ? ' allein' : '') + (!aktiv ? ' pause' : '') + (p.bot ? ' bot' : '');
      var tags = [];
      tags.push('<span class="skat-tag">' + esc(rolle(st, p.id)) + '</span>');
      if (st.spieler[st.geber].id === p.id && aktiv) tags.push('<span class="skat-tag">' + esc(tr('skat.role.dealer', {}, 'Geber')) + '</span>');
      if (s.allein === p.id) tags.push('<span class="skat-tag allein">' + esc(tr('skat.role.allein', {}, 'Alleinspieler')) + '</span>');
      if (s.stufe === 'reizen' && aktiv) {
        if (s.reiz.passe[p.id]) tags.push('<span class="skat-tag passe">' + esc(tr('skat.bid.pass', {}, 'passe')) + '</span>');
        else if (s.reiz.gesagt[p.id]) tags.push('<span class="skat-tag reiz">' + esc(s.reiz.gesagt[p.id]) + '</span>');
      }
      if ((s.stufe === 'stiche' || s.stufe === 'abrechnung') && aktiv) tags.push('<span class="skat-tag">' + esc(tr('skat.tricks', { n: s.stichZahl[p.id] }, s.stichZahl[p.id] + ' Stiche')) + '</span>');
      if (!p.bot && !anwesend[p.id] && raum.kit && p.id !== ich) tags.push('<span class="skat-tag weg">' + esc(tr('skat.away', {}, 'getrennt')) + '</span>');
      return '<div class="' + cls + '"><div class="row1"><span class="skat-pl-name">' + esc(p.name) + (p.id === ich ? ' • ' + esc(tr('skat.you', {}, 'Du')) : '') + '</span>'
        + '<span class="skat-pl-pkt">' + esc(p.punkte) + '</span></div><div class="row2">' + tags.join('') + '</div></div>';
    }).join('');
  }

  function kopfzeile(st) {
    var s = st.s, teile = [tr('skat.gameNo', { n: st.nr, max: st.regeln.spiele }, 'Spiel ' + st.nr + '/' + st.regeln.spiele)];
    if (s.bock) teile.push('<b class="skat-bock">' + esc(s.bock > 1 ? tr('skat.bockN', { n: s.bock }, 'Bock ×' + Math.pow(2, s.bock)) : tr('skat.bock', {}, 'Bock')) + '</b>');
    if (s.pflichtRamsch) teile.push('<b class="skat-bock">' + esc(tr('skat.ramschRound', {}, 'Ramschrunde')) + '</b>');
    if (s.spiel) {
      teile.push('<b>' + esc(spielName(s.spiel)) + '</b>');
      if (s.allein) teile.push(esc(nameVon(st, s.allein)) + (s.reizwert ? ' · ' + esc(tr('skat.bidValue', { n: s.reizwert }, 'gereizt ' + s.reizwert)) : ''));
      if (s.kontra) teile.push('<b class="skat-kontra">' + esc(s.kontra > 1 ? tr('skat.re', {}, 'Re') : tr('skat.kontra', {}, 'Kontra')) + '</b>');
      if (s.schieben && s.schieben.mal) teile.push(esc(tr('skat.pushed', { n: s.schieben.mal }, s.schieben.mal + '× geschoben')));
    } else if (s.stufe === 'reizen' && s.reiz.wert) teile.push(esc(tr('skat.bidValue', { n: s.reiz.wert }, 'gereizt ' + s.reiz.wert)));
    return teile.join(' · ');
  }
  function renderBanner(st, ich) {
    var s = st.s, html = '<div class="skat-status">' + kopfzeile(st) + '</div>';
    // Ouvert: Karten des Alleinspielers offen
    if (s.spiel && s.spiel.ouvert && (s.stufe === 'stiche' || s.stufe === 'revolution') && s.allein !== ich) {
      html += '<div class="skat-ouvert"><span>' + esc(tr('skat.openCards', { name: nameVon(st, s.allein) }, 'Karten von ' + nameVon(st, s.allein))) + '</span>'
        + R.sortiere(s.haende[s.allein], s.spiel).map(miniKarte).join('') + '</div>';
    }
    if (s.stufe === 'abrechnung') html += ergebnisHtml(st, ich);
    $('banner').innerHTML = html;
  }
  function miniKarte(k) { var f = R.farbe(k); return '<span class="skat-mini f-' + f + '">' + esc(rangTxt(R.rang(k))) + SYM[f] + '</span>'; }

  function ergebnisHtml(st, ich) {
    var e = st.s.ergebnis; if (!e) return '';
    var z = [];
    if (e.eingepasst) z.push('<b>' + esc(tr('skat.res.passed', {}, 'Alle haben gepasst – neu geben.')) + '</b>');
    else if (e.ramsch) {
      if (e.durchmarsch) z.push('<b>' + esc(tr('skat.res.durchmarsch', { name: nameVon(st, e.durchmarsch), p: e.punkte[e.durchmarsch] }, '')) + '</b>');
      else z.push('<b>' + esc(tr('skat.res.ramschLoser', { name: e.verlierer.map(function (id) { return nameVon(st, id); }).join(', '), p: e.punkte[e.verlierer[0]] }, '')) + '</b>');
      z.push(esc(st.s.aktiv.map(function (id) { return nameVon(st, id) + ' ' + e.augen[id]; }).join(' · ')) + ' ' + esc(tr('skat.points', {}, 'Augen')));
      var ex = [];
      if (e.jungfrau) ex.push(tr('skat.res.jungfrau', { n: e.jungfrau }, 'Jungfrau'));
      if (e.schiebe) ex.push(tr('skat.pushed', { n: e.schiebe }, ''));
      if (e.bock) ex.push(tr('skat.bock', {}, 'Bock'));
      if (ex.length) z.push(esc(ex.join(' · ')));
    } else {
      var n = nameVon(st, e.allein);
      z.push('<b>' + esc(tr(e.gewonnen ? 'skat.res.won' : 'skat.res.lost', { name: n, spiel: spielName(e.spiel) }, '')) + '</b>');
      var det = [tr('skat.res.augen', { a: e.augenAllein, g: e.augenGegner }, e.augenAllein + ' : ' + e.augenGegner)];
      if (e.spiel.typ !== 'null') {
        det.push(tr(e.spitzen.mit ? 'skat.res.mit' : 'skat.res.ohne', { n: e.spitzen.n }, ''));
        if (e.schwarz) det.push(tr('skat.schwarz', {}, 'Schwarz')); else if (e.schneider) det.push(tr('skat.schneider', {}, 'Schneider'));
        if (e.ueberreizt) det.push(tr('skat.res.overbid', { n: e.reizwert }, 'überreizt'));
        det.push(tr('skat.res.value', { st: e.stufen, g: R.grundwert(e.spiel), w: e.wert }, ''));
      } else det.push(tr('skat.res.valueNull', { w: e.wert }, ''));
      if (e.kontra) det.push(e.kontra > 1 ? tr('skat.re', {}, 'Re') : tr('skat.kontra', {}, 'Kontra'));
      if (e.bock) det.push(tr('skat.bock', {}, 'Bock'));
      z.push(esc(det.join(' · ')));
      var pk = e.punkte[e.allein];
      z.push('<span class="skat-delta ' + (pk >= 0 ? 'plus' : 'minus') + '">' + esc(n) + ' ' + (pk >= 0 ? '+' : '') + pk + '</span>'
        + (e.seeger && !e.gewonnen ? ' <span class="skat-delta plus">' + esc(tr('skat.res.seegerOthers', { n: st.spieler.length === 4 ? 30 : 40 }, '')) + '</span>' : ''));
    }
    if (e.bockNeu) z.push('<span class="skat-bock">' + esc(tr('skat.res.bockNew', {}, 'Neue Bockrunde!')) + '</span>');
    return '<div class="skat-ergebnis">' + z.map(function (x) { return '<div>' + x + '</div>'; }).join('') + '</div>';
  }

  /* ── Aktionsleiste ───────────────────────────────────────────────────────── */
  function btn(label, cls, fn, dis) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'skat-btn ' + (cls || ''); b.innerHTML = label;
    if (dis) b.disabled = true; else b.onclick = fn;
    return b;
  }
  function hint(html) { var d = document.createElement('div'); d.className = 'skat-hint'; d.innerHTML = html; return d; }
  // Nur neu bauen, wenn sich der Inhalt ändert — sonst geht ein Klick verloren, der genau
  // in ein Neuzeichnen fällt (Bots melden „weiter“, Spielerliste aktualisiert sich …).
  var aktionenSig = '';
  function setAktionen(nodes) {
    var bar = $('actionBar'), sig = nodes.filter(Boolean).map(function (n) { return n.outerHTML; }).join('');
    if (sig === aktionenSig && bar.childNodes.length) return;
    aktionenSig = sig;
    bar.innerHTML = ''; nodes.forEach(function (n) { if (n) bar.appendChild(n); });
  }

  function renderAktionen(st, ich) {
    var s = st.s, nodes = [], dran = R.amZug(st), binDran = dran.indexOf(ich) >= 0;
    var wer = dran[0] ? nameVon(st, dran[0]) : '';
    switch (s.stufe) {
      case 'reizen': {
        var r = s.reiz;
        if (!binDran) { nodes.push(hint(esc(r.stufe === 3 ? tr('skat.bid.waitAlone', { name: wer }, '') : tr('skat.bid.wait', { a: nameVon(st, r.sager), b: nameVon(st, r.hoerer) }, '')))); break; }
        if (r.dran === 'sager') {
          var nx = R.naechsterReiz(r.wert);
          if (r.stufe === 3) nodes.push(hint(esc(tr('skat.bid.aloneQ', {}, 'Alle anderen haben gepasst. Spielst du?'))));
          else nodes.push(hint(esc(tr('skat.bid.youSay', { name: nameVon(st, r.hoerer), n: r.wert || '–' }, ''))));
          var werte = R.REIZWERTE.filter(function (v) { return v > r.wert; }).slice(0, 14);
          if (ui.reizWahl == null || werte.indexOf(ui.reizWahl) < 0) ui.reizWahl = nx;
          var sel = document.createElement('select'); sel.className = 'skat-sel'; sel.setAttribute('aria-label', tr('skat.bid.value', {}, 'Reizwert'));
          sel.innerHTML = werte.map(function (v) { return '<option value="' + v + '"' + (v === ui.reizWahl ? ' selected' : '') + '>' + v + '</option>'; }).join('');
          sel.onchange = function () { ui.reizWahl = Number(sel.value); };
          if (r.stufe !== 3) nodes.push(sel);
          nodes.push(btn(esc(r.stufe === 3 ? tr('skat.bid.play18', {}, '18 spielen') : tr('skat.bid.say', {}, 'Sagen')), 'prim', function () { zug({ t: 'sagen', wert: r.stufe === 3 ? 18 : ui.reizWahl }); }));
          nodes.push(btn(esc(tr('skat.bid.pass', {}, 'Passe')), '', function () { zug({ t: 'passe' }); }));
        } else {
          nodes.push(hint(esc(tr('skat.bid.youHear', { name: nameVon(st, r.sager), n: r.wert }, ''))));
          nodes.push(btn(esc(tr('skat.bid.yes', { n: r.wert }, 'Ja')), 'prim', function () { zug({ t: 'ja' }); }));
          nodes.push(btn(esc(tr('skat.bid.pass', {}, 'Passe')), '', function () { zug({ t: 'passe' }); }));
        }
        break;
      }
      case 'skat':
        if (!binDran) { nodes.push(hint(esc(tr('skat.wait.skat', { name: wer }, '')))); break; }
        nodes.push(hint(esc(tr('skat.skatQ', { n: s.reizwert }, ''))));
        nodes.push(btn(esc(tr('skat.takeSkat', {}, 'Skat aufnehmen')), 'prim', function () { zug({ t: 'skat' }); }));
        nodes.push(btn(esc(tr('skat.playHand', {}, 'Hand spielen')), '', function () { zug({ t: 'hand' }); }));
        break;
      case 'druecken':
        if (!binDran) { nodes.push(hint(esc(tr('skat.wait.druecken', { name: wer }, '')))); break; }
        nodes.push(hint(esc(tr('skat.discardQ', { n: ui.auswahl.length }, ''))));
        nodes.push(btn(esc(tr('skat.discard', {}, 'Drücken')), 'prim', function () { zug({ t: 'druecken', karten: ui.auswahl.slice() }); ui.auswahl = []; }, ui.auswahl.length !== 2));
        break;
      case 'ansage':
        if (!binDran) { nodes.push(hint(esc(tr('skat.wait.ansage', { name: wer }, '')))); break; }
        ansageAktionen(st, ich, nodes);
        break;
      case 'revolution':
        if (!binDran) { nodes.push(hint(esc(tr('skat.wait.revolution', { name: wer }, '')))); break; }
        nodes.push(hint(esc(tr('skat.revolutionQ', { n: ui.auswahl.length }, ''))));
        nodes.push(btn(esc(tr('skat.confirm', {}, 'Bestätigen')), 'prim', function () { zug({ t: 'revolution', hand: ui.auswahl.slice() }); ui.auswahl = []; }, ui.auswahl.length !== 10));
        break;
      case 'schieben':
        if (!binDran) { nodes.push(hint(esc(tr('skat.wait.schieben', { name: wer }, '')))); break; }
        if (s.schieben.auf) {
          nodes.push(hint(esc(tr('skat.pushQ', { n: ui.auswahl.length }, ''))));
          nodes.push(btn(esc(tr('skat.push', {}, 'Schieben')), 'prim', function () { zug({ t: 'druecken', karten: ui.auswahl.slice() }); ui.auswahl = []; }, ui.auswahl.length !== 2));
        } else {
          nodes.push(hint(esc(tr('skat.schiebenQ', {}, 'Schieberamsch: Skat ansehen und weiterschieben – oder Grand Hand?'))));
          nodes.push(btn(esc(tr('skat.takeSkat', {}, 'Skat aufnehmen')), 'prim', function () { zug({ t: 'schieben', aufnehmen: true }); }));
          nodes.push(btn(esc(tr('skat.pushBlind', {}, 'Ungesehen schieben')), '', function () { zug({ t: 'schieben', aufnehmen: false }); }));
          nodes.push(btn(esc(tr('skat.grandHand', {}, 'Grand Hand')), '', function () { zug({ t: 'grandHand' }); }));
        }
        break;
      case 'stiche': {
        var k = R.kontraMoeglich(st, ich);
        if (s.stich.length === 3) nodes.push(hint(esc(tr('skat.trickTo', { name: nameVon(st, s.stichSieger) }, ''))));
        else if (binDran) nodes.push(hint('<b>' + esc(tr('skat.yourTurn', {}, 'Du bist dran')) + '</b>' + (s.stich.length ? '' : ' – ' + esc(tr('skat.lead', {}, 'spiel aus')))));
        else nodes.push(hint(esc(tr('skat.turnOf', { name: wer }, wer + ' ist dran'))));
        if (k) nodes.push(btn(esc(k === 're' ? tr('skat.sayRe', {}, 'Re!') : tr('skat.sayKontra', {}, 'Kontra!')), 'kontra', function () { zug({ t: k }); }));
        break;
      }
      case 'abrechnung': {
        var fertig = s.weiter[ich] || s.weiter._alle;
        var letztes = !(s.ergebnis && s.ergebnis.eingepasst) && st.nr >= st.regeln.spiele;
        if (!fertig) nodes.push(btn(esc(letztes ? tr('skat.toResult', {}, 'Zum Endstand') : tr('skat.next', {}, 'Nächstes Spiel')), 'prim', function () { zug({ t: 'weiter' }); }));
        else {
          var offen = st.spieler.filter(function (p) { return !p.bot && !s.weiter[p.id]; }).map(function (p) { return p.name; });
          nodes.push(hint(esc(tr('skat.waitNext', { namen: offen.join(', ') }, ''))));
          if (istHost() && offen.length) nodes.push(btn(esc(tr('skat.nextAll', {}, 'Trotzdem weiter')), '', function () { var kit = raum.kit; kit.setState(R.reduce(kit.state, { t: 'weiter', alle: true }, 'host')); }));
        }
        break;
      }
    }
    setAktionen(nodes);
  }

  // Spielansage: Spielart + (bei Hand) Schneider/Schwarz/Ouvert, Wertvorschau.
  function ansageAktionen(st, ich, nodes) {
    var s = st.s, a = ui.ansage || (ui.ansage = { typ: null, trumpf: null, schneider: false, schwarz: false, ouvert: false, revolution: false });
    nodes.push(hint(esc(tr('skat.declareQ', { n: s.reizwert }, ''))));
    var reihe = document.createElement('div'); reihe.className = 'skat-reihe';
    function waehle(typ, trumpf) { a.typ = typ; a.trumpf = trumpf || null; if (typ !== 'null') a.revolution = false; render(raum.kit.state); }
    ['c', 's', 'h', 'd'].forEach(function (f) {
      reihe.appendChild(btn('<span class="f-' + f + '">' + SYM[f] + '</span> ' + esc(farbName(f)), 'wahl' + (a.typ === 'farbe' && a.trumpf === f ? ' an' : ''), function () { waehle('farbe', f); }));
    });
    reihe.appendChild(btn(esc(tr('skat.game.grand', {}, 'Grand')), 'wahl' + (a.typ === 'grand' ? ' an' : ''), function () { waehle('grand'); }));
    reihe.appendChild(btn(esc(tr('skat.game.null', {}, 'Null')), 'wahl' + (a.typ === 'null' ? ' an' : ''), function () { waehle('null'); }));
    nodes.push(reihe);
    var opt = document.createElement('div'); opt.className = 'skat-reihe';
    function schalter(id, label, an, dis) {
      var l = document.createElement('label'); l.className = 'skat-check' + (dis ? ' aus' : '');
      l.innerHTML = '<input type="checkbox"' + (an ? ' checked' : '') + (dis ? ' disabled' : '') + '> ' + esc(label);
      l.querySelector('input').onchange = function (e) { a[id] = e.target.checked; render(raum.kit.state); };
      opt.appendChild(l);
    }
    if (a.typ === 'null') {
      schalter('ouvert', tr('skat.ouvert', {}, 'Ouvert'), a.ouvert || a.revolution, a.revolution);
      if (st.regeln.revolution && s.hand) schalter('revolution', tr('skat.game.revolution', {}, 'Revolution'), a.revolution, false);
    } else if (a.typ && s.hand) {
      schalter('schneider', tr('skat.schneiderAng', {}, 'Schneider angesagt'), a.schneider || a.schwarz || a.ouvert, a.schwarz || a.ouvert);
      schalter('schwarz', tr('skat.schwarzAng', {}, 'Schwarz angesagt'), a.schwarz || a.ouvert, a.ouvert);
      schalter('ouvert', tr('skat.ouvert', {}, 'Ouvert'), a.ouvert, false);
    }
    if (opt.childNodes.length) nodes.push(opt);
    var g = a.typ ? R.pruefeAnsage(st, { typ: a.typ, trumpf: a.trumpf, schneider: a.schneider, schwarz: a.schwarz, ouvert: a.ouvert, revolution: a.revolution }) : null;
    var info = '';
    if (a.typ && !g) info = '<span class="skat-warn">' + esc(tr('skat.nullTooLow', { n: s.reizwert }, '')) + '</span>';
    else if (g) {
      // Spitzen: bei Hand nur aus den eigenen 10 Karten (der Skat ist unbekannt).
      var karten = s.haende[ich].concat(s.hand ? [] : s.skat);
      var w = R.ansageWert(g, karten);
      info = esc(tr(s.hand && g.typ !== 'null' ? 'skat.valueHand' : 'skat.value', { w: w }, 'Wert ' + w));
      if (w < s.reizwert) info += ' <span class="skat-warn">' + esc(tr('skat.overbidWarn', { n: s.reizwert }, '')) + '</span>';
    }
    if (info) nodes.push(hint(info));
    nodes.push(btn(esc(tr('skat.declare', {}, 'Ansagen')), 'prim', function () {
      zug({ t: 'ansage', spiel: { typ: a.typ, trumpf: a.trumpf, schneider: a.schneider, schwarz: a.schwarz, ouvert: a.ouvert, revolution: a.revolution } });
    }, !g));
  }

  /* ── Eigene Hand (BFKartenHand) ──────────────────────────────────────────── */
  var handUI = null;
  function aktSt() { return raum.kit ? raum.kit.state : null; }
  function ensureHand() {
    if (handUI || !window.BFKartenHand) return handUI;
    var tisch = document.querySelector('#gameScreen .table-wrap'); if (!tisch) return null;
    handUI = BFKartenHand.create({
      tisch: tisch, faecher: { grad: 4, gesamt: 40, bogen: 1.1 }, breite: 'clamp(46px, 11.5vw, 84px)',
      id: function (k) { return k.id; },
      inhalt: function (k) {
        var f = R.farbe(k.id), r = rangTxt(R.rang(k.id));
        return '<span class="sk-eck">' + esc(r) + '<br>' + SYM[f] + '</span><span class="sk-mitte">' + (/[0-9]/.test(r) ? SYM[f] : esc(r)) + '</span>';
      },
      klasse: function (k) { return 'sk f-' + R.farbe(k.id) + (k.skat ? ' aus-skat' : ''); },
      titel: function (k) { return farbName(R.farbe(k.id)) + ' ' + rangTxt(R.rang(k.id)); },
      ok: function (k) { return handOk(k.id); },
      sel: function (k) { return ui.auswahl.indexOf(k.id) >= 0; },
      aus: function (k) { var st = aktSt(); return !!(st && istSpiel(st) && st.s.stufe === 'stiche' && st.s.dran === me() && !handOk(k.id)); },
      tippen: function (id) { tippeKarte(id); },
      von: function () { return window.Skat3D && window.Skat3D.mitteScreen ? window.Skat3D.mitteScreen() : null; },
      ziehen: {
        darf: function (k) { return spielbar(k.id); },
        bewegen: function (z, p) { return { hover: -1, ablegbar: handUI.ueberTisch(p) }; },
        ablegen: function (z, p) { if (handUI.ueberTisch(p) && spielbar(z.karte.id)) zug({ t: 'karte', karte: z.karte.id }); }
      }
    });
    return handUI;
  }
  function spielbar(id) {
    var st = aktSt(), ich = me(); if (!istSpiel(st)) return false;
    var s = st.s;
    return s.stufe === 'stiche' && s.dran === ich && s.stich.length < 3 && R.erlaubt(s.haende[ich], s.stich, s.spiel).indexOf(id) >= 0;
  }
  function waehlModus(st, ich) {
    var s = st.s;
    if (s.stufe === 'druecken' && s.allein === ich) return { n: 2 };
    if (s.stufe === 'schieben' && s.dran === ich && s.schieben.auf) return { n: 2, ohneBuben: true };
    if (s.stufe === 'revolution' && s.dran === ich) return { n: 10 };
    return null;
  }
  function handOk(id) {
    var st = aktSt(), ich = me(); if (!istSpiel(st)) return false;
    var m = waehlModus(st, ich);
    if (m) return !(m.ohneBuben && R.istBube(id));
    return spielbar(id);
  }
  function tippeKarte(id) {
    var st = aktSt(), ich = me(); if (!istSpiel(st)) return;
    var m = waehlModus(st, ich);
    if (m) {
      if (m.ohneBuben && R.istBube(id)) return;
      var i = ui.auswahl.indexOf(id);
      if (i >= 0) ui.auswahl.splice(i, 1);
      else { if (ui.auswahl.length >= m.n) ui.auswahl.shift(); ui.auswahl.push(id); }
      render(st);
      return;
    }
    if (spielbar(id)) zug({ t: 'karte', karte: id });
  }
  function handSpiel(st) {
    var s = st.s;
    if (s.spiel) return s.spiel;
    if (s.stufe === 'ansage' && ui.ansage && ui.ansage.typ) return { typ: ui.ansage.typ, trumpf: ui.ansage.trumpf };
    return { typ: 'grand' };
  }
  function renderHand(st, ich) {
    var H = ensureHand(); if (!H) return;
    var s = st.s, karten = s.haende[ich] ? s.haende[ich].slice() : [];
    var skatNeu = {};
    if (s.stufe === 'revolution' && s.dran === ich) {
      var anderer = s.aktiv.filter(function (id) { return id !== s.allein && id !== ich; })[0];
      (s.haende[anderer] || []).forEach(function (k) { karten.push(k); skatNeu[k] = 1; });
      if (ui.revoNr !== st.nr) { ui.auswahl = s.haende[ich].slice(); ui.revoNr = st.nr; }
    }
    H.setzen(R.sortiere(karten, handSpiel(st)).map(function (k) { return { id: k, skat: !!skatNeu[k] }; }));
  }

  // Ohne 3D: Stich als HTML in der Tischmitte.
  function renderStich2D(st) {
    var el = $('stich2d'); if (!el) return;
    if (window.Skat3D) { el.innerHTML = ''; return; }
    var s = st.s;
    el.innerHTML = s.stich.map(function (x) { return '<div class="skat-st"><small>' + esc(nameVon(st, x.id)) + '</small>' + miniKarte(x.karte) + '</div>'; }).join('')
      || (s.skat.length && s.stufe !== 'stiche' ? '<div class="skat-st"><small>' + esc(tr('skat.skat', {}, 'Skat')) + '</small><span class="skat-mini zu">🂠</span><span class="skat-mini zu">🂠</span></div>' : '');
  }

  /* ── Ausklapp-Inhalte: Spielliste, letzter Stich, Verlauf, Regeln ───────── */
  function renderListe(st) {
    var kopf = '<tr><th>#</th><th>' + esc(tr('skat.list.game', {}, 'Spiel')) + '</th>' + st.spieler.map(function (p) { return '<th>' + esc(p.name) + '</th>'; }).join('') + '</tr>';
    var zeilen = st.liste.map(function (z) {
      var spiel = z.typ === 'ramsch' ? tr('skat.game.ramsch', {}, 'Ramsch') : (spielName(z.spiel) + ' · ' + nameVon(st, z.allein) + (z.gewonnen ? ' ✓' : ' ✗'));
      if (z.bock) spiel += ' · B' + (z.bock > 1 ? '×' + z.bock : '');
      if (z.kontra) spiel += z.kontra > 1 ? ' · Re' : ' · K';
      return '<tr><td>' + z.nr + '</td><td>' + esc(spiel) + '</td>' + st.spieler.map(function (p, i) {
        var d = z.punkte[p.id]; return '<td>' + (d ? '<small class="' + (d > 0 ? 'plus' : 'minus') + '">' + (d > 0 ? '+' : '') + d + '</small><br>' : '') + z.stand[i] + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var summe = '<tr class="summe"><td></td><td>Σ</td>' + st.spieler.map(function (p) { return '<td><b>' + p.punkte + '</b><br><small>' + p.gew + '/' + p.verl + '</small></td>'; }).join('') + '</tr>';
    var bock = st.sonder && st.sonder.length ? '<p class="muted">' + esc(tr('skat.list.pending', { b: st.sonder.filter(function (x) { return x.bock; }).length, r: st.sonder.filter(function (x) { return x.ramsch; }).length }, '')) + '</p>' : '';
    $('liste').innerHTML = '<table class="skat-liste">' + kopf + zeilen + summe + '</table>' + bock;
  }
  function renderLetzter(st) {
    var l = st.s.letzter;
    $('letzterStich').innerHTML = l ? ('<p>' + esc(tr('skat.lastTo', { name: nameVon(st, l.sieger) }, '')) + '</p><div class="skat-ls">'
      + l.karten.map(function (x) { return '<div class="skat-st"><small>' + esc(nameVon(st, x.id)) + '</small>' + miniKarte(x.karte) + '</div>'; }).join('') + '</div>')
      : '<p class="muted">—</p>';
  }
  function logText(st, e) {
    var n = function (id) { return nameVon(st, id); };
    switch (e.typ) {
      case 'neu': return tr('skat.log.new', { nr: e.nr, name: n(e.geber) }, '');
      case 'sagt': return tr('skat.log.says', { name: n(e.id), n: e.wert }, '');
      case 'ja': return tr('skat.log.yes', { name: n(e.id), n: e.wert }, '');
      case 'passe': return tr('skat.log.pass', { name: n(e.id) }, '');
      case 'allein': return tr('skat.log.declarer', { name: n(e.id), n: e.wert }, '');
      case 'hand': return tr('skat.log.hand', { name: n(e.id) }, '');
      case 'aufgenommen': return tr('skat.log.took', { name: n(e.id) }, '');
      case 'ansage': return tr('skat.log.declare', { name: n(e.id), spiel: spielName(e.spiel) }, '');
      case 'kontra': return tr('skat.log.kontra', { name: n(e.id) }, '');
      case 're': return tr('skat.log.re', { name: n(e.id) }, '');
      case 'ramsch': return tr('skat.log.ramsch', {}, '');
      case 'geschoben': return tr(e.auf ? 'skat.log.pushed' : 'skat.log.pushedBlind', { name: n(e.id) }, '');
      case 'revolution': return tr('skat.log.revolution', { name: n(e.id) }, '');
      case 'eingepasst': return tr('skat.res.passed', {}, '');
      default: return null;
    }
  }
  function renderVerlauf(st) {
    var log = st.log || [], out = [];
    for (var i = log.length - 1; i >= 0 && out.length < 40; i--) { var t = logText(st, log[i]); if (t) out.push(t); }
    $('verlauf').innerHTML = out.map(function (t) { return '<div class="skat-vl">' + esc(t) + '</div>'; }).join('') || '<p class="muted">—</p>';
  }
  function aktiveRegelnHtml(r) {
    var an = REGELN.filter(function (x) { return r && r[x.id]; }).map(function (x) { return '<li>' + esc(tr('skat.opt.' + x.id, {}, x.id)) + '</li>'; });
    return '<p>' + esc(tr('skat.rulesActive', { n: r ? r.spiele : 12 }, '')) + '</p>' + (an.length ? '<ul>' + an.join('') + '</ul>' : '<p class="muted">' + esc(tr('skat.rulesNone', {}, 'Keine Sonderregeln.')) + '</p>');
  }
  function regelnHtml() { return tr('skat.rulesHtml', {}, '<h2>Skat</h2>'); }

  /* ── Ausklapp-Leiste (Regel 11) ──────────────────────────────────────────── */
  var klapp = window.BFKlapp && BFKlapp.leiste($('klappLeiste'), { eintraege: [
    { id: 'liste', symbol: '📋', titel: { key: 'skat.list.title', fallback: 'Spielliste' }, inhalt: $('liste'), wann: 'immer' },
    { id: 'letzter', symbol: '🂠', titel: { key: 'skat.lastTrick', fallback: 'Letzter Stich' }, inhalt: $('letzterStich'), wann: 'immer' },
    { id: 'verlauf', symbol: '📜', titel: { key: 'skat.log.title', fallback: 'Verlauf' }, inhalt: $('verlauf'), wann: 'immer' },
    { id: 'regeln', symbol: '⚙️', titel: { key: 'skat.rulesTitle', fallback: 'Sonderregeln' }, inhalt: $('regelnAktiv'), wann: 'immer' },
    { id: 'raum', symbol: '🏠', titel: function () { return tr('skat.room', {}, 'Raum') + ' ' + ($('roomOut').textContent || ''); }, inhalt: document.querySelector('.skat-side-raum'), wann: 'immer' }
  ] });

  /* ── Spielansicht wie Durak (Regel 12) + Vollbild (Regel 13) ─────────────── */
  if (window.BFAnsicht) BFAnsicht.create({
    kopf: document.querySelector('.app > .top'), buehne: $('gameScreen'), tisch: document.querySelector('#gameScreen .table-wrap'),
    werkzeuge: [$('fsBtn')], spieler: $('playersList'), oben: [$('banner')], unten: [{ el: $('actionBar'), frei: true }]
  });
  window.BFVollbild && BFVollbild.init({ knoepfe: [$('fsBtn')], wechsel: function (on) {
    var b = $('fsBtn'), k = on ? 'skat.fullscreenExit' : 'skat.fullscreen', t = tr(k, {}, on ? 'Vollbild beenden' : 'Vollbild');
    b.textContent = on ? '✕' : '⛶'; b.dataset.i18nTitle = k; b.dataset.i18nAria = k; b.title = t; b.setAttribute('aria-label', t);
  } });

  window.addEventListener('skat3d-ready', function () { if (raum.kit) render(raum.kit.state); });
  window.addEventListener('brettspiele-language-change', function () { if (raum.kit) render(raum.kit.state); });
  window.SkatUI = { render: function () { if (raum.kit) render(raum.kit.state); }, stand: function () { return raum.kit ? raum.kit.state : null; } };
})();
