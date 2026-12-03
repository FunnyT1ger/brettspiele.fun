/* Hellhound — Spielregeln (reine Logik, kein DOM).
 *
 * Läuft im Browser (window.HHEngine) und in Node (require) — für Simulationen:
 *   node tools/sim.js
 * Der Host hält den Spielstand und ruft:
 *   E.newGame(players, settings, now)        → Spielstand
 *   E.apply(st, seat, op, now)               → true, wenn der Zug gültig war (st wird verändert)
 *   E.tick(st, now)                          → true, wenn sich etwas geändert hat (Knurr-Fenster schließen)
 *   E.botOp(st, seat, now)                   → nächster Zug eines Bots/Abwesenden oder null
 * Regeln: siehe CLAUDE.md und die Regeltexte in cards/de.js (die sind die Spezifikation).
 *
 * Spielstand (Auszug):
 *   phase "play" | "interlude" | "over";  stage 1..3 (Welpe/Junghund/Höllenhund);  round 1..4
 *   seats[i] = {id,name,bot,away,hound,dog, hand:[cardId], stack:[{c,v}], scores:[], skip}
 *   turn = {seat, swapped, trick, dressurLeft, ownOk, unstoppable, extra, done}
 *   pending = {items:[{kind,seat,c,type,target,p,v}], deadline, opened, passed:{}}  — Knurr-Fenster
 *   asks = [{seat, kind, n, data, done}] + askCtx — Rückfragen an Spieler (Karte wählen …)
 */
