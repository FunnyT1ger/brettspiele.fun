/* Aegis — Simulation (ohne DOM, ohne three.js).

   Läuft beim Gastgeber im festen Takt (regeln.tick, 10 Hz). Der Stand `st` ist
   reines JSON: Zufall (eigener Generator im Stand), Mana, Schaden, Wellen, Leben,
   Echos, Sabotage und Bots werden nur hier berechnet. Gäste schicken Aktionen, der
   Gastgeber wendet sie mit aktion() an. Alles, was die Darstellung zeigen soll
   (Schüsse, Tode, Verschmelzen, Flüge …), landet als Ereignis in st.ev — die
   Darstellung leert die Liste.

   cfg = { regeln, einheiten, gegner, wellen } aus daten/*.json.
   Rastergröße je Partie: AegisSim.cfgFuer(cfg, st) (st.raster überschreibt regeln.raster).
   Läuft auch in Node (Balance-Tests). */
(function (g) {
  "use strict";

  // ---------- Zufall (mulberry32, Zustand im Stand → deterministisch) ----------
  function zufall(st) {
    var t = (st.rng = (st.rng + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function wahl(st, liste) { return liste[Math.floor(zufall(st) * liste.length)]; }

  // Partie-eigene Konfiguration (Rastergröße), zwischengespeichert
  var cfgCache = [];
  function cfgFuer(cfg, st) {
    var r = st && st.raster;
    if (!r) return cfg;
    var key = r.spalten + "x" + r.zeilen;
    for (var i = 0; i < cfgCache.length; i++) if (cfgCache[i].basis === cfg && cfgCache[i].key === key) return cfgCache[i].cfg;
    var regeln = Object.assign({}, cfg.regeln, { raster: Object.assign({}, cfg.regeln.raster, { spalten: r.spalten, zeilen: r.zeilen }) });
    var neu = Object.assign({}, cfg, { regeln: regeln });
    delete neu._pfad;
    cfgCache.push({ basis: cfg, key: key, cfg: neu });
    if (cfgCache.length > 8) cfgCache.shift();
    return neu;
  }

  // ---------- Geometrie: Raster und Pfad (Insel-lokal, x quer, z nach außen) ----------
  function raster(cfg) {
    var r = cfg.regeln.raster;
    return { C: r.spalten, Z: r.zeilen, S: r.feld, n: r.spalten * r.zeilen };
  }
  function feldPos(cfg, f) {
    var R = raster(cfg), c = f % R.C, z = Math.floor(f / R.C);
    return [(c - (R.C - 1) / 2) * R.S, (z - (R.Z - 1) / 2) * R.S];
  }
  // U-förmiger Pfad: links nach innen, oben quer, rechts wieder nach außen zum Tor.
  function pfad(cfg) {
    if (cfg._pfad) return cfg._pfad;
    var R = raster(cfg), m = cfg.regeln.raster.pfadAbstand;
    var hw = R.C * R.S / 2, hd = R.Z * R.S / 2;
    var x0 = -hw - m, x1 = hw + m, zi = -hd - m, za = hd + 0.7;
    var pts = [[x0, za], [x0, zi], [x1, zi], [x1, za]], seg = [], L = 0;
    for (var i = 1; i < pts.length; i++) {
      var d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      seg.push(d); L += d;
    }
    cfg._pfad = { pts: pts, seg: seg, L: L };
    return cfg._pfad;
  }
  // → [x, z, Richtung x, Richtung z]
  function pfadPos(cfg, s) {
    var P = pfad(cfg), i = 0;
    s = Math.max(0, Math.min(P.L, s));
    while (i < P.seg.length - 1 && s > P.seg[i]) { s -= P.seg[i]; i++; }
    var a = P.pts[i], b = P.pts[i + 1], k = P.seg[i] ? s / P.seg[i] : 0;
    var dx = (b[0] - a[0]) / (P.seg[i] || 1), dz = (b[1] - a[1]) / (P.seg[i] || 1);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, dx, dz];
  }
  function abstand2(cfg, g1, p) { var q = pfadPos(cfg, g1.s), dx = q[0] - p[0], dz = q[1] - p[1]; return dx * dx + dz * dz; }

  // ---------- Werte ----------
  function tempoCfg(cfg, st) { var T = cfg.regeln.tempo; return T[st.tempo] || T.normal; }
  function wellenHp(cfg, st, nr) {
    var ein = cfg.wellen.einstieg || [], f = nr - 1 < ein.length ? ein[Math.max(0, nr - 1)] : 1;   // sanfter Einstieg
    return cfg.wellen.basisHp * Math.pow(cfg.wellen.hpWachstum, Math.max(0, nr - 1)) * tempoCfg(cfg, st).hp * f;
  }
  function stufeMult(cfg, ins, t) { return cfg.regeln.verstaerken.schaden[(ins.stufen[t] || 1) - 1]; }
  function schadenVon(cfg, ins, e, st) {
    var d = cfg.einheiten[e.t], R = cfg.regeln, w = 1;
    if (d.wachstum && st) w = 1 + d.wachstum * Math.max(0, st.welle.nr - (e.w0 || 0));
    return d.schaden * R.rangSchaden[e.r - 1] * stufeMult(cfg, ins, e.t) * w;
  }
  function kosten(cfg, ins) { var b = cfg.regeln.beschwoeren; return b.kosten + b.anstieg * ins.n; }
  function stufeKosten(cfg, ins, typ) {
    var l = ins.stufen[typ] || 1, k = cfg.regeln.verstaerken.kosten;
    return l - 1 < k.length ? k[l - 1] : null;
  }
  function nachbarn(cfg, f) {
    var R = raster(cfg), c = f % R.C, z = Math.floor(f / R.C), n = [];
    if (c > 0) n.push(f - 1); if (c < R.C - 1) n.push(f + 1);
    if (z > 0) n.push(f - R.C); if (z < R.Z - 1) n.push(f + R.C);
    return n;
  }
  // Dürfen a und b verschmelzen? Formwandler passt auf jede Einheit gleichen Rangs.
  function kannVerschmelzen(cfg, a, b) {
    if (!a || !b || a.r !== b.r || a.r >= cfg.regeln.rangMax) return false;
    return a.t === b.t || !!(cfg.einheiten[a.t].wandler || cfg.einheiten[b.t].wandler);
  }
  function feinde(st, i) {
    var t = st.inseln[i].team;
    return st.inseln.filter(function (x, k) { return k !== i && !x.aus && (st.modus === "ffa" || x.team !== t); });
  }

  // ---------- Neuer Stand ----------
  // o = { seed, tempo, leben, startMana, modus: "solo"|"koop"|"ffa"|"team", raster: {spalten, zeilen},
  //       echo, echoZiel: "naechster"|"zufall"|"meiste", sabotage,
  //       spieler: [{ id, name, figur, bot: 0|1|2|3, team, deck }] }
  function neu(cfg, o) {
    var R = cfg.regeln, rr = o.raster || R.raster;
    var st = {
      v: 2, tick: 0, rng: (o.seed | 0) || 1, tempo: o.tempo || "normal", nid: 1,
      modus: o.modus || "solo", echo: !!o.echo, echoZiel: o.echoZiel || "naechster", sabotage: !!o.sabotage,
      raster: { spalten: rr.spalten, zeilen: rr.zeilen },
      welle: { nr: 0, rest: R.ersteWelleNach, queue: [], boss: 0 },
      inseln: [], gegner: [], flug: [], treffer: [], ev: [], ende: 0, sieger: null
    };
    var c2 = cfgFuer(cfg, st), n = raster(c2).n;
    (o.spieler || []).forEach(function (p, i) {
      var deck = (p.deck || []).filter(function (t) { return cfg.einheiten[t] && cfg.einheiten[t].aktiv; });
      if (!deck.length) deck = R.decks.ausgewogen.slice();
      var stufen = {};
      deck.forEach(function (t) { stufen[t] = 1; });
      st.inseln.push({
        id: p.id, name: p.name, figur: p.figur || null, bot: p.bot || 0, nr: i,
        team: p.team != null ? p.team : (st.modus === "koop" || st.modus === "solo" ? 0 : i),
        leben: o.leben || R.leben, lebenMax: o.leben || R.leben, mana: o.startMana != null ? o.startMana : R.startMana,
        n: 0, deck: deck, stufen: stufen, felder: new Array(n).fill(null), aus: 0, kills: 0, welle: 0,
        echoZ: 0, sabCd: 0, schutz: 0, gabeW: -1, gabeEW: -1, vt: 0
      });
    });
    return st;
  }

  // ---------- Aktionen (nur Gastgeber) ----------
  // { t: "b" } beschwören · { t: "m", von, nach } verschmelzen · { t: "s", typ } verstärken
  // { t: "sab", art, ziel } Sabotage (ziel = Inselindex) · { t: "gabe", ziel } Mana an Partner
  // { t: "gabeE", f, ziel } Einheit an Partner
  function aktion(st, cfg, i, op) {
    cfg = cfgFuer(cfg, st);
    var ins = st.inseln[i], R = cfg.regeln;
    if (!ins || ins.aus || st.ende || !op) return false;
    if (op.t === "b") {
      var k = kosten(cfg, ins), frei = [];
      ins.felder.forEach(function (e, f) { if (!e) frei.push(f); });
      if (!frei.length || ins.mana < k) return false;
      ins.mana -= k; ins.n++;
      var f = wahl(st, frei), typ = wahl(st, ins.deck);
      ins.felder[f] = { u: st.nid++, t: typ, r: 1, cd: Math.floor(zufall(st) * 5), st: 0, w0: st.welle.nr };
      st.ev.push({ t: "neu", i: i, f: f });
      return true;
    }
    if (op.t === "m") {
      var a = ins.felder[op.von], b = ins.felder[op.nach];
      if (op.von === op.nach || !kannVerschmelzen(cfg, a, b)) return false;
      var neuTyp;
      if (a.t === b.t) neuTyp = wahl(st, ins.deck);
      else neuTyp = cfg.einheiten[a.t].wandler ? b.t : a.t;   // Formwandler wird zur Kopie
      ins.felder[op.von] = null;
      ins.felder[op.nach] = { u: st.nid++, t: neuTyp, r: b.r + 1, cd: 2, st: 0, w0: st.welle.nr };
      st.ev.push({ t: "merge", i: i, f: op.nach, von: op.von, r: b.r + 1 });
      return true;
    }
    if (op.t === "s") {
      var sk = stufeKosten(cfg, ins, op.typ);
      if (sk == null || ins.deck.indexOf(op.typ) < 0 || ins.mana < sk) return false;
      ins.mana -= sk; ins.stufen[op.typ]++;
      st.ev.push({ t: "stufe", i: i, typ: op.typ, l: ins.stufen[op.typ] });
      return true;
    }
    if (op.t === "sab") {
      var S = R.sabotage, A = S && S.arten[op.art], z = st.inseln[op.ziel];
      if (!st.sabotage || !A || !z || z.aus || op.ziel === i) return false;
      if (st.modus !== "ffa" && z.team === ins.team) return false;
      if (ins.sabCd > st.tick || z.schutz > st.tick || ins.mana < A.kosten) return false;
      ins.mana -= A.kosten;
      ins.sabCd = st.tick + Math.round(S.abklingzeit / R.tick);
      z.schutz = st.tick + Math.round(S.schutz / R.tick);
      var hp = wellenHp(cfg, st, Math.max(1, st.welle.nr)) * A.hp * (cfg.gegner[A.typ].hp || 1);
      var ankunft = st.tick + Math.round(S.flug / R.tick);
      for (var q = 0; q < A.anzahl; q++) st.flug.push({ at: ankunft + q * 4, von: i, nach: op.ziel, t: A.typ, b: 0, hp: hp, e: 2 });
      st.ev.push({ t: "flug", von: i, nach: op.ziel, typ: A.typ, n: A.anzahl, d: S.flug, sab: op.art });
      return true;
    }
    if (op.t === "gabe" || op.t === "gabeE") {
      var p = st.inseln[op.ziel];
      if (st.modus !== "team" || !p || p.aus || op.ziel === i || p.team !== ins.team) return false;
      if (op.t === "gabe") {
        var m = R.team.manaGabe;
        if (ins.gabeW === st.welle.nr || ins.mana < m) return false;
        ins.mana -= m; p.mana += m; ins.gabeW = st.welle.nr;
        st.ev.push({ t: "gabe", von: i, nach: op.ziel, m: m });
        return true;
      }
      var e = ins.felder[op.f], frei2 = [];
      p.felder.forEach(function (x, f2) { if (!x) frei2.push(f2); });
      if (!e || !frei2.length || ins.gabeEW === st.welle.nr) return false;
      // Unbekannter Typ beim Partner: Stufe 1, damit Verstärken passt
      if (p.stufen[e.t] == null) p.stufen[e.t] = 1;
      var ziel = wahl(st, frei2);
      ins.felder[op.f] = null; p.felder[ziel] = e; ins.gabeEW = st.welle.nr;
      st.ev.push({ t: "gabeE", von: i, nach: op.ziel, f: op.f, f2: ziel, r: e.r, typ: e.t });
      return true;
    }
    return false;
  }

  // ---------- Wellen ----------
  function naechsteWelle(st, cfg) {
    var W = cfg.wellen, R = cfg.regeln, T = tempoCfg(cfg, st), dt = R.tick;
    var nr = ++st.welle.nr, hp = wellenHp(cfg, st, nr), q = [];
    var lebend = st.inseln.filter(function (x) { return !x.aus; });
    if (nr > 1) lebend.forEach(function (ins) { ins.mana += Math.round(R.welleBonus.basis + R.welleBonus.proWelle * (nr - 1)); });
    lebend.forEach(function (ins) { ins.welle = nr; });
    var anzahl = Math.min(W.anzahl.max, Math.round((W.anzahl.basis + W.anzahl.proWelle * (nr - 1)) * T.anzahl));
    var boss = null;
    if (W.bossAlle && nr % W.bossAlle === 0) {
      var k = nr / W.bossAlle - 1, id = W.bosse[k % W.bosse.length], zyklus = Math.floor(k / W.bosse.length);
      var B = cfg.gegner.bosse[id], bhp = hp * B.hp * (1 + zyklus * 0.6) * (W.bossWachstum || 1);
      boss = id;
      if (st.modus === "koop" && lebend.length > 1) {
        // Koop: EIN Boss wandert von Festung zu Festung
        var start = lebend[k % lebend.length];
        q.push({ at: st.tick + Math.round(2.5 / dt), t: id, b: 1, hp: bhp * (1 + R.koop.bossJeSpieler * (lebend.length - 1)), nur: start.nr, wz: 0 });
      } else q.push({ at: st.tick + Math.round(2.5 / dt), t: id, b: 1, hp: bhp });
      anzahl = Math.round(anzahl * W.bossBegleiter);
    }
    var mix = W.mischung[0].typen;
    W.mischung.forEach(function (m) { if (nr >= m.ab) mix = m.typen; });
    var typen = Object.keys(mix), summe = typen.reduce(function (s, t) { return s + mix[t]; }, 0);
    var dauer = T.spawnDauer / dt;
    for (var j = 0; j < anzahl; j++) {
      var x = zufall(st) * summe, typ = typen[0];
      for (var a = 0; a < typen.length; a++) { x -= mix[typen[a]]; if (x <= 0) { typ = typen[a]; break; } }
      var G = cfg.gegner[typ], at = st.tick + Math.round(5 + j * dauer / Math.max(1, anzahl));
      for (var gg = 0; gg < (G.gruppe || 1); gg++) q.push({ at: at + gg * 3, t: typ, b: 0, hp: hp * G.hp });
    }
    st.welle.queue = st.welle.queue.concat(q).sort(function (a, b) { return a.at - b.at; });
    st.welle.rest = T.abstand;
    st.ev.push({ t: "welle", nr: nr, boss: boss });
  }

  function erzeuge(st, cfg, i, e, s) {
    var G = e.b ? cfg.gegner.bosse[e.t] : cfg.gegner[e.t], T = tempoCfg(cfg, st);
    var g1 = {
      id: st.nid++, i: i, t: e.t, b: e.b, hp: e.hp, max: e.hp, s: s || 0, ps: s || 0,
      v: G.tempo * T.lauf, ru: G.ruestung || 0, sl: 0, slT: 0, gi: {}, un: 0, stT: 0, au: 0, fl: 0, flT: 0,
      e: e.e || 0, wz: e.wz || 0,
      ft: e.b && G.faehigkeit ? Math.round(G.faehigkeit.alle / cfg.regeln.tick) : 0
    };
    if (e.koop) g1.koop = 1;
    st.gegner.push(g1);
    if (e.b && !e.e) st.ev.push({ t: "boss", i: i, id: g1.id, typ: e.t, wz: g1.wz });
    return g1;
  }

  // ---------- Schaden ----------
  function treffe(g1, dmg, durch) {
    if (g1.un > 0 || g1.hp <= 0) return 0;
    var d = dmg * (durch ? 1 : 1 - g1.ru) * (1 + (g1.flT > 0 ? g1.fl : 0));
    g1.hp -= d;
    return d;
  }

  function bossFaehigkeit(st, cfg, g1) {
    var F = cfg.gegner.bosse[g1.t].faehigkeit, ins = st.inseln[g1.i], dt = cfg.regeln.tick;
    var besetzt = [];
    ins.felder.forEach(function (e, f) { if (e) besetzt.push(f); });
    if (F.art === "versteinern" && besetzt.length) {
      var f = wahl(st, besetzt);
      ins.felder[f].st = Math.round(F.dauer / dt);
      st.ev.push({ t: "stein", i: g1.i, f: f, von: g1.id });
    } else if (F.art === "nebel") {
      g1.un = Math.round(F.dauer / dt);
      g1.hp = Math.min(g1.max, g1.hp + g1.max * F.heilung);
      st.ev.push({ t: "nebel", i: g1.i, id: g1.id });
    } else if (F.art === "brut") {
      var hp = wellenHp(cfg, st, st.welle.nr) * cfg.gegner.irrlicht.hp * F.hp;
      for (var k = 0; k < F.anzahl; k++) erzeuge(st, cfg, g1.i, { t: "irrlicht", b: 0, hp: hp }, Math.max(0, g1.s - 0.25 * (k + 1)));
      st.ev.push({ t: "brut", i: g1.i, id: g1.id });
    } else if (F.art === "fluch" && besetzt.length) {
      var f2 = wahl(st, besetzt), e = ins.felder[f2];
      if (e.r > 1) e.r--; else ins.felder[f2] = null;
      st.ev.push({ t: "fluch", i: g1.i, f: f2, von: g1.id });
    }
  }

  // Ziel: der vorderste Gegner in Reichweite; einige Einheiten bevorzugen bestimmte Ziele.
  function zielSuchen(st, cfg, i, f, d, e) {
    var p = feldPos(cfg, f), r2 = d.reichweite * d.reichweite, best = null, bestW = -1e9;
    for (var k = 0; k < st.gegner.length; k++) {
      var g1 = st.gegner[k];
      if (g1.i !== i || g1.hp <= 0 || g1.s < (cfg.regeln.zielAb || 0)) continue;   // erst angreifbar, wenn aus dem Portal heraus
      if (abstand2(cfg, g1, p) > r2) continue;
      var w = g1.s;
      if (g1.pend && g1.hp - g1.pend <= 0) w -= 500;   // fällt schon durch Geschosse in der Luft
      if (d.verlangsamen && g1.slT > 0) w -= 100;
      if (d.gift && g1.gi[e.u]) w -= 100;
      if (d.fluch && g1.flT > 0) w -= 100;
      if (d.boss && g1.b) w += 1000;
      if (d.bann && g1.e) w += 1000;
      if (w > bestW) { bestW = w; best = g1; }
    }
    return best;
  }

  function imUmkreis(st, cfg, i, mitte, radius, fn) {
    var zp = pfadPos(cfg, mitte.s), rr = radius * radius;
    for (var k = 0; k < st.gegner.length; k++) {
      var o = st.gegner[k];
      if (o.i !== i || o.hp <= 0) continue;
      if (abstand2(cfg, o, zp) <= rr) fn(o);
    }
  }

  // Flugzeit eines Geschosses (Sekunden). Schaden und Wirkung zählen erst beim Einschlag.
  function flugzeit(cfg, t) {
    var F = cfg.regeln.flugzeit || {};
    var d = cfg.einheiten[t].flug != null ? cfg.einheiten[t].flug : F[t] != null ? F[t] : F.standard;
    return d == null ? 0.28 : d;
  }

  // Abschuss: Ziel, Schaden und Zufallswürfe werden jetzt festgelegt, die Wirkung folgt beim Einschlag.
  function angriff(st, cfg, i, f, e, ziel, buff) {
    var d = cfg.einheiten[e.t], ins = st.inseln[i], dt = cfg.regeln.tick, R = cfg.regeln;
    var dmg = schadenVon(cfg, ins, e, st) * (1 + buff.schaden[f]);
    var flug = flugzeit(cfg, e.t), ticks = Math.round(flug / dt);
    var ev = { t: "a", i: i, f: f, z: ziel.id, d: ticks * dt };
    if (d.bann && ziel.e) dmg *= d.bann.faktor;
    var kc = (d.krit ? d.krit.chance : 0) + buff.krit[f];
    var krit = kc > 0 && zufall(st) < kc;
    if (krit) { dmg *= d.krit ? d.krit.mult : 2; ev.krit = 1; }
    var fr = !!(d.frieren && zufall(st) < d.frieren.chance + d.frieren.proRang * (e.r - 1));
    var h = { at: st.tick + ticks, i: i, f: f, z: ziel.id, dmg: dmg, u: e.u, t: e.t, r: e.r, rm: R.rangSchaden[e.r - 1] * stufeMult(cfg, ins, e.t), fr: fr ? 1 : 0 };
    if (d.wirbel) {
      if (st.tick - (e.lt || 0) > d.wirbel.abbau / dt) e.wb = 0;
      e.wb = Math.min(d.wirbel.max, (e.wb || 0) + d.wirbel.proSchuss); e.lt = st.tick;
    }
    if (ticks <= 0) { einschlag(st, cfg, h, ev); st.ev.push(ev); return; }
    ziel.pend = (ziel.pend || 0) + dmg * (1 - ziel.ru);   // erwarteter Schaden: andere Einheiten suchen sich dann lieber ein anderes Ziel
    st.treffer.push(h);
    st.ev.push(ev);
  }

  // Einschlag: Schaden und alle Wirkungen am Ziel (bzw. um das Ziel herum)
  function einschlag(st, cfg, h, ev) {
    var ziel = null;
    for (var q = 0; q < st.gegner.length; q++) if (st.gegner[q].id === h.z) { ziel = st.gegner[q]; break; }
    if (!ziel) return;   // Ziel schon tot oder durchgebrochen: Geschoss geht ins Leere
    ziel.pend = Math.max(0, (ziel.pend || 0) - h.dmg * (1 - ziel.ru));
    if (ziel.hp <= 0) return;
    var d = cfg.einheiten[h.t], dt = cfg.regeln.tick, i = h.i, dmg = h.dmg, rm = h.rm, e = { u: h.u, r: h.r };
    ev = ev || { t: "hit", i: i, z: h.z };
    if (d.gegenLangsam && (ziel.slT > 0 || ziel.stT > 0)) dmg *= d.gegenLangsam;
    if (d.boss) {
      treffe(ziel, dmg * (ziel.b ? d.boss.faktor : 1), d.boss.durchschlag);
    } else if (d.flaeche) {
      treffe(ziel, dmg);
      imUmkreis(st, cfg, i, ziel, d.flaeche.radius, function (o) { if (o !== ziel) treffe(o, dmg * d.flaeche.anteil); });
    } else if (d.kette) {
      var getroffen = [ziel], jetzt = ziel, wert = dmg, n = d.kette.spruenge + Math.floor((e.r - 1) / 2);
      treffe(ziel, wert);
      for (var j = 0; j < n; j++) {
        var jp = pfadPos(cfg, jetzt.s), next = null, nd = d.kette.radius * d.kette.radius;
        for (var k = 0; k < st.gegner.length; k++) {
          var o = st.gegner[k];
          if (o.i !== i || o.hp <= 0 || getroffen.indexOf(o) >= 0) continue;
          var dd = abstand2(cfg, o, jp);
          if (dd <= nd) { nd = dd; next = o; }
        }
        if (!next) break;
        wert *= d.kette.abfall;
        treffe(next, wert);
        getroffen.push(next); jetzt = next;
      }
      ev.k = getroffen.slice(1).map(function (o) { return o.id; });
    } else if (dmg > 0) {
      treffe(ziel, dmg);
    }
    if (d.verlangsamen) {
      var V = d.verlangsamen, sl = Math.min(V.max, V.faktor + V.proRang * (e.r - 1));
      if (sl >= ziel.sl || ziel.slT <= 0) { ziel.sl = sl; ziel.slT = Math.round(V.dauer / dt); }
    }
    if (h.fr && !ziel.b) { ziel.stT = Math.max(ziel.stT, Math.round(d.frieren.dauer / dt)); ev.fr = 1; }
    if (d.betaeuben) imUmkreis(st, cfg, i, ziel, d.flaeche ? d.flaeche.radius : 0.5, function (o) { if (!o.b) o.stT = Math.max(o.stT, Math.round(d.betaeuben.dauer / dt)); });
    if (d.gift) ziel.gi[e.u] = [d.gift.dps * rm, Math.round(d.gift.dauer / dt)];
    if (d.giftwolke) imUmkreis(st, cfg, i, ziel, d.giftwolke.radius, function (o) { o.gi["p" + e.u] = [d.giftwolke.dps * rm, Math.round(d.giftwolke.dauer / dt)]; });
    if (d.brand) imUmkreis(st, cfg, i, ziel, d.brand.radius, function (o) { o.gi["b" + e.u] = [d.brand.dps * rm, Math.round(d.brand.dauer / dt)]; });
    if (d.fluch) {
      var fl = d.fluch.faktor + d.fluch.proRang * (e.r - 1);
      if (fl >= ziel.fl || ziel.flT <= 0) { ziel.fl = fl; ziel.flT = Math.round(d.fluch.dauer / dt); }
    }
    if (d.hinrichten && !ziel.b && ziel.hp > 0 && ziel.hp < ziel.max * (d.hinrichten.schwelle + d.hinrichten.proRang * (e.r - 1))) {
      ziel.hp = 0; ev.hin = 1;
    }
  }

  // Echo-/Sabotageziel: nächster lebender Gegenspieler im Uhrzeigersinn (oder zufällig / meiste Leben)
  function echoZiel(st, i) {
    var kand = feinde(st, i);
    if (!kand.length) return -1;
    if (st.echoZiel === "zufall") return wahl(st, kand).nr;
    if (st.echoZiel === "meiste") {
      var best = kand[0];
      kand.forEach(function (x) { if (x.leben > best.leben) best = x; });
      return best.nr;
    }
    var n = st.inseln.length;
    for (var k = 1; k < n; k++) {
      var j = (i + k) % n;
      if (kand.indexOf(st.inseln[j]) >= 0) return j;
    }
    return -1;
  }

  // ---------- Bots (auch Vertretung für getrennte Spieler) ----------
  var BOT_STUFE = ["", "leicht", "mittel", "schwer"];
  function botZug(st, cfg, i, stufe) {
    cfg = cfgFuer(cfg, st);
    var ins = st.inseln[i];
    if (!ins || ins.aus) return null;
    var B = cfg.regeln.bots[BOT_STUFE[stufe || 2]] || cfg.regeln.bots.mittel;
    var best = null;
    ins.felder.forEach(function (a, x) {
      if (!a || a.r >= cfg.regeln.rangMax) return;
      var da = cfg.einheiten[a.t];
      if ((da.mana || da.schatz) && a.r >= 3) return;
      if (da.wachstum && a.r >= 2 && stufe >= 3) return;
      ins.felder.forEach(function (b, y) {
        if (b && x !== y && kannVerschmelzen(cfg, a, b) && (!best || a.r < best.r)) best = { von: x, nach: y, r: a.r };
      });
    });
    var frei = ins.felder.filter(function (e) { return !e; }).length;
    if (frei && ins.mana >= kosten(cfg, ins)) return { t: "b" };
    // Früh nicht verschmelzen: jede Verschmelzung kostet erst einmal einen Angreifer
    if (best && (frei === 0 || frei <= 4 && ins.mana < kosten(cfg, ins) || best.r <= 1 && frei <= 6 && st.welle.nr > 3)) return { t: "m", von: best.von, nach: best.nach };
    if (B.sabotage && st.sabotage && ins.sabCd <= st.tick && zufall(st) < 0.15) {
      var ziel = null;
      feinde(st, i).forEach(function (x) { if (x.schutz <= st.tick && (!ziel || x.leben > ziel.leben || x.kills > ziel.kills)) ziel = x; });
      var arten = Object.keys(cfg.regeln.sabotage.arten), art = wahl(st, arten);
      if (ziel && ins.mana >= cfg.regeln.sabotage.arten[art].kosten + 60) return { t: "sab", art: art, ziel: ziel.nr };
    }
    if (B.verstaerken) {
      var billig = null;
      ins.deck.forEach(function (t) {
        var k = stufeKosten(cfg, ins, t), d = cfg.einheiten[t];
        if (k == null || d.mana || d.unterstuetzung || d.schatz) return;
        if (billig == null || k < billig.k) billig = { t: t, k: k };
      });
      if (billig && ins.mana >= billig.k + (stufe >= 3 ? 20 : 60)) return { t: "s", typ: billig.t };
    }
    return null;
  }

  // ---------- Ein Takt ----------
  function schritt(st, cfg) {
    if (st.ende) return st;
    cfg = cfgFuer(cfg, st);
    var R = cfg.regeln, dt = R.tick, P = pfad(cfg), W = st.welle;
    st.tick++;
    // Bots und Vertretungen
    st.inseln.forEach(function (ins, i) {
      if (ins.aus || !(ins.bot || ins.vt)) return;
      var stufe = ins.bot || 2, B = R.bots[BOT_STUFE[stufe]] || R.bots.mittel;
      var takt = Math.max(1, Math.round(B.takt / dt));
      if ((st.tick + i * 3) % takt) return;
      var op = botZug(st, cfg, i, stufe);
      if (op) aktion(st, cfg, i, op);
    });
    // Wellen (Boss-Wellen warten, bis der Boss besiegt oder durch ist)
    W.boss = W.queue.some(function (q) { return q.b; }) || st.gegner.some(function (x) { return x.b && !x.e; }) ||
      st.flug.some(function (x) { return x.b && x.koop; }) ? 1 : 0;
    if (!W.boss) { W.rest -= dt; if (W.rest <= 0) naechsteWelle(st, cfg); }
    while (W.queue.length && W.queue[0].at <= st.tick) {
      var e = W.queue.shift();
      if (e.nur != null) { if (!st.inseln[e.nur].aus) erzeuge(st, cfg, e.nur, Object.assign({}, e, { koop: 1 }), 0); }
      else st.inseln.forEach(function (ins, i) { if (!ins.aus) erzeuge(st, cfg, i, e, 0); });
    }
    // Ankommende Echos/Sabotage
    for (var fi = st.flug.length - 1; fi >= 0; fi--) {
      var fl = st.flug[fi];
      if (fl.at > st.tick) continue;
      st.flug.splice(fi, 1);
      if (!st.inseln[fl.nach].aus) erzeuge(st, cfg, fl.nach, fl, 0);
    }
    // Gegner bewegen, Gift, Fähigkeiten, Durchbruch
    for (var k = st.gegner.length - 1; k >= 0; k--) {
      var g1 = st.gegner[k];
      g1.ps = g1.s;
      if (g1.slT > 0 && --g1.slT <= 0) g1.sl = 0;
      if (g1.flT > 0) g1.flT--;
      var lahm = Math.max(g1.slT > 0 ? g1.sl : 0, g1.au || 0);
      if (g1.stT > 0) { g1.stT--; lahm = 1; }
      g1.s += g1.v * (1 - lahm) * dt;
      g1.au = 0;
      if (g1.un > 0) g1.un--;
      var gift = 0;
      for (var q in g1.gi) {
        gift += g1.gi[q][0];
        if (--g1.gi[q][1] <= 0) delete g1.gi[q];
      }
      if (gift && !g1.un) g1.hp -= gift * dt * (1 + (g1.flT > 0 ? g1.fl : 0));
      var G = cfg.gegner[g1.t];
      if (G && G.stiehlt && g1.hp > 0) { var opfer = st.inseln[g1.i]; opfer.mana = Math.max(0, opfer.mana - G.stiehlt * dt); }
      if (g1.b && g1.ft && --g1.ft <= 0 && g1.hp > 0) {
        g1.ft = Math.round(cfg.gegner.bosse[g1.t].faehigkeit.alle / dt);
        bossFaehigkeit(st, cfg, g1);
      }
      if (g1.s >= P.L && g1.hp > 0) {
        var ins = st.inseln[g1.i];
        st.gegner.splice(k, 1);
        if (ins.aus) continue;
        ins.leben -= g1.b && !g1.e ? R.bossLebensschaden : 1;
        st.ev.push({ t: "leck", i: g1.i, id: g1.id, b: g1.b });
        // Koop: der Boss zieht zur nächsten Festung weiter
        if (g1.koop && g1.b) {
          var lebende = st.inseln.filter(function (x, xi) { return !x.aus && xi !== g1.i && (x.leben > 0); });
          if (g1.wz + 1 < st.inseln.length && lebende.length) {
            var nach = lebende[0];
            for (var s2 = 1; s2 < st.inseln.length; s2++) { var c = st.inseln[(g1.i + s2) % st.inseln.length]; if (!c.aus) { nach = c; break; } }
            st.flug.push({ at: st.tick + Math.round(2 / dt), von: g1.i, nach: nach.nr, t: g1.t, b: 1, hp: g1.hp, koop: 1, wz: g1.wz + 1 });
            st.ev.push({ t: "flug", von: g1.i, nach: nach.nr, typ: g1.t, n: 1, d: 2, boss: 1 });
          }
        }
        if (ins.leben <= 0) {
          ins.leben = 0; ins.aus = st.tick;
          st.gegner = st.gegner.filter(function (o) { return o.i !== g1.i; });
          k = Math.min(k, st.gegner.length);
          st.ev.push({ t: "aus", i: g1.i });
        }
      }
    }
    // Einschläge der Geschosse, die jetzt ankommen
    if (!st.treffer) st.treffer = [];
    for (var hi = 0; hi < st.treffer.length; hi++) {
      if (st.treffer[hi].at > st.tick) continue;
      einschlag(st, cfg, st.treffer[hi]);
      st.treffer.splice(hi--, 1);
    }
    // Einheiten
    st.inseln.forEach(function (ins, i) {
      if (ins.aus) return;
      var n = ins.felder.length;
      var buff = { tempo: new Array(n).fill(0), schaden: new Array(n).fill(0), krit: new Array(n).fill(0) };
      ins.felder.forEach(function (e, f) {
        if (!e || e.st > 0) return;
        var d = cfg.einheiten[e.t], U = d.unterstuetzung;
        if (U) nachbarn(cfg, f).forEach(function (nb) {
          var x = U.proRang * (e.r - 1);
          if (U.tempo) buff.tempo[nb] += U.tempo + x;
          if (U.schaden) buff.schaden[nb] += U.schaden + x;
          if (U.krit) buff.krit[nb] += U.krit + x;
        });
        if (d.aura) {
          var p = feldPos(cfg, f), rr = d.reichweite * d.reichweite, au = d.aura.faktor + d.aura.proRang * (e.r - 1);
          st.gegner.forEach(function (o) { if (o.i === i && !o.b && abstand2(cfg, o, p) <= rr) o.au = Math.max(o.au || 0, au); });
          st.gegner.forEach(function (o) { if (o.i === i && o.b && abstand2(cfg, o, p) <= rr) o.au = Math.max(o.au || 0, au * 0.5); });
        }
      });
      ins.felder.forEach(function (e, f) {
        if (!e) return;
        if (e.st > 0) { e.st--; return; }
        var d = cfg.einheiten[e.t];
        if (d.mana) {
          if (--e.cd > 0) return;
          var m = Math.round((d.mana.menge + d.mana.proRang * (e.r - 1)) * stufeMult(cfg, ins, e.t));
          ins.mana += m;
          e.cd = Math.round(d.mana.intervall / dt);
          st.ev.push({ t: "mana", i: i, f: f, m: m });
          return;
        }
        if (!d.tempo) return;
        if (e.cd > 0) e.cd -= (1 + buff.tempo[f]) * (1 + (e.wb || 0));
        if (e.cd > 0) return;
        var z = zielSuchen(st, cfg, i, f, d, e);
        if (!z) { e.cd = 0; if (d.wirbel && st.tick - (e.lt || 0) > d.wirbel.abbau / dt) e.wb = 0; return; }
        angriff(st, cfg, i, f, e, z, buff);
        e.cd += 1 / (d.tempo * R.rangTempo[e.r - 1]) / dt;
      });
    });
    // Tote einsammeln: Mana, Schatzkäfer, Echos
    var mf = 1 + R.manaWachstum * Math.max(0, W.nr - 1);
    for (var j = st.gegner.length - 1; j >= 0; j--) {
      var t = st.gegner[j];
      if (t.hp > 0) continue;
      var Gt = t.b ? cfg.gegner.bosse[t.t] : cfg.gegner[t.t], ii = st.inseln[t.i];
      st.gegner.splice(j, 1);
      st.ev.push({ t: "tod", i: t.i, id: t.id, b: t.b, typ: t.t, s: t.s, e: t.e });
      if (ii.aus) continue;
      var bonus = 0, tp = pfadPos(cfg, t.s);
      ii.felder.forEach(function (e, f) {
        var d = e && cfg.einheiten[e.t];
        if (!d || !d.schatz || e.st > 0) return;
        var p = feldPos(cfg, f), dx = tp[0] - p[0], dz = tp[1] - p[1];
        if (dx * dx + dz * dz <= d.reichweite * d.reichweite) bonus += d.schatz.menge + d.schatz.proRang * (e.r - 1);
      });
      ii.mana += Math.round(Gt.mana * mf * (t.e ? 0.5 : 1)) + bonus;
      if (bonus) st.ev.push({ t: "schatz", i: t.i, s: t.s, m: bonus });
      ii.kills++;
      // Wellen-Weitergabe: jeder n-te besiegte Gegner (und jeder Boss) schickt ein Echo weiter
      if (st.echo && !t.e && st.modus !== "koop" && st.modus !== "solo") {
        ii.echoZ++;
        if (t.b || ii.echoZ >= R.echo.jeKills) {
          ii.echoZ = 0;
          var zi = echoZiel(st, t.i);
          if (zi >= 0) {
            st.flug.push({ at: st.tick + Math.round(R.echo.flug / dt), von: t.i, nach: zi, t: t.t, b: t.b, hp: t.max * (t.b ? R.echo.bossHp : R.echo.hp), e: 1 });
            st.ev.push({ t: "flug", von: t.i, nach: zi, typ: t.t, n: 1, d: R.echo.flug, boss: t.b, echo: 1 });
          }
        }
      }
    }
    // Ende
    var lebend = st.inseln.filter(function (x) { return !x.aus; });
    if (st.modus === "solo" || st.modus === "koop") {
      if (!lebend.length) { st.ende = 1; st.ev.push({ t: "ende" }); }
    } else {
      var teams = {};
      lebend.forEach(function (x) { teams[x.team] = 1; });
      var tk = Object.keys(teams);
      if (tk.length <= 1) { st.ende = 1; st.sieger = tk.length ? +tk[0] : null; st.ev.push({ t: "ende", sieger: st.sieger }); }
    }
    return st;
  }

  // Platzierung für die Ergebnisliste: Überlebende zuerst, dann wer länger durchhielt
  function rangliste(st) {
    return st.inseln.slice().sort(function (a, b) {
      if (!a.aus !== !b.aus) return a.aus ? 1 : -1;
      if (a.aus && b.aus && a.aus !== b.aus) return b.aus - a.aus;
      return b.kills - a.kills;
    });
  }

  var API = {
    neu: neu, schritt: schritt, aktion: aktion, botZug: botZug, rangliste: rangliste, cfgFuer: cfgFuer,
    pfad: pfad, pfadPos: pfadPos, feldPos: feldPos, raster: raster, nachbarn: nachbarn, kannVerschmelzen: kannVerschmelzen,
    kosten: kosten, stufeKosten: stufeKosten, schadenVon: schadenVon, feinde: feinde
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else g.AegisSim = API;
})(typeof window !== "undefined" ? window : globalThis);
