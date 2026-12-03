// Unit-Tests der Spielregeln.  Start:  node --test games/tessera/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const L = require("../logik.js");
const SETS = require("../plaettchen.js");

// kleiner fester Zufall, damit Tests reproduzierbar sind
function zufall(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pl = (t, r = 0, m = null) => ({ t, r, n: 0, m });

test("Datentabelle: jeder Anschluss genau einmal, Kanten passen zu den Gebieten", () => {
  for (const id of Object.keys(L.typen)) {
    const T = L.typ(id), belegt = new Array(12).fill(0);
    T.gebiete.forEach(g => g.ports.forEach(p => belegt[p]++));
    assert.deepEqual(belegt, new Array(12).fill(1), id + ": Anschlüsse");
    for (let s = 0; s < 4; s++) {
      const art = [0, 1, 2].map(k => T.gebiete[T.portSeg[s * 3 + k]].a).join("");
      const soll = { S: "SSS", W: "LWL", L: "LLL" }[T.kanten[s]];
      assert.equal(art, soll, id + ": Kante " + "NESW"[s]);
    }
    T.gebiete.forEach(g => { if (g.a === "M") assert.equal(g.ports.length, 0); if (g.b) assert.equal(g.a, "S"); });
  }
});

test("Set: 72 Plättchen + Startplättchen, 10 Bonussymbole", () => {
  const set = SETS.basis;
  assert.equal(set.plaettchen.reduce((a, p) => a + p.n, 0), 72);
  assert.equal(set.plaettchen.reduce((a, p) => a + p.n * p.gebiete.reduce((b, g) => b + (g.b || 0), 0), 0), 10);
  const st = L.neuesSpiel([{ id: "a" }, { id: "b" }], {}, zufall(1));
  assert.equal(st.gesamt, 73);
  const doppelt = L.neuesSpiel([{ id: "a" }, { id: "b" }], { doppelt: true }, zufall(1));
  assert.equal(doppelt.gesamt, 145);
});

test("Drehung: Kanten wandern im Uhrzeigersinn", () => {
  assert.equal(L.kante("kappe", 0, 0), "S");
  assert.equal(L.kante("kappe", 1, 1), "S");   // Nord → Ost
  assert.equal(L.kante("kappe", 2, 2), "S");
  assert.equal(L.kante("kappe", 3, 3), "S");
  assert.equal(L.kante("kappe", 1, 0), "L");
  assert.equal(L.gegenPort(0), 8);    // N0 (West-Ende) trifft S2 (West-Ende)
  assert.equal(L.gegenPort(4), 10);   // E1 trifft W1
});

test("Anlegen: Kanten müssen passen, Nachbar nötig, Feld frei", () => {
  const brett = { "0,0": pl("kappeGerade") };          // N Siedlung, O/W Weg, S Land
  assert.equal(L.passt(brett, "gerade", 1, 0, 1), true);  // Weg O–W an Weg
  assert.equal(L.passt(brett, "gerade", 1, 0, 0), false); // Land an Weg
  assert.equal(L.passt(brett, "kappe", 0, -1, 2), true);  // Siedlung an Siedlung
  assert.equal(L.passt(brett, "kappe", 0, -1, 0), false); // Land an Siedlung
  assert.equal(L.passt(brett, "kappe", 5, 5, 0), false);  // ohne Nachbarn
  assert.equal(L.passt(brett, "kappe", 0, 0, 0), false);  // belegt
  const m = L.moeglichkeiten(brett, "gerade");
  assert.ok(m.some(o => o.x === 1 && o.y === 0) && m.every(o => L.passt(brett, "gerade", o.x, o.y, o.r)));
});

test("Gebiete: Weg über drei Plättchen ist fertig, wenn beide Enden zu sind", () => {
  const brett = { "0,0": pl("kappeGerade"), "-1,0": pl("gabel"), "1,0": pl("gabel") };
  const A = L.analysiere(brett), weg = A.gruppeVon("0,0", 1);
  assert.equal(weg.art, "W"); assert.equal(weg.nK, 3); assert.equal(weg.offen, 0);
  assert.equal(L.fertig(weg), true); assert.equal(L.punkte(weg, false), 3);
  // Siedlung (Kappe) ist noch offen
  assert.equal(L.fertig(A.gruppeVon("0,0", 0)), false);
});

test("Gebiete: Land wird durch Wege getrennt und kennt seine Siedlungen", () => {
  const brett = { "0,0": pl("kappeGerade"), "0,-1": pl("kappe", 2) };
  const A = L.analysiere(brett);
  const nordLand = A.gruppeVon("0,0", 2), suedLand = A.gruppeVon("0,0", 3);
  assert.notEqual(nordLand.id, suedLand.id);
  const siedlung = A.gruppeVon("0,0", 0);
  assert.ok(nordLand.nbS[siedlung.id]);
  assert.ok(!suedLand.nbS[siedlung.id]);
  // Land der oberen Kappe hängt am nördlichen Landstreifen? Nein — die Siedlung liegt dazwischen.
  assert.notEqual(A.gruppeVon("0,-1", 1).id, nordLand.id);
});

test("Wertung im Zug: Siedlung schließen, Figur kommt zurück", () => {
  const st = L.neuesSpiel([{ id: "a" }, { id: "b" }], { start: 0 }, zufall(3));
  st.ziehung = { t: "kappe", nr: 1, zurueck: [] };
  assert.equal(L.lege(st, "a", 0, -1, 2), true);
  assert.equal(st.teil, "figur");
  const opt = L.figurOptionen(st);
  assert.ok(opt.includes(0));
  assert.equal(L.setze(st, "a", 0, zufall(4)), true);
  assert.equal(st.spieler[0].punkte, 4);           // 2 Plättchen × 2
  assert.equal(st.spieler[0].frei, 7);             // Figur ist zurück
  assert.equal(st.brett["0,-1"].m, null);
  assert.equal(st.wertungen.length, 1);
  assert.equal(st.wertungen[0].art, "S");
  assert.equal(st.am, 1);
});

test("Wertung: Bonussymbol zählt doppelt, Gleichstand bekommen alle", () => {
  // Zwei Kappen + Bonus-Ecke: eckeB (N+W Siedlung mit Bonus)
  const brett = {
    "0,0": pl("eckeB", 0, { s: 0, sp: 0 }),   // Siedlung N+W
    "0,-1": pl("kappe", 2, null),            // schließt Nord
    "-1,0": pl("kappe", 1, { s: 0, sp: 1 })  // schließt West (Kappe nach Osten)
  };
  const A = L.analysiere(brett), gr = A.gruppeVon("0,0", 0);
  assert.equal(L.fertig(gr), true);
  assert.equal(gr.bonus, 1);
  assert.equal(L.punkte(gr, false), 2 * 3 + 2);
  assert.deepEqual(L.mehrheit(gr), [0, 1]);
});

test("Mehrheit: mehr Figuren gewinnt allein", () => {
  const gr = { meeples: [{ sp: 2 }, { sp: 2 }, { sp: 0 }] };
  assert.deepEqual(L.mehrheit(gr), [2]);
  assert.deepEqual(L.mehrheit({ meeples: [] }), []);
});

test("Figur nur in freie Gebiete", () => {
  const st = L.neuesSpiel([{ id: "a" }, { id: "b" }], { start: 0 }, zufall(5));
  st.brett["0,0"].m = { s: 1, sp: 1 };            // Weg des Startplättchens besetzt
  st.spieler[1].frei--;
  st.ziehung = { t: "gerade", nr: 1, zurueck: [] };
  assert.equal(L.lege(st, "a", 1, 0, 1), true);
  const opt = L.figurOptionen(st);
  assert.ok(!opt.includes(0), "Weg hängt am besetzten Weg");
  assert.ok(opt.includes(1) && opt.includes(2), "Land ist frei");
  assert.equal(L.setze(st, "a", 0), false);
  assert.equal(L.lege(st, "b", 2, 0, 1), false, "nicht am Zug");
});

test("Wahrzeichen: von 8 Plättchen umgeben = 9 Punkte, sonst Endwertung 1 + Nachbarn", () => {
  const brett = {};
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) brett[x + "," + y] = pl("mal");
  brett["0,0"].m = { s: 0, sp: 0 };
  let A = L.analysiere(brett), gr = A.gruppeVon("0,0", 0);
  assert.equal(L.fertig(gr), true); assert.equal(L.punkte(gr, false), 9);
  delete brett["1,1"];
  A = L.analysiere(brett); gr = A.gruppeVon("0,0", 0);
  assert.equal(L.fertig(gr), false); assert.equal(L.punkte(gr, true), 8);
});