(function (root) {
  "use strict";
  var C = root.HH_CARDS || (typeof require !== "undefined" ? require("./cards.js") : null);
  var FIELDS = C.FIELDS;
  var ROUNDS = 4, HAND_START = 3, MAX_PLAYERS = 6;
  var WINDOW_MIN = 1200;

  function card(id) { return C.byId[id]; }
  function rnd(n) { return Math.floor(Math.random() * n); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = rnd(i + 1); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function copyV(v) { var o = {}; for (var k in v) o[k] = v[k]; return o; }
  function log(st, key, vars) {
    st.log = st.log || [];
    var e = { k: key, v: vars || {} };
    st.log.push(e);
    if (st._cap) st._cap.push(e);
    if (st.log.length > 40) st.log = st.log.slice(-40);
  }
  var evN = 0;
  function stamp(st, type, extra) {
    evN++;
    var e = { id: Date.now().toString(36) + "-" + evN, type: type };
    for (var k in extra || {}) e[k] = extra[k];
    st.ev = e;
  }

  // ===== Werte =====
  function visible(stack) {
    var out = { glut: 0, biss: 0, stur: 0, rudel: 0 };
    FIELDS.forEach(function (f) {
      for (var i = stack.length - 1; i >= 0; i--) if (f in stack[i].v) { out[f] = stack[i].v[f]; break; }
    });
    return out;
  }
  function total(stack) { var v = visible(stack); return v.glut + v.biss + v.stur + v.rudel; }
  function sumScores(seat) { return (seat.scores || []).reduce(function (a, b) { return a + b; }, 0); }

  // ===== Aufbau =====
  function newGame(players, settings, now) {
    var st = {
      phase: "play", settings: settings || {}, stage: 0, round: 0, dir: 1,
      seats: players.map(function (p) {
        return { id: p.id, name: p.name, bot: !!p.bot, away: false, character: p.character, chair: p.chair,
          hound: p.hound, dog: p.dog, hand: [], stack: [], scores: [], skip: false };
      }),
      deck: [], discard: [], roundCard: null, played: {}, prot: [], noTricks: null,
      turn: null, pending: null, asks: null, askCtx: null, log: []
    };
    startPhase(st, 1, now);
    return st;
  }
  function startPhase(st, stage, now) {
    st.stage = stage;
    st.phase = "play";
    st.reveal = null;
    st.deck = shuffle(C.cards.filter(function (c) { return c.phase === stage; }).map(function (c) { return c.id; }));
    st.discard = [];
    st.roundCard = null;
    st.round = 0;
    st.dir = 1;
    st.prot = [];
    st.noTricks = null;
    st.pending = null; st.asks = null; st.askCtx = null;
    st.seats.forEach(function (s) { s.stack = []; s.hand = []; s.skip = false; });
    for (var k = 0; k < HAND_START; k++) st.seats.forEach(function (s) { drawTo(st, s); });
    // Phase 1: Zufall. Danach beginnt, wessen Hund in der Vorphase am höllischsten war.
    if (stage === 1) st.starter = rnd(st.seats.length);
    else {
      var best = -1, bi = 0;
      st.seats.forEach(function (s, i) { var sc = s.scores[stage - 2] || 0; if (sc > best) { best = sc; bi = i; } });
      st.starter = bi;
    }
    log(st, "hh.log.phase", { phase: stage, name: st.seats[st.starter].name });
    stamp(st, "phase", { stage: stage });
    startRound(st, now);
  }
  function drawCard(st) {
    if (!st.deck.length && st.discard.length) {
      st.deck = shuffle(st.discard);
      st.discard = [];
    }
    return st.deck.length ? st.deck.pop() : null;
  }
  function drawTo(st, s) { var c = drawCard(st); if (c) s.hand.push(c); return c; }

  function startRound(st, now) {
    st.round++;
    if (st.round > ROUNDS) return endPhase(st, now);
    st.played = {};
    st.prot = st.prot.filter(function (p) { return p.until !== "round"; });
    st.noTricks = null;
    if (st.roundCard) st.discard.push(st.roundCard);
    st.roundCard = drawCard(st);
    log(st, "hh.log.round", { round: st.round });
    beginTurn(st, st.starter, now);
  }
  function beginTurn(st, i, now) {
    var s = st.seats[i];
    st.prot = st.prot.filter(function (p) { return !(p.until === "turn" && p.owner === i); });
    if (s.skip) {
      s.skip = false;
      st.played[i] = true;
      log(st, "hh.log.skipped", { name: s.name });
      st.turn = { seat: i, done: true, skipped: true };
      return nextTurn(st, now);
    }
    // Gezogen wird aktiv (op "draw"); erst danach sind Tauschen, Trick und Dressur erlaubt.
    st.turn = { seat: i, drawn: false, swapped: false, trick: false, dressurLeft: 1, ownOk: false, unstoppable: false, extra: false, done: false };
    stamp(st, "turn", { seat: i });
  }
  function nextTurn(st, now) {
    var cur = st.turn ? st.turn.seat : st.starter;
    if (st.turn && st.turn.extra && !st.turn.skipped) {
      log(st, "hh.log.extraTurn", { name: st.seats[cur].name });
      return beginTurn(st, cur, now);
    }
    st.played[cur] = true;
    var n = st.seats.length;
    for (var k = 1; k <= n; k++) {
      var j = ((cur + st.dir * k) % n + n) % n;
      if (!st.played[j]) return beginTurn(st, j, now);
    }
    startRound(st, now);
  }
  function endPhase(st, now) {
    st.seats.forEach(function (s) { s.scores[st.stage - 1] = total(s.stack); });
    log(st, "hh.log.phaseEnd", { phase: st.stage });
    st.turn = null;
    st.pending = null; st.asks = null; st.askCtx = null;
    if (st.stage >= 3) {
      st.phase = "over";
      var best = -1e9;
      st.seats.forEach(function (s) { best = Math.max(best, sumScores(s)); });
      st.winners = [];
      st.seats.forEach(function (s, i) { if (sumScores(s) === best) st.winners.push(i); });
      stamp(st, "over");
    } else {
      st.phase = "interlude";
      stamp(st, "interlude", { stage: st.stage });
    }
  }

  // ===== Hilfen für Regeln =====
  function protectedFrom(st, target, actor) {
    if (target === actor) return false;
    return st.prot.some(function (p) { return p.seat === target; });
  }
  function canDressurOn(st, actor, target, forTurn) {
    if (target < 0 || target >= st.seats.length) return false;
    if (protectedFrom(st, target, actor)) return false;
    if (forTurn && st.round === ROUNDS && target === actor && !(st.turn && st.turn.ownOk)) return false;
    return true;
  }
  function turnOpen(st, i) { return st.phase === "play" && st.turn && st.turn.seat === i && !st.turn.done && !st.pending && !st.asks && !st.reveal; }
  // Alle Menschen (keine Bots, nicht abwesend) haben das Knurr-Ergebnis bestätigt?
  function revealDone(st) {
    if (!st.reveal) return true;
    return st.seats.every(function (s, i) { return s.bot || s.away || st.reveal.ack[i]; });
  }
  function mustDraw(st, i) { return turnOpen(st, i) && st.turn.drawn === false; }
  function isMyTurn(st, i) { return turnOpen(st, i) && st.turn.drawn !== false; }
  function hasLegalDressur(st, i) {
    var s = st.seats[i];
    return s.hand.some(function (id) {
      if (card(id).type !== "dressur") return false;
      for (var t = 0; t < st.seats.length; t++) if (canDressurOn(st, i, t, true)) return true;
      return false;
    });
  }
  function others(st, a) { var o = []; st.seats.forEach(function (s, i) { if (i !== a) o.push(i); }); return o; }
  function okSeat(st, i) { return typeof i === "number" && i >= 0 && i < st.seats.length; }
  function inHand(s, id) { return s.hand.indexOf(id) >= 0; }
  function takeFromHand(s, id) { var k = s.hand.indexOf(id); if (k >= 0) s.hand.splice(k, 1); return k >= 0; }

  // Welche Angaben braucht ein Trick? (Die Oberfläche fragt sie Schritt für Schritt ab.)
  //   hound: ein Hund (beliebig) · other: ein fremder Spieler/Hund · fields: n Werte-Felder
  //   ownCard: eine eigene Handkarte · layer: eine Dressur des eigenen Hundes
  //   others: bis zu n fremde Spieler · source + targets: Quelle und n Ziele
  function fxNeeds(fx) {
    switch (fx.k) {
      case "removeTop": case "flipHound": return ["hound"];
      case "flipField": return ["hound", "fields"];
      case "swapRandom": return ["other", "ownCard"];
      case "peekTake": case "peekSwap": case "demandCard": case "skipChosen": case "stealTop": return ["other"];
      case "swapTops": case "swapHounds": return ["hound", "hound2"];
      case "moveOwnTop": return ["other"];
      case "moveOwnAny": return ["layer", "other"];
      case "moveAnyTop": return ["source", "targets"];
      case "stealRandom": return (fx.n || 1) > 1 ? ["others"] : ["other"];
      case "forcePlay": return ["other", "hound"];
      default: return [];
    }
  }
  // Prüft die Angaben p eines Tricks für Spieler a. Liefert true/false.
  function fxValid(st, a, fx, p) {
    p = p || {};
    var n = fx.n || 1, sa = st.seats[a];
    switch (fx.k) {
      case "removeTop": case "flipHound": return okSeat(st, p.target) && st.seats[p.target].stack.length > 0;
      case "flipField":
        if (!okSeat(st, p.target) || !Array.isArray(p.fields) || !p.fields.length || p.fields.length > n) return false;
        return p.fields.every(function (f, k) { return FIELDS.indexOf(f) >= 0 && p.fields.indexOf(f) === k; });
      case "swapRandom": return okSeat(st, p.target) && p.target !== a && inHand(sa, p.card);
      case "peekTake": case "peekSwap": case "demandCard": return okSeat(st, p.target) && p.target !== a && st.seats[p.target].hand.length > 0;
      case "skipChosen": return okSeat(st, p.target) && p.target !== a;
      case "stealTop": return okSeat(st, p.target) && p.target !== a && st.seats[p.target].stack.length > 0;
      case "swapTops": return okSeat(st, p.target) && okSeat(st, p.target2) && p.target !== p.target2 &&
        (st.seats[p.target].stack.length + st.seats[p.target2].stack.length) > 0;
      case "swapHounds": return okSeat(st, p.target) && okSeat(st, p.target2) && p.target !== p.target2;
      case "moveOwnTop": return okSeat(st, p.target) && p.target !== a && sa.stack.length > 0;
      case "moveOwnAny": return okSeat(st, p.target) && p.target !== a && typeof p.layer === "number" && p.layer >= 0 && p.layer < sa.stack.length;
      case "moveAnyTop":
        if (!okSeat(st, p.source) || !Array.isArray(p.targets) || !p.targets.length || p.targets.length > n) return false;
        if (st.seats[p.source].stack.length < 1) return false;
        return p.targets.every(function (t) { return okSeat(st, t) && t !== p.source; });
      case "stealRandom":
        if (n > 1) {
          if (!Array.isArray(p.targets) || !p.targets.length || p.targets.length > n) return false;
          return p.targets.every(function (t, k) { return okSeat(st, t) && t !== a && p.targets.indexOf(t) === k; });
        }
        return okSeat(st, p.target) && p.target !== a;
      case "forcePlay": return okSeat(st, p.target) && p.target !== a && okSeat(st, p.hound);
      case "fromDiscard": return true;
      default: return true;
    }
  }
  // Ziele eines Kartenzugs (für „deinen Hund“ / „fremden Hund“ beim Knurren).
  function itemTargets(it) {
    if (it.type === "dressur") return [it.target];
    var p = it.p || {}, out = [];
    ["target", "target2", "source", "hound"].forEach(function (k) { if (typeof p[k] === "number") out.push(p[k]); });
    (p.targets || []).forEach(function (t) { out.push(t); });
    return out;
  }
  function hasPrimaryTarget(it) {
    if (it.type === "dressur") return true;
    return it.p && (typeof it.p.target === "number" || typeof it.p.source === "number");
  }

  // Darf Sitz i gerade die Knurren-Karte id spielen? (p = Angaben, falls nötig)
  function knurrOk(st, i, id, p) {
    if (st.phase !== "play" || !st.pending) return false;
    var s = st.seats[i], c = card(id);
    if (!c || c.type !== "knurren" || !inHand(s, id)) return false;
    var items = st.pending.items, top = items[items.length - 1];
    if (top.seat === i) return false;
    if (top.type === "knurren" && card(top.c).fx.k === "cancelFinal") return false;
    var fx = c.fx;
    if (!onOk(fx.on, top, i)) return false;
    if (p === "probe") {
      // Nur prüfen, ob die Karte grundsätzlich passt (Angaben fragt die Oberfläche danach ab).
      if (fx.k === "redirect") return hasPrimaryTarget(top);
      if (fx.k === "reflect" && top.type === "trick") return typeof (top.p || {}).target === "number" && top.p.target !== top.seat;
      return fx.k !== "copy" || top.type === "trick";
    }
    p = p || {};
    switch (fx.k) {
      case "redirect":
        if (!hasPrimaryTarget(top)) return false;
        if (!okSeat(st, p.target)) return false;
        if (top.type === "dressur") return p.target !== top.target;
        return p.target !== (typeof top.p.target === "number" ? top.p.target : top.p.source) && redirectedValid(st, top, p.target);
      case "reflect":
        if (top.type === "trick") return hasPrimaryTarget(top) && typeof top.p.target === "number" && top.p.target !== top.seat && redirectedValid(st, top, top.seat);
        return true;
      case "copy": return fxValid(st, i, card(top.c).fx, p);
      case "cancelCounter":
        if (p.card == null) return true;
        return inHand(s, p.card) && p.card !== id && card(p.card).type === "dressur" && okSeat(st, p.target) && canDressurOn(st, i, p.target, false);
      default: return true;
    }
  }
  function redirectedValid(st, top, t) {
    var p = copyV(top.p);
    if (typeof p.target === "number") p.target = t; else p.source = t;
    return fxValid(st, top.seat, card(top.c).fx, p);
  }
  function onOk(on, top, i) {
    switch (on) {
      case "any": return true;
      case "trick": return top.type === "trick";
      case "dressur": return top.type === "dressur";
      case "knurren": return top.type === "knurren";
      case "dressurMine": return top.type === "dressur" && top.target === i;
      case "mine": return top.type !== "knurren" && itemTargets(top).indexOf(i) >= 0;
      case "foreign": return top.type !== "knurren" && hasPrimaryTarget(top) && itemTargets(top).indexOf(i) < 0;
    }
    return false;
  }

  // ===== Züge =====
  function apply(st, i, op, now) {
    if (!op || !op.t || !okSeat(st, i)) return false;
    var s = st.seats[i];
    if (op.t === "next") {
      if (st.phase !== "interlude") return false;
      startPhase(st, st.stage + 1, now);
      return true;
    }
    if (st.phase !== "play") return false;

    if (op.t === "pass") {
      if (!st.pending || st.pending.passed[i]) return false;
      st.pending.passed[i] = true;
      return true;
    }
    if (op.t === "ack") {
      if (!st.reveal || st.reveal.ack[i]) return false;
      st.reveal.ack[i] = true;
      if (revealDone(st)) st.reveal = null;
      return true;
    }
    if (op.t === "knurr") {
      if (!knurrOk(st, i, op.card, op.p)) return false;
      takeFromHand(s, op.card);
      st.pending.items.push({ kind: "knurren", seat: i, c: op.card, type: "knurren", p: op.p || {} });
      st.pending.passed = {};
      st.pending.deadline = now + windowMs(st);
      st.pending.opened = now;
      log(st, "hh.log.knurr", { name: s.name, card: op.card });
      stamp(st, "knurr", { seat: i, card: op.card });
      return true;
    }
    if (op.t === "answer") return answer(st, i, op, now);

    if (op.t === "draw") {
      if (!mustDraw(st, i)) return false;
      st.turn.drawn = true;
      var dc = drawTo(st, s);
      stamp(st, "draw", { seat: i, card: dc || null });
      return true;
    }
    if (!isMyTurn(st, i)) return false;
    var t = st.turn;
    if (op.t === "swap") {
      if (t.swapped || !st.roundCard || !inHand(s, op.card)) return false;
      takeFromHand(s, op.card);
      s.hand.push(st.roundCard);
      log(st, "hh.log.swap", { name: s.name, card: st.roundCard });
      st.roundCard = op.card;
      t.swapped = true;
      stamp(st, "swap", { seat: i });
      return true;
    }
    if (op.t === "end") {
      if (t.dressurLeft > 0 && hasLegalDressur(st, i)) return false;
      log(st, "hh.log.endTurn", { name: s.name });
      t.done = true;
      advance(st, now);
      return true;
    }
    if (op.t === "play") {
      var c = card(op.card);
      if (!c || !inHand(s, op.card)) return false;
      var item;
      if (c.type === "dressur") {
        if (t.dressurLeft <= 0 || !canDressurOn(st, i, op.target, true)) return false;
        item = { kind: "play", seat: i, c: op.card, type: "dressur", target: op.target, v: copyV(c.v), turnPlay: true };
        log(st, "hh.log.dressur", { name: s.name, card: op.card, dog: st.seats[op.target].dog });
      } else if (c.type === "trick") {
        if (t.trick) return false;
        if (st.noTricks != null && st.noTricks !== i) return false;
        if (!fxValid(st, i, c.fx, op.p)) return false;
        t.trick = true;
        item = { kind: "play", seat: i, c: op.card, type: "trick", p: op.p || {} };
        log(st, "hh.log.trick", { name: s.name, card: op.card });
      } else return false;
      takeFromHand(s, op.card);
      stamp(st, "play", { seat: i, card: op.card, target: item.target });
      if (t.unstoppable) { st.pending = { items: [item], passed: {} }; resolvePending(st, now); }
      else st.pending = { items: [item], passed: {}, deadline: now + windowMs(st), opened: now };
      return true;
    }
    return false;
  }
  function windowMs(st) { return Math.max(2, Math.min(30, (st.settings && st.settings.react) || 5)) * 1000; }

  // Knurr-Fenster schließen, wenn alle verzichtet haben oder die Zeit um ist.
  function tick(st, now) {
    if (st.phase !== "play" || !st.pending) return false;
    var pd = st.pending, top = pd.items[pd.items.length - 1];
    var all = st.seats.every(function (s, i) { return i === top.seat || pd.passed[i]; });
    if ((all && now - pd.opened >= WINDOW_MIN) || now >= pd.deadline) {
      resolvePending(st, now);
      return true;
    }
    return false;
  }

  function resolvePending(st, now) {
    var items = st.pending.items, n = items.length;
    // Wurde geknurrt, bleibt das Ergebnis stehen, bis jeder Mensch „Weiter“ gedrückt hat (st.reveal).
    var shown = n > 1 ? JSON.parse(JSON.stringify(items)) : null;
    if (shown) st._cap = [];
    var active = items.map(function () { return true; });
    var after = [];   // Nachwirkungen (Gegenbiss, Nachäffen)
    for (var i = n - 1; i >= 1; i--) {
      if (!active[i]) continue;
      var k = items[i], tgt = items[i - 1], fx = card(k.c).fx, ks = st.seats[k.seat], ts = st.seats[tgt.seat];
      var cancel = fx.k.indexOf("cancel") === 0;
      if (cancel) active[i - 1] = false;
      switch (fx.k) {
        case "cancelDiscard":
          for (var d = 0; d < (fx.n || 1) && ts.hand.length; d++) st.discard.push(ts.hand.splice(rnd(ts.hand.length), 1)[0]);
          break;
        case "cancelDraw": for (var d2 = 0; d2 < (fx.n || 1); d2++) drawTo(st, ks); break;
        case "cancelSteal": tgt.stolenBy = k.seat; break;
        case "cancelSkip": ts.skip = true; break;
        case "cancelSwapHands": var h = ks.hand; ks.hand = ts.hand; ts.hand = h; break;
        case "cancelRob": for (var r = 0; r < (fx.n || 1) && ts.hand.length; r++) ks.hand.push(ts.hand.splice(rnd(ts.hand.length), 1)[0]); break;
        case "cancelProtect": if (tgt.type === "dressur") st.prot.push({ seat: tgt.target, until: "turn", owner: tgt.seat }); break;
        // Schutz, bis der Knurrende selbst wieder dran ist (beginTurn räumt "turn"-Schutz des owners ab).
        case "cancelProtectTurn": st.prot.push({ seat: k.seat, until: "turn", owner: k.seat }); break;
        case "cancelReplay": if (tgt.turnPlay && st.turn && st.turn.seat === tgt.seat) tgt.replay = true; break;
        case "cancelCounter": if (k.p && k.p.card != null) after.push({ counter: k }); break;
        case "redirect":
          if (tgt.type === "dressur") tgt.target = k.p.target;
          else if (typeof tgt.p.target === "number") tgt.p.target = k.p.target; else tgt.p.source = k.p.target;
          break;
        case "reflect":
          if (tgt.type === "dressur") tgt.target = tgt.seat; else tgt.p.target = tgt.seat;
          break;
        case "invert": FIELDS.forEach(function (f) { if (f in tgt.v) tgt.v[f] = -tgt.v[f] || 0; }); break;
        case "double": FIELDS.forEach(function (f) { if (f in tgt.v) tgt.v[f] = tgt.v[f] * 2; }); break;
        case "halve": FIELDS.forEach(function (f) { if (f in tgt.v) tgt.v[f] = Math.trunc(tgt.v[f] / 2) || 0; }); break;
        case "copy": tgt.copies = (tgt.copies || []).concat([{ seat: k.seat, p: k.p }]); break;
      }
    }
    // Karten wegräumen (Knurren immer, aufgehobene Karten ebenfalls — außer jemand hat sie geschnappt).
    for (var j = n - 1; j >= 1; j--) {
      var it = items[j];
      if (it.stolenBy != null) st.seats[it.stolenBy].hand.push(it.c); else st.discard.push(it.c);
    }
    var base = items[0];
    st.pending = null;
    if (active[0]) {
      if (base.type === "dressur") {
        st.seats[base.target].stack.push({ c: base.c, v: base.v });
        log(st, "hh.log.lands", { card: base.c, dog: st.seats[base.target].dog });
        stamp(st, "lands", { seat: base.seat, target: base.target, card: base.c });
      } else {
        runFx(st, base.seat, card(base.c).fx, base.p, now);
        stamp(st, "fx", { seat: base.seat, card: base.c });
        (base.copies || []).forEach(function (cp) {
          if (fxValid(st, cp.seat, card(base.c).fx, cp.p)) runFx(st, cp.seat, card(base.c).fx, cp.p, now);
        });
      }
      if (base.stolenBy == null) { if (base.type !== "dressur") st.discard.push(base.c); }
    } else {
      if (base.stolenBy != null) st.seats[base.stolenBy].hand.push(base.c); else st.discard.push(base.c);
      log(st, "hh.log.cancelled", { card: base.c });
      stamp(st, "cancelled", { seat: base.seat, card: base.c });
    }
    if (base.type === "dressur" && base.turnPlay && st.turn && st.turn.seat === base.seat) {
      st.turn.dressurLeft--;
      if (base.replay && hasLegalDressur(st, base.seat)) st.turn.dressurLeft++;
      if (st.turn.dressurLeft <= 0) st.turn.done = true;
    }
    after.forEach(function (a) {
      var k = a.counter, ks = st.seats[k.seat];
      if (inHand(ks, k.p.card) && card(k.p.card).type === "dressur" && canDressurOn(st, k.seat, k.p.target, false)) {
        takeFromHand(ks, k.p.card);
        st.seats[k.p.target].stack.push({ c: k.p.card, v: copyV(card(k.p.card).v) });
        log(st, "hh.log.dressur", { name: ks.name, card: k.p.card, dog: st.seats[k.p.target].dog });
      }
    });
    if (shown) {
      st.reveal = { items: shown, active: active, lines: st._cap, ack: {} };
      delete st._cap;
      if (revealDone(st)) st.reveal = null;
    }
    advance(st, now);
  }

  // Weiter im Ablauf, wenn nichts mehr offen ist.
  function advance(st, now) {
    if (st.phase !== "play" || st.pending || st.asks) return;
    if (st.turn && st.turn.done) nextTurn(st, now);
  }

  // ===== Trick-Wirkungen =====
  function runFx(st, a, fx, p, now) {
    var sa = st.seats[a], n = fx.n || 1, t = st.turn, mine = t && t.seat === a;
    p = p || {};
    function popTop(i) { return st.seats[i].stack.pop(); }
    switch (fx.k) {
      case "draw2keep1": drawTo(st, sa); drawTo(st, sa); ask(st, [{ seat: a, kind: "discard", n: 1 }], { k: "discard" }); break;
      case "draw3discard1": drawTo(st, sa); drawTo(st, sa); drawTo(st, sa); ask(st, [{ seat: a, kind: "discard", n: 1 }], { k: "discard" }); break;
      case "removeTop": for (var r = 0; r < n && st.seats[p.target].stack.length; r++) st.discard.push(popTop(p.target).c); break;
      case "removeTopAll": st.seats.forEach(function (s, i) { if (s.stack.length) st.discard.push(popTop(i).c); }); break;
      case "swapRandom":
        var ts = st.seats[p.target];
        if (ts.hand.length && takeFromHand(sa, p.card)) {
          var got = ts.hand.splice(rnd(ts.hand.length), 1)[0];
          ts.hand.push(p.card); sa.hand.push(got);
        }
        break;
      case "passLeft": case "passRight":
        var asks = [];
        st.seats.forEach(function (s, i) { if (s.hand.length) asks.push({ seat: i, kind: "give", n: Math.min(n, s.hand.length) }); });
        ask(st, asks, { k: "pass", dir: fx.k === "passLeft" ? 1 : -1 });
        break;
      case "extraDressur": if (mine) t.dressurLeft += n; break;
      case "extraDressurOwn": if (mine) { t.dressurLeft += 1; t.ownOk = true; } break;
      case "newRoundCard":
        if (st.roundCard) st.discard.push(st.roundCard);
        st.roundCard = drawCard(st);
        if (mine) t.swapped = false;
        break;
      case "takeRoundCard":
        if (st.roundCard) sa.hand.push(st.roundCard);
        st.roundCard = drawCard(st);
        break;
      case "peekTake": if (st.seats[p.target].hand.length) ask(st, [{ seat: a, kind: "peekTake", n: 1, data: { target: p.target } }], { k: "none" }); break;
      case "peekSwap": if (st.seats[p.target].hand.length) ask(st, [{ seat: a, kind: "peekSwap", n: n, data: { target: p.target } }], { k: "none" }); break;
      case "peekAll": if (others(st, a).some(function (i) { return st.seats[i].hand.length; })) ask(st, [{ seat: a, kind: "peekAll", n: 1 }], { k: "none" }); break;
      case "protect": st.prot.push({ seat: a, until: "turn", owner: a }); break;
      case "protectRound": st.prot.push({ seat: a, until: "round" }); break;
      case "unstoppable": if (mine) t.unstoppable = true; break;
      case "swapTops":
        var A = st.seats[p.target].stack, B = st.seats[p.target2].stack;
        var la = A.pop(), lb = B.pop();
        if (la) B.push(la);
        if (lb) A.push(lb);
        break;
      case "swapHounds":
        var tmp = st.seats[p.target].stack; st.seats[p.target].stack = st.seats[p.target2].stack; st.seats[p.target2].stack = tmp;
        break;
      case "moveOwnTop": if (sa.stack.length) st.seats[p.target].stack.push(sa.stack.pop()); break;
      case "moveOwnAny": if (p.layer < sa.stack.length) st.seats[p.target].stack.push(sa.stack.splice(p.layer, 1)[0]); break;
      case "moveAnyTop":
        p.targets.forEach(function (tg) { if (st.seats[p.source].stack.length) st.seats[tg].stack.push(st.seats[p.source].stack.pop()); });
        break;
      case "stealTop": if (st.seats[p.target].stack.length) sa.hand.push(popTop(p.target).c); break;
      case "othersDiscard":
        others(st, a).forEach(function (i) {
          var s = st.seats[i];
          for (var d = 0; d < n && s.hand.length; d++) st.discard.push(s.hand.splice(rnd(s.hand.length), 1)[0]);
          drawTo(st, s);
        });
        break;
      case "othersDiscardChoice":
        var oa = others(st, a).filter(function (i) { return st.seats[i].hand.length; }).map(function (i) { return { seat: i, kind: "discard", n: 1 }; });
        if (oa.length) ask(st, oa, { k: "discard" });
        break;
      case "flipField":
        var stk = st.seats[p.target].stack;
        p.fields.forEach(function (f) {
          for (var q = stk.length - 1; q >= 0; q--) if (f in stk[q].v) { stk[q].v[f] = -stk[q].v[f] || 0; break; }
        });
        break;
      case "flipHound":
        var sk = st.seats[p.target].stack;
        FIELDS.forEach(function (f) {
          for (var q = sk.length - 1; q >= 0; q--) if (f in sk[q].v) { sk[q].v[f] = -sk[q].v[f] || 0; break; }
        });
        break;
      case "skipNext":
        var ns = st.seats.length, nx = ((a + st.dir) % ns + ns) % ns;
        st.seats[nx].skip = true;
        break;
      case "skipChosen": st.seats[p.target].skip = true; break;
      case "reverse": st.dir = -st.dir; break;
      case "extraTurn": if (mine) t.extra = true; break;
      case "fromDiscard": if (st.discard.length) sa.hand.push(st.discard.pop()); break;
      case "fromDiscardChoice": if (st.discard.length) ask(st, [{ seat: a, kind: "fromDiscard", n: Math.min(n, st.discard.length) }], { k: "none" }); break;
      case "demandCard": if (st.seats[p.target].hand.length) ask(st, [{ seat: p.target, kind: "give", n: 1, data: { to: a } }], { k: "giveTo" }); break;
      case "begAll":
        var ba = others(st, a).filter(function (i) { return st.seats[i].hand.length; }).map(function (i) { return { seat: i, kind: "give", n: 1, data: { to: a } }; });
        if (ba.length) ask(st, ba, { k: "begAll", a: a });
        break;
      case "noTricks": st.noTricks = a; break;
      case "forcePlay":
        var fs = st.seats[p.target];
        if (fs.hand.some(function (id) { return card(id).type === "dressur"; }))
          ask(st, [{ seat: p.target, kind: "forceDressur", n: 1, data: { hound: p.hound } }], { k: "none" });
        break;
      case "handReset":
        st.seats.forEach(function (s) { while (s.hand.length) st.discard.push(s.hand.pop()); });
        for (var h = 0; h < 3; h++) st.seats.forEach(function (s) { drawTo(st, s); });
        break;
    }
  }

  // ===== Rückfragen =====
  function ask(st, list, ctx) {
    if (!list.length) return;
    list.forEach(function (q) { q.done = false; q.data = q.data || {}; });
    st.asks = list;
    st.askCtx = ctx;
    stamp(st, "ask");
  }
  function myAsk(st, i) {
    if (!st.asks || st.reveal) return null;
    for (var k = 0; k < st.asks.length; k++) if (st.asks[k].seat === i && !st.asks[k].done) return st.asks[k];
    return null;
  }
  function distinct(arr) { return arr.every(function (x, k) { return arr.indexOf(x) === k; }); }
  function answer(st, i, op, now) {
    var q = myAsk(st, i);
    if (!q) return false;
    var s = st.seats[i], cards = Array.isArray(op.cards) ? op.cards : [], take = Array.isArray(op.take) ? op.take : [];
    if (!distinct(cards) || !distinct(take)) return false;
    switch (q.kind) {
      case "discard":
        if (cards.length !== Math.min(q.n, s.hand.length) || !cards.every(function (c) { return inHand(s, c); })) return false;
        cards.forEach(function (c) { takeFromHand(s, c); st.discard.push(c); });
        break;
      case "give":
        if (cards.length !== Math.min(q.n, s.hand.length) || !cards.every(function (c) { return inHand(s, c); })) return false;
        q.cards = cards;
        if (st.askCtx.k !== "pass") {
          var to = st.seats[q.data.to];
          cards.forEach(function (c) { takeFromHand(s, c); to.hand.push(c); });
        }
        break;
      case "peekTake":
        var ts = st.seats[q.data.target];
        if (take.length !== 1 || !inHand(ts, take[0])) return false;
        if (s.hand.length && (cards.length !== 1 || !inHand(s, cards[0]))) return false;
        takeFromHand(ts, take[0]);
        if (cards.length) { takeFromHand(s, cards[0]); ts.hand.push(cards[0]); }
        s.hand.push(take[0]);
        break;
      case "peekSwap":
        var tp = st.seats[q.data.target];
        if (take.length > q.n || take.length !== cards.length) return false;
        if (!take.every(function (c) { return inHand(tp, c); }) || !cards.every(function (c) { return inHand(s, c); })) return false;
        take.forEach(function (c) { takeFromHand(tp, c); });
        cards.forEach(function (c) { takeFromHand(s, c); tp.hand.push(c); });
        take.forEach(function (c) { s.hand.push(c); });
        break;
      case "peekAll":
        var from = op.from;
        if (!okSeat(st, from) || from === i || take.length !== 1 || !inHand(st.seats[from], take[0])) return false;
        takeFromHand(st.seats[from], take[0]);
        s.hand.push(take[0]);
        break;
      case "fromDiscard":
        if (take.length !== q.n || !take.every(function (c) { return st.discard.indexOf(c) >= 0; })) return false;
        take.forEach(function (c) { st.discard.splice(st.discard.indexOf(c), 1); s.hand.push(c); });
        break;
      case "forceDressur":
        if (cards.length !== 1 || !inHand(s, cards[0]) || card(cards[0]).type !== "dressur") return false;
        takeFromHand(s, cards[0]);
        st.seats[q.data.hound].stack.push({ c: cards[0], v: copyV(card(cards[0]).v) });
        log(st, "hh.log.dressur", { name: s.name, card: cards[0], dog: st.seats[q.data.hound].dog });
        break;
      case "giveBack":
        var givers = q.data.givers;
        if (cards.length !== Math.min(givers.length, s.hand.length) || !cards.every(function (c) { return inHand(s, c); })) return false;
        cards.forEach(function (c, k) { takeFromHand(s, c); st.seats[givers[k]].hand.push(c); });
        break;
      default: return false;
    }
    q.done = true;
    stamp(st, "answer", { seat: i });
    if (st.asks.every(function (x) { return x.done; })) finishAsks(st, now);
    return true;
  }
  function finishAsks(st, now) {
    var ctx = st.askCtx, asks = st.asks;
    st.asks = null; st.askCtx = null;
    if (ctx.k === "pass") {
      var n = st.seats.length;
      asks.forEach(function (q) { (q.cards || []).forEach(function (c) { takeFromHand(st.seats[q.seat], c); }); });
      asks.forEach(function (q) {
        var to = ((q.seat + ctx.dir) % n + n) % n;
        (q.cards || []).forEach(function (c) { st.seats[to].hand.push(c); });
      });
    } else if (ctx.k === "begAll") {
      var givers = asks.map(function (q) { return q.seat; });
      if (st.seats[ctx.a].hand.length) {
        ask(st, [{ seat: ctx.a, kind: "giveBack", n: givers.length, data: { givers: givers } }], { k: "none" });
        return;
      }
    }
    advance(st, now);
  }

  // ===== Bots =====
  // Bewertung aus Sicht von Sitz a: eigener Hund höllisch gut, fremde Hunde brav gut.
  function leaderBonus(st, a, t) {
    var mine = sumScores(st.seats[a]) + total(st.seats[a].stack);
    var theirs = sumScores(st.seats[t]) + total(st.seats[t].stack);
    return theirs > mine ? 1.4 : 1;
  }
  function deltaFor(st, a, t, before, after) {
    return t === a ? after - before : (before - after) * leaderBonus(st, a, t) / Math.max(1, st.seats.length - 2);
  }
  function dressurGain(st, a, v, t) {
    var stack = st.seats[t].stack, before = total(stack);
    var after = total(stack.concat([{ c: "?", v: v }]));
    return deltaFor(st, a, t, before, after);
  }
  function bestDressur(st, a, cards, forTurn) {
    var best = null;
    cards.forEach(function (id) {
      var c = card(id);
      if (c.type !== "dressur") return;
      st.seats.forEach(function (_, t) {
        if (!canDressurOn(st, a, t, forTurn)) return;
        var g = dressurGain(st, a, c.v, t) + Math.random() * 0.3;
        if (!best || g > best.g) best = { card: id, target: t, g: g };
      });
    });
    return best;
  }
  function cardWorth(st, a, id) {
    var c = card(id);
    if (c.type === "dressur") { var b = bestDressur(st, a, [id], false); return b ? b.g : 0; }
    return c.type === "knurren" ? 3 : 2;
  }
  function leader(st, a) {
    var best = null, bv = -1e9;
    others(st, a).forEach(function (i) {
      var v = sumScores(st.seats[i]) + total(st.seats[i].stack) + Math.random() * 0.5;
      if (v > bv) { bv = v; best = i; }
    });
    return best;
  }
  function topSum(st, i) { var s = st.seats[i].stack; if (!s.length) return 0; var v = s[s.length - 1].v, x = 0; for (var k in v) x += v[k]; return x; }
  function botTrickParams(st, a, fx) {
    var L = leader(st, a), sa = st.seats[a];
    var p = null;
    switch (fx.k) {
      case "removeTop": case "flipHound":
        var best = null;
        st.seats.forEach(function (s, i) {
          if (!s.stack.length) return;
          var g;
          if (fx.k === "flipHound") g = deltaFor(st, a, i, total(s.stack), -total(s.stack));
          else { var after = s.stack.slice(0, Math.max(0, s.stack.length - (fx.n || 1))); g = deltaFor(st, a, i, total(s.stack), total(after)); }
          if (g > 0.8 && (!best || g > best.g)) best = { g: g, t: i };
        });
        if (best) p = { target: best.t };
        break;
      case "removeTopAll":
        var sum = 0;
        st.seats.forEach(function (s, i) { if (s.stack.length) sum += deltaFor(st, a, i, total(s.stack), total(s.stack.slice(0, -1))); });
        if (sum > 1) p = {};
        break;
      case "flipField":
        var bf = null;
        st.seats.forEach(function (s, i) {
          var vis = visible(s.stack);
          var fs = FIELDS.filter(function (f) { return i === a ? vis[f] < 0 : vis[f] > 0; })
            .sort(function (x, y) { return Math.abs(vis[y]) - Math.abs(vis[x]); }).slice(0, fx.n || 1);
          if (!fs.length) return;
          var g = fs.reduce(function (acc, f) { return acc + Math.abs(vis[f]) * 2; }, 0) * (i === a ? 1 : leaderBonus(st, a, i) / Math.max(1, st.seats.length - 2));
          if (!bf || g > bf.g) bf = { g: g, t: i, f: fs };
        });
        if (bf && bf.g > 1) p = { target: bf.t, fields: bf.f };
        break;
      case "swapRandom":
        if (L != null && st.seats[L].hand.length && sa.hand.length) {
          var low = sa.hand.slice().sort(function (x, y) { return cardWorth(st, a, x) - cardWorth(st, a, y); })[0];
          p = { target: L, card: low };
        }
        break;
      case "peekTake": case "peekSwap": case "demandCard":
        if (L != null && st.seats[L].hand.length) p = { target: L };
        else { var any = others(st, a).filter(function (i) { return st.seats[i].hand.length; }); if (any.length) p = { target: any[0] }; }
        break;
      case "skipChosen": if (L != null) p = { target: L }; break;
      case "stealTop":
        var bt = null;
        others(st, a).forEach(function (i) { if (st.seats[i].stack.length) { var g = topSum(st, i); if (g > 0 && (!bt || g > bt.g)) bt = { g: g, t: i }; } });
        if (bt) p = { target: bt.t };
        break;
      case "swapHounds":
        if (L != null && total(st.seats[L].stack) > total(sa.stack) + 2) p = { target: a, target2: L };
        break;
      case "swapTops":
        if (L != null && topSum(st, a) < 0 && topSum(st, L) > 0) p = { target: a, target2: L };
        break;
      case "moveOwnTop": if (L != null && sa.stack.length && topSum(st, a) < 0) p = { target: L }; break;
      case "moveOwnAny":
        var worst = -1, wv = 0;
        sa.stack.forEach(function (l, k) { var x = 0; for (var f in l.v) x += l.v[f]; if (x < wv) { wv = x; worst = k; } });
        if (worst >= 0 && L != null) p = { layer: worst, target: L };
        break;
      case "moveAnyTop":
        if (L != null && sa.stack.length && topSum(st, a) < 0) { p = { source: a, targets: [] }; for (var m = 0; m < (fx.n || 1); m++) p.targets.push(L); }
        break;
      case "stealRandom":
        var cand = others(st, a).filter(function (i) { return st.seats[i].hand.length; });
        if (!cand.length) break;
        if ((fx.n || 1) > 1) p = { targets: cand.slice(0, fx.n) };
        else p = { target: L != null && st.seats[L].hand.length ? L : cand[0] };
        break;
      case "forcePlay":
        if (L != null) {
          var victim = others(st, a).filter(function (i) { return st.seats[i].hand.length; })[0];
          if (victim != null) p = { target: victim, hound: a };
        }
        break;
      case "handReset":
        var avg = sa.hand.reduce(function (acc, id) { return acc + cardWorth(st, a, id); }, 0) / Math.max(1, sa.hand.length);
        if (avg < 0.5) p = {};
        break;
      case "reverse": if (Math.random() < 0.3) p = {}; break;
      case "fromDiscard": if (st.discard.length) p = {}; break;
      case "fromDiscardChoice": if (st.discard.length) p = {}; break;
      case "peekAll": case "begAll": case "othersDiscardChoice":
        if (others(st, a).some(function (i) { return st.seats[i].hand.length; })) p = {};
        break;
      default: p = {};
    }
    return p && fxValid(st, a, fx, p) ? p : null;
  }
  // Wie sehr schadet das oberste Element im Knurr-Fenster Sitz a? (positiv = schlecht für a)
  function harm(st, a, it, idx) {
    if (idx == null) idx = st.pending.items.length - 1;
    if (it.type === "dressur") return -dressurGain(st, a, it.v, it.target);
    if (it.type === "trick") {
      if (itemTargets(it).indexOf(a) >= 0) return 2;
      var k = card(it.c).fx.k;
      if (k === "othersDiscard" || k === "othersDiscardChoice" || k === "begAll" || k === "noTricks") return 1.5;
      return it.seat !== a ? 0.4 : -1;
    }
    if (it.type === "knurren") {
      var below = st.pending.items[idx - 1];
      return below.seat === a ? 2.5 : -harm(st, a, below, idx - 1) * 0.6;
    }
    return 0;
  }
  function botOp(st, a, now) {
    var s = st.seats[a];
    if (st.reveal) return null;
    if (st.phase === "interlude") return null;
    if (st.phase !== "play") return null;
    if (st.pending) {
      var pd = st.pending, top = pd.items[pd.items.length - 1];
      if (top.seat === a || pd.passed[a]) return null;
      var h = harm(st, a, top);
      if (h >= 1.5 && Math.random() < 0.85) {
        var opts = [];
        s.hand.forEach(function (id) {
          var c = card(id);
          if (c.type !== "knurren") return;
          var p = {};
          if (c.fx.k === "redirect") {
            var L = leader(st, a);
            p = { target: L != null && L !== (top.type === "dressur" ? top.target : -1) ? L : others(st, a)[0] };
            if (top.type === "dressur" && dressurGain(st, a, top.v, p.target) <= 0) {
              var bt = null;
              st.seats.forEach(function (_, t) { if (t !== top.target && canDressurOn(st, top.seat, t, false)) { var g = dressurGain(st, a, top.v, t); if (!bt || g > bt.g) bt = { g: g, t: t }; } });
              if (bt) p.target = bt.t;
            }
          } else if (c.fx.k === "copy") { if (top.type !== "trick") return; p = botTrickParams(st, a, card(top.c).fx) || {}; }
          else if (c.fx.k === "cancelCounter") { var bd = bestDressur(st, a, s.hand.filter(function (x) { return x !== id; }), false); if (bd && bd.g > 0) p = { card: bd.card, target: bd.target }; }
          else if (c.fx.k === "invert" || c.fx.k === "double" || c.fx.k === "halve") {
            var v2 = copyV(top.v);
            FIELDS.forEach(function (f) { if (f in v2) v2[f] = c.fx.k === "invert" ? -v2[f] : c.fx.k === "double" ? v2[f] * 2 : Math.trunc(v2[f] / 2); });
            if (top.type !== "dressur" || dressurGain(st, a, v2, top.target) <= dressurGain(st, a, top.v, top.target)) return;
          }
          if (knurrOk(st, a, id, p)) opts.push({ t: "knurr", card: id, p: p });
        });
        if (opts.length) return opts[rnd(opts.length)];
      }
      return { t: "pass" };
    }
    var q = myAsk(st, a);
    if (q) return botAnswer(st, a, q);
    if (st.asks) return null;
    if (mustDraw(st, a)) return { t: "draw" };
    if (!isMyTurn(st, a)) return null;
    var t = st.turn;
    // 1. Fundstück tauschen?
    if (!t.swapped && st.roundCard && s.hand.length) {
      var worst = s.hand.slice().sort(function (x, y) { return cardWorth(st, a, x) - cardWorth(st, a, y); })[0];
      if (cardWorth(st, a, st.roundCard) > cardWorth(st, a, worst) + 0.8) return { t: "swap", card: worst };
    }
    // 2. Trick?
    if (!t.trick && (st.noTricks == null || st.noTricks === a) && Math.random() < 0.75) {
      var tricks = s.hand.filter(function (id) { return card(id).type === "trick"; });
      for (var k = 0; k < tricks.length; k++) {
        var p = botTrickParams(st, a, card(tricks[k]).fx);
        if (p) return { t: "play", card: tricks[k], p: p };
      }
    }
    // 3. Dressur — Pflicht, wenn möglich.
    if (t.dressurLeft > 0) {
      var b = bestDressur(st, a, s.hand, true);
      if (b) return { t: "play", card: b.card, target: b.target };
    }
    return { t: "end" };
  }
  function lowest(st, a, list, n) {
    return list.slice().sort(function (x, y) { return cardWorth(st, a, x) - cardWorth(st, a, y); }).slice(0, n);
  }
  function highest(st, a, list, n) {
    return list.slice().sort(function (x, y) { return cardWorth(st, a, y) - cardWorth(st, a, x); }).slice(0, n);
  }
  function botAnswer(st, a, q) {
    var s = st.seats[a];
    switch (q.kind) {
      case "discard": case "give": return { t: "answer", cards: lowest(st, a, s.hand, Math.min(q.n, s.hand.length)) };
      case "giveBack": return { t: "answer", cards: lowest(st, a, s.hand, Math.min(q.data.givers.length, s.hand.length)) };
      case "peekTake":
        var tk = highest(st, a, st.seats[q.data.target].hand, 1);
        return { t: "answer", take: tk, cards: s.hand.length ? lowest(st, a, s.hand, 1) : [] };
      case "peekSwap":
        var theirs = highest(st, a, st.seats[q.data.target].hand, q.n), mine = lowest(st, a, s.hand, q.n);
        var k = Math.min(theirs.length, mine.length);
        var pairs = [];
        for (var i = 0; i < k; i++) if (cardWorth(st, a, theirs[i]) > cardWorth(st, a, mine[i])) pairs.push(i);
        return { t: "answer", take: pairs.map(function (i) { return theirs[i]; }), cards: pairs.map(function (i) { return mine[i]; }) };
      case "peekAll":
        var best = null;
        others(st, a).forEach(function (o) { st.seats[o].hand.forEach(function (id) { var w = cardWorth(st, a, id); if (!best || w > best.w) best = { w: w, id: id, from: o }; }); });
        return best ? { t: "answer", take: [best.id], from: best.from } : null;
      case "fromDiscard": return { t: "answer", take: highest(st, a, st.discard, q.n) };
      case "forceDressur":
        var ds = s.hand.filter(function (id) { return card(id).type === "dressur"; });
        var pick = null;
        ds.forEach(function (id) { var g = dressurGain(st, a, card(id).v, q.data.hound); if (!pick || g > pick.g) pick = { g: g, id: id }; });
        return { t: "answer", cards: [pick.id] };
    }
    return null;
  }

  var api = {
    ROUNDS: ROUNDS, MAX_PLAYERS: MAX_PLAYERS, FIELDS: FIELDS,
    newGame: newGame, apply: apply, tick: tick, botOp: botOp,
    visible: visible, total: total, sumScores: sumScores, card: card,
    knurrApplicable: function (st, i, id) { return knurrOk(st, i, id, "probe"); },
    windowMs: windowMs, protectedFrom: protectedFrom,
    fxNeeds: fxNeeds, fxValid: fxValid, knurrOk: knurrOk, canDressurOn: canDressurOn,
    hasLegalDressur: hasLegalDressur, isMyTurn: isMyTurn, mustDraw: mustDraw, revealDone: revealDone, myAsk: myAsk, itemTargets: itemTargets
  };
  root.HHEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
