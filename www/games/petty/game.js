/* =============================================================================
 * PETTY — game.js (GENERIERT von tools/build.js — NICHT direkt bearbeiten!)
 * Quellen: cards.js (Daten) + rules.js (Engine) + bots.js (Bots) + glue.js (UI).
 * Änderungen in den Quellen vornehmen, dann `node tools/build.js`.
 * ============================================================================= */

/* ===== cards.js ===== */
/* =============================================================================
 * PETTY — Kartendaten (reine Daten, keine Logik, kein DOM, kein Netz)
 * -----------------------------------------------------------------------------
 * Alles, was man zum Balancing/Erweitern braucht, steht hier. Die ANZEIGETEXTE
 * (Name, Beschreibung, Fragen) liegen übersetzbar in i18n/<lang>.js unter den
 * Schlüsseln:
 *     petty.card.<id>.name   petty.card.<id>.desc
 *     petty.frage.<id>
 * Die Engine (rules.js) kennt nur die IDs und die Effekt-Struktur von hier.
 *
 * SPIELZIEL: Wer zuerst KEINE Handkarten mehr hat, gewinnt. Es gibt KEINE Chips
 * und KEIN Auffüllen. „Strafe" heißt immer: der Bestrafte muss Karten ZIEHEN
 * (kommt dem Sieg also weiter weg). Angriffe lassen das Ziel ziehen, manche Karten
 * drücken dem Ziel eine eigene Karte auf (man selbst wird dadurch schneller leer).
 *
 * Felder je Ärger-Karte:
 *   id          eindeutiger Schlüssel (auch i18n-Schlüssel)
 *   kat         'chip' | 'hand' | 'vote' | 'duell' | 'chaos'  (nur zur Gruppierung/Optik;
 *               'chip' heißt jetzt „Zieh-/Strafkarte", der Name blieb fürs Farbschema)
 *   zielTyp     'spieler'   – ein Mitspieler wird beim Ausspielen gewählt
 *               'reichster' – Ziel ist der Spieler mit den MEISTEN Handkarten (Regel in rules.js)
 *               'zwei'      – zwei Mitspieler werden gewählt (Wahlfälschung)
 *               'selbst'    – wirkt auf den Ausspielenden
 *               'keiner'    – globaler Effekt ohne Ziel
 *   duell       true  = das Ziel darf sich per SSSB-Duell wehren
 *               false = kein Duell möglich (Regelvorgabe)
 *   pflichtDuell true = die Karte ERZWINGT ein Duell (nur spielbar mit Duellkarte;
 *                       Ziel ohne Duellkarte kann nicht verteidigen)
 *   reaktion    true  = nicht im Zug ausspielbar, nur als Reaktion aufs Angegriffenwerden
 *   effekt      { typ, ... }  – wird von rules.js in anwendenEffekt() ausgewertet
 * ============================================================================= */
(function (root) {
  'use strict';

  // Die vier Duell-Symbole. Sind ganz normale Handkarten.
  var DUELL = ['schere', 'stein', 'papier', 'brunnen'];

  // Schnick-Schnack-Schnuck-Brunnen: wer schlägt wen.
  //   Schere  schlägt Papier
  //   Papier  schlägt Stein und Brunnen
  //   Stein   schlägt Schere
  //   Brunnen schlägt Stein und Schere
  var SCHLAEGT = {
    schere: ['papier'],
    stein: ['schere'],
    papier: ['stein', 'brunnen'],
    brunnen: ['stein', 'schere']
  };

  // Ärger-Karten. Reihenfolge = Anzeigereihenfolge in Listen.
  var AERGER = [
    // ── Strafkarten (Ziehen) ───────────────────────────────────────────────────
    { id: 'steuerpruefung', kat: 'chip', zielTyp: 'reichster', duell: true,
      effekt: { typ: 'zielZieht', menge: 1 } },
    { id: 'taschendieb', kat: 'chip', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'zielZieht', menge: 1, bedingung: 'zielHatWenigerKarten' } },
    { id: 'umverteilung', kat: 'chip', zielTyp: 'keiner', duell: false,
      effekt: { typ: 'alleZiehen', menge: 1 } },
    { id: 'robinhood', kat: 'chip', zielTyp: 'keiner', duell: false,
      effekt: { typ: 'fuehrenderZieht', menge: 1 } },
    { id: 'wettschulden', kat: 'chip', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'wettschulden', menge: 2, rueck: 1 } },

    // ── Hand ─────────────────────────────────────────────────────────────────
    { id: 'handtausch', kat: 'hand', zielTyp: 'spieler', duell: true, selten: true,
      effekt: { typ: 'handTausch' } },
    { id: 'kartenklau', kat: 'hand', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'aufdruecken', menge: 1 } },
    { id: 'fehlzuendung', kat: 'hand', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'zielZieht', menge: 2 } },
    { id: 'weitergeben', kat: 'hand', zielTyp: 'keiner', duell: false,
      effekt: { typ: 'handLinks' } },
    { id: 'blick', kat: 'hand', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'zielZieht', menge: 1 } },

    // ── Abstimmung ──────────────────────────────────────────────────────────
    { id: 'doppelstimme', kat: 'vote', zielTyp: 'selbst', duell: false,
      effekt: { typ: 'doppelstimme' } },
    { id: 'stimmenklau', kat: 'vote', zielTyp: 'spieler', duell: true, selten: true,
      effekt: { typ: 'stimmenklau' } },
    { id: 'wahlfaelschung', kat: 'vote', zielTyp: 'zwei', duell: false,
      effekt: { typ: 'wahlfaelschung' } },
    { id: 'enthaltung', kat: 'vote', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'enthaltung' } },
    { id: 'neuwahl', kat: 'vote', zielTyp: 'keiner', duell: false,
      effekt: { typ: 'neuwahl' } },

    // ── Duell ────────────────────────────────────────────────────────────────
    { id: 'gezinkt', kat: 'duell', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'gezinkt' } },
    { id: 'scherekaputt', kat: 'duell', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'scherekaputt' } },
    { id: 'schiedsrichter', kat: 'duell', zielTyp: 'selbst', duell: false, selten: true,
      effekt: { typ: 'schiedsrichter' } },
    { id: 'rueckspiegel', kat: 'duell', zielTyp: 'keiner', duell: false, reaktion: true, selten: true,
      effekt: { typ: 'rueckspiegel' } },
    { id: 'doppeltodernichts', kat: 'duell', zielTyp: 'spieler', duell: true, pflichtDuell: true,
      effekt: { typ: 'doppeltodernichts', menge: 2 } },

    // ── Chaos ────────────────────────────────────────────────────────────────
    { id: 'zwangspause', kat: 'chaos', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'zwangspause' } },
    { id: 'rollentausch', kat: 'chaos', zielTyp: 'keiner', duell: false, selten: true,
      effekt: { typ: 'handTauschFuehrender' } },
    { id: 'schutzgeld', kat: 'chaos', zielTyp: 'spieler', duell: true,
      effekt: { typ: 'schutzgeld', menge: 1 } },
    { id: 'gruppenzwang', kat: 'chaos', zielTyp: 'keiner', duell: false,
      effekt: { typ: 'alleAndereZiehen', menge: 1 } },
    { id: 'suendenbock', kat: 'chaos', zielTyp: 'spieler', duell: false, selten: true,
      effekt: { typ: 'suendenbock' } }
  ];

  var AERGER_INDEX = {};
  AERGER.forEach(function (c) { AERGER_INDEX[c.id] = c; });

  // Frage-Karten: nur IDs; der Text steht übersetzbar unter petty.frage.<id>.
  // Leicht erweiterbar: hier eine ID ergänzen und in allen i18n/<lang>.js den Text.
  var FRAGEN = [];
  for (var i = 1; i <= 36; i++) FRAGEN.push('q' + (i < 10 ? '0' + i : i));

  // Deck-Rezept (Startwerte, leicht änderbar).
  var REZEPT = {
    duellProSymbol: 8,       // je Symbol 8 Karten → 32 Duellkarten
    aergerNormal: 2,         // je Ärger-Karte 2 Stück …
    aergerSelten: 1,         // … starke Karten nur 1 Stück (c.selten)
    startHand: 5,            // Starthand; es wird NICHT aufgefüllt (leere Hand = Sieg)
    opferDeckel: 3,          // max. Strafkarten, die eine Karte gegen das Opfer ziehen lässt
    // Das Opfer zöge beim Opferwerden so viele „Spott-Strafkarten". BEWUSST 0: in der
    // Kartenwirtschaft füllt ein Ante reihum alle Hände nach und verhindert das Leeren
    // (⌀ ~38 statt ~15 Runden, viele Partien liefen in den Rundendeckel). Das Opfer wird
    // ohnehin bestraft, weil die ganze Runde (doppelt ziehend) auf es zielt.
    opferAnte: 0,
    // Sicherung gegen Endlospartien: Nach so vielen Runden ohne Sieger gewinnt,
    // wer die wenigsten Karten hält (Münzwurf bei Gleichstand). 0 = aus.
    rundenDeckel: 40
  };

  // Baut die Multiset-Liste der Karten-IDs für ein frisches Deck (ungemischt).
  function deckListe(rezept) {
    var r = rezept || REZEPT, liste = [];
    DUELL.forEach(function (s) {
      for (var k = 0; k < r.duellProSymbol; k++) liste.push(s);
    });
    AERGER.forEach(function (c) {
      var n = c.selten ? r.aergerSelten : r.aergerNormal;
      for (var k = 0; k < n; k++) liste.push(c.id);
    });
    return liste;
  }

  // Optik je Karte (für Hand-Fächer UND die Tisch-Stapel; eine Quelle).
  var EMOJI = {
    schere: '✂️', stein: '🪨', papier: '📄', brunnen: '⛲',
    steuerpruefung: '🧾', taschendieb: '🖐️', umverteilung: '🔄', robinhood: '🏹', wettschulden: '🎲',
    handtausch: '🔁', kartenklau: '🫳', fehlzuendung: '💥', weitergeben: '➡️', blick: '👀',
    doppelstimme: '✌️', stimmenklau: '🗳️', wahlfaelschung: '🧮', enthaltung: '🚫', neuwahl: '📣',
    gezinkt: '🎴', scherekaputt: '✂️', schiedsrichter: '🤝', rueckspiegel: '🪞', doppeltodernichts: '🎰',
    zwangspause: '⏸️', rollentausch: '🔃', schutzgeld: '🛡️', gruppenzwang: '👥', suendenbock: '🐐'
  };
  var KATFARBE = {
    symbol: { bg: '#24324d', fg: '#eaf0ff' },
    chip:   { bg: '#3a2b12', fg: '#ffe7bd' },
    hand:   { bg: '#123a2b', fg: '#c8f7e2' },
    vote:   { bg: '#2b1240', fg: '#e8c8ff' },
    duell:  { bg: '#3a1226', fg: '#ffc8dc' },
    chaos:  { bg: '#3a3312', fg: '#f5efbd' }
  };
  function look(id) {
    var kat = istDuell(id) ? 'symbol' : ((AERGER_INDEX[id] && AERGER_INDEX[id].kat) || 'chip');
    return { kat: kat, emoji: EMOJI[id] || '🎴', farbe: KATFARBE[kat] || KATFARBE.chip };
  }

  function istDuell(id) { return DUELL.indexOf(id) >= 0; }
  function istAerger(id) { return !!AERGER_INDEX[id]; }
  function aerger(id) { return AERGER_INDEX[id] || null; }
  // schlaegt(a, b): true, wenn Symbol a das Symbol b schlägt.
  function schlaegt(a, b) { return (SCHLAEGT[a] || []).indexOf(b) >= 0; }

  var API = {
    DUELL: DUELL, SCHLAEGT: SCHLAEGT, AERGER: AERGER, FRAGEN: FRAGEN, REZEPT: REZEPT,
    EMOJI: EMOJI, KATFARBE: KATFARBE, look: look,
    deckListe: deckListe, istDuell: istDuell, istAerger: istAerger, aerger: aerger, schlaegt: schlaegt
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.PettyCards = API;
})(typeof window !== 'undefined' ? window : globalThis);