test("Wahrzeichen wird auch gewertet, wenn ein Nachbar das letzte Feld füllt", () => {
  const st = L.neuesSpiel([{ id: "a" }, { id: "b" }], { start: 0 }, zufall(7));
  st.brett = {};
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) if (!(x === 1 && y === 1)) st.brett[x + "," + y] = pl("mal");
  st.brett["0,0"].m = { s: 0, sp: 1 }; st.spieler[1].frei = 6;
  st.ziehung = { t: "mal", nr: 1, zurueck: [] };
  assert.equal(L.lege(st, "a", 1, 1, 0), true);
  L.setze(st, "a", -1, zufall(8));
  assert.equal(st.spieler[1].punkte, 9);
  assert.equal(st.spieler[1].frei, 7);
});

test("Endwertung: offene Wege, Siedlungen und Wahrzeichen", () => {
  const st = L.neuesSpiel([{ id: "a" }, { id: "b" }], { start: 0 }, zufall(9));
  st.brett = {
    "0,0": pl("kappeGerade", 0, { s: 1, sp: 0 }),   // Weg O–W, offen über 2 Plättchen → 2
    "1,0": pl("gerade", 1, null),
    "0,-1": pl("eckeB", 2, { s: 0, sp: 1 }),        // Siedlung O+S mit Bonus, offen: 2 Plättchen + 1 → 3
    "0,1": pl("mal", 0, { s: 0, sp: 1 })            // Wahrzeichen mit 2 Nachbarn (0,0 und 1,0) → 3
  };
  assert.equal(L.kante("eckeB", 2, 2), "S");
  L.beende(st);
  assert.equal(st.teil, "fertig");
  const ev = art => st.endwertung.find(e => e.art === art);
  assert.equal(ev("W").punkte, 2);
  assert.equal(ev("S").punkte, 3);
  assert.equal(ev("M").punkte, 3);
  assert.equal(st.spieler[0].punkte, 2);
  assert.equal(st.spieler[1].punkte, 6);
});

