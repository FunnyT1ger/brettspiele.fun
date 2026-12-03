// Unit-Tests für den Rätselkern. Start: node --test tests/kern.test.mjs  (aus games/quadrum)
// Prüft je erlaubter Einstellung: gültige Lösung, eindeutig (Backtracking zählt bis 2),
// ohne Raten lösbar (nur Logik), deterministisch je Seed; dazu die Machbarkeits-Tabelle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const K = createRequire(import.meta.url)('../kern/kern.js');

const SCHNELL = !!process.env.QD_SCHNELL;
const STUFEN = ['leicht', 'mittel', 'schwer', 'experte'];

function alleSpecs() {
  const out = [];
  for (const n of [4, 6, 8, 9]) for (const block of ['aus', 'horizontal', 'alle']) {
    out.push({ form: 'wuerfel', n, block });
    out.push({ form: 'wuerfel', n, block, unterwuerfel: true });
  }
  for (const n of [4, 6, 8, 9]) for (const kanten of ['aus', 'geteilt']) out.push({ form: 'oberflaeche', n, kanten });
  for (const n of [3, 4, 5]) for (const block of ['aus', 'horizontal', 'alle']) out.push({ form: 'hyper', n, block });
  return out;
}

// Erwartete Machbarkeit (= Tabelle in CLAUDE.md)
const ERWARTET_UNMOEGLICH = s =>
  (s.form === 'wuerfel' && s.unterwuerfel && s.n !== 8) ||
  (s.form === 'oberflaeche' && s.n === 8) ||
  (s.form === 'hyper' && (s.n === 5 || (s.block !== 'aus' && s.n !== 4) || s.block === 'alle'));

test('Machbarkeit: moeglich() stimmt mit der Tabelle überein', () => {
  for (const s of alleSpecs()) assert.equal(K.moeglich(s).ok, !ERWARTET_UNMOEGLICH(s), JSON.stringify(s));
});

test('Machbarkeit: jede erlaubte Einstellung hat eine volle Lösung', () => {
  for (const s of alleSpecs().filter(s => K.moeglich(s).ok)) {
    const t = K.topologie(s);
    const v = K.volleLoesung(t, K.zufall('voll'));
    assert.ok(v && K.gueltig(t, v), JSON.stringify(s));
  }
});

test('Machbarkeit: 4⁴ mit Blöcken in allen Ebenen hat beweisbar keine Lösung', () => {
  const t = K.topologie({ form: 'hyper', n: 4, block: 'alle' });
  const r = K.suchen(t, new Int8Array(t.zahl).fill(-1), { grenze: 1, maxKnoten: 1e7 });
  assert.equal(r.abbruch, false, 'Suche muss vollständig sein');
  assert.equal(r.anzahl, 0);
});

test('Machbarkeit: Unterwürfel nur, wo Zellen = Symbole (8 = 2·2·2)', () => {
  assert.equal(K.moeglich({ form: 'wuerfel', n: 4, unterwuerfel: true }).ok, false);   // 8 Zellen, 4 Symbole
  assert.equal(K.moeglich({ form: 'wuerfel', n: 9, unterwuerfel: true }).ok, false);   // 27 Zellen, 9 Symbole
  assert.equal(K.moeglich({ form: 'wuerfel', n: 8, unterwuerfel: true }).ok, true);
});

test('Topologie: Häuser haben genau N verschiedene Zellen', () => {
  for (const s of alleSpecs().filter(s => K.moeglich(s).ok)) {
    const t = K.topologie(s);
    for (const h of t.haeuser) {
      assert.equal(h.zellen.length, t.n);
      assert.equal(new Set(h.zellen).size, t.n);
    }
  }
});

test('Topologie: Oberfläche mit geteilten Kanten', () => {
  const t = K.topologie({ form: 'oberflaeche', n: 4, kanten: 'geteilt' });
  assert.equal(t.zahl, 6 * 16 - 12 * 4 + 8);                         // Gitterpunkte der Oberfläche
  const ecken = t.zellenInfo.filter(z => z.seiten.length === 3).length;
  assert.equal(ecken, 8);
  assert.equal(t.zellenInfo.filter(z => z.seiten.length === 2).length, 12 * 2);
});