/* ===== rules.js ===== */
/* =============================================================================
 * PETTY — Regel-Engine (reine Logik, kein DOM, kein Netz)
 * -----------------------------------------------------------------------------
 * Host-autoritativ: Der Host hält den vollen Stand, wendet Züge mit reduce()
 * an und verteilt das Ergebnis. Gäste rendern nur die für sie bestimmte Sicht
 * (sichtFuer). Determinismus über einen Seed im Stand (für Tests + Replays).
 *
 * Ziel: Wer zuerst KEINE Handkarten mehr hat, gewinnt. Keine Chips, kein Auffüllen.
 * „Strafe" = Karten ziehen. Siehe cards.js.
 *
 * Phasen (state.phase):
 *   'vote'         Stimmen werden verdeckt gesammelt
 *   'voteReveal'   Stimmen aufgedeckt, Host drückt weiter
 *   'duell'        SSSB-Duell (grund 'angriff' = Verteidigung, 'votetie' = Stichentscheid)
 *   'verteidigung' Ziel entscheidet: Duell / hinnehmen / Rückspiegel
 *   'aergern'      Ärger-Runde, reihum eine Karte oder passen
 *   'ende'         Spielende (von der Menü-Bibliothek gerendert)
 *
 * Alle meine Auslegungen mehrdeutiger Regeln stehen als Kommentar an Ort und Stelle
 * und gesammelt in README.md / CLAUDE.md.
 * ============================================================================= */
