/* Tessera — Spielregeln (rein, ohne Darstellung, ohne Netz).

   Läuft im Browser (window.TesseraLogik) und in Node (module.exports), damit dieselbe
   Logik später auch auf dem Server ziehen/werten kann. Der Spielstand ist reines JSON.

   Brett: { "x,y": { t: Plättchen-ID, r: Drehung 0–3 (je 90° im Uhrzeigersinn), n: Legenummer,
                     m: null | { s: Gebiet auf dem Plättchen, sp: Spielerindex } } }
   y wächst nach Süden. Gebiete über Plättchengrenzen hinweg: Union-Find in analysiere().

   Ablauf eines Zuges: ziehe → lege(x, y, r) → setze(Gebiet | -1) → Wertung → nächster.
   Gezogen wird erst im Moment des Ziehens zufällig aus den Restzahlen (st.rest) — das nächste
   Plättchen steht also nirgends im Stand, auch nicht beim Gastgeber. */
(function (g) {
  "use strict";
  var SETS = g.TesseraSets || (typeof require === "function" ? require("./plaettchen.js") : {});
  var FIGUREN = 7;
  var SEITEN = "NESW", DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

  // ---------------------------------------------------------------- Plättchen-Typen
  function ports(text) {
    var out = [];
    String(text || "").split(/\s+/).filter(Boolean).forEach(function (tok) {
      var s = SEITEN.indexOf(tok.charAt(0));
      if (s < 0) throw new Error("Anschluss unbekannt: " + tok);
      if (tok.length === 1) out.push(s * 3, s * 3 + 1, s * 3 + 2);
      else out.push(s * 3 + Number(tok.charAt(1)));
    });
    return out;
  }
  function gegenPort(p) { return ((Math.floor(p / 3) + 2) % 4) * 3 + (2 - p % 3); }

  var typen = {};   // id → normalisierter Typ
  function registriere(set) {
    set.plaettchen.forEach(function (def) {
      var gebiete = def.gebiete.map(function (gb) { return { a: gb.a, ports: ports(gb.p), b: gb.b || 0, nb: [] }; });
      var portSeg = []; for (var i = 0; i < 12; i++) portSeg.push(-1);
      gebiete.forEach(function (gb, s) { gb.ports.forEach(function (p) { portSeg[p] = s; }); });
      // Land grenzt an Siedlung, wenn ein Anschluss des Landes neben einem der Siedlung liegt (im Ring).
      gebiete.forEach(function (gb) {
        if (gb.a !== "L") return;
        gebiete.forEach(function (sg, si) {
          if (sg.a !== "S") return;
          var an = gb.ports.some(function (p) { return sg.ports.indexOf((p + 1) % 12) >= 0 || sg.ports.indexOf((p + 11) % 12) >= 0; });
          if (an) gb.nb.push(si);
        });
      });
      typen[def.id] = { id: def.id, kanten: def.kanten.split(""), gebiete: gebiete, portSeg: portSeg, n: def.n, set: set.id };
    });
  }
  Object.keys(SETS).forEach(function (k) { registriere(SETS[k]); });
  function typ(id) { var t = typen[id]; if (!t) throw new Error("Plättchen unbekannt: " + id); return t; }
  // Kante (S/W/L) an Weltseite `seite` eines gedrehten Plättchens
  function kante(t, r, seite) { return typ(t).kanten[(seite - r + 8) % 4]; }
  // Gebiet am Welt-Anschluss p eines gedrehten Plättchens
  function segAm(t, r, p) { return typ(t).portSeg[(p - 3 * r + 48) % 12]; }
  function key(x, y) { return x + "," + y; }
  function xy(k) { var a = k.split(","); return { x: +a[0], y: +a[1] }; }

  // ---------------------------------------------------------------- Anlegen
  function passt(brett, t, x, y, r) {
    if (brett[key(x, y)]) return false;
    var nachbarn = 0;
    for (var s = 0; s < 4; s++) {
      var nb = brett[key(x + DX[s], y + DY[s])];
      if (!nb) continue;
      nachbarn++;
      if (kante(t, r, s) !== kante(nb.t, nb.r, (s + 2) % 4)) return false;
    }
    return nachbarn > 0;
  }
  function freieFelder(brett) {
    var out = {}, k;
    for (k in brett) {
      var p = xy(k);
      for (var s = 0; s < 4; s++) { var nk = key(p.x + DX[s], p.y + DY[s]); if (!brett[nk]) out[nk] = 1; }
    }
    return Object.keys(out).map(xy);
  }
  function moeglichkeiten(brett, t) {
    var out = [];
    freieFelder(brett).forEach(function (f) {
      for (var r = 0; r < 4; r++) if (passt(brett, t, f.x, f.y, r)) out.push({ x: f.x, y: f.y, r: r });
    });
    return out;
  }
  function hatPlatz(brett, t) {
    var felder = freieFelder(brett);
    for (var i = 0; i < felder.length; i++) for (var r = 0; r < 4; r++) if (passt(brett, t, felder[i].x, felder[i].y, r)) return true;
    return false;
  }

  // ---------------------------------------------------------------- Gebiete (Union-Find)
  function analysiere(brett) {
    var segs = [], idx = {}, eltern = [], offen = [];
    var keys = Object.keys(brett);
    keys.forEach(function (k) {
      typ(brett[k].t).gebiete.forEach(function (gb, s) {
        idx[k + "#" + s] = segs.length;
        segs.push({ key: k, s: s, a: gb.a, b: gb.b });
        eltern.push(segs.length - 1); offen.push(0);
      });
    });
    function wurzel(i) { while (eltern[i] !== i) { eltern[i] = eltern[eltern[i]]; i = eltern[i]; } return i; }
    function vereine(a, b) { a = wurzel(a); b = wurzel(b); if (a !== b) eltern[Math.max(a, b)] = Math.min(a, b); }
    keys.forEach(function (k) {
      var pl = brett[k], p0 = xy(k);
      for (var p = 0; p < 12; p++) {
        var s = segAm(pl.t, pl.r, p);
        if (s < 0) continue;
        var i = idx[k + "#" + s], seite = Math.floor(p / 3);
        var nk = key(p0.x + DX[seite], p0.y + DY[seite]), nb = brett[nk];
        if (!nb) { offen[i]++; continue; }
        var ns = segAm(nb.t, nb.r, gegenPort(p));
        if (ns >= 0) vereine(i, idx[nk + "#" + ns]);
      }
    });
    var gruppen = {}, segGruppe = {};
    segs.forEach(function (sg, i) {
      var w = wurzel(i);
      var gr = gruppen[w] || (gruppen[w] = { id: w, art: sg.a, segs: [], kacheln: {}, nK: 0, offen: 0, bonus: 0, meeples: [], nbS: {}, nachbarn: 0 });
      gr.segs.push([sg.key, sg.s]);
      if (!gr.kacheln[sg.key]) { gr.kacheln[sg.key] = 1; gr.nK++; }
      gr.offen += offen[i]; gr.bonus += sg.b || 0;
      var m = brett[sg.key].m;
      if (m && m.s === sg.s) gr.meeples.push({ key: sg.key, s: sg.s, sp: m.sp });
      segGruppe[sg.key + "#" + sg.s] = w;
    });
    // Land → angrenzende Siedlungen, Wahrzeichen → Nachbarn
    segs.forEach(function (sg, i) {
      var gr = gruppen[wurzel(i)];
      if (sg.a === "L") typ(brett[sg.key].t).gebiete[sg.s].nb.forEach(function (si) { gr.nbS[segGruppe[sg.key + "#" + si]] = 1; });
      if (sg.a === "M") {
        var p = xy(sg.key), n = 0;
        for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) if ((dx || dy) && brett[key(p.x + dx, p.y + dy)]) n++;
        gr.nachbarn = n;
      }
    });
    return { gruppen: gruppen, segGruppe: segGruppe, gruppeVon: function (k, s) { return gruppen[segGruppe[k + "#" + s]]; } };
  }
  function fertig(gr) {
    if (gr.art === "S" || gr.art === "W") return gr.offen === 0;
    if (gr.art === "M") return gr.nachbarn === 8;
    return false;
  }
  // Punkte eines Gebiets (Land: siehe landPunkte)
  function punkte(gr, ende) {
    if (gr.art === "W") return gr.nK;
    if (gr.art === "S") return ende ? gr.nK + gr.bonus : 2 * gr.nK + 2 * gr.bonus;
    if (gr.art === "M") return ende ? 1 + gr.nachbarn : 9;
    return 0;
  }
  function landPunkte(gr, A) {
    var n = 0;
    Object.keys(gr.nbS).forEach(function (w) { if (fertig(A.gruppen[w])) n++; });
    return 3 * n;
  }
  // Mehrheit: alle mit der höchsten Figurenzahl
  function mehrheit(gr) {
    var z = {}, max = 0;
    gr.meeples.forEach(function (m) { z[m.sp] = (z[m.sp] || 0) + 1; if (z[m.sp] > max) max = z[m.sp]; });
    if (!max) return [];
    return Object.keys(z).filter(function (sp) { return z[sp] === max; }).map(Number).sort(function (a, b) { return a - b; });
  }

  // ---------------------------------------------------------------- Spielablauf
  function neuesSpiel(spieler, opt, rng) {
    opt = opt || {}; rng = rng || Math.random;
    var set = SETS[opt.set || "basis"], faktor = opt.doppelt ? 2 : 1, rest = {};
    set.plaettchen.forEach(function (p) { rest[p.id] = p.n * faktor; });
    var brett = {}; brett[key(0, 0)] = { t: set.start, r: 0, n: 0, m: null };
    var st = {
      phase: "spiel", set: set.id, doppelt: !!opt.doppelt,
      spieler: spieler.map(function (p) { return Object.assign({}, p, { punkte: 0, frei: FIGUREN }); }),
      brett: brett, rest: rest, gelegt: 1, gezogen: 0,
      am: opt.start != null ? opt.start : Math.floor(rng() * spieler.length),
      teil: "legen", zugNr: 1, ziehung: null, letzte: { x: 0, y: 0 },
      wertungen: [], wertungNr: 0, endwertung: null, gesamt: Object.keys(rest).reduce(function (a, k) { return a + rest[k]; }, 1)
    };
    ziehe(st, rng);
    return st;
  }
  function restAnzahl(st) { var n = 0; for (var k in st.rest) n += st.rest[k]; return n; }
  function ziehe(st, rng) {
    rng = rng || Math.random;
    var platzierbar = Object.keys(st.rest).filter(function (t) { return st.rest[t] > 0 && hatPlatz(st.brett, t); });
    if (!platzierbar.length) { beende(st); return; }
    var zurueck = [], t = null;
    // Passt ein gezogenes Plättchen nirgends, kommt es zurück in den Stapel und es wird neu gezogen.
    for (var versuch = 0; versuch < 60 && !t; versuch++) {
      var z = waehle(st.rest, Object.keys(st.rest), rng);
      if (platzierbar.indexOf(z) >= 0) t = z; else zurueck.push(z);
    }
    if (!t) t = waehle(st.rest, platzierbar, rng);
    st.rest[t]--;
    st.gezogen++;
    st.ziehung = { t: t, nr: st.gezogen, zurueck: zurueck };
    st.teil = "legen";
  }
  function waehle(rest, ids, rng) {
    var summe = 0; ids.forEach(function (k) { summe += rest[k]; });
    var x = rng() * summe;
    for (var i = 0; i < ids.length; i++) { x -= rest[ids[i]]; if (x < 0) return ids[i]; }
    return ids[ids.length - 1];
  }
  function index(st, id) { for (var i = 0; i < st.spieler.length; i++) if (st.spieler[i].id === id) return i; return -1; }

  function lege(st, id, x, y, r, rng) {
    if (st.teil !== "legen" || index(st, id) !== st.am || !st.ziehung) return false;
    x = Math.round(+x); y = Math.round(+y); r = ((Math.round(+r) % 4) + 4) % 4;
    if (!passt(st.brett, st.ziehung.t, x, y, r)) return false;
    st.brett[key(x, y)] = { t: st.ziehung.t, r: r, n: st.gelegt++, m: null };
    st.letzte = { x: x, y: y };
    st.teil = "figur";
    if (!figurOptionen(st).length) setze(st, id, -1, rng);
    return true;
  }
  // Gebiete des zuletzt gelegten Plättchens, auf die eine Figur darf
  function figurOptionen(st, A) {
    if (st.teil !== "figur") return [];
    var sp = st.spieler[st.am];
    if (!sp || sp.frei <= 0) return [];
    var k = key(st.letzte.x, st.letzte.y), pl = st.brett[k];
    A = A || analysiere(st.brett);
    var out = [];
    typ(pl.t).gebiete.forEach(function (gb, s) { if (!A.gruppeVon(k, s).meeples.length) out.push(s); });
    return out;
  }
  function setze(st, id, s, rng) {
    if (st.teil !== "figur" || index(st, id) !== st.am) return false;
    s = Math.round(+s);
    if (s >= 0) {
      if (figurOptionen(st).indexOf(s) < 0) return false;
      st.brett[key(st.letzte.x, st.letzte.y)].m = { s: s, sp: st.am };
      st.spieler[st.am].frei--;
    }
    st.wertungen = werteZug(st);
    if (st.wertungen.length) st.wertungNr++;
    st.am = (st.am + 1) % st.spieler.length;
    st.zugNr++;
    ziehe(st, rng);
    return true;
  }
  // Fertige Gebiete rund um das zuletzt gelegte Plättchen werten
  function werteZug(st) {
    var A = analysiere(st.brett), k0 = key(st.letzte.x, st.letzte.y), pruefen = {};
    typ(st.brett[k0].t).gebiete.forEach(function (gb, s) { pruefen[A.segGruppe[k0 + "#" + s]] = 1; });
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
      var nk = key(st.letzte.x + dx, st.letzte.y + dy), pl = st.brett[nk];
      if (pl) typ(pl.t).gebiete.forEach(function (gb, s) { if (gb.a === "M") pruefen[A.segGruppe[nk + "#" + s]] = 1; });
    }
    var ereignisse = [];
    Object.keys(pruefen).forEach(function (w) {
      var gr = A.gruppen[w];
      if (!fertig(gr)) return;
      ereignisse.push(vergib(st, gr, punkte(gr, false), true));
    });
    return ereignisse;
  }
  function vergib(st, gr, pkt, zurueck) {
    var sieger = mehrheit(gr);
    sieger.forEach(function (sp) { st.spieler[sp].punkte += pkt; });
    var ev = { art: gr.art, punkte: pkt, sieger: sieger, segs: gr.segs, meeples: gr.meeples.slice(), zug: st.zugNr };
    if (zurueck) gr.meeples.forEach(function (m) { st.brett[m.key].m = null; st.spieler[m.sp].frei++; });
    return ev;
  }
  function beende(st) {
    var A = analysiere(st.brett), ereignisse = [];
    st.vorEnde = st.spieler.map(function (p) { return p.punkte; });   // Stand vor der Endwertung (zum Hochzählen)
    var reihe = { W: 0, S: 1, M: 2, L: 3 };
    Object.keys(A.gruppen).sort(function (a, b) { return reihe[A.gruppen[a].art] - reihe[A.gruppen[b].art]; }).forEach(function (w) {
      var gr = A.gruppen[w], ev;
      if (!gr.meeples.length) return;
      if (gr.art === "L") {
        // Rechnung zum Zeigen: angrenzende FERTIGE Siedlungen (mit ihren Feldern zum Aufleuchten)
        var nb = Object.keys(gr.nbS).filter(function (g) { return fertig(A.gruppen[g]); });
        ev = vergib(st, gr, landPunkte(gr, A), false);
        ev.rechnung = { n: nb.length };
        ev.nbSegs = nb.map(function (g) { return A.gruppen[g].segs; });
      } else if (!fertig(gr)) {
        ev = vergib(st, gr, punkte(gr, true), false);
        ev.rechnung = gr.art === "S" ? { n: gr.nK, b: gr.bonus } : gr.art === "M" ? { n: gr.nachbarn } : { n: gr.nK };
      } else return;
      ereignisse.push(ev);
    });
    st.endwertung = ereignisse;
    st.teil = "fertig";
    st.ziehung = null;
  }
  function rangliste(st) {
    var max = Math.max.apply(null, st.spieler.map(function (p) { return p.punkte; }));
    return st.spieler.map(function (p, i) { return { i: i, id: p.id, name: p.name, punkte: p.punkte, sieger: p.punkte === max }; })
      .sort(function (a, b) { return b.punkte - a.punkte; });
  }

  // ---------------------------------------------------------------- Bots
  // stufe 1 = leicht (zufällig, setzt selten), 2 = mittel (bewertet jede Möglichkeit)
  function botZug(st, stufe, rng) {
    rng = rng || Math.random;
    var t = st.ziehung && st.ziehung.t;
    if (!t) return null;
    var moegl = moeglichkeiten(st.brett, t);
    if (!moegl.length) return null;
    var ich = st.am, sp = st.spieler[ich];
    if (stufe <= 1) {
      var m = moegl[Math.floor(rng() * moegl.length)], s = -1;
      if (sp.frei > 0 && rng() < 0.4) {
        var opt = optionenNach(st, m), ohneLand = opt.filter(function (o) { return typ(t).gebiete[o].a !== "L"; });
        if (ohneLand.length) s = ohneLand[Math.floor(rng() * ohneLand.length)];
      }
      return { x: m.x, y: m.y, r: m.r, s: s };
    }
    var best = null, bestWert = -Infinity;
    moegl.forEach(function (m) {
      var brett = Object.assign({}, st.brett);
      brett[key(m.x, m.y)] = { t: t, r: m.r, n: 0, m: null };
      var A = analysiere(brett), k = key(m.x, m.y);
      var grundWert = lageWert(st, brett, A, k, ich);
      var optionen = [-1];
      if (sp.frei > 0) typ(t).gebiete.forEach(function (gb, s) { if (!A.gruppeVon(k, s).meeples.length) optionen.push(s); });
      optionen.forEach(function (s) {
        var w = grundWert;
        if (s >= 0) w += figurWert(st, A, k, s, sp.frei);
        w += rng() * 0.3;
        if (w > bestWert) { bestWert = w; best = { x: m.x, y: m.y, r: m.r, s: s }; }
      });
    });
    return best;
  }
  function optionenNach(st, m) {
    var brett = Object.assign({}, st.brett), k = key(m.x, m.y);
    brett[k] = { t: st.ziehung.t, r: m.r, n: 0, m: null };
    var A = analysiere(brett), out = [];
    typ(st.ziehung.t).gebiete.forEach(function (gb, s) { if (!A.gruppeVon(k, s).meeples.length) out.push(s); });
    return out;
  }
  // Wert einer Lage ohne eigene neue Figur: sofortige Punkte + Fortschritt eigener Gebiete
  function lageWert(st, brett, A, k, ich) {
    var w = 0, gesehen = {};
    var p0 = xy(k);
    var pruefen = [];
    typ(brett[k].t).gebiete.forEach(function (gb, s) { pruefen.push(A.segGruppe[k + "#" + s]); });
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
      var nk = key(p0.x + dx, p0.y + dy), pl = brett[nk];
      if (pl) typ(pl.t).gebiete.forEach(function (gb, s) { if (gb.a === "M") pruefen.push(A.segGruppe[nk + "#" + s]); });
    }
    pruefen.forEach(function (wz) {
      if (gesehen[wz]) return; gesehen[wz] = 1;
      var gr = A.gruppen[wz], sieger = mehrheit(gr);
      if (!sieger.length) return;
      var meins = sieger.indexOf(ich) >= 0, andere = sieger.some(function (sp) { return sp !== ich; });
      var wert = fertig(gr) ? punkte(gr, false) + gr.meeples.filter(function (m) { return m.sp === ich; }).length * 1.5 : gr.art === "L" ? 0 : schaetze(gr) * 0.25;
      if (meins) w += wert;
      if (andere) w -= wert * 0.6;
    });
    return w;
  }
  function schaetze(gr) {
    if (gr.art === "W") return gr.nK + (gr.offen <= 1 ? 1.5 : 0);
    if (gr.art === "S") return (2 * gr.nK + 2 * gr.bonus) * (gr.offen <= 3 ? 0.8 : 0.55);
    if (gr.art === "M") return 1 + gr.nachbarn + gr.nachbarn * 0.5;
    return 0;
  }
  // Das Gebiet ist frei (sonst keine Option) — eine Figur ändert seine Form nicht, also reicht A.
  function figurWert(st, A, k, s, frei) {
    var gr = A.gruppeVon(k, s);
    var kosten = 1.2 + (frei <= 2 ? 2.5 : frei <= 4 ? 0.8 : 0);
    if (fertig(gr)) return punkte(gr, false) + 1.5;   // Figur kommt gleich zurück
    if (gr.art === "L") {
      if (frei < 3 || st.zugNr < 8) return -5;
      var fertige = 0, offene = 0;
      Object.keys(gr.nbS).forEach(function (w) { if (fertig(A.gruppen[w])) fertige++; else offene++; });
      return 3 * fertige + 1.4 * offene - kosten - 3;
    }
    var spaet = restAnzahl(st) < 12 ? 0.6 : 1;
    return schaetze(gr) * spaet - kosten;
  }

  var api = {
    FIGUREN: FIGUREN, SETS: SETS, SEITEN: SEITEN, DX: DX, DY: DY,
    typ: typ, typen: typen, ports: ports, gegenPort: gegenPort, kante: kante, segAm: segAm, key: key, xy: xy,
    passt: passt, freieFelder: freieFelder, moeglichkeiten: moeglichkeiten, hatPlatz: hatPlatz,
    analysiere: analysiere, fertig: fertig, punkte: punkte, landPunkte: landPunkte, mehrheit: mehrheit,
    neuesSpiel: neuesSpiel, ziehe: ziehe, lege: lege, setze: setze, figurOptionen: figurOptionen,
    werteZug: werteZug, beende: beende, rangliste: rangliste, restAnzahl: restAnzahl, index: index,
    botZug: botZug
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  g.TesseraLogik = api;
})(typeof window !== "undefined" ? window : globalThis);
