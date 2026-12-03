// Mehrspieler-Regeln. Start: node --test tests/mehrspieler.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const K = req('../kern/kern.js'), M = req('../kern/mehrspieler.js');

const SPEC = { form: 'wuerfel', n: 4, block: 'aus' };
const R = K.erzeugen(SPEC, 'mp', 'mittel');
const SP = [{ id: 'a', name: 'Anna' }, { id: 'b', name: 'Ben' }];
const offen = R => [...R.start.keys()].filter(c => R.start[c] < 0);
const falsch = (R, c) => (R.loesung[c] + 1) % 4;

test('Lösung steht nicht im Stand, neuer Gastgeber rechnet sie nach', () => {
  const { st, geheim } = M.neu(R, SP, { modus: 'koop' }, 0);
  assert.ok(!JSON.stringify(st).includes('loesung'));
  assert.deepEqual(M.geheimAus(st).loesung, geheim.loesung);
});

test('Koop: richtig wird gesetzt, falsch zählt Fehler, Fehlerlimit beendet', () => {
  let { st, geheim } = M.neu(R, SP, { modus: 'koop', fehlerLimit: 2, aufteilung: 'frei' }, 0);
  const [c1, c2] = offen(R);
  ({ st } = M.anwenden(st, { t: 'setzen', zelle: c1, wert: R.loesung[c1] }, 'a', geheim, 1));
  assert.equal(st.werte[c1], R.loesung[c1]); assert.equal(st.besitzer[c1], 0);
  ({ st } = M.anwenden(st, { t: 'setzen', zelle: c2, wert: falsch(R, c2) }, 'b', geheim, 2));
  assert.equal(st.werte[c2], -1); assert.equal(st.fehlerGesamt, 1);
  ({ st } = M.anwenden(st, { t: 'setzen', zelle: c2, wert: falsch(R, c2) }, 'b', geheim, 3));
  assert.equal(st.phase, 'ende'); assert.equal(st.ende.titel, 'verloren');
});

test('Koop: alles gelöst → gewonnen; Bereiche sperren fremde Zellen', () => {
  let { st, geheim } = M.neu(R, SP, { modus: 'koop', fehlerLimit: 0, aufteilung: 'bereiche' }, 0);
  const t = K.topologie(SPEC);
  const fremd = offen(R).find(c => !M.bereich(t, st, 0).has(c));
  const r = M.anwenden(st, { t: 'setzen', zelle: fremd, wert: R.loesung[fremd] }, 'a', geheim, 1);
  assert.equal(r.ereignis.art, 'fremd'); assert.equal(r.st.werte[fremd], -1);
  for (const c of offen(R)) {
    const wer = M.bereich(t, st, 0).has(c) ? 'a' : 'b';
    ({ st } = M.anwenden(st, { t: 'setzen', zelle: c, wert: R.loesung[c] }, wer, geheim, 5));
  }
  assert.equal(st.phase, 'ende'); assert.equal(st.ende.titel, 'gewonnen');
});

test('Wettrennen: Stand enthält keine Zahlen der anderen, Erster gewinnt, Strafzeit', () => {
  let { st, geheim } = M.neu(R, SP, { modus: 'rennen', strafSek: 10, hinweise: 0, sieg: 'erster' }, 1000);
  const cs = offen(R);
  ({ st } = M.anwenden(st, { t: 'setzen', zelle: cs[0], wert: falsch(R, cs[0]) }, 'a', geheim, 2000));
  assert.equal(st.rennen.a.strafeMs, 10000);
  for (const c of cs) ({ st } = M.anwenden(st, { t: 'setzen', zelle: c, wert: R.loesung[c] }, 'a', geheim, 61000));
  assert.ok(!('werte' in st));
  assert.equal(st.phase, 'ende'); assert.equal(st.ende.zeilen[0].name, 'Anna'); assert.ok(st.ende.zeilen[0].sieger);
  assert.equal(st.rennen.a.fertigMs, 60000);
});

test('Wettrennen: Hinweise gesperrt, wenn 0 erlaubt', () => {
  const { st, geheim } = M.neu(R, SP, { modus: 'rennen', hinweise: 0, sieg: 'erster' }, 0);
  assert.equal(M.anwenden(st, { t: 'hinweis' }, 'a', geheim, 1).st, st);
});

test('Revierkampf: nur wer dran ist, Punkte, Bonus, Zugwechsel, Abzug bei falsch', () => {
  let { st, geheim } = M.neu(R, SP, { modus: 'revier', zuege: 1, zugSek: 0, punkte: 'normal', joker: true, falschZeigen: false, hinweise: 1 }, 0);
  const [c1, c2] = offen(R);
  assert.equal(M.anwenden(st, { t: 'setzen', zelle: c1, wert: R.loesung[c1] }, 'b', geheim, 1).st, st);   // Ben ist nicht dran
  ({ st } = M.anwenden(st, { t: 'setzen', zelle: c1, wert: R.loesung[c1] }, 'a', geheim, 1));
  assert.ok(st.spieler[0].punkte >= 10); assert.equal(st.dran, 1);
  ({ st } = M.anwenden(st, { t: 'setzen', zelle: c2, wert: falsch(R, c2) }, 'b', geheim, 2));
  assert.equal(st.spieler[1].punkte, -5); assert.equal(st.werte[c2], -1); assert.equal(st.letzter.wert, null);
  assert.equal(st.dran, 0);
});

test('Revierkampf: Joker doppelt + sperren, Zugzeit läuft ab', () => {
  let { st, geheim } = M.neu(R, SP, { modus: 'revier', zuege: 1, zugSek: 30, punkte: 'normal', joker: true, hinweise: 0 }, 0);
  const cs = offen(R);
  ({ st } = M.anwenden(st, { t: 'joker', art: 'doppelt' }, 'a', geheim, 1));
  assert.equal(st.zugRest, 2);
  ({ st } = M.anwenden(st, { t: 'joker', art: 'sperren', zelle: cs[5] }, 'a', geheim, 1));
  ({ st } = M.anwenden(st, { t: 'setzen', zelle: cs[0], wert: R.loesung[cs[0]] }, 'a', geheim, 2));
  assert.equal(st.dran, 0);
  ({ st } = M.anwenden(st, { t: 'setzen', zelle: cs[1], wert: R.loesung[cs[1]] }, 'a', geheim, 3));
  assert.equal(st.dran, 1);
  assert.equal(M.anwenden(st, { t: 'setzen', zelle: cs[5], wert: R.loesung[cs[5]] }, 'b', geheim, 4).st, st);   // gesperrt
  const n = M.tick(st, 3 + 31000);
  assert.ok(n); assert.equal(n.dran, 0);
  assert.equal(n.gesperrt[cs[5]], undefined, 'Sperre endet, wenn der Sperrende wieder dran ist');
});

test('Revierkampf: volles Brett beendet mit Rangliste', () => {
  let { st, geheim } = M.neu(R, SP, { modus: 'revier', zuege: 3, zugSek: 0, punkte: 'normal' }, 0);
  for (const c of offen(R)) ({ st } = M.anwenden(st, { t: 'setzen', zelle: c, wert: R.loesung[c] }, st.spieler[st.dran].id, geheim, 1));
  assert.equal(st.phase, 'ende');
  const summe = st.spieler.reduce((s, p) => s + p.punkte, 0);
  assert.ok(summe > offen(R).length * 10, 'Boni wurden vergeben');
  assert.equal(st.ende.zeilen.filter(z => z.sieger).length, 1, 'genau ein Sieger');
  assert.ok(st.ende.zeilen[0].sieger, 'Sieger steht oben');
});
