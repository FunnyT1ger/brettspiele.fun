/* =============================================================================
 * DOPPELKOPF — Regeln (Teil 1) + Oberfläche (Teil 2) in EINER Datei.
 * (Der Testing-Server liefert je Spiel nur die festen Dateinamen aus, darum keine
 *  eigene rules.js — siehe CLAUDE.md.)
 *
 * Teil 1 (DokoRegeln) ist rein: kein DOM, kein Netz, in Node testbar
 *   node -e "const R=require('./game.js'); …"
 * Teil 2 verdrahtet BFRaum (Regel 10), BFKartenHand, BFAnsicht, BFKlapp.
 * Host-autoritativ: nur der Host ruft R.reduce(...) und verteilt den Stand;
 * Gäste schicken Züge (kit.send). Bots treibt nur der Host (hostTick).
 * Grundlage: Turnierspielregeln des Deutschen Doppelkopf-Verbands (DKV).
 * ============================================================================= */
(function (root) {
  'use strict';

  /* ── Karten ──────────────────────────────────────────────────────────────── */
  // Karte = Text: Farbe (c=Kreuz, s=Pik, h=Herz, d=Karo) + Rang (9 10 J Q K A) + "_1"/"_2"
  // (jede Karte gibt es doppelt), z. B. "cQ_1", "h10_2".
  var FARBEN = ['c', 's', 'h', 'd'];
  var ORD = { c: 4, s: 3, h: 2, d: 1 };
  var AUGEN = { '9': 0, '10': 10, J: 2, Q: 3, K: 4, A: 11 };
  var FEHL = { '9': 1, J: 2, Q: 3, K: 4, '10': 5, A: 6 };
  var SOLI = ['damen', 'buben', 'c', 's', 'h', 'd', 'fleischlos'];
  var ZIEL = { 2: 151, 3: 181, 4: 211 };   // Absage „keine 90/60/30“ → so viele Augen braucht die Partei
  var NORMAL = { typ: 'normal' };

  function deck(ohne9) {
    var d = [], r = ohne9 ? ['10', 'J', 'Q', 'K', 'A'] : ['9', '10', 'J', 'Q', 'K', 'A'];
    FARBEN.forEach(function (f) { r.forEach(function (x) { d.push(f + x + '_1'); d.push(f + x + '_2'); }); });
    return d;
  }
  function basis(k) { return k.slice(0, k.indexOf('_')); }
  function farbe(k) { return k[0]; }
  function rang(k) { return k.slice(1, k.indexOf('_')); }
  function augen(k) { return AUGEN[rang(k)]; }
  function summeAugen(l) { var s = 0; (l || []).forEach(function (k) { s += augen(k); }); return s; }

  // Spiel = { typ: 'normal'|'hochzeit'|'armut'|'stille'|'solo', art (bei Solo), schweine, zd (zweite Dulle) }
  function trumpfArt(sp) { return sp && sp.typ === 'solo' ? sp.art : 'd'; }
  // Trumpfstärke (> 0) oder 0 für Fehl.
  function trumpf(k, sp) {
    var a = trumpfArt(sp), f = farbe(k), r = rang(k);
    if (a === 'fleischlos') return 0;
    if (a === 'damen') return r === 'Q' ? 80 + ORD[f] : 0;
    if (a === 'buben') return r === 'J' ? 70 + ORD[f] : 0;
    if (sp && sp.schweine && a === 'd' && f === 'd' && r === 'A') return 100;
    if (f === 'h' && r === '10') return 90;                 // Dulle
    if (r === 'Q') return 80 + ORD[f];
    if (r === 'J') return 70 + ORD[f];
    if (f === a) return { A: 60, '10': 59, K: 58, '9': 57 }[r] || 0;
    return 0;
  }
  function istTrumpf(k, sp) { return trumpf(k, sp) > 0; }
  function bedien(k, sp) { return istTrumpf(k, sp) ? 'T' : farbe(k); }
  function erlaubt(hand, stich, sp) {
    if (!stich || !stich.length) return hand.slice();
    var f = bedien(stich[0].karte, sp);
    var gleich = hand.filter(function (k) { return bedien(k, sp) === f; });
    return gleich.length ? gleich : hand.slice();
  }
  // Index der gewinnenden Karte im Stich [{id,karte}]. Gleiche Karten: die erste gewinnt
  // (Ausnahme mit Sonderregel: die zweite Dulle sticht die erste, außer im letzten Stich).
  function stichBest(stich, sp, letzter) {
    var best = 0, f = bedien(stich[0].karte, sp);
    for (var i = 1; i < stich.length; i++) {
      var a = stich[best].karte, b = stich[i].karte, ta = trumpf(a, sp), tb = trumpf(b, sp);
      if (tb > 0) {
        if (ta === 0 || tb > ta || (tb === ta && tb === 90 && sp.zd && !letzter)) best = i;
      } else if (ta === 0 && farbe(b) === f && FEHL[rang(b)] > FEHL[rang(a)]) best = i;
    }
    return best;
  }
  // Hand sortieren: Trümpfe (stärkste zuerst), dann Fehlfarben ♣ ♠ ♥ ♦.
  function sortiere(hand, sp) {
    sp = sp || NORMAL;
    var reihe = { c: 0, s: 1, h: 2, d: 3 };
    function key(k) { var t = trumpf(k, sp); return t ? 200 - t : 1000 + reihe[farbe(k)] * 10 - FEHL[rang(k)]; }
    return hand.slice().sort(function (a, b) { return key(a) - key(b) || (a < b ? -1 : 1); });
  }
  function zaehle(h, f) { return h.filter(f).length; }
  function trumpfZahl(h, sp) { return zaehle(h, function (k) { return istTrumpf(k, sp || NORMAL); }); }
  function kannSchmeissen(h, ohne9) {
    if (!ohne9 && zaehle(h, function (k) { return rang(k) === '9'; }) >= 5) return 'neunen';
    if (zaehle(h, function (k) { return rang(k) === 'K'; }) >= 5) return 'koenige';
    if (zaehle(h, function (k) { return rang(k) === 'A' || rang(k) === '10'; }) >= 7) return 'volle';
    return null;
  }

  /* ── Hilfen am Stand ─────────────────────────────────────────────────────── */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function sp(st, id) { for (var i = 0; i < st.spieler.length; i++) if (st.spieler[i].id === id) return st.spieler[i]; return null; }
  function mischen(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function log(st, e) { st.log = st.log || []; e.n = (st.logN = (st.logN || 0) + 1); st.log.push(e); if (st.log.length > 90) st.log.shift(); }
  function partei(s, id) { return s.re.indexOf(id) >= 0 ? 're' : 'kontra'; }
  function gegner(p) { return p === 're' ? 'kontra' : 're'; }
  function naechster(s, id) { return s.aktiv[(s.aktiv.indexOf(id) + 1) % 4]; }

  var STD_REGELN = { ohneNeunen: false, zweiteDulle: true, schweine: false, soli: true, soloAusspiel: true, armut: true,
    schmeissen: false, fuchs: true, karlchen: true, doppelkopf: true, bock: false, spiele: 12 };

  /* ── Start ───────────────────────────────────────────────────────────────── */
  // spieler = genau 4 [{id,name,bot,fig,stuhl}] in Sitzreihenfolge.
  function startState(spieler, regeln) {
    var R = Object.assign({}, STD_REGELN, regeln || {});
    var st = {
      phase: 'spiel', regeln: R,
      spieler: spieler.map(function (p) { return { id: p.id, name: p.name, bot: !!p.bot, fig: p.fig || null, stuhl: p.stuhl || null, punkte: 0, gew: 0, verl: 0, soli: 0 }; }),
      geber: Math.floor(Math.random() * spieler.length), nr: 0, sonder: [], liste: [], log: [], logN: 0
    };
    st.geber = (st.geber + 3) % 4;   // neuesSpiel rückt eins weiter
    return neuesSpiel(st, true);
  }

  // neu = true: nächstes Spiel (Geber rückt weiter, zählt); false: neu geben (Schmeißen, Armut ohne Abnehmer).
  function neuesSpiel(st, neu) {
    if (neu) {
      st.geber = (st.geber + 1) % 4; st.nr += 1;
      st.sonderJetzt = st.sonder.shift() || { bock: 0 };
    }
    var mod = st.sonderJetzt || { bock: 0 };
    var ids = []; for (var i = 1; i <= 4; i++) ids.push(st.spieler[(st.geber + i) % 4].id);   // ab Vorhand
    var d = mischen(deck(st.regeln.ohneNeunen)), n = d.length / 4, haende = {}, start = {};
    ids.forEach(function (id, j) { haende[id] = d.slice(j * n, j * n + n); start[id] = haende[id].slice(); });
    st.s = {
      stufe: 'vorbehalt', aktiv: ids, n: n, haende: haende, start: start, vb: {}, dran: ids[0],
      spiel: null, re: [], hochzeit: null, armut: null, stich: [], stichSieger: null, stichNr: 0, stiche: [],
      gewonnen: {}, stichZahl: {}, letzter: null, ans: { re: 0, kontra: 0 }, ansVon: {}, bock: mod.bock || 0,
      ergebnis: null, weiter: {}, hinweis: null
    };
    ids.forEach(function (id) { st.s.gewonnen[id] = []; st.s.stichZahl[id] = 0; });
    log(st, { typ: 'neu', nr: st.nr, geber: st.spieler[st.geber].id, bock: st.s.bock });
    return st;
  }

  /* ── Wer ist dran? ───────────────────────────────────────────────────────── */
  function amZug(st) {
    if (!st || st.phase !== 'spiel' || !st.s) return [];
    var s = st.s;
    if (s.stufe === 'abrechnung') return s.aktiv.filter(function (id) { return !s.weiter[id]; });
    if (s.stufe === 'stiche' && s.stich.length === 4) return [];
    return s.dran ? [s.dran] : [];
  }

  /* ── Züge (nur der Host) ─────────────────────────────────────────────────── */
  function reduce(st0, op, von) {
    if (!st0 || st0.phase !== 'spiel' || !op) return st0;
    var st = clone(st0), ok = false;
    try {
      switch (op.t) {
        case 'vorbehalt': ok = vorbehaltZug(st, op, von); break;
        case 'armut': ok = armutZug(st, op, von); break;
        case 'zurueck': ok = zurueckZug(st, op, von); break;
        case 'ansage': ok = ansageZug(st, op, von); break;
        case 'karte': ok = karteSpielen(st, op, von); break;
        case 'abraeumen': ok = von === 'host' && abraeumen(st); break;
        case 'weiter': ok = weiter(st, von, op.alle); break;
      }
    } catch (e) { if (typeof console !== 'undefined') console.warn('[doppelkopf] Zug abgelehnt', op, e); ok = false; }
    return ok ? st : st0;
  }

  // Welche Vorbehalte darf `id` mit dieser Hand anmelden?
  function vorbehalteFuer(st, id) {
    var s = st.s, h = s.haende[id], R = st.regeln, out = ['gesund'];
    if (zaehle(h, function (k) { return basis(k) === 'cQ'; }) === 2) out.push('hochzeit');
    if (R.armut && trumpfZahl(h) <= 3) out.push('armut');
    if (R.schmeissen && kannSchmeissen(h, R.ohneNeunen)) out.push('schmeissen');
    if (R.soli) out.push('solo');
    return out;
  }
  // Vorbehaltsabfrage: reihum ab Vorhand „gesund“ oder ein Vorbehalt. Danach gilt:
  // Solo (der Erste) vor Schmeißen vor Armut vor Hochzeit.
  function vorbehaltZug(st, op, von) {
    var s = st.s;
    if (s.stufe !== 'vorbehalt' || von !== s.dran) return false;
    var w = op.wahl;
    if (vorbehalteFuer(st, von).indexOf(w) < 0) return false;
    if (w === 'solo') { if (SOLI.indexOf(op.art) < 0) return false; w = 'solo:' + op.art; }
    s.vb[von] = w;
    log(st, { typ: 'vorbehalt', id: von, vb: w !== 'gesund' });
    var nx = naechster(s, von);
    if (nx !== s.aktiv[0]) { s.dran = nx; return true; }
    return aufloesen(st);
  }
  function aufloesen(st) {
    var s = st.s, erst = function (pre) { for (var i = 0; i < 4; i++) { var id = s.aktiv[i]; if ((s.vb[id] || '').indexOf(pre) === 0) return id; } return null; };
    var R = st.regeln, id;
    if ((id = erst('solo:'))) {
      var art = s.vb[id].slice(5);
      s.spiel = { typ: 'solo', art: art, zd: !!R.zweiteDulle }; s.re = [id];
      log(st, { typ: 'solo', id: id, art: art });
      sp(st, id).soli += 1;
      return starteStiche(st, R.soloAusspiel ? id : s.aktiv[0]);
    }
    if ((id = erst('schmeissen'))) {
      var grund = kannSchmeissen(s.haende[id], R.ohneNeunen);
      log(st, { typ: 'schmeissen', id: id, grund: grund });
      neuesSpiel(st, false);
      st.s.hinweis = { typ: 'schmeissen', id: id, grund: grund };
      return true;
    }
    if ((id = erst('armut'))) {
      var tr = s.haende[id].filter(function (k) { return istTrumpf(k, NORMAL); });
      s.haende[id] = s.haende[id].filter(function (k) { return tr.indexOf(k) < 0; });
      s.armut = { von: id, karten: tr, nehmer: null };
      s.stufe = 'armut'; s.dran = naechster(s, id);
      log(st, { typ: 'armut', id: id, n: tr.length });
      return true;
    }
    if ((id = erst('hochzeit'))) {
      s.spiel = { typ: 'hochzeit', zd: !!R.zweiteDulle }; s.re = [id];
      s.hochzeit = { von: id, partner: null, klaer: null };
      log(st, { typ: 'hochzeit', id: id });
      return starteStiche(st, s.aktiv[0]);
    }
    // Normalspiel: Re = wer eine Kreuz-Dame hat. Beide bei einem → stille Hochzeit (zählt als Solo).
    s.re = s.aktiv.filter(function (x) { return s.haende[x].some(function (k) { return basis(k) === 'cQ'; }); });
    s.spiel = { typ: s.re.length === 1 ? 'stille' : 'normal', zd: !!R.zweiteDulle };
    return starteStiche(st, s.aktiv[0]);
  }
  function starteStiche(st, ausspieler) {
    var s = st.s;
    if (st.regeln.schweine && trumpfArt(s.spiel) === 'd') {
      var hat = s.aktiv.filter(function (id) { return zaehle(s.haende[id], function (k) { return basis(k) === 'dA'; }) === 2; })[0];
      if (hat) { s.spiel.schweine = true; s.schweine = hat; log(st, { typ: 'schweine', id: hat }); }
    }
    s.startStich = {}; s.aktiv.forEach(function (id) { s.startStich[id] = s.haende[id].slice(); });
    s.stufe = 'stiche'; s.dran = ausspieler;
    return true;
  }
  // Armut: reihum (ab dem Spieler nach dem Armen) mitnehmen oder ablehnen.
  function armutZug(st, op, von) {
    var s = st.s;
    if (s.stufe !== 'armut' || von !== s.dran) return false;
    if (op.nehmen) {
      s.armut.nehmer = von; s.haende[von] = s.haende[von].concat(s.armut.karten);
      s.stufe = 'armutZurueck';
      log(st, { typ: 'armutNimmt', id: von });
      return true;
    }
    log(st, { typ: 'armutNein', id: von });
    var nx = naechster(s, von);
    if (nx !== s.armut.von) { s.dran = nx; return true; }
    log(st, { typ: 'armutKeiner' });
    var arm = s.armut.von;
    neuesSpiel(st, false);
    st.s.hinweis = { typ: 'armutKeiner', id: arm };
    return true;
  }
  function zurueckZug(st, op, von) {
    var s = st.s, a = s.armut;
    if (s.stufe !== 'armutZurueck' || von !== a.nehmer || von !== s.dran) return false;
    var k = op.karten, h = s.haende[von], n = a.karten.length;
    if (!Array.isArray(k) || k.length !== n) return false;
    if (k.some(function (x, i) { return h.indexOf(x) < 0 || k.indexOf(x) !== i; })) return false;
    s.haende[von] = h.filter(function (x) { return k.indexOf(x) < 0; });
    s.haende[a.von] = s.haende[a.von].concat(k);
    a.zurueck = k.length; a.zurueckTrumpf = trumpfZahl(k);
    log(st, { typ: 'zurueck', id: von, n: k.length, t: a.zurueckTrumpf });
    s.re = [a.von, von];
    s.spiel = { typ: 'armut', zd: !!st.regeln.zweiteDulle };
    return starteStiche(st, s.aktiv[0]);
  }

  // Ansagen: Stufe 1 = Re/Kontra, 2 = keine 90, 3 = keine 60, 4 = keine 30, 5 = schwarz.
  // Erlaubt, solange man noch ≥ n−Stufe Karten hat (bei 12 Karten: Re bis zur 2. eigenen Karte).
  // Erwiderung (Re auf Kontra bzw. umgekehrt) eine Karte länger. Hochzeit: erst nach der Klärung,
  // die Fristen verschieben sich um die Zahl der Stiche bis dahin.
  function ansagenFuer(st, id) {
    var s = st.s;
    if (!s || s.stufe !== 'stiche' || s.aktiv.indexOf(id) < 0 || !s.spiel) return [];
    var off = 0;
    if (s.spiel.typ === 'hochzeit') { if (s.hochzeit.klaer == null) return []; off = s.hochzeit.klaer; }
    var p = partei(s, id), cur = s.ans[p], other = s.ans[gegner(p)], karten = s.haende[id].length, out = [];
    for (var L = cur + 1; L <= 5; L++) if (karten >= s.n - L - off) out.push(L);
    if (cur === 0 && other >= 1 && out.indexOf(1) < 0 && karten >= s.n - 2 - off) out.unshift(1);
    return out;
  }
  function ansageZug(st, op, von) {
    var s = st.s, L = Number(op.stufe);
    if (ansagenFuer(st, von).indexOf(L) < 0) return false;
    var p = partei(s, von);
    s.ans[p] = L; s.ansVon[von] = Math.max(s.ansVon[von] || 0, L);
    log(st, { typ: 'ansage', id: von, p: p, stufe: L });
    return true;
  }

  function karteSpielen(st, op, von) {
    var s = st.s;
    if (s.stufe !== 'stiche' || von !== s.dran || s.stich.length >= 4) return false;
    var h = s.haende[von];
    if (h.indexOf(op.karte) < 0) return false;
    if (erlaubt(h, s.stich, s.spiel).indexOf(op.karte) < 0) return false;
    s.haende[von] = h.filter(function (k) { return k !== op.karte; });
    s.stich.push({ id: von, karte: op.karte });
    if (s.stich.length < 4) { s.dran = naechster(s, von); return true; }
    s.stichSieger = s.stich[stichBest(s.stich, s.spiel, s.stichNr === s.n - 1)].id; s.dran = null;
    return true;   // liegt kurz offen, der Host räumt mit „abraeumen“ ab
  }
  function abraeumen(st) {
    var s = st.s;
    if (s.stufe !== 'stiche' || s.stich.length !== 4) return false;
    var w = s.stichSieger;
    s.stich.forEach(function (x) { s.gewonnen[w].push(x.karte); });
    s.stichZahl[w] += 1; s.stichNr += 1;
    s.stiche.push({ karten: s.stich, sieger: w });
    s.letzter = { karten: s.stich, sieger: w };
    s.stich = []; s.stichSieger = null;
    // Hochzeit: wer als Erster (in den ersten 3 Stichen) einen Stich macht, wird Partner.
    var hz = s.hochzeit;
    if (hz && hz.klaer == null) {
      if (w !== hz.von) { hz.partner = w; hz.klaer = s.stichNr; s.re.push(w); log(st, { typ: 'partner', id: w }); }
      else if (s.stichNr >= 3) { hz.klaer = s.stichNr; log(st, { typ: 'hochzeitAllein', id: hz.von }); }
    }
    if (s.stichNr >= s.n) return abrechnen(st);
    s.dran = w;
    return true;
  }

  /* ── Abrechnung (DKV) ────────────────────────────────────────────────────── */
  function abrechnen(st) {
    var s = st.s, R = st.regeln, re = s.re.slice(), ko = s.aktiv.filter(function (id) { return re.indexOf(id) < 0; });
    var aug = function (ids) { var a = 0; ids.forEach(function (id) { a += summeAugen(s.gewonnen[id]); }); return a; };
    var stz = function (ids) { var a = 0; ids.forEach(function (id) { a += s.stichZahl[id]; }); return a; };
    var reA = aug(re), koA = aug(ko), reS = stz(re), koS = stz(ko), lr = s.ans.re, lk = s.ans.kontra;
    var nurKontra = lk >= 1 && lr === 0;
    var baseRe = nurKontra ? 120 : 121, baseKo = nurKontra ? 121 : 120;
    function erf(l, a, n, base) { if (l >= 5) return n === s.n; if (l >= 2) return a >= ZIEL[l]; return a >= base; }
    var reOk = erf(lr, reA, reS, baseRe), koOk = erf(lk, koA, koS, baseKo), sieger;
    if (lr >= 2 && lk >= 2) sieger = reOk ? 're' : (koOk ? 'kontra' : null);
    else if (lr >= 2) sieger = reOk ? 're' : 'kontra';
    else if (lk >= 2) sieger = koOk ? 'kontra' : 're';
    else sieger = reA >= baseRe ? 're' : 'kontra';
    var solo = re.length === 1, zeilen = [];
    function z(k, n, p, x) { zeilen.push({ k: k, n: n, p: p, x: x || null }); }
    if (sieger) {
      var W = sieger, wA = W === 're' ? reA : koA, lA = 240 - wA, lS = W === 're' ? koS : reS, wS = s.n - lS;
      var lL = W === 're' ? lk : lr;
      z('gewonnen', 1, W);
      if (W === 'kontra' && !solo) z('gegenAlte', 1, W);
      if (lA < 90) z('u90', 1, W);
      if (lA < 60) z('u60', 1, W);
      if (lA < 30) z('u30', 1, W);
      if (lS === 0) z('schwarz', 1, W);
      if (lr >= 1) z('ansRe', 2, W);
      if (lk >= 1) z('ansKontra', 2, W);
      [['re', lr], ['kontra', lk]].forEach(function (x) { for (var L = 2; L <= x[1]; L++) z('abs' + L, 1, W, x[0]); });
      if (lL >= 2 && wA >= 120) z('g90', 1, W);
      if (lL >= 3 && wA >= 90) z('g60', 1, W);
      if (lL >= 4 && wA >= 60) z('g30', 1, W);
      if (lL >= 5 && wS > 0) z('gsw', 1, W);
    }
    // Sonderpunkte nur im Normalspiel (auch Hochzeit mit Partner und Armut), nicht im Solo.
    if (!solo && s.spiel.typ !== 'solo') {
      s.stiche.forEach(function (t, i) {
        var wp = partei(s, t.sieger);
        if (R.fuchs && !s.spiel.schweine) t.karten.forEach(function (x) { if (basis(x.karte) === 'dA' && partei(s, x.id) !== wp) z('fuchs', 1, wp); });
        if (R.doppelkopf && summeAugen(t.karten.map(function (x) { return x.karte; })) >= 40) z('doko', 1, wp);
        if (R.karlchen && i === s.n - 1 && basis(t.karten[stichBest(t.karten, s.spiel, true)].karte) === 'cJ') z('karlchen', 1, wp);
      });
    }
    var V = 0; zeilen.forEach(function (x) { V += x.p === 're' ? x.n : -x.n; });
    var mult = Math.pow(2, s.bock || 0), punkte = {};
    re.forEach(function (id) { punkte[id] = V * mult * (solo ? 3 : 1); });
    ko.forEach(function (id) { punkte[id] = -V * mult; });
    st.spieler.forEach(function (x) { x.punkte += punkte[x.id] || 0; });
    if (sieger) s.aktiv.forEach(function (id) { var p = sp(st, id); if (partei(s, id) === sieger) p.gew += 1; else p.verl += 1; });
    var e = { sieger: sieger, reA: reA, koA: koA, reS: reS, koS: koS, re: re, ko: ko, zeilen: zeilen, V: V, mult: mult,
      punkte: punkte, solo: solo, lr: lr, lk: lk, spiel: s.spiel, bock: s.bock || 0 };
    // Bockrunden: nach 120:120, wenn Re und Kontra angesagt wurden, nach einem verlorenen Solo.
    if (R.bock) {
      var grund = [];
      if (reA === 120) grund.push('gleich');
      if (lr >= 1 && lk >= 1) grund.push('reKontra');
      if (s.spiel.typ === 'solo' && sieger !== 're') grund.push('solo');
      if (grund.length) {
        e.bockNeu = grund;
        for (var k = 0; k < 4; k++) { st.sonder[k] = st.sonder[k] || { bock: 0 }; st.sonder[k].bock += 1; }
      }
    }
    s.ergebnis = e; s.stufe = 'abrechnung'; s.dran = null; s.weiter = {};
    st.liste.push({ nr: st.nr, geber: st.spieler[st.geber].id, spiel: s.spiel, re: re, sieger: sieger, V: V,
      punkte: punkte, bock: s.bock || 0, ans: { re: lr, kontra: lk }, reA: reA, stand: st.spieler.map(function (x) { return x.punkte; }) });
    log(st, { typ: 'ende', sieger: sieger, reA: reA, V: V });
    return true;
  }

  function weiter(st, von, alle) {
    var s = st.s;
    if (s.stufe !== 'abrechnung') return false;
    if (alle && von === 'host') s.weiter = { _alle: true };
    else if (s.aktiv.indexOf(von) >= 0) s.weiter[von] = true;
    else return false;
    var menschen = st.spieler.filter(function (x) { return !x.bot; });
    if (!(s.weiter._alle || menschen.every(function (x) { return s.weiter[x.id]; }))) return true;
    if (st.nr >= st.regeln.spiele) return spielEnde(st);
    neuesSpiel(st, true);
    return true;
  }
  function spielEnde(st) {
    st.phase = 'ende';
    var max = Math.max.apply(null, st.spieler.map(function (x) { return x.punkte; }));
    st.ende = {
      titel: { key: 'dk.end.title', fallback: 'Endstand' },
      text: { key: 'dk.end.winner', fallback: '🏆 {name}', vars: { name: st.spieler.filter(function (x) { return x.punkte === max; }).map(function (x) { return x.name; }).join(' & ') } },
      zeilen: st.spieler.slice().sort(function (a, b) { return b.punkte - a.punkte; }).map(function (x) { return { name: x.name, wert: x.punkte, sieger: x.punkte === max }; })
    };
    return true;
  }

  /* ── Was weiß ein Spieler über die Parteien? ─────────────────────────────── */
  // Partei von `id` aus Sicht von `ich`: 're' | 'kontra' | null (unbekannt).
  function sichtPartei(st, ich, id) {
    var s = st.s;
    if (!s || !s.spiel) return null;
    var echt = partei(s, id), t = s.spiel.typ;
    if (s.stufe === 'abrechnung' || t === 'solo' || t === 'armut') return echt;
    if (t === 'hochzeit') return (s.hochzeit.klaer != null || id === s.hochzeit.von) ? echt : null;
    if (id === ich || s.ansVon[id]) return echt;
    var gespielt = function (x) {
      var l = []; s.stiche.forEach(function (tt) { tt.karten.forEach(function (y) { if (y.id === x) l.push(y.karte); }); });
      s.stich.forEach(function (y) { if (y.id === x) l.push(y.karte); });
      return l.some(function (k) { return basis(k) === 'cQ'; });
    };
    if (gespielt(id)) return 're';
    // Wer beide Kreuz-Damen hat (stille Hochzeit), weiß, dass alle anderen Kontra sind.
    if (ich && s.re.length === 1 && s.re[0] === ich) return 'kontra';
    // Sind beide Re-Spieler bekannt, sind die übrigen Kontra.
    if (t === 'normal') {
      var reBek = s.aktiv.filter(function (x) { return x !== id && partei(s, x) === 're' && (x === ich || s.ansVon[x] || gespielt(x)); });
      if (reBek.length >= 2) return 'kontra';
    }
    return null;
  }

  /* ── Bots ────────────────────────────────────────────────────────────────── */
  function hoch(h) { return zaehle(h, function (k) { return trumpf(k, NORMAL) >= 80; }); }
  function botVorbehalt(st, id) {
    var s = st.s, h = s.haende[id], R = st.regeln, moegl = vorbehalteFuer(st, id);
    if (moegl.indexOf('schmeissen') >= 0) return { wahl: 'schmeissen' };
    if (moegl.indexOf('solo') >= 0) {
      var best = null;
      SOLI.forEach(function (art) {
        var g = { typ: 'solo', art: art }, t = trumpfZahl(h, g), asse = zaehle(h, function (k) { return rang(k) === 'A' && !istTrumpf(k, g); });
        var sc = -1;
        if (art === 'damen' || art === 'buben') { if (t >= 5 && asse >= 2 && t + asse >= 8) sc = t + asse; }
        else if (art === 'fleischlos') { if (asse >= 6) sc = asse + 2; }
        else {
          // Farbsolo nur mit langem, hohem Trumpf und wenig Fehl-Verlierern
          var oben = zaehle(h, function (k) { return trumpf(k, g) >= 80; });
          var fehlLos = zaehle(h, function (k) { return !istTrumpf(k, g) && rang(k) !== 'A'; });
          if (t >= 10 && oben >= 5 && fehlLos <= 1) sc = t + oben * 0.5;
        }
        if (sc > 0 && (!best || sc > best.sc)) best = { sc: sc, art: art };
      });
      if (best) return { wahl: 'solo', art: best.art };
    }
    if (moegl.indexOf('hochzeit') >= 0) return { wahl: 'hochzeit' };
    if (moegl.indexOf('armut') >= 0) return { wahl: 'armut' };
    return { wahl: 'gesund' };
  }
  function botArmut(st, id) {
    var h = st.s.haende[id];
    return { t: 'armut', nehmen: trumpfZahl(h) >= 7 && hoch(h) >= 3 };
  }
  function botZurueck(st, id) {
    var s = st.s, h = s.haende[id], n = s.armut.karten.length;
    var wert = function (k) {
      var t = trumpf(k, NORMAL); if (t) return 100 + t;
      if (rang(k) === 'A') return 50;
      var lang = zaehle(h, function (x) { return !istTrumpf(x, NORMAL) && farbe(x) === farbe(k); });
      return 10 + lang * 3 - augen(k) * 0.3;   // kurze Farben abgeben (Fehl frei machen), Volle ruhig dem Partner
    };
    return { t: 'zurueck', karten: h.slice().sort(function (a, b) { return wert(a) - wert(b); }).slice(0, n) };
  }
  function botAnsage(st, id) {
    var s = st.s, moegl = ansagenFuer(st, id);
    if (moegl.indexOf(1) < 0 || s.ans[partei(s, id)] > 0) return null;
    var h = s.startStich[id], g = s.spiel, t = trumpfZahl(h, g), oben = zaehle(h, function (k) { return trumpf(k, g) >= 80; });
    var top = h.slice().sort(function (a, b) { return trumpf(b, g) - trumpf(a, g); })[0];
    var stark = s.re.length === 1 && s.re[0] === id ? (t >= 11 && oben >= 6) : (t >= 8 && oben >= 4 && trumpf(top, g) >= 84);
    return stark ? { t: 'ansage', stufe: 1 } : null;
  }
  function gespielteKarten(s) {
    var l = [];
    s.stiche.forEach(function (t) { t.karten.forEach(function (x) { l.push(x.karte); }); });
    s.stich.forEach(function (x) { l.push(x.karte); });
    return l;
  }
  function botKarte(st, id) {
    var s = st.s, g = s.spiel, h = s.haende[id], stich = s.stich, L = erlaubt(h, stich, g);
    if (L.length === 1) return L[0];
    var letzterStich = s.stichNr === s.n - 1;
    var meine = sichtPartei(st, id, id);
    var partner = function (x) { var p = sichtPartei(st, id, x); return x !== id && p && meine && p === meine; };
    var fuchsMal = function (k) { return basis(k) === 'dA' && !g.schweine && g.typ !== 'solo' ? 9 : 0; };
    var wert = function (k) { return augen(k) + fuchsMal(k); };
    var wennGelegt = function (k) { var t = stich.concat([{ id: id, karte: k }]); return t[stichBest(t, g, letzterStich)].id; };
    var tr = function (k) { return trumpf(k, g); };
    var weg = gespielteKarten(s);
    var billig = function (l) { return l.slice().sort(function (a, b) { return (wert(a) + tr(a) * 0.3) - (wert(b) + tr(b) * 0.3); })[0]; };
    var alleinRe = s.re.length === 1 && s.re[0] === id;
    if (!stich.length) {
      var fehl = L.filter(function (k) { return !tr(k); });
      // Fehl-Ass, wenn die Farbe noch nicht gelaufen ist
      var asse = fehl.filter(function (k) {
        if (rang(k) !== 'A') return false;
        var gelaufen = s.stiche.some(function (t) { return !istTrumpf(t.karten[0].karte, g) && farbe(t.karten[0].karte) === farbe(k); });
        return !gelaufen;
      });
      var trs = L.filter(tr).sort(function (a, b) { return tr(b) - tr(a); });
      if (alleinRe && trs.length >= 3) {   // Solist zieht Trumpf
        var top = trs[0], hoeher = deck(st.regeln.ohneNeunen).filter(function (k) { return tr(k) > tr(top) && weg.indexOf(k) < 0 && h.indexOf(k) < 0; });
        if (!hoeher.length) return top;
        var fehlAss = L.filter(function (k) { return !tr(k) && rang(k) === 'A'; });
        return fehlAss.length ? fehlAss[0] : trs[trs.length - 1];
      }
      if (asse.length) return asse[0];
      if (meine === 're' && trs.length >= 6) return trs.filter(function (k) { return tr(k) < 80; }).sort(function (a, b) { return wert(a) - wert(b); })[0] || trs[trs.length - 1];
      if (fehl.length) {
        // kurze Farbe, niedrig, keine blanke Zehn
        return fehl.slice().sort(function (a, b) {
          var na = zaehle(fehl, function (x) { return farbe(x) === farbe(a); }), nb = zaehle(fehl, function (x) { return farbe(x) === farbe(b); });
          return (na * 3 + augen(a) * 0.4) - (nb * 3 + augen(b) * 0.4);
        })[0];
      }
      return trs.slice().sort(function (a, b) { return wert(a) - wert(b) || tr(a) - tr(b); })[0];
    }
    var best = stich[stichBest(stich, g, letzterStich)], w = best.id;
    var letzter = stich.length === 3;
    var stichAugen = summeAugen(stich.map(function (x) { return x.karte; }));
    var gewinner = L.filter(function (k) { return wennGelegt(k) === id; }).sort(function (a, b) { return tr(a) - tr(b) || FEHL[rang(a)] - FEHL[rang(b)]; });
    if (partner(w)) {
      var sicher = letzter || tr(best.karte) >= 83 || (!tr(best.karte) && rang(best.karte) === 'A' && s.stiche.every(function (t) { return istTrumpf(t.karten[0].karte, g) || farbe(t.karten[0].karte) !== farbe(best.karte); }));
      if (sicher) {   // schmieren
        return L.slice().sort(function (a, b) { return (wert(b) - (tr(b) >= 70 ? 25 : 0)) - (wert(a) - (tr(a) >= 70 ? 25 : 0)); })[0];
      }
      return billig(L);
    }
    if (gewinner.length) {
      if (letzter) {
        // billigster Gewinner; Fehlkarten mit Augen gern
        return gewinner.slice().sort(function (a, b) { return (tr(a) * 0.5 - (tr(a) ? 0 : augen(a))) - (tr(b) * 0.5 - (tr(b) ? 0 : augen(b))); })[0];
      }
      var fehlG = gewinner.filter(function (k) { return !tr(k); });
      if (fehlG.length) return fehlG[fehlG.length - 1];
      var starke = gewinner.filter(function (k) { return tr(k) >= 80; });
      if (stichAugen >= 10 && starke.length) return starke[0];
      if (stichAugen >= 14 || fuchsMal(stich[0].karte) || stich.some(function (x) { return fuchsMal(x.karte); })) return gewinner[0];
      if (gewinner[0] && tr(gewinner[0]) && tr(gewinner[0]) < 80 && stichAugen >= 4) return gewinner[0];
    }
    return billig(L);
  }
  // Ein Zug für Bot `id` — oder null.
  function botZug(st, id) {
    if (!st || st.phase !== 'spiel') return null;
    var s = st.s;
    if (s.stufe === 'abrechnung') return s.weiter[id] ? null : { t: 'weiter' };
    if (s.stufe === 'stiche' && s.stich.length < 4) { var a = botAnsage(st, id); if (a) return a; }
    if (amZug(st).indexOf(id) < 0) return null;
    switch (s.stufe) {
      case 'vorbehalt': { var v = botVorbehalt(st, id); return { t: 'vorbehalt', wahl: v.wahl, art: v.art }; }
      case 'armut': return botArmut(st, id);
      case 'armutZurueck': return botZurueck(st, id);
      case 'stiche': return { t: 'karte', karte: botKarte(st, id) };
    }
    return null;
  }

  var API = {
    FARBEN: FARBEN, AUGEN: AUGEN, SOLI: SOLI, STD_REGELN: STD_REGELN, NORMAL: NORMAL, deck: deck,
    basis: basis, farbe: farbe, rang: rang, augen: augen, summeAugen: summeAugen, trumpf: trumpf, istTrumpf: istTrumpf,
    erlaubt: erlaubt, stichBest: stichBest, sortiere: sortiere, trumpfZahl: trumpfZahl, partei: partei,
    vorbehalteFuer: vorbehalteFuer, ansagenFuer: ansagenFuer, sichtPartei: sichtPartei, amZug: amZug, sp: sp,
    startState: startState, reduce: reduce, botZug: botZug
  };
  root.DokoRegeln = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);

/* =============================================================================
 * Teil 2 — Oberfläche & Verdrahtung (nur im Browser)
 * ============================================================================= */
(function () {
  'use strict';
  if (typeof document === 'undefined' || !window.BFRaum) return;
  var GAME = 'doppelkopf';
  var R = window.DokoRegeln;
  var $ = function (id) { return document.getElementById(id); };
  var I18N = window.BFI18N || null;
  var tr = function (k, v, f) { return I18N ? I18N.t(k, v || {}, f == null ? k : f) : (f == null ? k : f); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var KIT3D = window.BFTisch3D || { figuren: [], stuehle: [] };
  var pickId = function (list, v) { return list.indexOf(v) >= 0 ? v : null; };
  var SYM = { c: '♣', s: '♠', h: '♥', d: '♦' };

  // Oberflächen-Zustand (nicht Spielzustand)
  var ui = { auswahl: [], solo: 'damen', schluessel: '' };

  /* ── Sonderregeln: je eine Checkbox in der Lobby ─────────────────────────── */
  var REGELN = [
    { id: 'zweiteDulle', std: true }, { id: 'soli', std: true }, { id: 'soloAusspiel', std: true },
    { id: 'armut', std: true }, { id: 'fuchs', std: true }, { id: 'karlchen', std: true }, { id: 'doppelkopf', std: true },
    { id: 'ohneNeunen', std: false }, { id: 'schweine', std: false }, { id: 'schmeissen', std: false }, { id: 'bock', std: false }
  ];
  var felder = [{ id: 'spiele', typ: 'auswahl', label: { key: 'dk.opt.spiele', fallback: 'Anzahl Spiele' }, wert: '12',
    optionen: [4, 8, 12, 16, 20, 24].map(function (n) { return { wert: String(n), text: { key: 'dk.opt.spieleN', fallback: n + ' Spiele', vars: { n: n } } }; }) }]
    .concat(REGELN.map(function (r) { return { id: r.id, typ: 'schalter', wert: r.std, label: { key: 'dk.opt.' + r.id, fallback: r.id },
      info: { key: 'dk.opt.' + r.id + '.info', fallback: '' } }; }));

  function regelnAusLobby(f) {
    var r = {};
    REGELN.forEach(function (x) { r[x.id] = f && f[x.id] != null ? !!f[x.id] : x.std; });
    r.spiele = Math.max(1, Number((f && f.spiele) || 12) || 12);
    return r;
  }

  /* ── Startzustand aus der Lobby (Host) ───────────────────────────────────── */
  function buildStart(lobby) {
    var genutzt = {}, spieler = [];
    lobby.spieler.slice(0, 4).forEach(function (p) {
      var f = pickId(KIT3D.figuren, p.figur); if (f) genutzt[f] = 1;
      spieler.push({ id: p.id, name: p.name, bot: false, fig: f, stuhl: pickId(KIT3D.stuehle, p.stuhl) });
    });
    for (var i = 0; spieler.length < 4; i++) {   // immer auf genau 4 auffüllen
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
      titel: { key: 'dk.title', fallback: 'Doppelkopf' },
      untertitel: { key: 'dk.subtitle', fallback: 'Der Klassiker zu viert – Re gegen Kontra.' },
      logo: './button.svg', akzent: '#c9463d',
      figur: true, stuhl: true,
      bots: { min: 0, max: 3, wert: 3 },   // Doppelkopf = genau 4 Spieler; fehlende füllt buildStart mit Bots auf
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
    var s = st.s, d = 800;
    if (s.stufe === 'stiche' && s.stich.length === 4) d = 1400;
    else if (s.stufe === 'stiche') d = 650;
    else if (s.stufe === 'abrechnung') d = 1500;
    tickT = setTimeout(hostTick, d);
  }
  var wartetSeit = {};
  function hostTick() {
    var kit = raum.kit; if (!kit || !kit.host) return;
    var st = kit.state; if (!istSpiel(st)) return;
    var s = st.s;
    if (s.stufe === 'stiche' && s.stich.length === 4) { kit.setState(R.reduce(st, { t: 'abraeumen' }, 'host')); return; }
    // Bots (und Spieler, die seit 20 s weg sind und am Zug wären)
    var jetzt = Date.now(), spaeter = false;
    for (var i = 0; i < st.spieler.length; i++) {
      var p = st.spieler[i];
      if (!p.bot) {
        if (anwesend[p.id] || p.id === kit.me.id) { delete wartetSeit[p.id]; continue; }
        if (R.amZug(st).indexOf(p.id) < 0) continue;
        wartetSeit[p.id] = wartetSeit[p.id] || jetzt;
        if (jetzt - wartetSeit[p.id] < 20000) { spaeter = true; continue; }
      }
      var z = R.botZug(st, p.id);
      if (z && !p.bot && z.t === 'ansage') z = null;   // für Abwesende nichts ansagen
      if (z) { var n = R.reduce(st, z, p.id); if (n !== st) { kit.setState(n); return; } }
    }
    if (spaeter) tickT = setTimeout(hostTick, 2000);
  }

  /* ── Texte ───────────────────────────────────────────────────────────────── */
  function nameVon(st, id) { var p = R.sp(st, id); return p ? p.name : '?'; }
  function rangTxt(r) { return { J: tr('dk.rank.J', {}, 'B'), Q: tr('dk.rank.Q', {}, 'D'), K: tr('dk.rank.K', {}, 'K'), A: tr('dk.rank.A', {}, 'A') }[r] || r; }
  function farbName(f) { return tr('dk.suit.' + f, {}, { c: 'Kreuz', s: 'Pik', h: 'Herz', d: 'Karo' }[f]); }
  function soloName(art) {
    if (FARB[art]) return tr('dk.solo.farbe', { farbe: farbName(art) }, farbName(art) + '-Solo');
    return tr('dk.solo.' + art, {}, art);
  }
  var FARB = { c: 1, s: 1, h: 1, d: 1 };
  // Spielart, wie `ich` sie sehen darf (stille Hochzeit ist für die anderen ein Normalspiel).
  function spielName(st, g, ich, offen) {
    if (!g) return '';
    if (g.typ === 'solo') return soloName(g.art);
    if (g.typ === 'hochzeit') return tr('dk.game.hochzeit', {}, 'Hochzeit');
    if (g.typ === 'armut') return tr('dk.game.armut', {}, 'Armut');
    if (g.typ === 'stille' && (offen || (st && st.s && st.s.re[0] === ich))) return tr('dk.game.stille', {}, 'Stille Hochzeit');
    return tr('dk.game.normal', {}, 'Normalspiel');
  }
  function parteiName(p) { return p === 're' ? tr('dk.re', {}, 'Re') : tr('dk.kontra', {}, 'Kontra'); }
  function ansageName(p, L) {
    if (L <= 1) return parteiName(p);
    return tr('dk.ans.' + L, {}, { 2: 'keine 90', 3: 'keine 60', 4: 'keine 30', 5: 'schwarz' }[L]);
  }

  /* ── Rendern ─────────────────────────────────────────────────────────────── */
  function render(st) {
    var imSpiel = istSpiel(st);
    $('gameScreen').classList.toggle('hidden', !imSpiel);
    var ich = me();
    if (window.Doko3D) window.Doko3D.sync(tischDaten(st, ich));
    if (!imSpiel) { ui.auswahl = []; return; }
    var s = st.s;
    var sch = st.nr + '|' + s.stufe + '|' + (s.log ? st.logN : 0);
    if (sch.split('|').slice(0, 2).join('|') !== ui.schluessel.split('|').slice(0, 2).join('|')) ui.auswahl = [];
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
        players: st.spieler.map(function (p) { return { id: p.id, name: p.name, fig: p.fig, stuhl: p.stuhl, sub: schildText(st, p, ich) }; }),
        me: ich, playing: true, dran: s.stufe === 'abrechnung' ? null : dran[0] || null, stich: s.stich, stichSieger: s.stich.length === 4 ? s.stichSieger : null,
        letzterSieger: s.letzter ? s.letzter.sieger : null, haende: haende, rangText: rangText
      };
    }
    if (!kit) return { players: [], me: null, playing: false, rangText: rangText };
    var looks = (st && st.lobby && st.lobby.looks) || {};
    return { players: kit.players().map(function (p) { return { id: p.id, name: p.name,
        fig: pickId(KIT3D.figuren, (looks[p.id] || {}).figur), stuhl: pickId(KIT3D.stuehle, (looks[p.id] || {}).stuhl), sub: '' }; }),
      me: kit.me.id, playing: false, rangText: rangText };
  }
  function schildText(st, p, ich) {
    var s = st.s, teile = [String(p.punkte)], pt = R.sichtPartei(st, ich, p.id);
    if (pt) teile.push(s.ansVon[p.id] ? ansageName(pt, s.ansVon[p.id]) : parteiName(pt));
    return teile.join(' · ');
  }

  function renderSpieler(st, ich) {
    var s = st.s, dran = R.amZug(st);
    $('playersList').innerHTML = st.spieler.map(function (p) {
      var pt = R.sichtPartei(st, ich, p.id);
      var cls = 'item dk-pl' + (p.id === ich ? ' me' : '') + (dran.indexOf(p.id) >= 0 && s.stufe !== 'abrechnung' ? ' aktiv' : '')
        + (pt ? ' p-' + pt : '') + (p.bot ? ' bot' : '');
      var tags = [];
      if (st.spieler[st.geber].id === p.id) tags.push('<span class="dk-tag">' + esc(tr('dk.role.dealer', {}, 'Geber')) + '</span>');
      if (s.aktiv[0] === p.id && s.stufe !== 'abrechnung' && s.stichNr === 0) tags.push('<span class="dk-tag">' + esc(tr('dk.role.vorhand', {}, 'Vorhand')) + '</span>');
      if (pt) tags.push('<span class="dk-tag ' + pt + '">' + esc(s.ansVon[p.id] ? ansageName(pt, s.ansVon[p.id]) : parteiName(pt)) + '</span>');
      if (s.stufe === 'vorbehalt' && s.vb[p.id]) tags.push('<span class="dk-tag">' + esc(s.vb[p.id] === 'gesund' ? tr('dk.vb.gesund', {}, 'gesund') : tr('dk.vb.vorbehalt', {}, 'Vorbehalt')) + '</span>');
      if (s.re.length === 1 && s.re[0] === p.id && s.spiel && s.spiel.typ === 'solo') tags.push('<span class="dk-tag re">' + esc(tr('dk.role.solist', {}, 'Solist')) + '</span>');
      if (s.schweine === p.id) tags.push('<span class="dk-tag">🐷</span>');
      if (s.stufe === 'stiche' || s.stufe === 'abrechnung') tags.push('<span class="dk-tag">' + esc(tr('dk.tricks', { n: s.stichZahl[p.id] }, s.stichZahl[p.id] + ' Stiche')) + '</span>');
      if (!p.bot && !anwesend[p.id] && raum.kit && p.id !== ich) tags.push('<span class="dk-tag weg">' + esc(tr('dk.away', {}, 'getrennt')) + '</span>');
      return '<div class="' + cls + '"><div class="row1"><span class="dk-pl-name">' + esc(p.name) + (p.id === ich ? ' • ' + esc(tr('dk.you', {}, 'Du')) : '') + '</span>'
        + '<span class="dk-pl-pkt">' + esc(p.punkte) + '</span></div><div class="row2">' + tags.join('') + '</div></div>';
    }).join('');
  }

  function kopfzeile(st, ich) {
    var s = st.s, teile = [esc(tr('dk.gameNo', { n: st.nr, max: st.regeln.spiele }, 'Spiel ' + st.nr + '/' + st.regeln.spiele))];
    if (s.bock) teile.push('<b class="dk-bock">' + esc(s.bock > 1 ? tr('dk.bockN', { n: Math.pow(2, s.bock) }, 'Bock ×' + Math.pow(2, s.bock)) : tr('dk.bock', {}, 'Bock')) + '</b>');
    if (s.spiel) {
      var t = spielName(st, s.spiel, ich, s.stufe === 'abrechnung');
      if (s.spiel.typ === 'solo' || s.spiel.typ === 'hochzeit' || s.spiel.typ === 'armut') t += ': ' + nameVon(st, s.re[0]);
      teile.push('<b>' + esc(t) + '</b>');
      if (s.spiel.typ === 'hochzeit' && s.hochzeit.klaer == null) teile.push(esc(tr('dk.hz.suche', {}, 'Partner gesucht (erster fremder Stich)')));
      if (s.spiel.schweine) teile.push('🐷 ' + esc(tr('dk.schweine', {}, 'Schweine')));
      if (s.ans.re) teile.push('<b class="dk-ans re">' + esc(ansageName('re', s.ans.re)) + '</b>');
      if (s.ans.kontra) teile.push('<b class="dk-ans kontra">' + esc(ansageName('kontra', s.ans.kontra)) + '</b>');
    }
    return teile.join(' · ');
  }
  function renderBanner(st, ich) {
    var s = st.s, html = '<div class="dk-status">' + kopfzeile(st, ich) + '</div>';
    if (s.hinweis && s.stufe === 'vorbehalt') {
      var h = s.hinweis;
      html += '<div class="dk-status">' + esc(h.typ === 'schmeissen' ? tr('dk.hint.schmeissen', { name: nameVon(st, h.id), grund: tr('dk.grund.' + h.grund, {}, h.grund) }, '')
        : tr('dk.hint.armutKeiner', { name: nameVon(st, h.id) }, '')) + '</div>';
    }
    if (s.stufe === 'abrechnung') html += ergebnisHtml(st, ich);
    $('banner').innerHTML = html;
  }
  function miniKarte(k) { var f = R.farbe(k); return '<span class="dk-mini f-' + f + '">' + esc(rangTxt(R.rang(k))) + SYM[f] + '</span>'; }

  function zeileText(z) {
    var p = z.x ? parteiName(z.x) + ': ' : '';
    return p + tr('dk.pt.' + z.k, {}, z.k);
  }
  function ergebnisHtml(st, ich) {
    var s = st.s, e = s.ergebnis; if (!e) return '';
    var z = [], namen = function (ids) { return ids.map(function (id) { return nameVon(st, id); }).join(' & '); };
    var titel = e.sieger ? tr('dk.res.wins', { partei: parteiName(e.sieger), namen: namen(e.sieger === 're' ? e.re : e.ko) }, '') : tr('dk.res.none', {}, 'Keine Partei hat ihr Ziel erreicht.');
    z.push('<b>' + esc(titel) + '</b>');
    z.push(esc(tr('dk.res.augen', { re: e.reA, ko: e.koA }, 'Re ' + e.reA + ' : ' + e.koA + ' Kontra')) + ' · ' + esc(spielName(st, e.spiel, ich, true)));
    // Punktzeilen gruppiert nach Partei
    ['re', 'kontra'].forEach(function (p) {
      var l = e.zeilen.filter(function (x) { return x.p === p; });
      if (!l.length) return;
      var sum = 0; l.forEach(function (x) { sum += x.n; });
      z.push('<span class="dk-zeilen"><b class="dk-ans ' + p + '">' + esc(parteiName(p)) + ' ' + sum + '</b> ' + esc(l.map(function (x) { return zeileText(x) + (x.n > 1 ? ' ' + x.n : ''); }).join(' · ')) + '</span>');
    });
    z.push(esc(tr('dk.res.value', { n: Math.abs(e.V) }, 'Spielwert ' + Math.abs(e.V))) + (e.mult > 1 ? ' · ' + esc(tr('dk.bockN', { n: e.mult }, 'Bock ×' + e.mult)) : '')
      + (e.solo ? ' · ' + esc(tr('dk.res.solo3', {}, 'Solo ×3')) : ''));
    z.push(st.spieler.map(function (p) {
      var d = e.punkte[p.id] || 0;
      return '<span class="dk-delta ' + (d > 0 ? 'plus' : d < 0 ? 'minus' : '') + '">' + esc(p.name) + ' ' + (d > 0 ? '+' : '') + d + '</span>';
    }).join(' '));
    if (e.bockNeu) z.push('<span class="dk-bock">' + esc(tr('dk.res.bockNew', {}, 'Neue Bockrunde!')) + '</span>');
    return '<div class="dk-ergebnis">' + z.map(function (x) { return '<div>' + x + '</div>'; }).join('') + '</div>';
  }

  /* ── Aktionsleiste ───────────────────────────────────────────────────────── */
  function btn(label, cls, fn, dis) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'dk-btn ' + (cls || ''); b.innerHTML = label;
    if (dis) b.disabled = true; else b.onclick = fn;
    return b;
  }
  function hint(html) { var d = document.createElement('div'); d.className = 'dk-hint'; d.innerHTML = html; return d; }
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
      case 'vorbehalt': {
        if (!binDran) { nodes.push(hint(esc(tr('dk.wait.vorbehalt', { name: wer }, wer + ' …')))); break; }
        var m = R.vorbehalteFuer(st, ich);
        var zweiDamen = m.indexOf('hochzeit') >= 0;
        nodes.push(hint(esc(tr(zweiDamen ? 'dk.vbQ.zwei' : 'dk.vbQ', {}, 'Gesund oder Vorbehalt?'))));
        nodes.push(btn(esc(tr('dk.vb.gesund', {}, 'Gesund')), 'prim', function () { zug({ t: 'vorbehalt', wahl: 'gesund' }); }));
        if (zweiDamen) nodes.push(btn('💍 ' + esc(tr('dk.game.hochzeit', {}, 'Hochzeit')), '', function () { zug({ t: 'vorbehalt', wahl: 'hochzeit' }); }));
        if (m.indexOf('armut') >= 0) nodes.push(btn(esc(tr('dk.game.armut', {}, 'Armut')), '', function () { zug({ t: 'vorbehalt', wahl: 'armut' }); }));
        if (m.indexOf('schmeissen') >= 0) nodes.push(btn(esc(tr('dk.vb.schmeissen', {}, 'Schmeißen')), '', function () { zug({ t: 'vorbehalt', wahl: 'schmeissen' }); }));
        if (m.indexOf('solo') >= 0) {
          var reihe = document.createElement('div'); reihe.className = 'dk-reihe';
          var sel = document.createElement('select'); sel.className = 'dk-sel'; sel.setAttribute('aria-label', tr('dk.solo.waehle', {}, 'Solo wählen'));
          sel.innerHTML = R.SOLI.map(function (a) { return '<option value="' + a + '"' + (a === ui.solo ? ' selected' : '') + '>' + esc(soloName(a)) + '</option>'; }).join('');
          sel.onchange = function () { ui.solo = sel.value; ui.soloVorschau = true; renderHand(raum.kit.state, me()); };
          reihe.appendChild(sel);
          reihe.appendChild(btn(esc(tr('dk.solo.spielen', {}, 'Solo spielen')), '', function () { zug({ t: 'vorbehalt', wahl: 'solo', art: ui.solo }); }));
          nodes.push(reihe);
        }
        break;
      }
      case 'armut': {
        var a = s.armut;
        if (!binDran) { nodes.push(hint(esc(tr('dk.wait.armut', { arm: nameVon(st, a.von), n: a.karten.length, name: wer }, '')))); break; }
        nodes.push(hint(esc(tr('dk.armutQ', { name: nameVon(st, a.von), n: a.karten.length }, ''))));
        nodes.push(btn(esc(tr('dk.armut.ja', {}, 'Mitnehmen')), 'prim', function () { zug({ t: 'armut', nehmen: true }); }));
        nodes.push(btn(esc(tr('dk.armut.nein', {}, 'Nein danke')), '', function () { zug({ t: 'armut', nehmen: false }); }));
        break;
      }
      case 'armutZurueck': {
        var n = s.armut.karten.length;
        if (!binDran) { nodes.push(hint(esc(tr('dk.wait.zurueck', { name: wer, n: n }, '')))); break; }
        nodes.push(hint(esc(tr('dk.zurueckQ', { n: n, k: ui.auswahl.length }, ''))));
        nodes.push(btn(esc(tr('dk.zurueck', {}, 'Zurückgeben')), 'prim', function () { zug({ t: 'zurueck', karten: ui.auswahl.slice() }); ui.auswahl = []; }, ui.auswahl.length !== n));
        break;
      }
      case 'stiche': {
        if (s.stich.length === 4) nodes.push(hint(esc(tr('dk.trickTo', { name: nameVon(st, s.stichSieger) }, ''))));
        else if (binDran) nodes.push(hint('<b>' + esc(tr('dk.yourTurn', {}, 'Du bist dran')) + '</b>' + (s.stich.length ? '' : ' – ' + esc(tr('dk.lead', {}, 'spiel aus')))));
        else nodes.push(hint(esc(tr('dk.turnOf', { name: wer }, wer + ' ist dran'))));
        var al = R.ansagenFuer(st, ich);
        if (al.length) {
          var p = R.partei(s, ich), L = al[0];
          nodes.push(btn(esc(ansageName(p, L)) + (L === 1 ? '!' : ''), 'ansage ' + p, function () { zug({ t: 'ansage', stufe: L }); }));
        }
        break;
      }
      case 'abrechnung': {
        var fertig = s.weiter[ich] || s.weiter._alle, mitspieler = s.aktiv.indexOf(ich) >= 0;
        var letztes = st.nr >= st.regeln.spiele;
        if (!fertig && mitspieler) nodes.push(btn(esc(letztes ? tr('dk.toResult', {}, 'Zum Endstand') : tr('dk.next', {}, 'Nächstes Spiel')), 'prim', function () { zug({ t: 'weiter' }); }));
        else {
          var offen = st.spieler.filter(function (q) { return !q.bot && !s.weiter[q.id]; }).map(function (q) { return q.name; });
          nodes.push(hint(esc(tr('dk.waitNext', { namen: offen.join(', ') }, ''))));
          if (istHost() && offen.length) nodes.push(btn(esc(tr('dk.nextAll', {}, 'Trotzdem weiter')), '', function () { var kit = raum.kit; kit.setState(R.reduce(kit.state, { t: 'weiter', alle: true }, 'host')); }));
        }
        break;
      }
    }
    setAktionen(nodes);
  }

  /* ── Eigene Hand (BFKartenHand) ──────────────────────────────────────────── */
  var handUI = null;
  function aktSt() { return raum.kit ? raum.kit.state : null; }
  function ensureHand() {
    if (handUI || !window.BFKartenHand) return handUI;
    var tisch = document.querySelector('#gameScreen .table-wrap'); if (!tisch) return null;
    handUI = BFKartenHand.create({
      tisch: tisch, faecher: { grad: 3.4, gesamt: 42, bogen: 1.1 }, breite: 'clamp(40px, 9.6vw, 80px)',
      id: function (k) { return k.id; },
      inhalt: function (k) {
        var f = R.farbe(k.id), r = rangTxt(R.rang(k.id));
        return '<span class="dk-eck">' + esc(r) + '<br>' + SYM[f] + '</span><span class="dk-mitte">' + (/[0-9]/.test(r) ? SYM[f] : esc(r)) + '</span>';
      },
      klasse: function (k) { return 'dk f-' + R.farbe(k.id) + (k.neu ? ' neu' : '') + (k.trumpf ? ' trumpf' : ''); },
      titel: function (k) { return farbName(R.farbe(k.id)) + ' ' + rangTxt(R.rang(k.id)); },
      ok: function (k) { return handOk(k.id); },
      sel: function (k) { return ui.auswahl.indexOf(k.id) >= 0; },
      aus: function (k) { var st = aktSt(); return !!(st && istSpiel(st) && st.s.stufe === 'stiche' && st.s.dran === me() && !handOk(k.id)); },
      tippen: function (id) { tippeKarte(id); },
      von: function () { return window.Doko3D && window.Doko3D.mitteScreen ? window.Doko3D.mitteScreen() : null; },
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
    return s.stufe === 'stiche' && s.dran === ich && s.stich.length < 4 && !!s.haende[ich] && R.erlaubt(s.haende[ich], s.stich, s.spiel).indexOf(id) >= 0;
  }
  function waehlModus(st, ich) {
    var s = st.s;
    if (s.stufe === 'armutZurueck' && s.dran === ich) return { n: s.armut.karten.length };
    return null;
  }
  function handOk(id) {
    var st = aktSt(), ich = me(); if (!istSpiel(st)) return false;
    if (waehlModus(st, ich)) return true;
    return spielbar(id);
  }
  function tippeKarte(id) {
    var st = aktSt(), ich = me(); if (!istSpiel(st)) return;
    var m = waehlModus(st, ich);
    if (m) {
      var i = ui.auswahl.indexOf(id);
      if (i >= 0) ui.auswahl.splice(i, 1);
      else { if (ui.auswahl.length >= m.n) ui.auswahl.shift(); ui.auswahl.push(id); }
      render(st);
      return;
    }
    if (spielbar(id)) zug({ t: 'karte', karte: id });
  }
  // Nach welcher Trumpfordnung die Hand sortiert wird (im Vorbehalt: Vorschau des gewählten Solos).
  function handSpiel(st, ich) {
    var s = st.s;
    if (s.spiel) return s.spiel;
    if (s.stufe === 'vorbehalt' && s.dran === ich && st.regeln.soli && ui.soloVorschau) return { typ: 'solo', art: ui.solo };
    return { typ: 'normal', schweine: st.regeln.schweine && (s.haende[ich] || []).filter(function (k) { return R.basis(k) === 'dA'; }).length === 2 };
  }
  function renderHand(st, ich) {
    var H = ensureHand(); if (!H || !istSpiel(st)) return;
    var s = st.s, karten = s.haende[ich] ? s.haende[ich].slice() : [], g = handSpiel(st, ich);
    var neu = {};
    if (s.stufe === 'armutZurueck' && s.armut.nehmer === ich) s.armut.karten.forEach(function (k) { neu[k] = 1; });
    H.setzen(R.sortiere(karten, g).map(function (k) { return { id: k, neu: !!neu[k], trumpf: R.istTrumpf(k, g) }; }));
  }

  // Ohne 3D: Stich als HTML in der Tischmitte.
  function renderStich2D(st) {
    var el = $('stich2d'); if (!el) return;
    if (window.Doko3D) { el.innerHTML = ''; return; }
    el.innerHTML = st.s.stich.map(function (x) { return '<div class="dk-st"><small>' + esc(nameVon(st, x.id)) + '</small>' + miniKarte(x.karte) + '</div>'; }).join('');
  }

  /* ── Ausklapp-Inhalte: Spielliste, letzter Stich, Verlauf, Regeln ───────── */
  function renderListe(st) {
    var ich = me();
    var kopf = '<tr><th>#</th><th>' + esc(tr('dk.list.game', {}, 'Spiel')) + '</th>' + st.spieler.map(function (p) { return '<th>' + esc(p.name) + '</th>'; }).join('') + '</tr>';
    var zeilen = st.liste.map(function (z) {
      var t = spielName(st, z.spiel, ich, true) + ' · ' + (z.sieger ? parteiName(z.sieger) + ' ' + Math.abs(z.V) : '0') + ' (' + z.reA + ')';
      if (z.bock) t += ' · B' + (z.bock > 1 ? '×' + Math.pow(2, z.bock) : '');
      return '<tr><td>' + z.nr + '</td><td>' + esc(t) + '</td>' + st.spieler.map(function (p, i) {
        var d = z.punkte[p.id];
        return '<td' + (z.re.indexOf(p.id) >= 0 ? ' class="re"' : '') + '>' + (d ? '<small class="' + (d > 0 ? 'plus' : 'minus') + '">' + (d > 0 ? '+' : '') + d + '</small><br>' : '') + z.stand[i] + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var summe = '<tr class="summe"><td></td><td>Σ</td>' + st.spieler.map(function (p) { return '<td><b>' + p.punkte + '</b><br><small>' + p.gew + '/' + p.verl + '</small></td>'; }).join('') + '</tr>';
    var bock = st.sonder && st.sonder.some(function (x) { return x && x.bock; }) ? '<p class="muted">' + esc(tr('dk.list.pending', { n: st.sonder.filter(function (x) { return x && x.bock; }).length }, '')) + '</p>' : '';
    $('liste').innerHTML = '<table class="dk-liste">' + kopf + zeilen + summe + '</table>' + bock;
  }
  function renderLetzter(st) {
    var l = st.s.letzter;
    $('letzterStich').innerHTML = l ? ('<p>' + esc(tr('dk.lastTo', { name: nameVon(st, l.sieger), n: R.summeAugen(l.karten.map(function (x) { return x.karte; })) }, '')) + '</p><div class="dk-ls">'
      + l.karten.map(function (x) { return '<div class="dk-st"><small>' + esc(nameVon(st, x.id)) + '</small>' + miniKarte(x.karte) + '</div>'; }).join('') + '</div>')
      : '<p class="muted">—</p>';
  }
  function logText(st, e) {
    var n = function (id) { return nameVon(st, id); };
    switch (e.typ) {
      case 'neu': return tr('dk.log.new', { nr: e.nr, name: n(e.geber) }, '');
      case 'vorbehalt': return tr(e.vb ? 'dk.log.vorbehalt' : 'dk.log.gesund', { name: n(e.id) }, '');
      case 'solo': return tr('dk.log.solo', { name: n(e.id), solo: soloName(e.art) }, '');
      case 'hochzeit': return tr('dk.log.hochzeit', { name: n(e.id) }, '');
      case 'partner': return tr('dk.log.partner', { name: n(e.id) }, '');
      case 'hochzeitAllein': return tr('dk.log.hochzeitAllein', { name: n(e.id) }, '');
      case 'armut': return tr('dk.log.armut', { name: n(e.id), n: e.n }, '');
      case 'armutNimmt': return tr('dk.log.armutNimmt', { name: n(e.id) }, '');
      case 'armutNein': return tr('dk.log.armutNein', { name: n(e.id) }, '');
      case 'armutKeiner': return tr('dk.log.armutKeiner', {}, '');
      case 'zurueck': return tr('dk.log.zurueck', { name: n(e.id), n: e.n, t: e.t }, '');
      case 'schmeissen': return tr('dk.log.schmeissen', { name: n(e.id), grund: tr('dk.grund.' + e.grund, {}, e.grund) }, '');
      case 'schweine': return tr('dk.log.schweine', { name: n(e.id) }, '');
      case 'ansage': return tr('dk.log.ansage', { name: n(e.id), ans: ansageName(e.p, e.stufe) }, '');
      case 'ende': return e.sieger ? tr('dk.log.ende', { partei: parteiName(e.sieger), n: Math.abs(e.V), augen: e.reA }, '') : tr('dk.res.none', {}, '');
      default: return null;
    }
  }
  function renderVerlauf(st) {
    var log = st.log || [], out = [];
    for (var i = log.length - 1; i >= 0 && out.length < 50; i--) { var t = logText(st, log[i]); if (t) out.push(t); }
    $('verlauf').innerHTML = out.map(function (t) { return '<div class="dk-vl">' + esc(t) + '</div>'; }).join('') || '<p class="muted">—</p>';
  }
  function aktiveRegelnHtml(r) {
    var an = REGELN.filter(function (x) { return r && r[x.id]; }).map(function (x) { return '<li><b>' + esc(tr('dk.opt.' + x.id, {}, x.id)) + '</b><br><small class="muted">' + esc(tr('dk.opt.' + x.id + '.info', {}, '')) + '</small></li>'; });
    return '<p>' + esc(tr('dk.rulesActive', { n: r ? r.spiele : 12 }, '')) + '</p>' + (an.length ? '<ul>' + an.join('') + '</ul>' : '<p class="muted">' + esc(tr('dk.rulesNone', {}, '')) + '</p>');
  }
  function regelnHtml() { return tr('dk.rulesHtml', {}, '<h2>Doppelkopf</h2>'); }

  /* ── Ausklapp-Leiste (Regel 11) ──────────────────────────────────────────── */
  var klapp = window.BFKlapp && BFKlapp.leiste($('klappLeiste'), { eintraege: [
    { id: 'liste', symbol: '📋', titel: { key: 'dk.list.title', fallback: 'Spielliste' }, inhalt: $('liste'), wann: 'immer' },
    { id: 'letzter', symbol: '🂠', titel: { key: 'dk.lastTrick', fallback: 'Letzter Stich' }, inhalt: $('letzterStich'), wann: 'immer' },
    { id: 'verlauf', symbol: '📜', titel: { key: 'dk.log.title', fallback: 'Verlauf' }, inhalt: $('verlauf'), wann: 'immer' },
    { id: 'regeln', symbol: '⚙️', titel: { key: 'dk.rulesTitle', fallback: 'Sonderregeln' }, inhalt: $('regelnAktiv'), wann: 'immer' },
    { id: 'raum', symbol: '🏠', titel: function () { return tr('dk.room', {}, 'Raum') + ' ' + ($('roomOut').textContent || ''); }, inhalt: document.querySelector('.dk-side-raum'), wann: 'immer' }
  ] });

  /* ── Spielansicht wie Durak (Regel 12) + Vollbild (Regel 13) ─────────────── */
  if (window.BFAnsicht) BFAnsicht.create({
    kopf: document.querySelector('.app > .top'), buehne: $('gameScreen'), tisch: document.querySelector('#gameScreen .table-wrap'),
    werkzeuge: [$('fsBtn')], spieler: $('playersList'), oben: [$('banner')], unten: [{ el: $('actionBar'), frei: true }]
  });
  window.BFVollbild && BFVollbild.init({ knoepfe: [$('fsBtn')], wechsel: function (on) {
    var b = $('fsBtn'), k = on ? 'dk.fullscreenExit' : 'dk.fullscreen', t = tr(k, {}, on ? 'Vollbild beenden' : 'Vollbild');
    b.textContent = on ? '✕' : '⛶'; b.dataset.i18nTitle = k; b.dataset.i18nAria = k; b.title = t; b.setAttribute('aria-label', t);
  } });

  window.addEventListener('doko3d-ready', function () { if (raum.kit) render(raum.kit.state); });
  window.addEventListener('brettspiele-language-change', function () { if (raum.kit) render(raum.kit.state); });
  window.DokoUI = { render: function () { if (raum.kit) render(raum.kit.state); }, stand: function () { return raum.kit ? raum.kit.state : null; } };
})();