(function (root) {
  'use strict';

  var C = (typeof module !== 'undefined' && module.exports)
    ? require('./cards.js') : root.PettyCards;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ── Seeded RNG (LCG) ─────────────────────────────────────────────────────
     Liegt im Stand, damit Host-Berechnungen deterministisch und testbar sind. */
  function rand(st) {
    st.seed = (st.seed * 1664525 + 1013904223) >>> 0;
    return st.seed / 4294967296;
  }
  function randInt(st, n) { return Math.floor(rand(st) * n); }
  function shuffle(st, arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = randInt(st, i + 1); var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }
  function pick(st, arr) { return arr.length ? arr[randInt(st, arr.length)] : null; }

  /* ── Spieler-Helfer ───────────────────────────────────────────────────────── */
  function sp(st, id) { for (var i = 0; i < st.spieler.length; i++) if (st.spieler[i].id === id) return st.spieler[i]; return null; }
  function idx(st, id) { for (var i = 0; i < st.spieler.length; i++) if (st.spieler[i].id === id) return i; return -1; }
  function aktive(st) { return st.spieler.filter(function (p) { return !p.out; }); }
  function aktiveIds(st) { return aktive(st).map(function (p) { return p.id; }); }
  // „Links von" = nächster Index im (festen) Spieler-Array, out-Spieler überspringend.
  function linkerNachbar(st, id) {
    var n = st.spieler.length, start = idx(st, id);
    for (var k = 1; k <= n; k++) { var p = st.spieler[(start + k) % n]; if (!p.out && p.id !== id) return p.id; }
    return null;
  }

  // „reichste" = MEISTE Handkarten (am weitesten vom Sieg weg),
  // „aermste"  = WENIGSTE Handkarten (der/die Führende). Namen aus der Chip-Zeit behalten.
  function reichste(st, unter) {
    var list = unter || aktive(st);
    if (!list.length) return [];
    var max = Math.max.apply(null, list.map(function (p) { return p.hand.length; }));
    return list.filter(function (p) { return p.hand.length === max; });
  }
  function aermste(st, unter) {
    var list = unter || aktive(st);
    if (!list.length) return [];
    var min = Math.min.apply(null, list.map(function (p) { return p.hand.length; }));
    return list.filter(function (p) { return p.hand.length === min; });
  }

  /* ── Deck / Hand ──────────────────────────────────────────────────────────── */
  function nachfuellen(st) {
    if (st.deck.length) return;
    if (!st.ablage.length) return;         // nichts mehr da
    st.deck = shuffle(st, st.ablage);
    st.ablage = [];
  }
  function ziehe(st) { nachfuellen(st); return st.deck.length ? st.deck.pop() : null; }
  function ziehAuf(st, p, max) {
    while (p.hand.length < max) { var c = ziehe(st); if (c == null) break; p.hand.push(c); }
  }
  function ausHand(p, karte) {
    var i = p.hand.indexOf(karte); if (i < 0) return false; p.hand.splice(i, 1); return true;
  }
  function usableDuell(st, p) {
    var sperre = (st.mods.scherekaputt || {})[p.id];
    return p.hand.filter(function (c) {
      if (!C.istDuell(c)) return false;
      if (sperre && c === 'schere') return false;
      return true;
    });
  }
  function kannDuell(st, a, b) { return usableDuell(st, a).length > 0 && usableDuell(st, b).length > 0; }

  /* ── Ereignisse (für Sound/Animation in der Oberfläche) ─────────────────────
     Ein Hook pro Ereignis: die Oberfläche feuert Sound, wenn sich id ändert. */
  function ereignis(st, typ, extra) {
    st.ereignisId = (st.ereignisId || 0) + 1;
    st.letztesEreignis = Object.assign({ id: st.ereignisId, typ: typ }, extra || {});
    st.log = st.log || [];
    st.log.push(st.letztesEreignis);
    if (st.log.length > 50) st.log.shift();
  }

  /* ── Strafe = Ziehen / Aufdrücken ───────────────────────────────────────────
     Es gibt keine Chips. „Bestrafen" heißt Karten ziehen (Hand wächst → weiter vom
     Sieg weg). Manche Karten drücken dem Ziel eine EIGENE Karte des Angreifers auf. */
  function ziehStrafe(st, id, n) {
    var p = sp(st, id); if (!p || p.out || n <= 0) return 0;
    var gezogen = 0;
    for (var i = 0; i < n; i++) { var c = ziehe(st); if (c == null) break; p.hand.push(c); gezogen++; }
    if (gezogen) ereignis(st, 'zieht', { wer: id, menge: gezogen });
    return gezogen;
  }
  // Der Angreifer drückt dem Ziel n zufällige eigene Karten auf (er wird so schneller leer).
  function aufdruecken(st, vonId, zielId, n) {
    var von = sp(st, vonId), ziel = sp(st, zielId);
    if (!von || !ziel || ziel.out) return 0;
    var m = 0;
    for (var i = 0; i < n; i++) {
      if (!von.hand.length) break;
      var c = von.hand.splice(randInt(st, von.hand.length), 1)[0];
      ziel.hand.push(c); m++;
    }
    if (m) ereignis(st, 'aufgedrueckt', { von: vonId, nach: zielId, menge: m });
    return m;
  }
  // Verdopplung gegen das Opfer, Deckel laut Rezept (jetzt = Anzahl Strafkarten).
  function gegenOpfer(st, grund, zielId) {
    var m = (zielId && zielId === st.opfer) ? grund * 2 : grund;
    return Math.min(m, st.rezept.opferDeckel);
  }
  // Leere Hand = Sieg. Prüft außerdem die Runden-Sicherung und „nur noch einer übrig".
  function pruefeEnde(st) {
    var akt = aktive(st);
    var sieger = null;
    // Wer gerade dran ist und leer ist, gewinnt zuerst; sonst erster Aktiver mit leerer Hand.
    var dran = aktuellerAergerer(st);
    if (dran) { var dp = sp(st, dran); if (dp && !dp.out && dp.hand.length === 0) sieger = dran; }
    if (!sieger) { for (var i = 0; i < akt.length; i++) { if (akt[i].hand.length === 0) { sieger = akt[i].id; break; } } }
    if (!sieger && akt.length <= 1) sieger = akt.length ? akt[0].id : null;
    // Runden-Sicherung: wenigste Karten gewinnt.
    if (!sieger && st.rezept.rundenDeckel && st.runde > st.rezept.rundenDeckel) {
      var fuehrend = aermste(st); sieger = (pick(st, fuehrend) || akt[0] || st.spieler[0]).id;
    }
    if (sieger == null && akt.length > 1) return false;
    st.phase = 'ende';
    st.sieger = sieger;
    st.ende = {
      titel: null,  // Titel/Text setzt die Oberfläche (i18n); zeilen = Rangliste
      siegerId: st.sieger,
      zeilen: st.spieler.slice().sort(function (a, b) {
        if (a.id === st.sieger) return -1; if (b.id === st.sieger) return 1;
        if (a.out !== b.out) return a.out ? 1 : -1;
        return a.hand.length - b.hand.length;   // wenige Karten = besser
      }).map(function (p) { return { id: p.id, name: p.name, wert: p.hand.length, sieger: p.id === st.sieger }; })
    };
    ereignis(st, 'spielende', { sieger: st.sieger });
    return true;
  }

  /* ── Startzustand ───────────────────────────────────────────────────────────
     spieler = [{id,name,bot,fig,stuhl}]  (Host baut die Liste inkl. Bots) */
  function startState(spieler, opts) {
    opts = opts || {};
    var rezept = Object.assign({}, C.REZEPT, opts.rezept || {});
    var st = {
      phase: 'vote', runde: 1,
      seed: (opts.seed != null ? opts.seed : (Date.now() ^ (Math.random() * 1e9))) >>> 0,
      rezept: rezept,
      spieler: spieler.map(function (p) {
        return { id: p.id, name: p.name, bot: !!p.bot, fig: p.fig || null, stuhl: p.stuhl || null,
          hand: [], out: false };
      }),
      deck: [], ablage: [], frage: null, fragenQueue: [],
      opfer: null, mods: leereMods(),
      vote: null, duell: null, pending: null, aerger: null, blick: null, gruppenzwang: null,
      sieger: null, ende: null, ereignisId: 0, letztesEreignis: null, letzteRunde: null, log: []
    };
    st.deck = shuffle(st, C.deckListe(rezept));
    st.fragenQueue = shuffle(st, C.FRAGEN.slice());
    st.spieler.forEach(function (p) { ziehAuf(st, p, rezept.startHand); });
    neueAbstimmung(st);
    return st;
  }
  function leereMods() {
    return { doppelstimme: {}, stimmenklau: [], wahlfaelschung: [], enthaltung: {}, neuwahl: false,
      suendenbock: null, scherekaputt: {}, schiedsrichter: {}, zwangspause: {}, schutzgeld: [], wettschulden: [] };
  }

  /* ── Phase: Abstimmung ──────────────────────────────────────────────────────── */
  function neueAbstimmung(st) {
    if (!st.fragenQueue.length) st.fragenQueue = shuffle(st, C.FRAGEN.slice());
    st.frage = st.fragenQueue.pop();
    st.vote = { stimmen: {}, fertig: {}, aufgedeckt: false, offen: !!st.mods.neuwahl, ergebnis: null };
    st.phase = 'vote';
    // Darf niemand abstimmen (z. B. alle aktiven per „Enthaltung erzwungen" gesperrt),
    // wird sofort aufgedeckt — sonst hinge die Runde fest. Opfer dann per Zufall.
    if (!waehlerIds(st).length) aufdecken(st);
  }
  function darfAbstimmen(st, p) {
    if (p.out) return false;
    if ((st.mods.enthaltung || {})[p.id]) return false;
    return aktive(st).length > 1;   // braucht mind. ein anderes Ziel
  }
  function waehlerIds(st) { return aktive(st).filter(function (p) { return darfAbstimmen(st, p); }).map(function (p) { return p.id; }); }
  function alleGestimmt(st) {
    var w = waehlerIds(st);
    return w.length > 0 && w.every(function (id) { return st.vote.fertig[id]; });
  }

  function abstimmen(st, von, ziel) {
    if (st.phase !== 'vote') return st;
    var p = sp(st, von);
    if (!p || !darfAbstimmen(st, p)) return st;
    if (ziel === von) return st;                      // nicht für sich selbst
    var z = sp(st, ziel);
    if (!z || z.out) return st;
    st.vote.stimmen[von] = ziel;
    st.vote.fertig[von] = true;
    ereignis(st, 'gestimmt', { spieler: von });
    if (alleGestimmt(st)) aufdecken(st);
    return st;
  }

  function aufdecken(st) {
    // Effektive Stimmen = Kopie, dann Stimmenklau und Wahlfälschung anwenden.
    var eff = {}; Object.keys(st.vote.stimmen).forEach(function (k) { eff[k] = st.vote.stimmen[k]; });
    (st.mods.stimmenklau || []).forEach(function (s) {
      // „Die Stimme des Ziels wird zu deiner eigenen" = Ziel stimmt wie der Dieb.
      if (eff[s.dieb] != null) eff[s.ziel] = eff[s.dieb];
    });
    (st.mods.wahlfaelschung || []).forEach(function (w) {
      var a = eff[w.a], b = eff[w.b]; eff[w.a] = b; eff[w.b] = a;
    });
    // Auszählen (Doppelstimme = Gewicht 2).
    var counts = {};
    Object.keys(eff).forEach(function (v) {
      var ziel = eff[v]; if (ziel == null) return;
      var z = sp(st, ziel); if (!z || z.out) return;
      counts[ziel] = (counts[ziel] || 0) + ((st.mods.doppelstimme || {})[v] ? 2 : 1);
    });
    st.vote.effektiv = eff;
    st.vote.counts = counts;
    st.vote.aufgedeckt = true;
    st.phase = 'voteReveal';
    ereignis(st, 'stimmenAuf', {});
    // Ergebnis vormerken (wird bei 'weiter' umgesetzt).
    var sb = st.mods.suendenbock;
    if (sb && sp(st, sb) && !sp(st, sb).out) { st.vote.ergebnis = { typ: 'opfer', opfer: sb, grund: 'suendenbock' }; }
    else {
      var ziele = Object.keys(counts);
      if (!ziele.length) { st.vote.ergebnis = { typ: 'opfer', opfer: pick(st, aktiveIds(st)), grund: 'zufall' }; }
      else {
        var max = Math.max.apply(null, ziele.map(function (z) { return counts[z]; }));
        var top = ziele.filter(function (z) { return counts[z] === max; });
        if (top.length === 1) st.vote.ergebnis = { typ: 'opfer', opfer: top[0], grund: 'stimmen' };
        else st.vote.ergebnis = { typ: 'gleichstand', top: top };
      }
    }
    return st;
  }

  // 'weiter' nach dem Aufdecken: Opfer setzen oder Stichentscheid-Duell starten.
  function nachAufdecken(st) {
    var erg = st.vote.ergebnis;
    verrechneWettschulden(st, erg.typ === 'opfer' ? erg.opfer : null);
    // Abstimmungs-Mods verbrauchen.
    st.mods.doppelstimme = {}; st.mods.stimmenklau = []; st.mods.wahlfaelschung = [];
    st.mods.enthaltung = {}; st.mods.neuwahl = false; st.mods.suendenbock = null;

    if (erg.typ === 'opfer') { setzeOpfer(st, erg.opfer); return st; }
    // Gleichstand → zufälliges Paar aus den Betroffenen duelliert sich.
    var paar = waehlePaar(st, erg.top);
    return starteVoteDuell(st, paar[0], paar[1]);
  }
  // Stichentscheid-Duell. Hat ein Beteiligter keine Duellkarte, kann er nicht
  // antreten und ist damit der Verlierer (= Opfer); haben beide keine, entscheidet der Zufall.
  function starteVoteDuell(st, a, b) {
    var ua = usableDuell(st, sp(st, a)).length, ub = usableDuell(st, sp(st, b)).length;
    if (!ua && !ub) { setzeOpfer(st, pick(st, [a, b])); return st; }
    if (!ua) { setzeOpfer(st, a); return st; }
    if (!ub) { setzeOpfer(st, b); return st; }
    st.duell = neuesDuell(st, 'votetie', a, b, null);
    st.phase = 'duell';
    return st;
  }
  function waehlePaar(st, top) {
    var pool = top.slice(); shuffle(st, pool);
    return [pool[0], pool[1]];
  }
  // Wettschulden: wird das Ziel bei der nächsten Abstimmung NICHT Opfer, darf es die
  // Rück-Karten wieder loswerden (zufällig abwerfen) — sonst bleibt der gezogene Ballast.
  function verrechneWettschulden(st, opferId) {
    (st.mods.wettschulden || []).forEach(function (w) {
      var ziel = sp(st, w.ziel); if (!ziel || ziel.out) return;
      if (w.ziel !== opferId) {
        var m = 0, k = (w.rueck || 1);
        for (var i = 0; i < k; i++) { if (!ziel.hand.length) break; st.ablage.push(ziel.hand.splice(randInt(st, ziel.hand.length), 1)[0]); m++; }
        if (m) ereignis(st, 'abwerfen', { b: w.ziel });
      }
    });
    st.mods.wettschulden = [];
  }
  function setzeOpfer(st, opferId) {
    st.opfer = opferId;
    ereignis(st, 'opfer', { spieler: opferId });
    // Schutzgeld endet, sobald der Zahler Opfer wird.
    st.mods.schutzgeld = (st.mods.schutzgeld || []).filter(function (s) { return s.zahler !== opferId; });
    // Spott-Strafe (cards.js): das Opfer zieht sofort Karten (weiter weg vom Sieg).
    var ante = st.rezept.opferAnte || 0, o = sp(st, opferId);
    if (ante && o && !o.out) { var g = ziehStrafe(st, opferId, ante); if (g) st.log[st.log.length - 1].grund = 'ante'; }
    starteAergern(st);
  }

  /* ── Phase: Ärgern ──────────────────────────────────────────────────────────── */
  function starteAergern(st) {
    if (pruefeEnde(st)) return st;
    var reihe = [], n = st.spieler.length, start = idx(st, st.opfer);
    for (var k = 1; k <= n; k++) {
      var p = st.spieler[(start + k) % n];
      if (p.out) continue;
      if ((st.mods.zwangspause || {})[p.id]) continue;   // Zwangspause: setzt aus
      reihe.push(p.id);
    }
    st.mods.zwangspause = {};   // einmalig, jetzt verbraucht
    st.aerger = { reihenfolge: reihe, idx: 0 };
    st.phase = 'aergern';
    if (!reihe.length) return nachziehenUndWeiter(st);
    return st;
  }
  function aktuellerAergerer(st) {
    var a = st.aerger; if (!a) return null;
    return a.idx < a.reihenfolge.length ? a.reihenfolge[a.idx] : null;
  }
  function naechsterAergern(st) {
    st.pending = null; st.duell = null; st.blick = null; st.gruppenzwang = null;
    var a = st.aerger;
    do { a.idx++; } while (a.idx < a.reihenfolge.length && (function () { var p = sp(st, a.reihenfolge[a.idx]); return !p || p.out; })());
    if (pruefeEnde(st)) return st;
    if (a.idx >= a.reihenfolge.length) return nachziehenUndWeiter(st);
    st.phase = 'aergern';
    return st;
  }

  function passen(st, von) {
    if (st.phase !== 'aergern' || aktuellerAergerer(st) !== von) return st;
    return naechsterAergern(st);
  }

  // Effektives Ziel/Zahler einer Karte ermitteln (für zielTyp 'reichster').
  function zahlerFuer(st, karte, angreifer, gewaehltesZiel, params) {
    if (karte.zielTyp === 'reichster') {
      // Reichster unter den anderen aktiven; bei Gleichstand das Opfer, sonst frei gewählt.
      var andere = aktive(st).filter(function (p) { return p.id !== angreifer; });
      var r = reichste(st, andere);
      if (r.length === 1) return r[0].id;
      var opferDrin = r.some(function (p) { return p.id === st.opfer; });
      if (opferDrin) return st.opfer;
      if (params && params.ziel && r.some(function (p) { return p.id === params.ziel; })) return params.ziel;
      return r.length ? r[0].id : null;
    }
    return gewaehltesZiel;
  }

  function zielGueltig(st, karte, angreifer, ziel, ziel2) {
    if (karte.zielTyp === 'selbst' || karte.zielTyp === 'keiner') return true;
    if (karte.zielTyp === 'reichster') return true;
    if (karte.zielTyp === 'zwei') {
      var a = sp(st, ziel), b = sp(st, ziel2);
      return a && b && !a.out && !b.out && ziel !== ziel2;
    }
    var z = sp(st, ziel);
    return z && !z.out && ziel !== angreifer;
  }

  function spieleAerger(st, von, karteId, ziel, ziel2, params) {
    if (st.phase !== 'aergern' || aktuellerAergerer(st) !== von) return st;
    if (!C.istAerger(karteId)) return st;
    var karte = C.aerger(karteId), p = sp(st, von);
    if (!p || p.hand.indexOf(karteId) < 0) return st;
    if (karte.reaktion) return st;                                   // Rückspiegel: nur als Reaktion
    if (!zielGueltig(st, karte, von, ziel, ziel2)) return st;
    if (karte.pflichtDuell && !usableDuell(st, p).length) return st; // erzwingt Duell → braucht Duellkarte
    // Karte ist verbraucht (unabhängig vom Duell-Ausgang).
    ausHand(p, karteId); st.ablage.push(karteId);
    ereignis(st, 'karteGespielt', { spieler: von, karte: karteId, ziel: ziel || null });

    // Globale / Selbst-Karten ohne Verteidigung: sofort anwenden.
    if (karte.zielTyp === 'keiner' || karte.zielTyp === 'selbst' || karte.zielTyp === 'zwei' || !karte.duell) {
      anwendenEffekt(st, { karte: karte, angreifer: von, ziel: ziel, ziel2: ziel2, params: params });
      return naechsterAergern(st);
    }

    // Einzelziel mit möglicher Verteidigung.
    var zahler = zahlerFuer(st, karte, von, ziel, params);
    if (!zahler) return naechsterAergern(st);                        // kein gültiges Ziel (z. B. Angreifer selbst „reichster")
    // Schutzgeld: greift ein Schuldner an, zieht er zuerst Karten.
    kassiereSchutzgeld(st, von);
    st.pending = { angreifer: von, karte: karteId, zahler: zahler, ziel: ziel || null, ziel2: ziel2 || null, params: params || {} };
    st.phase = 'verteidigung';
    return st;
  }

  // Schutzgeld: „Greifst du jemanden an, musst du erst Karten ziehen."
  // = Spielt der Schuldner (zahler) eine Angriffskarte, zieht er zuvor Strafkarten.
  function kassiereSchutzgeld(st, angreiferId) {
    (st.mods.schutzgeld || []).forEach(function (s) {
      if (s.zahler === angreiferId) { ziehStrafe(st, angreiferId, s.menge || 1); }
    });
  }

  function verteidigung(st, von, wahl, karteId) {
    if (st.phase !== 'verteidigung' || !st.pending || st.pending.zahler !== von) return st;
    var pend = st.pending, karte = C.aerger(pend.karte), verteidiger = sp(st, von);

    if (wahl === 'rueckspiegel') {
      if (!verteidiger || verteidiger.hand.indexOf('rueckspiegel') < 0) return st;
      ausHand(verteidiger, 'rueckspiegel'); st.ablage.push('rueckspiegel');
      ereignis(st, 'rueckspiegel', { spieler: von, gegen: pend.angreifer });
      // Angriff trifft den Angreifer, ohne Duell (Rollen getauscht).
      anwendenEffekt(st, { karte: karte, angreifer: pend.zahler, ziel: pend.angreifer, params: pend.params, umgelenkt: true });
      return naechsterAergern(st);
    }
    if (wahl === 'duell') {
      if (!kannDuell(st, sp(st, pend.angreifer), verteidiger)) return st;  // beide brauchen Duellkarte
      st.duell = neuesDuell(st, 'angriff', pend.angreifer, von, pend);
      st.phase = 'duell';
      return st;
    }
    // hinnehmen
    anwendenEffekt(st, { karte: karte, angreifer: pend.angreifer, ziel: pend.zahler, params: pend.params });
    return naechsterAergern(st);
  }

  /* ── Duell (SSSB-Brunnen) ───────────────────────────────────────────────────── */
  function neuesDuell(st, grund, a, b, pending) {
    var d = { grund: grund, a: a, b: b, wahl: {}, bestaetigt: {}, ohneBrunnen: false,
      fensterZu: false, wiederholung: 0, angriff: pending || null, gezinkt: null, offen: {} };
    d.wahl[a] = null; d.wahl[b] = null; d.bestaetigt[a] = false; d.bestaetigt[b] = false;
    // Gezinkte Hand: muss das Ziel offen und zuerst wählen? (gegen den Angreifer gesetzt)
    var gz = st.mods.gezinkt || {};
    if (grund === 'angriff' && gz[b] && gz[b].gegen === a) { d.gezinkt = { wer: b }; }
    return d;
  }
  function duellTeilnehmer(d, id) { return d && (d.a === id || d.b === id); }
  function gegner(d, id) { return d.a === id ? d.b : d.a; }

  function ohneBrunnenAnsagen(st, von) {
    var d = st.duell;
    if (st.phase !== 'duell' || !duellTeilnehmer(d, von)) return st;
    if (d.fensterZu) return st;                 // Frist vorbei (jemand hat bestätigt)
    d.ohneBrunnen = true;
    ereignis(st, 'ohneBrunnen', {});
    return st;
  }

  function duellWahl(st, von, symbol) {
    var d = st.duell;
    if (st.phase !== 'duell' || !duellTeilnehmer(d, von)) return st;
    if (!C.istDuell(symbol)) return st;
    var p = sp(st, von);
    // Gezinkte Hand: Angreifer darf erst wählen, wenn das Ziel bestätigt hat.
    if (d.gezinkt && von !== d.gezinkt.wer && !d.bestaetigt[d.gezinkt.wer]) return st;
    // Symbol muss als Karte vorhanden und erlaubt sein.
    if (p.hand.indexOf(symbol) < 0) return st;
    if ((st.mods.scherekaputt || {})[von] && symbol === 'schere') return st;  // Schere kaputt
    if (d.ohneBrunnen && symbol === 'brunnen') return st;                     // Brunnen gesperrt
    d.wahl[von] = symbol;
    d.bestaetigt[von] = true;
    d.fensterZu = true;                         // erste Bestätigung schließt die Ohne-Brunnen-Frist
    if (d.gezinkt && von === d.gezinkt.wer) d.offen[von] = symbol;            // Ziel offen gelegt
    ereignis(st, 'duellWahl', { spieler: von });
    if (d.bestaetigt[d.a] && d.bestaetigt[d.b]) return aufloesenDuell(st);
    return st;
  }

  function aufloesenDuell(st) {
    var d = st.duell, sA = d.wahl[d.a], sB = d.wahl[d.b];
    var sieger = null;
    if (sA === sB) {
      // Gleichstand — Schiedsrichter?
      if ((st.mods.schiedsrichter || {})[d.a]) { sieger = d.a; delete st.mods.schiedsrichter[d.a]; }
      else if ((st.mods.schiedsrichter || {})[d.b]) { sieger = d.b; delete st.mods.schiedsrichter[d.b]; }
      // Sicherung: Haben beide nur dasselbe einzige Symbol, gäbe es ewige Unentschieden.
      // Nach mehreren Wiederholungen entscheidet daher der Zufall (Münzwurf).
      else if (d.wiederholung >= 5) sieger = pick(st, [d.a, d.b]);
    } else {
      sieger = C.schlaegt(sA, sB) ? d.a : d.b;
    }
    if (sieger == null) {
      // Unentschieden: wiederholen, Karten bleiben auf der Hand.
      d.wiederholung++;
      d.wahl[d.a] = null; d.wahl[d.b] = null; d.bestaetigt[d.a] = false; d.bestaetigt[d.b] = false;
      d.offen = {};
      ereignis(st, 'duellUnentschieden', {});
      return st;
    }
    // Entscheidung: beide gewählten Duellkarten sind verbraucht.
    verbraucheSymbol(st, d.a, sA); verbraucheSymbol(st, d.b, sB);
    var verlierer = gegner(d, sieger);
    ereignis(st, 'duellGewonnen', { sieger: sieger, verlierer: verlierer, grund: d.grund });

    if (d.grund === 'votetie') {
      // Verlierer wird Opfer.
      st.duell = null;
      setzeOpfer(st, verlierer);
      return st;
    }
    // grund 'angriff': gewinnt der Verteidiger → Angriff verpufft; gewinnt der Angreifer → Effekt wirkt.
    var pend = d.angriff, karte = C.aerger(pend.karte);
    st.duell = null;
    if (sieger === pend.angreifer) {
      anwendenEffekt(st, { karte: karte, angreifer: pend.angreifer, ziel: pend.zahler, params: pend.params, duellVerloren: verlierer });
    } else {
      // Verteidiger gewinnt. Bei „Doppelt oder nichts" zieht der Verlierer (= Angreifer) den doppelten Einsatz.
      if (pend.karte === 'doppeltodernichts') ziehStrafe(st, pend.angreifer, gegenOpfer(st, (karte.effekt.menge || 2), pend.angreifer));
      ereignis(st, 'angriffVerpufft', { angreifer: pend.angreifer, ziel: pend.zahler });
    }
    return naechsterAergern(st);
  }
  function verbraucheSymbol(st, id, symbol) { var p = sp(st, id); if (p && ausHand(p, symbol)) st.ablage.push(symbol); }

  /* ── Effekte ────────────────────────────────────────────────────────────────
     angreifer = Verursacher, ziel = (Haupt-)Betroffener. */
  function anwendenEffekt(st, ctx) {
    var e = ctx.karte.effekt, ang = ctx.angreifer, ziel = ctx.ziel, p = sp(st, ang);
    switch (e.typ) {
      case 'zielZieht':   // Steuerprüfung/Taschendieb/Fehlzündung/Blick: Ziel zieht Strafkarten.
        if (e.bedingung === 'zielHatWenigerKarten') { var z = sp(st, ziel); if (!z || z.hand.length >= p.hand.length) break; }
        ziehStrafe(st, ziel, gegenOpfer(st, e.menge || 1, ziel)); break;
      case 'aufdruecken': // Kartenklau: Angreifer drückt dem Ziel eigene Karten auf.
        aufdruecken(st, ang, ziel, gegenOpfer(st, e.menge || 1, ziel)); break;
      case 'wettschulden':
        ziehStrafe(st, ziel, gegenOpfer(st, e.menge || 2, ziel));
        if (!sp(st, ziel).out) st.mods.wettschulden.push({ ziel: ziel, rueck: e.rueck || 1 });
        break;
      case 'alleZiehen':  // Umverteilung: alle Aktiven ziehen.
        aktive(st).forEach(function (x) { ziehStrafe(st, x.id, e.menge || 1); });
        ereignis(st, 'umverteilung', {}); break;
      case 'fuehrenderZieht': {   // Robin Hood: wer die wenigsten Karten hat, zieht.
        var fuehrend = aermste(st);
        if (fuehrend.length) { var zf = pick(st, fuehrend); ziehStrafe(st, zf.id, e.menge || 1); ereignis(st, 'fuehrender', { wer: zf.id }); }
        break;
      }
      case 'handTausch': { var z1 = sp(st, ziel); var tmp = p.hand; p.hand = z1.hand; z1.hand = tmp; ereignis(st, 'handTausch', { a: ang, b: ziel }); break; }
      case 'handTauschFuehrender': {   // Rollentausch: Hand mit dem/einem Führenden tauschen.
        var ziele = aermste(st, aktive(st).filter(function (x) { return x.id !== ang; }));
        if (ziele.length) { var zt = pick(st, ziele); var tmp2 = p.hand; p.hand = zt.hand; zt.hand = tmp2; ereignis(st, 'handTausch', { a: ang, b: zt.id }); }
        break;
      }
      case 'handLinks': verschiebeHandLinks(st); ereignis(st, 'handLinks', {}); break;
      case 'alleAndereZiehen':   // Gruppenzwang: alle außer dem Angreifer ziehen.
        aktive(st).forEach(function (x) { if (x.id !== ang) ziehStrafe(st, x.id, e.menge || 1); });
        ereignis(st, 'gruppenzwang', { wer: ang }); break;
      case 'doppelstimme': st.mods.doppelstimme[ang] = true; break;
      case 'stimmenklau': st.mods.stimmenklau.push({ dieb: ang, ziel: ziel }); break;
      case 'wahlfaelschung': st.mods.wahlfaelschung.push({ a: ziel, b: ctx.ziel2 }); break;
      case 'enthaltung': st.mods.enthaltung[ziel] = true; break;
      case 'neuwahl': st.mods.neuwahl = true; break;
      case 'gezinkt': (st.mods.gezinkt = st.mods.gezinkt || {})[ziel] = { gegen: ang }; break;
      case 'scherekaputt': st.mods.scherekaputt[ziel] = true; break;
      case 'schiedsrichter': st.mods.schiedsrichter[ang] = true; break;
      case 'zwangspause': st.mods.zwangspause[ziel] = true; break;
      case 'schutzgeld': st.mods.schutzgeld.push({ zahler: ziel, empfaenger: ang, menge: e.menge || 1 }); break;
      case 'suendenbock': st.mods.suendenbock = ziel; break;
      case 'doppeltodernichts':
        // Angreifer hat das Duell gewonnen → Verlierer (= Ziel) zieht den doppelten Einsatz.
        ziehStrafe(st, ziel, gegenOpfer(st, e.menge || 2, ziel)); break;
      default: break;
    }
    return null;
  }

  function verschiebeHandLinks(st) {
    var akt = aktive(st);
    var haende = akt.map(function (p) { return p.hand; });
    // Neue Hand von p = alte Hand dessen, dessen linker Nachbar p ist.
    var neu = akt.map(function (p) {
      // wer gibt an p? der Spieler, dessen linker Nachbar p ist.
      for (var j = 0; j < akt.length; j++) if (linkerNachbar(st, akt[j].id) === p.id) return haende[j];
      return p.hand;
    });
    akt.forEach(function (p, i) { p.hand = neu[i]; });
  }

  /* ── Rundenende → nächste Runde ─────────────────────────────────────────────
     KEIN Auffüllen mehr: Karten verliert man nur durchs Ausspielen/Duellieren,
     ziehen nur als Strafe. So kann eine Hand leer werden (= Sieg). */
  function nachziehenUndWeiter(st) {
    if (pruefeEnde(st)) return st;
    st.letzteRunde = { runde: st.runde, opfer: st.opfer };
    st.runde++; st.opfer = null; st.aerger = null; st.pending = null; st.duell = null;
    neueAbstimmung(st);
    if (pruefeEnde(st)) return st;   // Sicherung: Rundendeckel / leere Hand zu Rundenbeginn
    ereignis(st, 'neueRunde', { runde: st.runde });
    return st;
  }

  /* ── Reduzierer ────────────────────────────────────────────────────────────── */
  function reduce(state, action, von) {
    var st = clone(state);
    if (!action || !action.t) return st;
    switch (action.t) {
      case 'vote': return abstimmen(st, von, action.ziel);
      case 'weiter':
        if (st.phase === 'voteReveal') return nachAufdecken(st);
        return st;
      case 'ohneBrunnen': return ohneBrunnenAnsagen(st, von);
      case 'duellWahl': return duellWahl(st, von, action.symbol);
      case 'verteidigung': return verteidigung(st, von, action.wahl, action.karte);
      case 'aerger': return spieleAerger(st, von, action.karte, action.ziel, action.ziel2, action.params);
      case 'passen': return passen(st, von);
      default: return st;
    }
  }

  /* ── Sicht pro Spieler (verdeckte Infos entfernen) ──────────────────────────── */
  function sichtFuer(state, meId) {
    var v = clone(state);
    v.spieler.forEach(function (p) {
      p.handN = p.hand.length;
      if (p.id !== meId) p.hand = [];        // fremde Hände verdeckt
    });
    v.deckN = v.deck.length; v.ablageN = v.ablage.length;
    v.ablageTop = v.ablage.length ? v.ablage[v.ablage.length - 1] : null;   // Ablage liegt offen
    delete v.deck; delete v.ablage; delete v.fragenQueue; delete v.seed;
    // Abstimmung: vor dem Aufdecken nur eigene Stimme + wer schon fertig ist.
    if (v.vote && !v.vote.aufgedeckt) {
      var nur = {}; if (v.vote.stimmen[meId] != null) nur[meId] = v.vote.stimmen[meId];
      v.vote.stimmen = nur;
    }
    // Duell: vor der Auflösung fremde Wahl verdeckt (außer offen gelegtes bei Gezinkt).
    if (v.duell) {
      var d = v.duell;
      Object.keys(d.wahl).forEach(function (id) {
        if (id === meId) return;
        if (d.offen && d.offen[id] != null) return;   // gezinkt: offen für den Gegner sichtbar
        d.wahl[id] = d.bestaetigt[id] ? '?' : null;
      });
    }
    return v;
  }

  // Beitreten mitten im Spiel: neuen Spieler mit Starthand aufnehmen.
  // Nur in einem sicheren Moment aufrufen (Beginn der Abstimmung, noch keine Stimme).
  function spielerHinzu(state, info) {
    var st = clone(state);
    if (sp(st, info.id)) return st;
    var p = { id: info.id, name: info.name, bot: !!info.bot, fig: info.fig || null, stuhl: info.stuhl || null,
      hand: [], out: false };
    st.spieler.push(p);
    ziehAuf(st, p, st.rezept.startHand);
    return st;
  }

  var API = {
    startState: startState, reduce: reduce, sichtFuer: sichtFuer, spielerHinzu: spielerHinzu,
    // Helfer (für Bots + Tests):
    sp: sp, aktive: aktive, aktiveIds: aktiveIds, linkerNachbar: linkerNachbar,
    usableDuell: usableDuell, kannDuell: kannDuell, darfAbstimmen: darfAbstimmen,
    waehlerIds: waehlerIds, aktuellerAergerer: aktuellerAergerer, reichste: reichste, aermste: aermste,
    schlaegt: C.schlaegt
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.PettyRules = API;
})(typeof window !== 'undefined' ? window : globalThis);


/* ===== bots.js ===== */
/* =============================================================================
 * PETTY — Bots (Testgegner + Auffüllen leerer Plätze)
 * -----------------------------------------------------------------------------
 * Reine Entscheidungslogik. Der Host ruft botZug(sicht, botId) für jeden Bot auf,
 * der gerade dran ist, und wendet das zurückgegebene Zug-Objekt per reduce() an.
 * Bots bekommen nur ihre eigene Sicht (sichtFuer) — sie schummeln nicht.
 * Rückgabe: Zug-Objekt {t:…} oder null (gerade nichts zu tun).
 * ============================================================================= */
(function (root) {
  'use strict';

  var C = (typeof module !== 'undefined' && module.exports) ? require('./cards.js') : root.PettyCards;
  var R = (typeof module !== 'undefined' && module.exports) ? require('./rules.js') : root.PettyRules;

  function wahl(arr) { return arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; }
  function gegner(v, meId) { return v.spieler.filter(function (p) { return !p.out && p.id !== meId; }); }
  // Ziel: WENIGE Karten = kurz vor dem Sieg → den am liebsten zurückwerfen.
  function fuehrenderGegner(v, meId) {
    var g = gegner(v, meId); if (!g.length) return null;
    g.sort(function (a, b) { return a.hand.length - b.hand.length; });
    var min = g[0].hand.length; return wahl(g.filter(function (p) { return p.hand.length === min; }));
  }
  function schwaechsterGegner(v, meId) {   // die meisten Karten (hinten im Rennen)
    var g = gegner(v, meId); if (!g.length) return null;
    g.sort(function (a, b) { return b.hand.length - a.hand.length; });
    var max = g[0].hand.length; return wahl(g.filter(function (p) { return p.hand.length === max; }));
  }
  // Angriffsziel: am liebsten das Opfer der Runde (doppelte Strafe), sonst den
  // Führenden (wenigste Karten) zurückwerfen — so spielt man eben gemein.
  function angriffsZiel(v, meId) {
    if (v.opfer && v.opfer !== meId) { var o = R.sp(v, v.opfer); if (o && !o.out) return o; }
    return fuehrenderGegner(v, meId);
  }

  function botZug(v, meId) {
    var me = R.sp(v, meId); if (!me || me.out) return null;

    switch (v.phase) {
      case 'vote': {
        if (!R.darfAbstimmen(v, me)) return null;
        if (v.vote && v.vote.fertig[meId]) return null;
        // Meist den Führenden (wenigste Karten) zum Opfer machen, damit er ziehen muss.
        var ziel = (Math.random() < 0.3 ? schwaechsterGegner(v, meId) : fuehrenderGegner(v, meId)) || wahl(gegner(v, meId));
        return ziel ? { t: 'vote', ziel: ziel.id } : null;
      }
      case 'duell': {
        var d = v.duell; if (!d || (d.a !== meId && d.b !== meId)) return null;
        if (d.bestaetigt[meId]) return null;
        // Gezinkt: Angreifer wartet, bis das Ziel offen gelegt hat.
        if (d.gezinkt && meId !== d.gezinkt.wer && !d.bestaetigt[d.gezinkt.wer]) return null;
        var sym = R.usableDuell(v, me);
        if (d.ohneBrunnen) sym = sym.filter(function (s) { return s !== 'brunnen'; });
        if (!sym.length) return null;
        return { t: 'duellWahl', symbol: wahl(sym) };
      }
      case 'verteidigung': {
        var pend = v.pending; if (!pend || pend.zahler !== meId) return null;
        // Hinnehmen = selbst ziehen (schlecht). Lieber Rückspiegel (abwerfen + zurück)
        // oder Duell (verbraucht ein Symbol = Karte weniger).
        if (me.hand.indexOf('rueckspiegel') >= 0 && Math.random() < 0.85) return { t: 'verteidigung', wahl: 'rueckspiegel' };
        var ang = R.sp(v, pend.angreifer);
        if (ang && R.kannDuell(v, ang, me) && Math.random() < 0.8) return { t: 'verteidigung', wahl: 'duell' };
        return { t: 'verteidigung', wahl: 'hinnehmen' };
      }
      case 'aergern': {
        if (R.aktuellerAergerer(v) !== meId) return null;
        return aergerZug(v, me, meId);
      }
      default: return null;
    }
  }

  function aergerZug(v, me, meId) {
    var kandidaten = me.hand.filter(function (id) {
      if (!C.istAerger(id)) return false;
      var k = C.aerger(id);
      if (k.reaktion) return false;
      if (k.pflichtDuell && !R.usableDuell(v, me).length) return false;
      if (k.zielTyp === 'spieler' || k.zielTyp === 'reichster') return gegner(v, meId).length > 0;
      if (k.zielTyp === 'zwei') return gegner(v, meId).length >= 2;
      return true;   // selbst / keiner
    });
    // Jede gespielte Karte bringt dem Bot den leeren Stapel näher → fast immer spielen.
    if (!kandidaten.length || Math.random() < 0.05) return { t: 'passen' };
    // Karten, die auch NOCH eine eigene loswerden / jemanden zurückwerfen, bevorzugen;
    // Karten, bei denen man selbst ziehen muss (Umverteilung), meiden.
    var selbstZieh = { umverteilung: 1 };
    var gut = kandidaten.filter(function (id) { return id === 'kartenklau' || C.aerger(id).kat === 'chip'; }).filter(function (id) { return !selbstZieh[id]; });
    var pool = (gut.length && Math.random() < 0.75) ? gut : kandidaten.filter(function (id) { return !selbstZieh[id] || kandidaten.length === 1; });
    if (!pool.length) pool = kandidaten;
    var id = wahl(pool), k = C.aerger(id), zug = { t: 'aerger', karte: id };
    if (k.zielTyp === 'spieler') { var z = angriffsZiel(v, meId); if (!z) return { t: 'passen' }; zug.ziel = z.id; }
    else if (k.zielTyp === 'zwei') { var g = gegner(v, meId).slice(); g.sort(function () { return Math.random() - 0.5; }); zug.ziel = g[0].id; zug.ziel2 = g[1].id; }
    return zug;
  }

  var API = { botZug: botZug };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.PettyBots = API;
})(typeof window !== 'undefined' ? window : globalThis);


/* ===== glue.js ===== */
/* =============================================================================
 * PETTY — Oberfläche & Verdrahtung (dünn; die Regeln stehen in rules.js)
 * Diese Datei wird von tools/build.js in game.js gebündelt (siehe dort).
 * -----------------------------------------------------------------------------
 * Host-autoritativ über BFRaum (Regel 10): Gäste schicken Züge (kit.send), der
 * Host wendet sie mit der Engine an (reduce) und verteilt den Stand (kit.setState).
 * Jeder Client rendert NUR seine eigene Sicht (rules.sichtFuer) — verdeckte Infos
 * (fremde Hände, Stimmen, Duellwahl) landen nicht in der Anzeige.
 * Bots treibt ausschließlich der Host (hostTick).
 * ============================================================================= */
(function () {
  'use strict';
  var GAME = 'petty';
  var $ = function (id) { return document.getElementById(id); };
  var I18N = window.BFI18N || null;
  var tr = function (k, v, f) { return I18N ? I18N.t(k, v || {}, f || k) : (f || k); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var clone = function (o) { return JSON.parse(JSON.stringify(o || null)); };

  var R = window.PettyRules, Bots = window.PettyBots, C = window.PettyCards;
  var KIT3D = window.BFTisch3D || { figuren: [], stuehle: [] };
  var pickId = function (list, v) { return list.indexOf(v) >= 0 ? v : null; };
  var SYM = { schere: '✂️', stein: '🪨', papier: '📄', brunnen: '⛲' };

  // ── Oberflächen-Zustand (nicht Spielzustand) ──
  var ui = { targeting: null };   // { karte, need, chosen:[] }

  /* ── Soundhooks: ein Hook je Ereignis (Sounds kommen später) ───────────────
     Die Engine setzt state.letztesEreignis; bei neuer id feuern wir sfx(name).
     Zum Anschließen: Datei sounds/<name>.json anlegen → BrettStudioSound spielt sie. */
  var SFX = { cardPlay: 'karte', voteReveal: 'abstimmung', duelWin: 'duell-gewonnen',
    duelLose: 'duell-verloren', draw: 'ziehen', playerOut: 'ausgeschieden', gameEnd: 'spielende' };
  function sfx(name) {
    try { if (window.BrettStudioSound && SFX[name]) BrettStudioSound.play('sounds/' + SFX[name]); } catch (e) {}
    try { if (window.PETTY_ON_SFX) window.PETTY_ON_SFX(name); } catch (e) {}   // eigener Hook
  }
  var letzteEreignisId = 0;
  function feuereEreignis(st, me) {
    var e = st && st.letztesEreignis; if (!e || e.id === letzteEreignisId) return;
    letzteEreignisId = e.id;
    switch (e.typ) {
      case 'karteGespielt': sfx('cardPlay'); break;
      case 'stimmenAuf': sfx('voteReveal'); break;
      case 'duellGewonnen': sfx(e.sieger === me ? 'duelWin' : (e.verlierer === me ? 'duelLose' : 'cardPlay')); break;
      case 'zieht': if (e.wer === me) sfx('draw'); break;
      case 'aufgedrueckt': if (e.nach === me) sfx('draw'); break;
      case 'ausgeschieden': sfx('playerOut'); break;
      case 'spielende': sfx('gameEnd'); break;
    }
  }

  /* ── Startzustand aus der Lobby (Host) ─────────────────────────────────────
     lobby.spieler = Menschen (+ Hotseat, hier aus); lobby.bots = Anzahl Bots. */
  function buildStart(lobby) {
    var genutzt = {};
    var spieler = lobby.spieler.map(function (p) {
      var f = pickId(KIT3D.figuren, p.figur); if (f) genutzt[f] = 1;
      return { id: p.id, name: p.name, bot: false, fig: f, stuhl: pickId(KIT3D.stuehle, p.stuhl) };
    });
    for (var i = 0; i < (lobby.bots || 0); i++) {
      var frei = KIT3D.figuren.filter(function (f) { return !genutzt[f]; });
      var fig = frei.length ? frei[Math.floor(Math.random() * frei.length)] : (KIT3D.figuren[0] || null);
      if (fig) genutzt[fig] = 1;
      var stuhl = (KIT3D.stuhlZuFigur && KIT3D.stuhlZuFigur[fig]) || (KIT3D.stuehle[0] || null);
      spieler.push({ id: 'bot' + i, name: botName(i), bot: true, fig: fig, stuhl: stuhl });
    }
    return R.startState(spieler, {});
  }
  function botName(i) { return tr('menu.bot', {}, 'Bot') + ' ' + (i + 1); }

  /* ── Netz-Paket ────────────────────────────────────────────────────────────── */
  var raum = window.BFRaum.start({
    spiel: GAME, element: $('menu'),
    menu: {
      rahmen: 'szene',
      titel: { key: 'petty.title', fallback: 'Petty' },
      untertitel: { key: 'petty.menuSub', fallback: '' },
      logo: './button.svg', akzent: '#c94f7c',
      figur: true, stuhl: true,
      bots: { min: 0, max: 4, wert: 2 }
      // KEIN lokal/Hotseat: verdeckte Abstimmung ergibt auf einem Gerät keinen Sinn.
    },
    regeln: function () { return tr('petty.rulesHtml', {}, '<p>Petty</p>'); },
    onStart: function (lobby, kit) { kit.setState(buildStart(lobby)); },
    onOp: function (op, von, kit) { kit.setState(R.reduce(kit.state, op, von)); },
    onState: function (st) { render(st); if (raum.istHost()) planeHostTick(st); },
    onPlayers: function (liste, kit) {
      if (kit.host) beitritteAufnehmen(liste, kit);
      render(kit.state);
    }
  });

  function istSpielphase(st) { return st && st.phase && st.phase !== 'lobby' && st.phase !== 'ende'; }
  function me() { return raum.kit ? raum.kit.me.id : null; }

  // Eigener Zug: Host wendet direkt an, Gast schickt ihn.
  function zug(op) {
    var kit = raum.kit; if (!kit) return;
    if (kit.host) kit.setState(R.reduce(kit.state, op, kit.me.id));
    else kit.send(op);
  }

  /* ── Host: Bots treiben + Phasen weiterschalten ────────────────────────────── */
  var tickT = null;
  function planeHostTick(st) {
    clearTimeout(tickT);
    if (!istSpielphase(st)) return;
    var d = 900;
    if (st.phase === 'voteReveal') d = 2300;
    else if (st.phase === 'duell') d = 1100;
    else if (st.phase === 'aergern') d = 1000;
    tickT = setTimeout(hostTick, d);
  }
  function hostTick() {
    var kit = raum.kit; if (!kit || !kit.host) return;
    var st = kit.state; if (!istSpielphase(st)) return;
    if (st.phase === 'voteReveal') { kit.setState(R.reduce(st, { t: 'weiter' }, 'host')); return; }
    for (var i = 0; i < st.spieler.length; i++) {
      var p = st.spieler[i]; if (!p.bot || p.out) continue;
      var z = Bots.botZug(R.sichtFuer(st, p.id), p.id);
      if (z) { kit.setState(R.reduce(st, z, p.id)); return; }
    }
  }
  // Neue (menschliche) Spieler mitten im Spiel: zum Beginn der Abstimmung aufnehmen.
  function beitritteAufnehmen(liste, kit) {
    var st = kit.state; if (!istSpielphase(st)) return;
    if (st.phase !== 'vote' || (st.vote && (st.vote.aufgedeckt || Object.keys(st.vote.fertig).length))) return;
    var looks = (st.lobby && st.lobby.looks) || {};
    var neu = liste.filter(function (p) { return !st.spieler.some(function (s) { return s.id === p.id; }); });
    neu.forEach(function (p) {
      var lk = looks[p.id] || {};
      st = R.spielerHinzu(st, { id: p.id, name: p.name, fig: pickId(KIT3D.figuren, lk.figur), stuhl: pickId(KIT3D.stuehle, lk.stuhl) });
    });
    if (neu.length) kit.setState(st);
  }

  /* ── Rendern ───────────────────────────────────────────────────────────────── */
  function render(st) {
    var imSpiel = istSpielphase(st);
    $('gameScreen').classList.toggle('hidden', !imSpiel);
    var ich = me();
    feuereEreignis(st, ich);
    // 3D-Tisch immer syncen (zeigt in der Lobby die Vorschau).
    if (window.Petty3D) window.Petty3D.sync(tischDaten(st, ich));
    if (!imSpiel) return;
    var v = R.sichtFuer(st, ich);
    if (ui.targeting && v.phase !== 'aergern') ui.targeting = null;
    $('roomOut').textContent = raum.kit ? window.BFNetz.zeige(raum.kit.room) : '—';
    renderSpieler(v, ich);
    renderBanner(v, ich);
    renderActions(v, ich);
    renderHand(v, ich);
    renderTableLog(v, ich);
    renderVerlauf(v, ich);
    if (klapp) klapp.aktualisiere();
  }

  function tischDaten(st, ich) {
    var kit = raum.kit;
    if (st && istSpielphase(st)) {
      return { players: st.spieler.map(function (p) { return { id: p.id, name: p.name, fig: p.fig, stuhl: p.stuhl, kartenN: p.hand.length, out: p.out }; }),
        me: ich, playing: true, opfer: st.opfer, aktiv: aktiveIdsFuer(st),
        frageText: istVotePhase(st) ? frageText(st) : null,
        deckN: st.deck ? st.deck.length : 0, ablageN: st.ablage ? st.ablage.length : 0,
        ablageTop: (st.ablage && st.ablage.length) ? st.ablage[st.ablage.length - 1] : null };
    }
    // Lobby/Ende: Vorschau aus der Anwesenheit.
    if (!kit) return { players: [], me: null, playing: false };
    var looks = (st && st.lobby && st.lobby.looks) || {};
    return { players: kit.players().map(function (p) { return { id: p.id, name: p.name,
        fig: pickId(KIT3D.figuren, (looks[p.id] || {}).figur), stuhl: pickId(KIT3D.stuehle, (looks[p.id] || {}).stuhl), kartenN: null }; }),
      me: kit.me.id, playing: false };
  }
  function istVotePhase(st) { return st.phase === 'vote' || st.phase === 'voteReveal'; }
  function aktiveIdsFuer(st) {
    if (st.phase === 'duell' && st.duell) return [st.duell.a, st.duell.b];
    if (st.phase === 'verteidigung' && st.pending) return [st.pending.angreifer, st.pending.zahler];
    if (st.phase === 'aergern' && st.aerger) { var a = st.aerger.reihenfolge[st.aerger.idx]; return a ? [a] : []; }
    return [];
  }
  function frageText(st) { return tr('petty.voteLead', {}, 'Wer würde am ehesten') + ' ' + tr('petty.frage.' + st.frage, {}, '…'); }
  function nameVon(v, id) { var p = R.sp(v, id); return p ? p.name : '?'; }
  function kartenName(id) { return tr('petty.card.' + id + '.name', {}, id); }

  // Spielerkärtchen über dem Tisch.
  function renderSpieler(v, ich) {
    var aktiv = aktiveIdsFuer(v);
    var klickbar = v.phase === 'vote' && kannWaehlen(v, ich);
    var zielModus = !!ui.targeting;
    $('playersList').innerHTML = v.spieler.map(function (p) {
      var cls = 'item petty-pl' + (p.id === ich ? ' me' : '') + (p.id === v.opfer ? ' opfer' : '')
        + (aktiv.indexOf(p.id) >= 0 ? ' aktiv' : '') + (p.out ? ' out' : '');
      var kann = (klickbar && p.id !== ich && !p.out) || (zielModus && zielErlaubt(v, ich, p.id));
      if (kann) cls += ' waehlbar';
      var gestimmt = v.phase === 'vote' && v.vote && v.vote.fertig[p.id];
      var votestr = '';
      if (v.vote && v.vote.aufgedeckt && v.vote.effektiv) {
        var zid = v.vote.effektiv[p.id]; if (zid) votestr = '→ ' + esc(nameVon(v, zid));
      }
      var nk = (p.handN || 0);
      return '<div class="' + cls + '" data-pid="' + esc(p.id) + '">'
        + '<div class="row1"><span class="petty-pl-name">' + esc(p.name) + (p.id === ich ? ' • ' + esc(tr('petty.you', {}, 'Du')) : '') + '</span>'
        + '<span class="petty-pl-chips' + (nk === 0 && !p.out ? ' leer' : '') + '">' + (p.out ? '☠' : ('🂠 ' + nk)) + '</span></div>'
        + '<div class="row2">' + (p.id === v.opfer ? '<span class="petty-tag opfer">' + esc(tr('petty.victim', {}, 'Opfer')) + '</span> ' : '')
        + (gestimmt ? ' <span class="petty-voted">✓</span>' : '')
        + (votestr ? ' <span class="petty-votefor">' + votestr + '</span>' : '')
        + '</div></div>';
    }).join('');
    Array.prototype.forEach.call($('playersList').querySelectorAll('[data-pid]'), function (el) {
      el.onclick = function () { tippeSpieler(v, ich, el.getAttribute('data-pid')); };
    });
  }

  function renderBanner(v, ich) {
    var ph = v.phase, html = '';
    var label = tr('petty.phase.' + ph, {}, ph);
    var rd = tr('petty.round', { n: v.runde }, 'Runde ' + v.runde);
    if (istVotePhase(v)) {
      html = '<div class="petty-frage">' + esc(frageText(v)) + '</div>';
      if (ph === 'voteReveal' && v.vote.ergebnis) {
        var e = v.vote.ergebnis;
        if (e.typ === 'opfer') html += '<div class="petty-status">' + esc(e.grund === 'zufall' ? tr('petty.vote.random', {}, '') : tr('petty.vote.victim', { name: nameVon(v, e.opfer) }, '')) + '</div>';
        else html += '<div class="petty-status">' + esc(tr('petty.vote.tie', {}, 'Gleichstand!')) + '</div>';
      }
    } else {
      var teile = ['<span class="petty-chip-label">' + esc(rd) + '</span>', '<b>' + esc(label) + '</b>'];
      if (v.opfer) teile.push('<span class="petty-tag opfer">' + esc(tr('petty.victim', {}, 'Opfer')) + ': ' + esc(nameVon(v, v.opfer)) + '</span>');
      html = '<div class="petty-status">' + teile.join(' ') + '</div>';
      if (ph === 'duell' && v.duell && v.duell.ohneBrunnen) html += '<div class="petty-ohne">' + esc(tr('petty.duel.ohneBrunnenOn', {}, '')) + '</div>';
    }
    $('banner').innerHTML = html;
  }

  /* ── Ereignis-Text (Verlauf + Zeile unter den Karten) ──────────────────────── */
  function logText(v, e) {
    var n = function (id) { return nameVon(v, id); };
    switch (e.typ) {
      case 'karteGespielt': return e.ziel ? tr('petty.log.playAt', { name: n(e.spieler), karte: kartenName(e.karte), ziel: n(e.ziel) }, '') : tr('petty.log.play', { name: n(e.spieler), karte: kartenName(e.karte) }, '');
      case 'opfer': return tr('petty.log.victim', { name: n(e.spieler) }, '');
      case 'duellGewonnen': return tr('petty.log.duelWin', { name: n(e.sieger) }, '');
      case 'duellUnentschieden': return tr('petty.log.duelTie', {}, '');
      case 'angriffVerpufft': return tr('petty.log.fizzle', {}, '');
      case 'rueckspiegel': return tr('petty.log.mirror', { name: n(e.spieler) }, '');
      case 'ausgeschieden': return tr('petty.log.out', { name: n(e.spieler) }, '');
      case 'spielende': return tr('petty.log.end', { name: n(e.sieger) }, '');
      case 'handTausch': return tr('petty.log.handSwap', { a: n(e.a), b: n(e.b) }, '');
      case 'aufgedrueckt': return tr('petty.log.push', { a: n(e.von), b: n(e.nach), menge: e.menge }, '');
      case 'abwerfen': return tr('petty.log.discard', { name: n(e.b) }, '');
      case 'umverteilung': return tr('petty.log.redistribute', {}, '');
      case 'handLinks': return tr('petty.log.passHands', {}, '');
      case 'gruppenzwang': return tr('petty.log.groupDraw', { name: n(e.wer) }, '');
      case 'fuehrender': return tr('petty.log.leaderDraw', { name: n(e.wer) }, '');
      case 'zieht': return e.grund === 'ante' ? tr('petty.log.ante', { name: n(e.wer), menge: e.menge }, '')
        : tr('petty.log.draw', { name: n(e.wer), menge: e.menge }, '');
      case 'neueRunde': return tr('petty.log.round', { n: e.runde }, '');
      case 'stimmenAuf': return tr('petty.log.reveal', {}, '');
      case 'ohneBrunnen': return tr('petty.log.noWell', {}, '');
      default: return null;   // gestimmt, duellWahl, opfer-Sonstiges → nicht anzeigen
    }
  }
  var KOPF = { karteGespielt: 1, opfer: 1, duellGewonnen: 1, duellUnentschieden: 1, angriffVerpufft: 1,
    rueckspiegel: 1, ausgeschieden: 1, spielende: 1, handTausch: 1, aufgedrueckt: 1, abwerfen: 1,
    umverteilung: 1, handLinks: 1, gruppenzwang: 1, fuehrender: 1, zieht: 1 };
  // Zeile direkt unter den gelegten Karten: aktuelle Aktion / letztes Ereignis.
  function renderTableLog(v, ich) {
    var head = null;
    if (v.phase === 'verteidigung' && v.pending) {
      head = (v.pending.zahler === ich ? tr('petty.def.you', { ang: nameVon(v, v.pending.angreifer), karte: kartenName(v.pending.karte) }, '')
        : tr('petty.def.other', { ang: nameVon(v, v.pending.angreifer), ziel: nameVon(v, v.pending.zahler), karte: kartenName(v.pending.karte) }, ''));
    } else if (v.phase === 'duell' && v.duell) {
      head = tr('petty.duel.vs', { a: nameVon(v, v.duell.a), b: nameVon(v, v.duell.b) }, '')
        + (v.duell.ohneBrunnen ? ' · ⛲🚫' : '');
    } else {
      var log = v.log || [];
      for (var i = log.length - 1; i >= 0; i--) { if (KOPF[log[i].typ]) { head = logText(v, log[i]); break; } }
    }
    var el = $('tableLog'); el.textContent = head || ''; el.classList.toggle('hidden', !head);
  }
  function renderVerlauf(v, ich) {
    var log = v.log || [], lines = [];
    for (var i = log.length - 1; i >= 0 && lines.length < 30; i--) { var t = logText(v, log[i]); if (t) lines.push(t); }
    $('verlauf').innerHTML = lines.length ? lines.map(function (t) { return '<div class="petty-vl">' + esc(t) + '</div>'; }).join('') : '<div class="muted">—</div>';
  }

  /* ── Aktionsleiste (unten) ─────────────────────────────────────────────────── */
  function btn(label, cls, fn, dis) {
    var b = document.createElement('button');
    b.className = 'petty-btn ' + (cls || '');
    b.textContent = label; if (dis) b.disabled = true; else b.onclick = fn;
    return b;
  }
  function setActions(nodes) { var bar = $('actionBar'); bar.innerHTML = ''; (nodes || []).forEach(function (n) { if (n) bar.appendChild(n); }); }
  function hint(text) { var d = document.createElement('div'); d.className = 'petty-hint'; d.textContent = text; return d; }

  function renderActions(v, ich) {
    var ph = v.phase, meP = R.sp(v, ich);
    if (ph === 'vote') {
      if (!meP || meP.out) return setActions([hint(tr('petty.phase.vote', {}, ''))]);
      if (v.vote.fertig[ich]) return setActions([hint(tr('petty.vote.cast', {}, ''))]);
      if (!kannWaehlen(v, ich)) return setActions([hint(tr('petty.vote.noVote', {}, ''))]);
      var nodes = [hint((v.vote.offen ? tr('petty.vote.openInfo', {}, '') + ' ' : '') + tr('petty.vote.pick', {}, ''))];
      ziele(v, ich).forEach(function (pid) { nodes.push(btn(nameVon(v, pid), 'ziel', function () { zug({ t: 'vote', ziel: pid }); })); });
      return setActions(nodes);
    }
    if (ph === 'voteReveal') {
      if (raum.istHost()) return setActions([btn(tr('petty.continue', {}, 'Weiter'), 'prim', function () { zug({ t: 'weiter' }); })]);
      return setActions([hint(tr('petty.vote.reveal', {}, ''))]);
    }
    if (ph === 'duell') return renderDuell(v, ich);
    if (ph === 'verteidigung') return renderVerteidigung(v, ich);
    if (ph === 'aergern') return renderAergern(v, ich);
    setActions([]);
  }

  function renderDuell(v, ich) {
    var d = v.duell, nodes = [];
    var bin = d.a === ich || d.b === ich, geg = d.a === ich ? d.b : d.a;
    nodes.push(hint(tr('petty.duel.vs', { a: nameVon(v, d.a), b: nameVon(v, d.b) }, '')
      + (d.grund === 'votetie' ? ' — ' + tr('petty.duel.votetie', {}, '') : '')));
    if (!bin) { nodes.push(hint(tr('petty.duel.waitFor', { name: nameVon(v, d.bestaetigt[d.a] ? d.b : d.a) }, ''))); return setActions(nodes); }
    if (d.bestaetigt[ich]) { nodes.push(hint(tr('petty.duel.waitFor', { name: nameVon(v, geg) }, ''))); return setActions(nodes); }
    // Gezinkt: warten, bis das Ziel offen gewählt hat.
    if (d.gezinkt && ich !== d.gezinkt.wer && !d.bestaetigt[d.gezinkt.wer]) { nodes.push(hint(tr('petty.duel.gezinktWait', { name: nameVon(v, d.gezinkt.wer) }, ''))); return setActions(nodes); }
    if (d.gezinkt && ich === d.gezinkt.wer) nodes.push(hint(tr('petty.duel.gezinktYou', {}, '')));
    else nodes.push(hint(tr('petty.duel.pick', {}, '')));
    // „Ohne Brunnen" nur solange niemand bestätigt hat.
    if (!d.fensterZu && !d.ohneBrunnen) nodes.push(btn('⛲🚫 ' + tr('petty.duel.ohneBrunnen', {}, ''), 'ohne', function () { zug({ t: 'ohneBrunnen' }); }));
    // Symbolknöpfe (nur vorhandene & erlaubte).
    var meP = R.sp(v, ich), nutzbar = R.usableDuell(v, meP);
    C.DUELL.forEach(function (s) {
      var da = nutzbar.indexOf(s) < 0 || (d.ohneBrunnen && s === 'brunnen');
      nodes.push(btn(SYM[s] + ' ' + tr('petty.sym.' + s, {}, s), 'sym' + (da ? ' aus' : ''), function () { zug({ t: 'duellWahl', symbol: s }); }, da));
    });
    setActions(nodes);
  }

  function renderVerteidigung(v, ich) {
    var pend = v.pending, nodes = [], angN = nameVon(v, pend.angreifer), kN = kartenName(pend.karte);
    if (pend.zahler !== ich) { nodes.push(hint(tr('petty.def.other', { ang: angN, ziel: nameVon(v, pend.zahler), karte: kN }, '') + ' — ' + tr('petty.def.waitFor', { ziel: nameVon(v, pend.zahler) }, ''))); return setActions(nodes); }
    nodes.push(hint(tr('petty.def.you', { ang: angN, karte: kN }, '')));
    var meP = R.sp(v, ich), ang = R.sp(v, pend.angreifer), kannDuell = R.kannDuell(v, ang, meP);
    if (kannDuell) nodes.push(btn('✊ ' + tr('petty.def.duel', {}, 'Duell'), 'prim', function () { zug({ t: 'verteidigung', wahl: 'duell' }); }));
    if (meP.hand.indexOf('rueckspiegel') >= 0) nodes.push(btn('🪞 ' + tr('petty.def.mirror', {}, 'Rückspiegel'), 'mirror', function () { zug({ t: 'verteidigung', wahl: 'rueckspiegel' }); }));
    nodes.push(btn('🤷 ' + tr('petty.def.take', {}, 'Hinnehmen'), '', function () { zug({ t: 'verteidigung', wahl: 'hinnehmen' }); }));
    if (!kannDuell) nodes.push(hint(R.usableDuell(v, meP).length ? tr('petty.def.noCardOpp', {}, '') : tr('petty.def.noCard', {}, '')));
    setActions(nodes);
  }

  function renderAergern(v, ich) {
    var dran = R.aktuellerAergerer(v) === ich;
    if (!dran) return setActions([hint(tr('petty.aerger.wait', { name: nameVon(v, R.aktuellerAergerer(v)) }, ''))]);
    if (ui.targeting) {
      var t = ui.targeting, lbl = t.need === 2 ? tr('petty.aerger.pickTwo', { karte: kartenName(t.karte), n: t.chosen.length }, '') : tr('petty.aerger.pickTarget', { karte: kartenName(t.karte) }, '');
      return setActions([hint(lbl), btn(tr('petty.aerger.cancel', {}, 'Abbrechen'), '', function () { ui.targeting = null; render(raum.kit.state); })]);
    }
    setActions([hint(tr('petty.aerger.you', {}, '')), btn('🙅 ' + tr('petty.aerger.pass', {}, 'Passen'), 'prim', function () { zug({ t: 'passen' }); })]);
  }

  // Kurzbeschriftung einer Karte (Symbol oder Name).
  function karteLabel(cid) { return C.istDuell(cid) ? (SYM[cid] + ' ' + tr('petty.sym.' + cid, {}, cid)) : kartenName(cid); }

  /* ── Zielwahl-Helfer ───────────────────────────────────────────────────────── */
  function kannWaehlen(v, ich) { var p = R.sp(v, ich); return p && R.darfAbstimmen(v, p) && !(v.vote && v.vote.fertig[ich]); }
  function ziele(v, ich) { return v.spieler.filter(function (p) { return !p.out && p.id !== ich; }).map(function (p) { return p.id; }); }
  function zielErlaubt(v, ich, pid) {
    if (!ui.targeting) return false;
    var p = R.sp(v, pid); if (!p || p.out) return false;
    if (pid === ich) return false;
    if (ui.targeting.chosen.indexOf(pid) >= 0) return false;
    return true;
  }
  function tippeSpieler(v, ich, pid) {
    if (v.phase === 'vote' && kannWaehlen(v, ich) && pid !== ich) {
      var p = R.sp(v, pid); if (p && !p.out) zug({ t: 'vote', ziel: pid });
      return;
    }
    if (v.phase === 'aergern' && ui.targeting && zielErlaubt(v, ich, pid)) {
      var t = ui.targeting; t.chosen.push(pid);
      if (t.chosen.length >= t.need) {
        var op = { t: 'aerger', karte: t.karte, ziel: t.chosen[0] };
        if (t.need === 2) op.ziel2 = t.chosen[1];
        ui.targeting = null; zug(op);
      } else render(raum.kit.state);
    }
  }

  /* ── Eigene Hand (BFKartenHand) ────────────────────────────────────────────── */
  var handUI = null;
  function ensureHand() {
    if (handUI || !window.BFKartenHand) return handUI;
    var tisch = document.querySelector('#gameScreen .table-wrap'); if (!tisch) return null;
    handUI = BFKartenHand.create({
      tisch: tisch, faecher: { grad: 5, gesamt: 38, bogen: 1.2 }, breite: 'clamp(76px, 18vw, 116px)',
      id: function (c) { return c.id; },
      inhalt: function (c) {
        var lk = C.look(c.key), duell = C.istDuell(c.key);
        var name = duell ? tr('petty.sym.' + c.key, {}, c.key) : kartenName(c.key);
        var band = tr('petty.kat.' + lk.kat, {}, lk.kat);
        var witz = tr('petty.card.' + c.key + '.flavor', {}, '');
        return '<span class="pk-band">' + esc(band) + '</span>'
          + '<span class="pk-ico' + (duell ? ' big' : '') + '">' + lk.emoji + '</span>'
          + '<span class="pk-name">' + esc(name) + '</span>'
          + (witz ? '<span class="pk-flavor">' + esc(witz) + '</span>' : '')
          + '<span class="pk-pip">' + lk.emoji + '</span>';
      },
      klasse: function (c) { return 'petty-k k-' + C.look(c.key).kat + (C.istDuell(c.key) ? ' duell' : ''); },
      titel: function (c) { return C.istDuell(c.key) ? tr('petty.sym.' + c.key, {}, c.key) : (kartenName(c.key) + ' — ' + tr('petty.card.' + c.key + '.desc', {}, '')); },
      ok: function (c) { return handOk(c.key); },
      sel: function (c) { return !!(ui.targeting && ui.targeting.karte === c.key); },
      aus: function (c) { return !handOk(c.key); },
      tippen: function (id, c) { tippeKarte(c.key); }
    });
    return handUI;
  }
  function aktHand() {
    var kit = raum.kit; if (!kit) return null;
    var v = R.sichtFuer(kit.state, kit.me.id); return v;
  }
  function handKarten(v, ich) {
    var p = R.sp(v, ich); if (!p) return [];
    // Eindeutige IDs pro Karteninstanz (gleiche Karte mehrfach auf der Hand).
    var zaehler = {};
    return p.hand.map(function (key) { var n = (zaehler[key] = (zaehler[key] || 0) + 1); return { id: key + '#' + n, key: key }; });
  }
  function handOk(key) {
    var v = aktHand(), ich = me(); if (!v || !istSpielphase(v)) return false;
    var p = R.sp(v, ich); if (!p || p.out) return false;
    if (v.phase === 'aergern' && R.aktuellerAergerer(v) === ich && !ui.targeting) {
      if (C.istDuell(key)) return false;
      var k = C.aerger(key); if (!k || k.reaktion) return false;
      if (k.pflichtDuell && !R.usableDuell(v, p).length) return false;
      if (k.zielTyp === 'spieler' || k.zielTyp === 'reichster') return ziele(v, ich).length > 0;
      if (k.zielTyp === 'zwei') return ziele(v, ich).length >= 2;
      return true;
    }
    if (v.phase === 'duell' && (v.duell.a === ich || v.duell.b === ich) && !v.duell.bestaetigt[ich]) {
      if (v.duell.gezinkt && ich !== v.duell.gezinkt.wer && !v.duell.bestaetigt[v.duell.gezinkt.wer]) return false;
      return R.usableDuell(v, p).indexOf(key) >= 0 && !(v.duell.ohneBrunnen && key === 'brunnen');
    }
    return false;
  }
  function tippeKarte(key) {
    var v = aktHand(), ich = me(); if (!v || !handOk(key)) return;
    if (v.phase === 'aergern') {
      var k = C.aerger(key);
      if (k.zielTyp === 'keiner' || k.zielTyp === 'selbst' || k.zielTyp === 'reichster') { zug({ t: 'aerger', karte: key }); return; }
      ui.targeting = { karte: key, need: k.zielTyp === 'zwei' ? 2 : 1, chosen: [] };
      render(raum.kit.state);
      return;
    }
    if (v.phase === 'duell') { zug({ t: 'duellWahl', symbol: key }); return; }
  }
  function renderHand(v, ich) {
    var H = ensureHand(); if (!H) return;
    var p = R.sp(v, ich);
    H.setzen((p && !p.out) ? handKarten(v, ich) : []);
  }

  /* ── Ausklapp-Leiste (Regel 11): Raum/Einladung ────────────────────────────── */
  var klapp = window.BFKlapp && BFKlapp.leiste($('klappLeiste'), { eintraege: [
    { id: 'verlauf', symbol: '📜', titel: { key: 'petty.log.title', fallback: 'Verlauf' }, inhalt: $('verlauf'), wann: 'immer' },
    { id: 'raum', symbol: '🏠', titel: function () { return tr('petty.room', {}, 'Raum') + ' ' + ($('roomOut').textContent || ''); }, inhalt: document.querySelector('.petty-side-raum'), wann: 'immer' }
  ] });
  if (klapp) new MutationObserver(function () { klapp.aktualisiere(); }).observe($('roomOut'), { childList: true, characterData: true, subtree: true });

  /* ── Spielansicht wie Durak (Regel 12) ─────────────────────────────────────── */
  if (window.BFAnsicht) BFAnsicht.create({
    kopf: document.querySelector('.app > .top'), buehne: $('gameScreen'), tisch: document.querySelector('#gameScreen .table-wrap'),
    werkzeuge: [$('fsBtn')], spieler: $('playersList'), oben: [$('banner')], unten: [{ el: $('actionBar'), frei: true }]
  });

  /* ── Vollbild (Regel 13) ───────────────────────────────────────────────────── */
  window.BFVollbild && BFVollbild.init({ knoepfe: [$('fsBtn')], wechsel: function (on) {
    var b = $('fsBtn'), k = on ? 'petty.fullscreenExit' : 'petty.fullscreen', t = tr(k, {}, on ? 'Vollbild beenden' : 'Vollbild');
    b.textContent = on ? '✕' : '⛶'; b.dataset.i18nTitle = k; b.dataset.i18nAria = k; b.title = t; b.setAttribute('aria-label', t);
  } });

  window.addEventListener('petty3d-ready', function () { if (raum.kit) render(raum.kit.state); });
  window.addEventListener('brettspiele-language-change', function () { if (raum.kit) render(raum.kit.state); });
})();