function pruefeRaetsel(s, stufe, seed) {
  const t = K.topologie(s);
  const p = K.erzeugen(s, seed, stufe);
  const tag = JSON.stringify(s) + ' ' + stufe;
  assert.ok(K.gueltig(t, p.loesung), 'Lösung gültig: ' + tag);
  for (let c = 0; c < t.zahl; c++) if (p.start[c] >= 0) assert.equal(p.start[c], p.loesung[c], 'Startzahl passt: ' + tag);
  const r = K.suchen(t, p.start, { grenze: 2, maxKnoten: 1e6 });
  assert.equal(r.abbruch, false, 'Zählung vollständig: ' + tag);
  assert.equal(r.anzahl, 1, 'genau eine Lösung: ' + tag);
  const l = K.logischLoesen(t, p.start, K.STUFEN[stufe].max);
  assert.ok(l.geloest, 'ohne Raten lösbar: ' + tag);
  assert.deepEqual(Array.from(l.werte), Array.from(p.loesung));
  return p;
}

test('Generator: alle erlaubten Kombinationen × Schwierigkeiten (kleine/mittlere Größen)', () => {
  const specs = alleSpecs().filter(s => K.moeglich(s).ok && (s.n <= 6 || s.form === 'oberflaeche' && !SCHNELL && s.n === 9));
  for (const s of specs) for (const st of STUFEN) pruefeRaetsel(s, st, 'test-' + st);
});

test('Generator: große Würfel (8³, 9³) je eine Schwierigkeit', { skip: SCHNELL }, () => {
  for (const s of alleSpecs().filter(s => K.moeglich(s).ok && s.form === 'wuerfel' && s.n >= 8)) pruefeRaetsel(s, 'mittel', 'gross');
});

test('Generator: deterministisch je Seed, verschieden bei anderem Seed', () => {
  const s = { form: 'wuerfel', n: 4, block: 'aus' };
  const a = K.erzeugen(s, 'x', 'mittel'), b = K.erzeugen(s, 'x', 'mittel'), c = K.erzeugen(s, 'y', 'mittel');
  assert.deepEqual(Array.from(a.start), Array.from(b.start));
  assert.notDeepEqual(Array.from(a.start), Array.from(c.start));
});

test('Generator: Schwierigkeit staffelt die Startzahlen', () => {
  const s = { form: 'wuerfel', n: 4, block: 'aus' };
  const z = STUFEN.map(st => K.erzeugen(s, 'staffel', st).startzahlen);
  assert.ok(z[0] > z[1] && z[1] > z[2] && z[2] >= z[3], z.join(' > '));
});

test('Tagesrätsel: gleicher Tag → gleicher Seed', () => {
  assert.equal(K.tagesSeed('2026-11-11T08:00:00Z', 'wuerfel'), K.tagesSeed('2026-11-11T20:00:00Z', 'wuerfel'));
  assert.notEqual(K.tagesSeed('2026-11-11', 'wuerfel'), K.tagesSeed('2026-11-12', 'wuerfel'));
});

test('Konflikte und Hinweis', () => {
  const s = { form: 'wuerfel', n: 4, block: 'aus' }, t = K.topologie(s);
  const p = K.erzeugen(s, 'h', 'mittel');
  const w = Int8Array.from(p.start);
  const leer = [...w.keys()].find(c => w[c] < 0);
  const h = K.hinweis(t, w, p.loesung);
  assert.equal(h.art, 'setzen');
  assert.equal(h.wert, p.loesung[h.zelle]);
  // falsche Zahl → Hinweis zeigt zuerst auf sie
  w[leer] = (p.loesung[leer] + 1) % 4;
  assert.deepEqual(K.hinweis(t, w, p.loesung), { art: 'falsch', zelle: leer });
  // Konflikt: Wert eines Nachbarn kopieren
  const nb = [...t.nachbarn[leer]].find(c => p.start[c] >= 0);
  w[leer] = p.start[nb];
  assert.ok(K.konflikte(t, w).has(leer));
});
