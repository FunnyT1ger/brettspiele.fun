/* Quadrum – Rätselkern: Topologie, Löser, Generator.
 * Ohne DOM/three.js, läuft im Browser (window.QuadrumKern), im Web Worker und in Node
 * (module.exports) — damit dieselbe Logik später auch serverseitig prüfen kann.
 *
 * Grundidee: Jede Spielform ist nur eine Menge Zellen + „Häuser“ (Reihen, Blöcke …).
 * Jedes Haus hat genau N Zellen und muss jedes der N Symbole genau einmal enthalten.
 * Löser und Generator kennen nur Zellen und Häuser — neue Spielformen = neue Topologie.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.QuadrumKern = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- Zufall ---
  function hashSeed(str) {
    let h = 1779033703 ^ String(str).length;
    for (let i = 0; i < String(str).length; i++) {
      h = Math.imul(h ^ String(str).charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return () => {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }
  function zufall(seed) {   // mulberry32, deterministisch aus beliebigem Seed-Text
    let a = hashSeed(seed)();
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function mischen(arr, rnd) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // ------------------------------------------------------------ Topologie ---
  // Blockmaße je Größe: [Ausdehnung entlang der 1. freien Achse, entlang der 2.]
  const BLOCK = { 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3] };
  const ACHSEN = ['x', 'y', 'z', 'w'];

  // Prüft eine Einstellung, ohne zu rechnen: { ok, grund } (grund = i18n-Schlüssel)
  function moeglich(spec) {
    const n = spec.n;
    if (spec.form === 'wuerfel') {
      if (![4, 6, 8, 9].includes(n)) return { ok: false, grund: 'qd.why.size' };
      if (spec.unterwuerfel && n !== 8) return { ok: false, grund: 'qd.why.subcube' };
      if (spec.block && spec.block !== 'aus' && !BLOCK[n]) return { ok: false, grund: 'qd.why.block' };
      return { ok: true };
    }
    if (spec.form === 'oberflaeche') {
      if (!BLOCK[n] || n === 8) return { ok: false, grund: 'qd.why.size' };
      return { ok: true };
    }
    if (spec.form === 'quadrat') {   // flaches N×N-Sudoku (Tutorial, 2D-Einstieg)
      if (!BLOCK[n] || n === 8) return { ok: false, grund: 'qd.why.size' };
      return { ok: true };
    }
    if (spec.form === 'hyper') {
      if (![3, 4].includes(n)) return { ok: false, grund: 'qd.why.size' };
      if (spec.block && spec.block !== 'aus' && !BLOCK[n]) return { ok: false, grund: 'qd.why.block' };
      // Vollständige Suche (tests/kern.test.mjs) findet keinen 4⁴ mit Blöcken in allen 6 Ebenen.
      if (spec.block === 'alle') return { ok: false, grund: 'qd.why.hyperblock' };
      return { ok: true };
    }
    return { ok: false, grund: 'qd.why.form' };
  }

  // Würfel/Hyperwürfel: Gitter in d Dimensionen, Index = Σ k_i · N^i
  function gitter(spec) {
    const n = spec.n, d = spec.form === 'hyper' ? 4 : spec.form === 'quadrat' ? 2 : 3;
    const zahl = Math.pow(n, d);
    const coords = [];
    for (let i = 0; i < zahl; i++) {
      const k = []; let r = i;
      for (let a = 0; a < d; a++) { k.push(r % n); r = Math.floor(r / n); }
      coords.push(k);
    }
    const idx = k => { let i = 0, f = 1; for (let a = 0; a < d; a++) { i += k[a] * f; f *= n; } return i; };
    const haeuser = [];
    // Reihen entlang jeder Achse
    for (let a = 0; a < d; a++) {
      const gesehen = new Set();
      for (let i = 0; i < zahl; i++) {
        const k = coords[i].slice(); k[a] = 0;
        const key = idx(k);
        if (gesehen.has(key)) continue;
        gesehen.add(key);
        const zellen = [];
        for (let v = 0; v < n; v++) { k[a] = v; zellen.push(idx(k)); }
        haeuser.push({ art: 'reihe', achse: a, zellen });
      }
    }
    // Blöcke in Ebenen. Ebene = 2 freie Achsen (a<b), übrige fest.
    // „horizontal“ = Ebenen konstanter Höhe y (Achse 1) → freie Achsen x,z (0,2).
    const blockEbenen = [];
    if (d === 2) blockEbenen.push([0, 1]);   // Quadrat: immer Sudoku-Blöcke
    else if (spec.block === 'horizontal') blockEbenen.push([0, 2]);
    else if (spec.block === 'alle') {
      for (let a = 0; a < d; a++) for (let b = a + 1; b < d; b++) blockEbenen.push([a, b]);
    }
    if (blockEbenen.length) {
      const [br, bc] = BLOCK[n];
      blockEbenen.forEach(([a, b]) => {
        const gruppen = new Map();
        for (let i = 0; i < zahl; i++) {
          const k = coords[i];
          const key = k.map((v, ax) => ax === a ? 'A' + Math.floor(v / br) : ax === b ? 'B' + Math.floor(v / bc) : v).join(',');
          if (!gruppen.has(key)) gruppen.set(key, []);
          gruppen.get(key).push(i);
        }
        gruppen.forEach(zellen => haeuser.push({ art: 'block', ebene: [a, b], zellen }));
      });
    }
    if (spec.unterwuerfel && d === 3) {
      const [sx, sy, sz] = n === 8 ? [2, 2, 2] : [3, 3, 3];
      const gruppen = new Map();
      for (let i = 0; i < zahl; i++) {
        const k = coords[i];
        const key = Math.floor(k[0] / sx) + ',' + Math.floor(k[1] / sy) + ',' + Math.floor(k[2] / sz);
        if (!gruppen.has(key)) gruppen.set(key, []);
        gruppen.get(key).push(i);
      }
      gruppen.forEach(zellen => haeuser.push({ art: 'unterwuerfel', zellen }));
    }
    // Ebenen (für Effekte/Ansicht, keine Regel): je Achse a und Wert v alle Zellen mit k[a]=v
    const ebenen = [];
    if (d === 3) {
      for (let a = 0; a < 3; a++) for (let v = 0; v < n; v++) {
        ebenen.push({ achse: a, wert: v, zellen: coords.map((k, i) => k[a] === v ? i : -1).filter(i => i >= 0) });
      }
    }
    return { spec, n, dim: d, zahl, coords, haeuser, ebenen };
  }

  // Oberfläche: 6 Seiten, je N×N. Geteilte Kanten = Gitterpunkte der Würfeloberfläche.
  // Seiten: 0:x=0 1:x=max 2:y=0 3:y=max 4:z=0 5:z=max. Zellen tragen ihre 3D-Lage + Seiten.
  function oberflaeche(spec) {
    const n = spec.n, m = n - 1, geteilt = spec.kanten === 'geteilt';
    const zellenListe = [];         // {k:[x,y,z], seiten:[…]} (bei „aus“: k = Seite + Lage auf ihr)
    const map = new Map();
    const SEITEN = [[0, 0], [0, m], [1, 0], [1, m], [2, 0], [2, m]];   // [Achse, Wert]
    const seitenZellen = [];
    SEITEN.forEach(([a, wert], s) => {
      const frei = [0, 1, 2].filter(x => x !== a);
      const raster = [];
      for (let r = 0; r < n; r++) {
        const zeile = [];
        for (let c = 0; c < n; c++) {
          const k = [0, 0, 0]; k[a] = wert; k[frei[0]] = r; k[frei[1]] = c;
          const key = geteilt ? k.join(',') : s + ':' + k.join(',');
          let id = map.get(key);
          if (id === undefined) { id = zellenListe.length; map.set(key, id); zellenListe.push({ k, seiten: [] }); }
          zellenListe[id].seiten.push({ s, r, c });
          zeile.push(id);
        }
        raster.push(zeile);
      }
      seitenZellen.push(raster);
    });
    const haeuser = [], schon = new Set();
    const neu = h => { const key = h.zellen.slice().sort((p, q) => p - q).join(','); if (!schon.has(key)) { schon.add(key); haeuser.push(h); } };
    const [br, bc] = BLOCK[n];
    seitenZellen.forEach((raster, s) => {
      for (let r = 0; r < n; r++) neu({ art: 'reihe', seite: s, zellen: raster[r].slice() });
      for (let c = 0; c < n; c++) neu({ art: 'reihe', seite: s, zellen: raster.map(z => z[c]) });
      for (let r0 = 0; r0 < n; r0 += br) for (let c0 = 0; c0 < n; c0 += bc) {
        const zellen = [];
        for (let r = r0; r < r0 + br; r++) for (let c = c0; c < c0 + bc; c++) zellen.push(raster[r][c]);
        neu({ art: 'block', seite: s, zellen });
      }
    });
    return { spec, n, dim: 2, zahl: zellenListe.length, coords: zellenListe.map(z => z.k), zellenInfo: zellenListe, seiten: seitenZellen, haeuser,
      ebenen: seitenZellen.map((raster, s) => ({ seite: s, achse: SEITEN[s][0], wert: SEITEN[s][1], zellen: [].concat(...raster) })) };
  }

  function topologie(spec) {
    const t = spec.form === 'oberflaeche' ? oberflaeche(spec) : gitter(spec);
    // Nachschlagen: Häuser je Zelle, Nachbarn je Zelle (alle Zellen, die ein Haus teilen)
    t.hausVon = Array.from({ length: t.zahl }, () => []);
    t.haeuser.forEach((h, hi) => h.zellen.forEach(c => t.hausVon[c].push(hi)));
    t.nachbarn = t.hausVon.map((hs, c) => {
      const s = new Set();
      hs.forEach(hi => t.haeuser[hi].zellen.forEach(o => { if (o !== c) s.add(o); }));
      return Int32Array.from(s);
    });
    return t;
  }

  // ---------------------------------------------------------------- Löser ---
  // Werte 0..N-1, leer = -1. Kandidaten als Bitmaske.
  const pop = m => { let c = 0; while (m) { m &= m - 1; c++; } return c; };
  const bitWert = m => 31 - Math.clz32(m);       // nur für Masken mit genau einem Bit
  const TECHNIKEN = ['einzeln', 'versteckt', 'block', 'paar', 'tripel'];   // Stufe 1..5
  // Schwierigkeit → erlaubte Techniken + Anteil der Startzahlen, unter den nicht entfernt wird
  // Würfel sind stark verzahnt (jede Zelle in ≥3 Reihen): Schon „einzige Möglichkeit“ trägt weit.
  // Schwierigkeit = Techniken (max) + Anteil der Startzahlen (minAnteil) + nötige Technik (verlangt).
  const STUFEN = {
    leicht:  { max: 1, minAnteil: 0.5 },
    mittel:  { max: 2, minAnteil: 0.33 },
    schwer:  { max: 3, minAnteil: 0.18 },
    experte: { max: 5, minAnteil: 0, verlangt: 2 }
  };

  function startKandidaten(t, werte) {
    const voll = (1 << t.n) - 1;
    const kand = new Int32Array(t.zahl).fill(voll);
    for (let c = 0; c < t.zahl; c++) {
      if (werte[c] >= 0) {
        kand[c] = 1 << werte[c];
        const nb = t.nachbarn[c];
        for (let i = 0; i < nb.length; i++) kand[nb[i]] &= ~(1 << werte[c]);
      }
    }
    for (let c = 0; c < t.zahl; c++) if (werte[c] >= 0) kand[c] = 1 << werte[c];
    return kand;
  }

  // Ein logischer Schritt. Liefert {art:'setzen', zelle, wert, technik} oder
  // {art:'streichen', streich:[[zelle,maske]], technik} oder null (nichts gefunden) oder
  // {art:'widerspruch'}. maxStufe begrenzt die Techniken.
  function schritt(t, werte, kand, maxStufe) {
    const n = t.n;
    // 1) Einzige Möglichkeit in der Zelle
    for (let c = 0; c < t.zahl; c++) {
      if (werte[c] >= 0) continue;
      if (kand[c] === 0) return { art: 'widerspruch', zelle: c };
      if (pop(kand[c]) === 1) return { art: 'setzen', zelle: c, wert: bitWert(kand[c]), technik: 1 };
    }
    if (maxStufe < 2) return null;
    // 2) Einziger Platz im Haus
    for (let hi = 0; hi < t.haeuser.length; hi++) {
      const z = t.haeuser[hi].zellen;
      for (let d = 0; d < n; d++) {
        const bit = 1 << d;
        let ort = -1, anzahl = 0, gesetzt = false;
        for (let i = 0; i < z.length; i++) {
          const c = z[i];
          if (werte[c] === d) { gesetzt = true; break; }
          if (werte[c] < 0 && (kand[c] & bit)) { anzahl++; ort = c; }
        }
        if (gesetzt) continue;
        if (anzahl === 0) return { art: 'widerspruch', haus: hi };
        if (anzahl === 1) return { art: 'setzen', zelle: ort, wert: d, technik: 2, haus: hi };
      }
    }
    if (maxStufe < 3) return null;
    // 3) Überschneidung: Alle Kandidaten d eines Hauses A liegen auch in Haus B → aus B\A streichen
    for (let hi = 0; hi < t.haeuser.length; hi++) {
      const z = t.haeuser[hi].zellen;
      for (let d = 0; d < n; d++) {
        const bit = 1 << d;
        const orte = [];
        for (let i = 0; i < z.length; i++) if (werte[z[i]] < 0 && (kand[z[i]] & bit)) orte.push(z[i]);
        if (orte.length < 2) continue;
        // gemeinsame Häuser aller Orte
        let gemeinsam = t.hausVon[orte[0]].filter(h => h !== hi);
        for (let i = 1; i < orte.length && gemeinsam.length; i++) gemeinsam = gemeinsam.filter(h => t.hausVon[orte[i]].includes(h));
        for (const hb of gemeinsam) {
          const streich = [];
          for (const c of t.haeuser[hb].zellen) {
            if (werte[c] < 0 && (kand[c] & bit) && !orte.includes(c)) streich.push([c, bit]);
          }
          if (streich.length) return { art: 'streichen', streich, technik: 3, haus: hi, haus2: hb, wert: d };
        }
      }
    }
    if (maxStufe < 4) return null;
    // 4/5) Nackte und versteckte Paare/Tripel
    for (let groesse = 2; groesse <= 3; groesse++) {
      if (maxStufe < groesse + 2) break;
      for (let hi = 0; hi < t.haeuser.length; hi++) {
        const offen = t.haeuser[hi].zellen.filter(c => werte[c] < 0);
        if (offen.length <= groesse) continue;
        // nackt: groesse Zellen, deren Kandidaten zusammen genau groesse Werte sind
        const kombis = kombinationen(offen.length, groesse);
        for (const k of kombis) {
          let mask = 0;
          for (const i of k) mask |= kand[offen[i]];
          if (pop(mask) !== groesse) continue;
          const streich = [];
          offen.forEach((c, i) => { if (!k.includes(i) && (kand[c] & mask)) streich.push([c, kand[c] & mask]); });
          if (streich.length) return { art: 'streichen', streich, technik: groesse + 2, haus: hi };
        }
        // versteckt: groesse Werte, die nur in groesse Zellen vorkommen
        const fehlend = [];
        for (let d = 0; d < n; d++) if (!t.haeuser[hi].zellen.some(c => werte[c] === d)) fehlend.push(d);
        if (fehlend.length <= groesse) continue;
        for (const k of kombinationen(fehlend.length, groesse)) {
          let wmask = 0; for (const i of k) wmask |= 1 << fehlend[i];
          const orte = offen.filter(c => kand[c] & wmask);
          if (orte.length !== groesse) continue;
          const streich = [];
          orte.forEach(c => { if (kand[c] & ~wmask) streich.push([c, kand[c] & ~wmask]); });
          if (streich.length) return { art: 'streichen', streich, technik: groesse + 2, haus: hi };
        }
      }
    }
    return null;
  }

  const kombiCache = {};
  function kombinationen(n, k) {
    const key = n + ':' + k;
    if (kombiCache[key]) return kombiCache[key];
    const out = [], cur = [];
    (function rec(s) {
      if (cur.length === k) { out.push(cur.slice()); return; }
      for (let i = s; i < n; i++) { cur.push(i); rec(i + 1); cur.pop(); }
    })(0);
    return (kombiCache[key] = out);
  }

  function setzen(t, werte, kand, c, d) {
    werte[c] = d; kand[c] = 1 << d;
    const nb = t.nachbarn[c], bit = ~(1 << d);
    for (let i = 0; i < nb.length; i++) if (werte[nb[i]] < 0) kand[nb[i]] &= bit;
  }

  // Löst nur mit Logik (bis maxStufe). → { geloest, stufe (schwerste genutzte Technik), schritte, werte }
  function logischLoesen(t, start, maxStufe) {
    const werte = Int8Array.from(start);
    const kand = startKandidaten(t, werte);
    let stufe = 0, schritte = 0, offen = 0;
    for (let c = 0; c < t.zahl; c++) if (werte[c] < 0) offen++;
    while (offen > 0) {
      const s = schritt(t, werte, kand, maxStufe);
      if (!s || s.art === 'widerspruch') return { geloest: false, widerspruch: !!s, stufe, schritte, werte };
      stufe = Math.max(stufe, s.technik); schritte++;
      if (s.art === 'setzen') { setzen(t, werte, kand, s.zelle, s.wert); offen--; }
      else s.streich.forEach(([c, m]) => { kand[c] &= ~m; });
    }
    return { geloest: true, stufe, schritte, werte };
  }

  // Backtracking mit Fortpflanzung (Einzel + versteckt). Zählt Lösungen bis `grenze`.
  // rnd → zufällige Wertreihenfolge (Generator). Liefert { anzahl, loesung, abbruch }.
  function suchen(t, start, opts) {
    opts = opts || {};
    const grenze = opts.grenze || 2, rnd = opts.rnd || null, maxKnoten = opts.maxKnoten || 2e6;
    const n = t.n;
    let anzahl = 0, loesung = null, knoten = 0, abbruch = false;
    function fortpflanzen(werte, kand) {
      let geaendert = true;
      while (geaendert) {
        geaendert = false;
        for (let c = 0; c < t.zahl; c++) {
          if (werte[c] >= 0) continue;
          const m = kand[c];
          if (m === 0) return false;
          if ((m & (m - 1)) === 0) { setzen(t, werte, kand, c, bitWert(m)); geaendert = true; }
        }
        for (let hi = 0; hi < t.haeuser.length; hi++) {
          const z = t.haeuser[hi].zellen;
          let einmal = 0, mehrfach = 0, gesetzt = 0;
          for (let i = 0; i < z.length; i++) {
            const c = z[i];
            if (werte[c] >= 0) { gesetzt |= 1 << werte[c]; continue; }
            mehrfach |= einmal & kand[c]; einmal |= kand[c];
          }
          const voll = (1 << n) - 1;
          if (((einmal | gesetzt) & voll) !== voll) return false;
          let nur = einmal & ~mehrfach & ~gesetzt;
          while (nur) {
            const bit = nur & -nur; nur &= nur - 1;
            const d = bitWert(bit);
            for (let i = 0; i < z.length; i++) {
              const c = z[i];
              if (werte[c] < 0 && (kand[c] & bit)) { setzen(t, werte, kand, c, d); geaendert = true; break; }
            }
          }
        }
      }
      // Konsistenz: kein Wert doppelt im Haus
      return true;
    }
    function rek(werte, kand) {
      if (abbruch || anzahl >= grenze) return;
      if (++knoten > maxKnoten) { abbruch = true; return; }
      if (!fortpflanzen(werte, kand)) return;
      let best = -1, bestPop = 99;
      for (let c = 0; c < t.zahl; c++) {
        if (werte[c] >= 0) continue;
        const p = pop(kand[c]);
        if (p < bestPop) { bestPop = p; best = c; if (p === 2) break; }
      }
      if (best < 0) {
        if (gueltig(t, werte)) { anzahl++; if (!loesung) loesung = Int8Array.from(werte); }
        return;
      }
      const ds = [];
      for (let d = 0; d < n; d++) if (kand[best] & (1 << d)) ds.push(d);
      if (rnd) mischen(ds, rnd);
      for (const d of ds) {
        const w2 = Int8Array.from(werte), k2 = Int32Array.from(kand);
        setzen(t, w2, k2, best, d);
        rek(w2, k2);
        if (abbruch || anzahl >= grenze) return;
      }
    }
    const w0 = Int8Array.from(start);
    if (!gueltig(t, w0, true)) return { anzahl: 0, loesung: null, abbruch: false };
    rek(w0, startKandidaten(t, w0));
    return { anzahl, loesung, abbruch, knoten };
  }

  // Keine Doppelten in einem Haus (teilweise = leere Zellen erlaubt)
  function gueltig(t, werte, teilweise) {
    for (const h of t.haeuser) {
      let m = 0;
      for (const c of h.zellen) {
        const v = werte[c];
        if (v < 0) { if (!teilweise) return false; continue; }
        if (m & (1 << v)) return false;
        m |= 1 << v;
      }
    }
    return true;
  }

  // Konflikte in einem Spielstand: Zellen, deren Wert in einem ihrer Häuser doppelt vorkommt
  function konflikte(t, werte) {
    const out = new Set();
    for (const h of t.haeuser) {
      const wo = {};
      for (const c of h.zellen) {
        const v = werte[c];
        if (v < 0) continue;
        if (wo[v] !== undefined) { out.add(c); out.add(wo[v]); } else wo[v] = c;
      }
    }
    return out;
  }

  // ------------------------------------------------------------ Generator ---
  // Volle Lösung: kleine Formen per Zufallssuche mit Neustarts (echt zufällig). Große Würfel
  // (8³, 9³) verlaufen sich darin → lineare Konstruktion über die Ziffern der Koordinaten
  // (Basis p = 2 bzw. 3): Wert = M·Ziffern + c. Zufällige Matrix, bis alle Häuser stimmen,
  // danach Symbole gemischt. Gibt es keine, null.
  const ZIFFERN = { 4: [2, 2], 8: [2, 3], 9: [3, 2] };   // N = p^k → [p, k]
  function volleLoesung(t, rnd) {
    const klein = t.zahl <= 260;
    for (let versuch = 0; versuch < (klein ? 60 : 4); versuch++) {
      const leer = new Int8Array(t.zahl).fill(-1);
      const ersteReihe = t.haeuser[0].zellen, perm = mischen([...Array(t.n).keys()], rnd);
      ersteReihe.forEach((c, i) => { leer[c] = perm[i]; });
      const r = suchen(t, leer, { grenze: 1, rnd, maxKnoten: klein ? 30000 : 3000 });
      if (r.anzahl) return r.loesung;
      if (!r.abbruch) return null;   // vollständig durchsucht: unmöglich
    }
    const z = ZIFFERN[t.n];
    if (!z) return null;
    const [p, k] = z, d = t.dim, spalten = d * k;
    const ziffern = t.coords.map(kk => { const out = []; kk.forEach(v => { for (let j = 0; j < k; j++) { out.push(v % p); v = Math.floor(v / p); } }); return out; });
    const werte = new Int8Array(t.zahl);
    for (let versuch = 0; versuch < 20000; versuch++) {
      const M = Array.from({ length: k }, () => Array.from({ length: spalten }, () => Math.floor(rnd() * p)));
      const c0 = Array.from({ length: k }, () => Math.floor(rnd() * p));
      for (let i = 0; i < t.zahl; i++) {
        let v = 0, f = 1;
        for (let r = 0; r < k; r++) {
          let s = c0[r];
          for (let j = 0; j < spalten; j++) s += M[r][j] * ziffern[i][j];
          v += (s % p) * f; f *= p;
        }
        werte[i] = v;
      }
      if (gueltig(t, werte)) {
        const perm = mischen([...Array(t.n).keys()], rnd);
        return Int8Array.from(werte, v => perm[v]);
      }
    }
    return null;
  }

  // → { spec, seed, start: Int8Array (−1 = leer), loesung: Int8Array, stufe, startzahlen }
  function erzeugen(spec, seed, schwierigkeit) {
    const ok = moeglich(spec);
    if (!ok.ok) throw new Error('Unmögliche Einstellung: ' + ok.grund);
    const t = topologie(spec);
    const rnd = zufall(seed + '|' + JSON.stringify(spec) + '|' + schwierigkeit);
    const st = STUFEN[schwierigkeit] || STUFEN.mittel;
    // 1) volle Lösung
    const voll = volleLoesung(t, rnd);
    if (!voll) throw new Error('Keine Lösung gefunden');
    // 2) Startzahlen entfernen, solange das Rätsel mit den erlaubten Techniken lösbar bleibt
    //    (logisch lösbar ⇒ eindeutig lösbar und ohne Raten). Verlangt die Stufe eine
    //    schwerere Technik, mehrere Reihenfolgen probieren und die schwerste nehmen.
    const minStart = Math.ceil(t.zahl * st.minAnteil);
    let best = null;
    for (let versuch = 0; versuch < (st.verlangt ? 6 : 1); versuch++) {
      const start = Int8Array.from(voll);
      let rest = t.zahl;
      for (const c of mischen([...Array(t.zahl).keys()], rnd)) {
        if (rest <= minStart) break;
        const alt = start[c];
        start[c] = -1;
        if (logischLoesen(t, start, st.max).geloest) rest--;
        else start[c] = alt;
      }
      const stufe = logischLoesen(t, start, st.max).stufe;
      if (!best || stufe > best.stufe || (stufe === best.stufe && rest < best.rest)) best = { start, rest, stufe };
      if (!st.verlangt || stufe >= st.verlangt) break;
    }
    const start = best.start, rest = best.rest, pruef = { stufe: best.stufe };
    return { spec, seed: String(seed), schwierigkeit, start, loesung: voll, stufe: pruef.stufe, startzahlen: rest, zellen: t.zahl };
  }

  // Tagesrätsel: gleicher Seed für alle am selben Tag (UTC-Datum), je Spielform
  function tagesSeed(datum, form) {
    const d = datum instanceof Date ? datum : new Date(datum);
    return 'tag-' + d.toISOString().slice(0, 10) + '-' + form;
  }

  // Hinweis für einen Spielstand: zuerst falsche Eingaben, sonst nächster logischer Schritt
  function hinweis(t, werte, loesung) {
    for (let c = 0; c < t.zahl; c++) if (werte[c] >= 0 && werte[c] !== loesung[c]) return { art: 'falsch', zelle: c };
    const w = Int8Array.from(werte), kand = startKandidaten(t, w);
    for (let i = 0; i < 400; i++) {
      const s = schritt(t, w, kand, 5);
      if (!s || s.art === 'widerspruch') break;
      if (s.art === 'setzen') return s;
      s.streich.forEach(([c, m]) => { kand[c] &= ~m; });
    }
    for (let c = 0; c < t.zahl; c++) if (werte[c] < 0) return { art: 'setzen', zelle: c, wert: loesung[c], technik: 0 };
    return null;
  }

  return {
    zufall, mischen, moeglich, topologie, BLOCK, ACHSEN, TECHNIKEN, STUFEN,
    startKandidaten, schritt, volleLoesung, logischLoesen, suchen, gueltig, konflikte, erzeugen, tagesSeed, hinweis,
    pop
  };
});
