// Unit-Tests der Spielregeln. Aufruf: node --test tests/   (im Spielordner)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const R = require("../logic.js");
globalThis.AugurRegeln = R;
const KI = require("../ki.js");

test("Deck: 64 Karten, 52 Zahlen + je 4 Seher/Nebel/Omen, keine Dubletten", () => {
  const d = R.deck();
  assert.equal(d.length, 64);
  assert.equal(new Set(d).size, 64);
  assert.equal(d.filter(R.istZahl).length, 52);
  for (const art of ["seher", "nebel", "omen"]) assert.equal(d.filter(k => R.info(k).art === art).length, 4);
});

test("Pyramide: 1 → Max → 1, Max = 64 ÷ Spielerzahl abgerundet", () => {
  assert.equal(R.maxKarten(3), 21); assert.equal(R.maxKarten(4), 16);
  assert.equal(R.maxKarten(5), 12); assert.equal(R.maxKarten(6), 10);
  const p = R.rundenPlan(6, "voll");
  assert.deepEqual(p, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(R.rundenPlan(6, "auf"), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(R.rundenPlan(6, "kurz"), [1, 3, 5, 7, 9, 10, 9, 7, 5, 3, 1]);
  assert.deepEqual(R.rundenPlan(5, "kurz"), [1, 3, 5, 7, 9, 11, 12, 11, 9, 7, 5, 3, 1]);
});

test("Trumpf: oberste Karte; Sonderkarte oder leerer Stapel → kein Trumpf", () => {
  assert.equal(R.trumpfVon(["mo07", "so01"]).farbe, "mo");
  assert.equal(R.trumpfVon(["se2", "so01"]).farbe, null);
  assert.equal(R.trumpfVon(["om1"]).farbe, null);
  assert.equal(R.trumpfVon([]).farbe, null);
  assert.equal(R.trumpfVon([]).karte, null);
});

test("Austeilen: Max-Runde mit 4 Spielern lässt keinen Stapel übrig", () => {
  const a = R.austeilen(4, 16, 0, () => 0.5);
  assert.equal(a.stapel.length, 0);
  a.haende.forEach(h => assert.equal(h.length, 16));
  const b = R.austeilen(5, 12, 2);
  assert.equal(b.stapel.length, 4);
});

test("Geberregel: Summe der Ansagen darf nicht der Kartenzahl entsprechen", () => {
  // 5 Karten, die anderen haben zusammen 3 angesagt → Geber darf nicht 2 sagen
  assert.equal(R.verboteneAnsage(3, 5), 2);
  assert.equal(R.ansageErlaubt(2, 5, true, 3), false);
  assert.equal(R.ansageErlaubt(2, 5, false, 3), true);   // Nicht-Geber darf
  assert.equal(R.ansageErlaubt(3, 5, true, 3), true);
  // Andere haben schon mehr angesagt als Karten da sind → nichts verboten
  assert.equal(R.verboteneAnsage(7, 5), null);
  assert.equal(R.ansageErlaubt(0, 5, true, 7), true);
  // Grenzen
  assert.equal(R.ansageErlaubt(6, 5, false, 0), false);
  assert.equal(R.ansageErlaubt(-1, 5, false, 0), false);
  assert.equal(R.ansageErlaubt(1.5, 5, false, 0), false);
  // 1-Karten-Runde: Geber hat immer eine erlaubte Ansage
  for (const s of [0, 1, 2, 3]) assert.ok([0, 1].some(v => R.ansageErlaubt(v, 1, true, s)));
});

test("Bedienpflicht: Farbe bedienen, Sonderkarten immer erlaubt", () => {
  const hand = ["so03", "mo09", "se1", "ne2", "om3"];
  assert.deepEqual(R.erlaubt(hand, ["so10"]).sort(), ["ne2", "om3", "se1", "so03"].sort());
  assert.deepEqual(R.erlaubt(hand, ["st10"]).sort(), hand.slice().sort());   // kann nicht bedienen
  assert.deepEqual(R.erlaubt(hand, []).sort(), hand.slice().sort());
  // Sonderkarte zuerst: die erste Zahlenkarte danach bestimmt die Farbe
  assert.deepEqual(R.erlaubt(hand, ["ne1"]).sort(), hand.slice().sort());
  assert.deepEqual(R.erlaubt(hand, ["ne1", "mo02"]).sort(), ["mo09", "se1", "ne2", "om3"].sort());
  assert.equal(R.stichFarbe(["om1", "se2", "wo05", "so13"]), "wo");
});

test("Stichauswertung", () => {
  // höchste Karte der ausgespielten Farbe
  assert.equal(R.gewinner(["so05", "so11", "so02"], null), 1);
  // fremde Farbe zählt nicht
  assert.equal(R.gewinner(["so05", "mo13", "so06"], null), 2);
  // Trumpf schlägt Farbe
  assert.equal(R.gewinner(["so13", "mo02", "so12"], "mo"), 1);
  assert.equal(R.gewinner(["so13", "mo02", "mo03"], "mo"), 2);
  // erster Seher gewinnt immer
  assert.equal(R.gewinner(["mo13", "se3", "se1"], "mo"), 1);
  assert.equal(R.gewinner(["se4", "mo13"], "mo"), 0);
  // Nebel und Omen verlieren
  assert.equal(R.gewinner(["ne1", "so02", "om1"], null), 1);
  // Sonderkarte vorweg: erste Zahlenkarte bestimmt die Farbe
  assert.equal(R.gewinner(["om2", "wo03", "so13", "wo04"], null), 3);
  // nur Nebel: der erste gewinnt
  assert.equal(R.gewinner(["ne3", "ne1", "ne2"], null), 0);
  // Nebel + Omen: Omen verliert → der Nebel
  assert.equal(R.gewinner(["om1", "ne4", "om2"], "so"), 1);
  // nur Omen: das erste
  assert.equal(R.gewinner(["om4", "om2", "om3"], null), 0);
});

test("Omen: ±1 Pflicht, nie unter 0 und nie über die Kartenzahl", () => {
  assert.deepEqual(R.omenOptionen(0, 3), [1]);
  assert.deepEqual(R.omenOptionen(3, 3), [-1]);
  assert.deepEqual(R.omenOptionen(1, 3), [-1, 1]);
  assert.deepEqual(R.omenOptionen(0, 1), [1]);
});

test("Wertung", () => {
  assert.equal(R.wertung(0, 0, 3).punkte, 10);
  assert.equal(R.wertung(2, 2, 3).punkte, 20);
  assert.equal(R.wertung(3, 1, 5).punkte, -10);
  assert.equal(R.wertung(1, 4, 5).punkte, -15);
  // Bonus: ab 5 Karten 0 angesagt und 0 Stiche
  assert.equal(R.wertung(0, 0, 5, 0).punkte, 15);
  assert.equal(R.wertung(0, 0, 5, 0).bonus, 5);
  assert.equal(R.wertung(0, 0, 4, 0).punkte, 10);
  // per Omen auf 0 gedreht → kein Bonus
  assert.equal(R.wertung(0, 0, 6, 1).punkte, 10);
  // per Omen von 0 weg → kein Bonus
  assert.equal(R.wertung(1, 1, 6, 0).punkte, 15);
});

test("KI: Ansage respektiert die Geberregel", () => {
  for (let i = 0; i < 200; i++) {
    const n = 3 + (i % 4), karten = 1 + (i % R.maxKarten(n));
    const a = R.austeilen(n, karten, 0);
    const tr = R.trumpfVon(a.stapel).farbe, summe = i % (karten + 2);
    const ans = KI.ansage(a.haende[0], tr, n, true, summe);
    assert.ok(R.ansageErlaubt(ans, karten, true, summe), `Ansage ${ans} bei ${karten} Karten, Summe ${summe}`);
  }
});

test("KI: spielt immer regelkonform", () => {
  for (let i = 0; i < 300; i++) {
    const n = 3 + (i % 4), a = R.austeilen(n, 8, 0);
    const stich = a.haende.slice(1, 1 + (i % n)).map(h => h[0]);
    const c = KI.spielen(a.haende[0], stich, "so", (i % 3) - 1, n);
    assert.ok(R.darfSpielen(a.haende[0], stich, c));
  }
});

test("Omen: Summe darf nicht aufgehen, dann ±2 statt ±1", () => {
  // 3 Karten, Summe 2: +1 → Summe 3 verboten, also +2 (1 → 3)
  assert.deepEqual(R.omenOptionen(1, 3, 2), [-1, 2]);
  // 3 Karten, Summe 4: −1 → Summe 3 verboten, also −2 (2 → 0)
  assert.deepEqual(R.omenOptionen(2, 3, 4), [-2, 1]);
  // +2 läge über der Kartenzahl → nur −1
  assert.deepEqual(R.omenOptionen(2, 3, 2), [-1]);
  // −2 läge unter 0 → nur +1
  assert.deepEqual(R.omenOptionen(0, 3, 4), [1]);
  // gar keine Änderung möglich (1 Karte, alle 0) → Vorhersage bleibt
  assert.deepEqual(R.omenOptionen(0, 1, 0), [0]);
  assert.equal(R.summeAnsagen([{ ansage: 1 }, { ansage: 2 }, { ansage: null }]), 3);
});
