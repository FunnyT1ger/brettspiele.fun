/* Quadrum – Partie: Spielstand einer Person (Eingaben, Notizen, Rückgängig, Prüfung).
 * Ohne DOM. Braucht QuadrumKern. Ein Spielstand ist reines JSON → speicher- und sendbar.
 *
 * partie = { spec, seed, schwierigkeit, start[], loesung[], werte[], notizen[] (Bitmasken),
 *            verlauf[], zukunft[], hinweise, fehler, zeitMs, fertig, einstellungen }
 * Die Lösung steckt im Spielstand, weil Solo lokal prüft. Für Mehrspieler bekommen
 * Gäste einen Stand ohne `loesung` (ohneLoesung), prüfen tut der Gastgeber.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kern.js'));
  else root.QuadrumPartie = factory(root.QuadrumKern);
})(typeof self !== 'undefined' ? self : this, function (K) {
  'use strict';

  const STANDARD = {
    fehler: 'konflikte',        // sofort | konflikte | abgabe | aus
    notizen: true,
    autoKandidaten: false,
    hinweisLimit: 3,            // 0 = keine, -1 = unbegrenzt
    zeit: 'stoppuhr'            // ohne | stoppuhr | countdown
  };

  function neu(raetsel, einstellungen) {
    return {
      v: 1,
      spec: raetsel.spec, seed: raetsel.seed, schwierigkeit: raetsel.schwierigkeit,
      start: Array.from(raetsel.start), loesung: Array.from(raetsel.loesung),
      werte: Array.from(raetsel.start), notizen: new Array(raetsel.start.length).fill(0),
      verlauf: [], zukunft: [], hinweise: 0, fehler: 0, zeitMs: 0, fertig: false,
      einstellungen: Object.assign({}, STANDARD, einstellungen || {})
    };
  }

  const istStart = (p, c) => p.start[c] >= 0;

  // Eine Änderung = {c, w: [alt, neu], n: [alt, neu]} (Wert, Notizmaske). Mehrere je Zug möglich.
  function anwenden(p, aend, merken) {
    aend.forEach(a => { p.werte[a.c] = a.w[1]; p.notizen[a.c] = a.n[1]; });
    if (merken !== false) { p.verlauf.push(aend); p.zukunft = []; if (p.verlauf.length > 500) p.verlauf.shift(); }
  }

  // Wert setzen (oder löschen mit -1). Entfernt die Notiz dieses Werts bei den Nachbarn.
  // → { ok, aenderungen, falsch, neueHaeuser: [Hausindex…] } (falsch nur gesetzt, wenn Lösung bekannt)
  function setze(p, t, c, wert) {
    if (p.fertig || istStart(p, c)) return { ok: false };
    if (p.werte[c] === wert) wert = -1;   // gleiches Symbol nochmal = löschen
    const aend = [{ c, w: [p.werte[c], wert], n: [p.notizen[c], wert >= 0 ? 0 : p.notizen[c]] }];
    if (wert >= 0) {
      const bit = 1 << wert;
      for (const o of t.nachbarn[c]) if (p.werte[o] < 0 && (p.notizen[o] & bit)) aend.push({ c: o, w: [-1, -1], n: [p.notizen[o], p.notizen[o] & ~bit] });
    }
    const vorher = vollstaendigeHaeuser(p, t, c);
    anwenden(p, aend);
    const falsch = p.loesung && wert >= 0 && p.loesung[c] !== wert;
    if (falsch) p.fehler++;
    const nachher = vollstaendigeHaeuser(p, t, c);
    return { ok: true, aenderungen: aend, falsch, neueHaeuser: nachher.filter(h => !vorher.includes(h)) };
  }

  function notiz(p, t, c, wert) {
    if (p.fertig || istStart(p, c) || p.werte[c] >= 0) return { ok: false };
    const alt = p.notizen[c];
    anwenden(p, [{ c, w: [-1, -1], n: [alt, alt ^ (1 << wert)] }]);
    return { ok: true };
  }

  // Alle Notizen mit den noch möglichen Kandidaten füllen (aus den eingetragenen Werten)
  function autoKandidaten(p, t) {
    const w = Int8Array.from(p.werte.map((v, c) => (v >= 0 ? v : -1)));
    const voll = (1 << t.n) - 1, aend = [];
    for (let c = 0; c < t.zahl; c++) {
      if (w[c] >= 0) continue;
      let m = voll;
      for (const o of t.nachbarn[c]) if (w[o] >= 0) m &= ~(1 << w[o]);
      if (m !== p.notizen[c]) aend.push({ c, w: [-1, -1], n: [p.notizen[c], m] });
    }
    if (aend.length) anwenden(p, aend);
    return aend.length;
  }

  function rueckgaengig(p) {
    const a = p.verlauf.pop();
    if (!a) return null;
    a.slice().reverse().forEach(x => { p.werte[x.c] = x.w[0]; p.notizen[x.c] = x.n[0]; });
    p.zukunft.push(a);
    return a;
  }
  function wiederholen(p) {
    const a = p.zukunft.pop();
    if (!a) return null;
    a.forEach(x => { p.werte[x.c] = x.w[1]; p.notizen[x.c] = x.n[1]; });
    p.verlauf.push(a);
    return a;
  }

  // Häuser der Zelle c, die vollständig ausgefüllt und (wenn Lösung bekannt) richtig sind
  function vollstaendigeHaeuser(p, t, c) {
    return t.hausVon[c].filter(hi => t.haeuser[hi].zellen.every(z => p.werte[z] >= 0 && (!p.loesung || p.werte[z] === p.loesung[z])));
  }

  // Markierungen je nach Fehlerprüfung: Set der Zellen, die rot erscheinen
  function markierungen(p, t, modus) {
    modus = modus || p.einstellungen.fehler;
    if (modus === 'sofort' && p.loesung) {
      const s = new Set();
      for (let c = 0; c < t.zahl; c++) if (p.werte[c] >= 0 && !istStart(p, c) && p.werte[c] !== p.loesung[c]) s.add(c);
      return s;
    }
    if (modus === 'konflikte' || modus === 'sofort') return K.konflikte(t, Int8Array.from(p.werte));
    return new Set();
  }

  // Abgeben/Prüfen: falsche und leere Zellen
  function pruefe(p, t) {
    const falsch = [], leer = [];
    for (let c = 0; c < t.zahl; c++) {
      if (p.werte[c] < 0) leer.push(c);
      else if (p.loesung && p.werte[c] !== p.loesung[c]) falsch.push(c);
    }
    return { falsch, leer, geloest: !falsch.length && !leer.length };
  }

  function geloest(p) {
    for (let c = 0; c < p.werte.length; c++) if (p.werte[c] !== p.loesung[c]) return false;
    return true;
  }

  function fortschritt(p) {
    let offen = 0, richtig = 0;
    for (let c = 0; c < p.werte.length; c++) {
      if (p.start[c] >= 0) continue;
      offen++;
      if (p.werte[c] >= 0 && (!p.loesung || p.werte[c] === p.loesung[c])) richtig++;
    }
    return offen ? richtig / offen : 1;
  }

  // Hinweis: zeigt eine falsche Eingabe oder setzt den nächsten logischen Schritt
  function hinweis(p, t) {
    const lim = p.einstellungen.hinweisLimit;
    if (lim === 0 || (lim > 0 && p.hinweise >= lim)) return { art: 'leer' };
    const h = K.hinweis(t, Int8Array.from(p.werte), Int8Array.from(p.loesung));
    if (!h) return { art: 'nichts' };
    p.hinweise++;
    if (h.art === 'setzen') setze(p, t, h.zelle, h.wert);
    return h;
  }

  function ohneLoesung(p) { const q = Object.assign({}, p); delete q.loesung; return q; }

  return { STANDARD, neu, setze, notiz, autoKandidaten, rueckgaengig, wiederholen, markierungen, pruefe, geloest, fortschritt, hinweis, vollstaendigeHaeuser, ohneLoesung };
});