test("Endwertung Land: 3 Punkte je angrenzender FERTIGER Siedlung", () => {
  const st = L.neuesSpiel([{ id: "a" }, { id: "b" }], { start: 0 }, zufall(11));
  st.brett = {
    "0,0": pl("kappe", 0, { s: 1, sp: 0 }),   // Land von 0,0 mit Figur von a
    "0,-1": pl("kappe", 2, null),             // schließt die Siedlung (fertig)
    "0,1": pl("kappe", 2, null)               // Kappe im Süden: Siedlung offen, grenzt ans selbe Land
  };
  L.beende(st);
  const land = st.endwertung.find(e => e.art === "L");
  assert.equal(land.punkte, 3);
  assert.deepEqual(land.sieger, [0]);
  assert.equal(st.spieler[0].punkte, 3);
});

test("Ziehen: Unpassendes kommt zurück in den Stapel", () => {
  const st = L.neuesSpiel([{ id: "a" }, { id: "b" }], { start: 0 }, zufall(12));
  // Brett komplett von Siedlungskanten umschlossen bis auf eine Wegstelle → 'mal' passt nirgends
  st.brett = { "0,0": pl("voll") };
  for (const k in st.rest) st.rest[k] = 0;
  st.rest.mal = 3; st.rest.kappe = 1;
  L.ziehe(st, zufall(13));
  assert.equal(st.ziehung.t, "kappe");
  assert.equal(st.rest.mal, 3, "zurückgelegt, nicht verbraucht");
  assert.equal(st.rest.kappe, 0);
  // Jetzt passt nichts mehr → Spielende
  st.rest.kappe = 0;
  L.ziehe(st, zufall(14));
  assert.equal(st.teil, "fertig");
});

for (const [n, doppelt, stufe] of [[2, false, 2], [3, false, 1], [4, false, 2], [6, true, 2], [5, true, 1]]) {
  test(`Komplette Partie mit ${n} Bots (Stufe ${stufe}${doppelt ? ", zwei Sets" : ""}) läuft durch`, () => {
    const rng = zufall(100 + n);
    const st = L.neuesSpiel(Array.from({ length: n }, (_, i) => ({ id: "p" + i })), { doppelt }, rng);
    let zuege = 0;
    while (st.teil !== "fertig" && zuege < 400) {
      const z = L.botZug(st, stufe, rng);
      const id = st.spieler[st.am].id;
      assert.ok(z, "Bot findet einen Zug");
      assert.equal(L.lege(st, id, z.x, z.y, z.r, rng), true);
      if (st.teil === "figur") assert.equal(L.setze(st, id, z.s, rng), true);
      zuege++;
      // Figuren gehen nie verloren
      const aufBrett = Array(n).fill(0);
      for (const k in st.brett) if (st.brett[k].m) aufBrett[st.brett[k].m.sp]++;
      st.spieler.forEach((p, i) => assert.equal(p.frei + aufBrett[i], L.FIGUREN));
    }
    assert.equal(st.teil, "fertig");
    assert.ok(Object.keys(st.brett).length > (doppelt ? 100 : 50));
    st.spieler.forEach(p => assert.ok(p.punkte >= 0));
    assert.ok(L.rangliste(st)[0].sieger);
  });
}

test("Mittlerer Bot schlägt leichte Bots meistens", () => {
  let siege = 0;
  for (let i = 0; i < 6; i++) {
    const rng = zufall(500 + i);
    const st = L.neuesSpiel([{ id: "m" }, { id: "l" }], { start: i % 2 }, rng);
    while (st.teil !== "fertig") {
      const stufe = st.am === 0 ? 2 : 1, id = st.spieler[st.am].id, z = L.botZug(st, stufe, rng);
      L.lege(st, id, z.x, z.y, z.r, rng);
      if (st.teil === "figur") L.setze(st, id, z.s, rng);
    }
    if (st.spieler[0].punkte > st.spieler[1].punkte) siege++;
  }
  assert.ok(siege >= 4, "mittel gewinnt " + siege + "/6");
});
