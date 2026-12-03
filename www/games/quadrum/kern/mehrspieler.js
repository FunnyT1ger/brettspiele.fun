/* Quadrum – Mehrspieler-Regeln (Koop, Wettrennen, Revierkampf). Ohne DOM, auch in Node/Server nutzbar.
 *
 * Der Spielstand `st` ist reines JSON und geht an ALLE (Relay). Die Lösung steht deshalb NICHT
 * darin, sondern in `geheim` beim Gastgeber. Wechselt der Gastgeber, rechnet der neue sie aus den
 * Startzahlen nach (Rätsel sind eindeutig + logisch lösbar): geheimAus(st).
 *
 * Züge (op): { t:'setzen', zelle, wert } | { t:'cursor', zelle } | { t:'ping', zelle }
 *            | { t:'hinweis' } | { t:'joker', art:'sperren'|'doppelt', zelle? } | { t:'aufgeben' }
 * Uhrzeit kommt von außen (jetzt, ms), damit alles testbar bleibt.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kern.js'));
  else root.QuadrumMehrspieler = factory(root.QuadrumKern);
})(typeof self !== 'undefined' ? self : this, function (K) {
  'use strict';

  const FARBEN = ['#ff7a3c', '#3ad1e6', '#b26bff', '#5fe08a'];
  const PUNKTE = {
    normal: { zelle: 10, reihe: 20, block: 20, ebene: 50, falsch: -5 },
    hoch: { zelle: 10, reihe: 40, block: 40, ebene: 100, falsch: -10 },
    zellen: { zelle: 10, reihe: 0, block: 0, ebene: 0, falsch: -5 }
  };
  const clone = o => JSON.parse(JSON.stringify(o));

  // regeln: { modus, aufteilung, fehlerLimit, countdownMin, strafSek, hinweise, sieg, zeitMin,
  //           zuege, zugSek, punkte, joker, falschZeigen }
  function neu(raetsel, spielerListe, regeln, jetzt) {
    const st = {
      phase: 'spiel', modus: regeln.modus, regeln: clone(regeln),
      spec: raetsel.spec, seed: raetsel.seed, schwierigkeit: raetsel.schwierigkeit,
      start: Array.from(raetsel.start), startZeit: jetzt,
      spieler: spielerListe.map((p, i) => ({ id: p.id, name: p.name, figur: p.figur || null, farbe: FARBEN[i % FARBEN.length],
        punkte: 0, fehler: 0, hinweise: 0, zellen: 0, joker: { sperren: regeln.joker ? 1 : 0, doppelt: regeln.joker ? 1 : 0 } })),
      cursor: {}, ping: null, hinweis: {}, log: []
    };
    if (st.modus === 'koop' || st.modus === 'revier') {
      st.werte = Array.from(raetsel.start); st.besitzer = new Array(raetsel.start.length).fill(-1);
      st.fehlerGesamt = 0;
    }
    if (st.modus === 'rennen') {
      st.rennen = {};
      st.spieler.forEach(p => { st.rennen[p.id] = { ok: [], fehler: 0, strafeMs: 0, fertigMs: 0 }; });
    }
    if (st.modus === 'revier') {
      st.dran = 0; st.zugRest = regeln.zuege || 1; st.zugEnde = regeln.zugSek ? jetzt + regeln.zugSek * 1000 : 0;
      st.gesperrt = {}; st.letzter = null; st.runde = 1;
    }
    return { st, geheim: { loesung: Array.from(raetsel.loesung) } };
  }

  // Lösung aus dem Stand nachrechnen (neuer Gastgeber)
  function geheimAus(st) {
    const t = K.topologie(st.spec);
    const r = K.logischLoesen(t, Int8Array.from(st.start), 5);
    if (r.geloest) return { loesung: Array.from(r.werte) };
    const s = K.suchen(t, Int8Array.from(st.start), { grenze: 1, maxKnoten: 5e6 });
    return { loesung: s.loesung ? Array.from(s.loesung) : null };
  }

  const idx = (st, id) => st.spieler.findIndex(p => p.id === id);

  // Bereich eines Spielers bei Aufteilung „bereiche“: Würfel = waagrechte Ebenen, Oberfläche = Seiten,
  // Hyperwürfel = ganze Würfel; reihum verteilt. → Set der Zellen (null = überall)
  function bereich(t, st, spielerIndex) {
    if (st.modus !== 'koop' || st.regeln.aufteilung !== 'bereiche') return null;
    const n = st.spieler.length, s = new Set();
    if (t.spec.form === 'oberflaeche') t.ebenen.forEach((e, i) => { if (i % n === spielerIndex) e.zellen.forEach(c => s.add(c)); });
    else if (t.spec.form === 'hyper') t.coords.forEach((k, c) => { if (k[3] % n === spielerIndex) s.add(c); });
    else t.coords.forEach((k, c) => { if (k[1] % n === spielerIndex) s.add(c); });
    return s;
  }

  // Fertige Häuser/Ebenen durch Zelle c (nach dem Setzen), Werte = gemeinsames Brett
  function vollendet(t, werte, c) {
    const out = { reihe: 0, block: 0, ebene: 0, zellen: [] };
    t.hausVon[c].forEach(hi => {
      const h = t.haeuser[hi];
      if (h.zellen.every(z => werte[z] >= 0)) { if (h.art === 'reihe') out.reihe++; else out.block++; out.zellen.push(h.zellen); }
    });
    t.ebenen.forEach(e => { if (e.zellen.includes(c) && e.zellen.every(z => werte[z] >= 0)) { out.ebene++; out.zellen.push(e.zellen); } });
    return out;
  }

  function logEintrag(st, text) { st.log.push(text); if (st.log.length > 30) st.log.shift(); }

  function ende(st, titel, sieger, jetzt) {
    st.phase = 'ende';
    if (!sieger && st.modus !== 'koop') sieger = bester(st, jetzt);   // Revier/Zeitrennen: Bester gewinnt
    const zeilen = st.spieler.slice().sort((a, b) => wertung(st, b, jetzt) - wertung(st, a, jetzt)).map(p => ({
      name: p.name, wert: anzeige(st, p, jetzt), sieger: sieger === 'alle' || sieger === p.id
    }));
    st.ende = { titel, zeilen, zeitMs: jetzt - st.startZeit };
  }
  function wertung(st, p, jetzt) {
    if (st.modus === 'rennen') {
      const r = st.rennen[p.id];
      if (r.fertigMs) return 1e9 - (r.fertigMs + r.strafeMs);
      return r.ok.length * 10 - r.fehler;
    }
    return st.modus === 'koop' ? p.zellen : p.punkte;
  }
  function anzeige(st, p) {
    if (st.modus === 'rennen') {
      const r = st.rennen[p.id];
      if (r.fertigMs) return '⏱ ' + zeitText(r.fertigMs + r.strafeMs);
      return Math.round(r.ok.length / offen(st) * 100) + ' %';
    }
    if (st.modus === 'koop') return p.zellen + ' ▣';
    return p.punkte + ' ★';
  }
  const offen = st => st.start.filter(v => v < 0).length || 1;
  function zeitText(ms) { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  function naechsterZug(st, jetzt) {
    const n = st.spieler.length;
    st.dran = (st.dran + 1) % n;
    if (st.dran === 0) st.runde++;
    st.zugRest = st.regeln.zuege || 1;
    st.zugEnde = st.regeln.zugSek ? jetzt + st.regeln.zugSek * 1000 : 0;
    // Sperren laufen ab, wenn der Sperrende wieder dran ist
    Object.keys(st.gesperrt).forEach(z => { if (st.gesperrt[z] === st.dran) delete st.gesperrt[z]; });
  }

  // Einen Zug anwenden. → { st, ereignis } (ereignis für Effekte/Töne: {art, zelle, von, ok, zellen})
  function anwenden(stAlt, op, vonId, geheim, jetzt) {
    const st = clone(stAlt);
    const i = idx(st, vonId);
    if (i < 0 || st.phase !== 'spiel' || !op || !geheim || !geheim.loesung) return { st: stAlt, ereignis: null };
    const p = st.spieler[i], L = geheim.loesung;
    const t = K.topologie(st.spec);
    const z = op.zelle;
    const gueltigeZelle = Number.isInteger(z) && z >= 0 && z < st.start.length;

    if (op.t === 'cursor') { st.cursor[vonId] = gueltigeZelle ? z : -1; return { st, ereignis: null }; }
    if (op.t === 'ping' && gueltigeZelle && st.modus === 'koop') {
      st.ping = { von: vonId, zelle: z, n: (st.ping ? st.ping.n : 0) + 1 };
      return { st, ereignis: { art: 'ping', zelle: z, von: vonId } };
    }

    if (op.t === 'hinweis') {
      const lim = st.modus === 'rennen' ? st.regeln.hinweise : st.modus === 'revier' ? st.regeln.hinweise : -1;
      if (lim === 0 || (lim > 0 && p.hinweise >= lim)) return { st: stAlt, ereignis: null };
      let werte;
      if (st.modus === 'rennen') { werte = Array.from(st.start); st.rennen[vonId].ok.forEach(c => { werte[c] = L[c]; }); }
      else werte = Array.from(st.werte);
      const h = K.hinweis(t, Int8Array.from(werte), Int8Array.from(L));
      if (!h || h.art !== 'setzen') return { st: stAlt, ereignis: null };
      p.hinweise++;
      st.hinweis[vonId] = { zelle: h.zelle, wert: h.wert, n: p.hinweise };
      return { st, ereignis: { art: 'hinweis', zelle: h.zelle, von: vonId } };
    }

    if (op.t === 'joker' && st.modus === 'revier' && st.regeln.joker && st.dran === i) {
      if (op.art === 'doppelt' && p.joker.doppelt > 0) { p.joker.doppelt--; st.zugRest++; logEintrag(st, p.name + ' ⏩'); return { st, ereignis: { art: 'joker', von: vonId } }; }
      if (op.art === 'sperren' && p.joker.sperren > 0 && gueltigeZelle && st.werte[z] < 0 && st.gesperrt[z] === undefined) {
        p.joker.sperren--; st.gesperrt[z] = i; logEintrag(st, p.name + ' 🔒');
        return { st, ereignis: { art: 'joker', zelle: z, von: vonId } };
      }
      return { st: stAlt, ereignis: null };
    }

    if (op.t !== 'setzen' || !gueltigeZelle || st.start[z] >= 0) return { st: stAlt, ereignis: null };
    const wert = op.wert;
    if (!Number.isInteger(wert) || wert < 0 || wert >= t.n) return { st: stAlt, ereignis: null };
    const ok = L[z] === wert;

    // ---- Wettrennen: jeder seine eigene Kopie, der Stand kennt nur, WELCHE Zellen stimmen
    if (st.modus === 'rennen') {
      const r = st.rennen[vonId];
      if (r.fertigMs) return { st: stAlt, ereignis: null };
      if (ok) { if (!r.ok.includes(z)) r.ok.push(z); }
      else { r.fehler++; p.fehler++; r.strafeMs += (st.regeln.strafSek || 0) * 1000; }
      if (r.ok.length === offen(st)) {
        r.fertigMs = jetzt - st.startZeit;
        logEintrag(st, p.name + ' ✔');
        if (st.regeln.sieg !== 'zeit') ende(st, 'sieg', vonId, jetzt);
        else if (st.spieler.every(q => st.rennen[q.id].fertigMs)) ende(st, 'zeit', null, jetzt);
      }
      return { st, ereignis: { art: ok ? 'richtig' : 'falsch', zelle: z, von: vonId } };
    }

    // ---- Gemeinsames Brett (Koop, Revierkampf)
    if (st.werte[z] >= 0) return { st: stAlt, ereignis: null };
    if (st.modus === 'koop') {
      const b = bereich(t, st, i);
      if (b && !b.has(z)) return { st: stAlt, ereignis: { art: 'fremd', zelle: z, von: vonId } };
      if (!ok) {
        p.fehler++; st.fehlerGesamt++;
        if (st.regeln.fehlerLimit > 0 && st.fehlerGesamt >= st.regeln.fehlerLimit) ende(st, 'verloren', null, jetzt);
        return { st, ereignis: { art: 'falsch', zelle: z, von: vonId } };
      }
      st.werte[z] = wert; st.besitzer[z] = i; p.zellen++;
      const v = vollendet(t, st.werte, z);
      if (st.werte.every(x => x >= 0)) ende(st, 'gewonnen', 'alle', jetzt);
      return { st, ereignis: { art: 'richtig', zelle: z, von: vonId, zellen: v.zellen } };
    }
    // Revierkampf: nur wer dran ist; gesperrte Zellen nur für den Sperrenden
    if (st.dran !== i || (st.gesperrt[z] !== undefined && st.gesperrt[z] !== i)) return { st: stAlt, ereignis: null };
    const P = PUNKTE[st.regeln.punkte] || PUNKTE.normal;
    let ereignis;
    if (ok) {
      st.werte[z] = wert; st.besitzer[z] = i; p.zellen++;
      delete st.gesperrt[z];
      const v = vollendet(t, st.werte, z);
      const bonus = v.reihe * P.reihe + v.block * P.block + v.ebene * P.ebene;
      p.punkte += P.zelle + bonus;
      st.letzter = { von: i, zelle: z, wert, ok: true, punkte: P.zelle + bonus };
      ereignis = { art: 'richtig', zelle: z, von: vonId, zellen: v.zellen, bonus };
    } else {
      p.punkte += P.falsch; p.fehler++;
      st.letzter = { von: i, zelle: z, wert: st.regeln.falschZeigen ? wert : null, ok: false, punkte: P.falsch };
      ereignis = { art: 'falsch', zelle: z, von: vonId };
    }
    if (st.hinweis[vonId] && st.hinweis[vonId].zelle === z) delete st.hinweis[vonId];
    st.zugRest--;
    if (st.werte.every(x => x >= 0)) ende(st, 'revier', null, jetzt);
    else if (st.zugRest <= 0) naechsterZug(st, jetzt);
    return { st, ereignis };
  }

  // Zeit-Regeln (nur Gastgeber, ~1×/s): Countdown, Zeitlimit, Zugzeit. → neuer Stand oder null
  function tick(stAlt, jetzt) {
    if (stAlt.phase !== 'spiel') return null;
    const R = stAlt.regeln, lauf = jetzt - stAlt.startZeit;
    if (stAlt.modus === 'koop' && R.countdownMin > 0 && lauf >= R.countdownMin * 60000) { const st = clone(stAlt); ende(st, 'zeitAus', null, jetzt); return st; }
    if (stAlt.modus === 'rennen' && R.sieg === 'zeit' && lauf >= (R.zeitMin || 10) * 60000) { const st = clone(stAlt); ende(st, 'zeit', bester(st, jetzt), jetzt); return st; }
    if (stAlt.modus === 'revier' && stAlt.zugEnde && jetzt >= stAlt.zugEnde) {
      const st = clone(stAlt); logEintrag(st, st.spieler[st.dran].name + ' ⌛'); naechsterZug(st, jetzt); return st;
    }
    return null;
  }
  function bester(st, jetzt) { const s = st.spieler.slice().sort((a, b) => wertung(st, b, jetzt) - wertung(st, a, jetzt)); return s[0] && s[0].id; }

  // Spieler verlässt / kommt dazu (Revier: wer weg ist, wird übersprungen; Neue reihen sich hinten ein)
  function spielerAbgleich(stAlt, ids, namen, jetzt) {
    const st = clone(stAlt);
    let geaendert = false;
    ids.forEach(id => {
      if (st.spieler.some(p => p.id === id)) return;
      const i = st.spieler.length;
      st.spieler.push({ id, name: (namen && namen[id]) || 'Spieler ' + (i + 1), figur: null, farbe: FARBEN[i % FARBEN.length], punkte: 0, fehler: 0, hinweise: 0, zellen: 0, joker: { sperren: st.regeln.joker ? 1 : 0, doppelt: st.regeln.joker ? 1 : 0 } });
      if (st.modus === 'rennen') st.rennen[id] = { ok: [], fehler: 0, strafeMs: 0, fertigMs: 0 };
      geaendert = true;
    });
    if (st.modus === 'revier' && st.spieler[st.dran] && !ids.includes(st.spieler[st.dran].id)) { naechsterZug(st, jetzt); geaendert = true; }
    return geaendert ? st : null;
  }

  return { FARBEN, PUNKTE, neu, geheimAus, anwenden, tick, bereich, spielerAbgleich, zeitText, offen };
});
