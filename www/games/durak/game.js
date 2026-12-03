/* Durak — Spiellogik, Lobby und Bedienung.
 *
 * Netz: assets/gamekit.js (Raum, Anwesenheit, Host-Weitergabe, Spielstand).
 *   · Den Spielstand ändert NUR der Host (kit.setState). Alle Züge — auch die
 *     des Hosts selbst — laufen durch applyOp(op, fromId), damit nach einer
 *     Host-Weitergabe derselbe Code weiterläuft.
 *   · Bots und abwesende Spieler werden vom jeweiligen Host gesteuert
 *     (scheduleBots); übernimmt ein neuer Host, steuert er sie weiter.
 *   · Bekannte Grenze: Der Snapshot enthält alle Handkarten (das Relay sendet
 *     an alle). Die Oberfläche zeigt nur die eigenen.
 *
 * 3D: render3d.js (ES-Modul, three.js r164) stellt window.Durak3D bereit und
 *   meldet sich mit dem Ereignis "durak3d-ready". Reine Darstellung.
 *
 * Regeln (Podkidnoy, optional Perevodnoy): siehe CLAUDE.md.
 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var I18N = window.BFI18N || null;
  function tr(key, vars, fallback) {
    var v = I18N ? I18N.t(key, vars || {}, fallback || "") : "";
    if (!v || v === key) {
      v = fallback || key;
      if (vars) v = String(v).replace(/\{(\w+)\}/g, function (_, k) { return vars[k] != null ? vars[k] : ""; });
    }
    return v;
  }

  // ===== Figuren & Stühle (Modelle aus der Sammlung /modelle/, geladen über assets/tisch3d/) =====
  var CHARACTERS = [
    { id: "zauberer", emoji: "🧙" }, { id: "roboter", emoji: "🤖" }, { id: "pirat", emoji: "🏴‍☠️" },
    { id: "astronaut", emoji: "🧑‍🚀" }, { id: "koch", emoji: "👨‍🍳" }, { id: "ninja", emoji: "🥷" },
    { id: "wikinger", emoji: "🛡️" }, { id: "ritter", emoji: "⚔️" }, { id: "cowgirl", emoji: "🤠" },
    { id: "alien", emoji: "👽" }, { id: "detektiv", emoji: "🕵️" }, { id: "taucher", emoji: "🤿" },
    { id: "koenigin", emoji: "👸" }, { id: "rockstar", emoji: "🎸" }, { id: "feuerwehr", emoji: "🧑‍🚒" },
    { id: "yeti", emoji: "🦣" }, { id: "pharao", emoji: "🏺" }, { id: "pilot", emoji: "🧑‍✈️" },
    { id: "vampir", emoji: "🧛" }, { id: "superheldin", emoji: "🦸‍♀️" }
  ];
  var CHAR_DEFAULT_SEAT = {
    zauberer: "baumstumpf", roboter: "technik", pirat: "fass", astronaut: "technik", koch: "holzstuhl",
    ninja: "baumstumpf", wikinger: "fass", ritter: "holzstuhl", cowgirl: "hocker", alien: "technik",
    detektiv: "holzstuhl", taucher: "fass", koenigin: "thron", rockstar: "thron", feuerwehr: "holzstuhl",
    yeti: "baumstumpf", pharao: "thron", pilot: "technik", vampir: "thron", superheldin: "technik"
  };
  function charById(id) { for (var i = 0; i < CHARACTERS.length; i++) if (CHARACTERS[i].id === id) return CHARACTERS[i]; return null; }
  function charName(id) { return id ? tr("durak.char." + id, null, id) : "?"; }

  // ===== Karten =====
  var SUITS = ["s", "c", "h", "d"];
  var SUIT_SYMBOL = { s: "♠", h: "♥", d: "♦", c: "♣" };
  var RANK_LABEL = { 11: "J", 12: "Q", 13: "K", 14: "A" };
  var HAND_MAX = 6, BOUT_MAX = 6, MAX_PLAYERS = 6;
  function rankLabel(r) { return RANK_LABEL[r] || String(r); }
  function cardId(c) { return c.r + c.s; }
  function cardText(c) { return rankLabel(c.r) + SUIT_SYMBOL[c.s]; }
  function sameCard(a, b) { return a && b && a.r === b.r && a.s === b.s; }
  var LOWEST_OPTIONS = [6, 5, 4, 3, 2];   // Kartensatz „ab der …“ (6 = klassisch 36 Karten)
  function validLowest(v) { v = v | 0; return LOWEST_OPTIONS.indexOf(v) >= 0 ? v : 6; }
  function freshDeck(lowest) {
    var out = [], from = validLowest(lowest);
    SUITS.forEach(function (s) { for (var r = from; r <= 14; r++) out.push({ r: r, s: s }); });
    for (var i = out.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = out[i]; out[i] = out[j]; out[j] = t; }
    return out;
  }
  function beats(def, att, trump) {
    if (def.s === att.s) return def.r > att.r;
    return def.s === trump && att.s !== trump;
  }
  function cardValue(c, trump) { return c.r + (c.s === trump ? 20 : 0); }
  function sortHand(hand, trump) {
    return hand.slice().sort(function (a, b) {
      var ta = a.s === trump ? 1 : 0, tb = b.s === trump ? 1 : 0;
      if (ta !== tb) return ta - tb;
      if (a.r !== b.r) return a.r - b.r;
      return SUITS.indexOf(a.s) - SUITS.indexOf(b.s);
    });
  }

  // ===== Netz =====
  // Wie die anderen Spiele (BFRaum-Ablauf): erst Hauptmenü → „Raum erstellen“
  // oder „Beitreten“ (Code / offene Räume), erst dann verbinden. Bis dahin ist
  // `kit` ein Platzhalter ohne Verbindung, damit der übrige Code nichts prüfen muss.
  var lastPlayers = [];
  var NOKIT = { me: { id: "", name: "" }, room: "", host: false, connected: false, public: false, state: { phase: "menu" },
    send: function () { return false; }, setState: function () {}, setName: function () {}, setPublic: function () {},
    leave: function () {}, inviteLink: function () { return ""; }, players: function () { return []; } };
  var kit = NOKIT;
  function inRoom() { return kit !== NOKIT; }
  function connect(room) {
    if (inRoom()) kit.leave();
    lastPlayers = []; lastCommit = null;
    kit = GameKit.start(kitOptions(room));
    window.__durak.kit = kit;
    render();
  }
  function leaveRoom() {
    clearTimeout(botTimer);
    if (inRoom()) { try { kit.leave(); } catch (e) {} }
    kit = NOKIT; lastPlayers = []; lobbyShown = null; lastCommit = null;
    window.__durak.kit = kit;
    render();
  }
  function kitOptions(room) { return {
    game: "durak",
    room: room,
    name: menu.wahl().name || undefined,
    initialState: { phase: "lobby" },
    onPlayers: function (list) {
      lastPlayers = list;
      if (kit && kit.host) hostSyncMembers();
      render();
    },
    onState: function (st, info) {
      // Host bekommt nach Verbindungsabriss den gesicherten Stand des Relays
      // zurück — ist der älter als sein eigener, gilt seiner und wird neu verteilt.
      if (kit && kit.host && info && info.restored && lastCommit && (st.seq || 0) < lastCommit.seq) { kit.setState(lastCommit); return; }
      render(); if (kit && kit.host) scheduleBots();
    },
    onOp: function (op, from) { if (kit.host) applyOp(op, from); },
    onHost: function (info) {
      if (info.takeover) toast(tr("durak.msg.takeover", null, "Der Gastgeber ist weg – du führst die Runde jetzt."));
      if (kit.host) { hostSyncMembers(); scheduleBots(); }
      render();
    },
    onConnection: function () { render(); }
  }; }

  // Eigener Zug: der Host wendet ihn direkt an, alle anderen schicken ihn.
  function act(op) {
    if (kit.host) applyOp(op, kit.me.id);
    else if (!kit.send(op)) toast(tr("durak.msg.offline", null, "Keine Verbindung."));
  }

  function S() { return kit.state || {}; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  var lastCommit = null;
  function commit(st) { st.seq = Math.max(st.seq || 0, lastCommit ? lastCommit.seq : 0) + 1; lastCommit = st; kit.setState(st); }
  var evCounter = 0;
  function stamp(st, type, extra) {
    evCounter++;
    st.ev = Object.assign({ id: Date.now().toString(36) + "-" + evCounter, type: type }, extra || {});
  }
  function log(st, key, vars) {
    st.log = st.log || [];
    st.log.push({ k: key, v: vars || {} });
    if (st.log.length > 30) st.log = st.log.slice(-30);
  }

  // ===== Lobby (Host) =====
  // Menü-Oberfläche: gemeinsame Menü-Bibliothek (assets/menu/) mit Hauptmenü,
  // Beitreten (Raumcode + offene Räume aus /api/rooms) und Lobby.
  var menu = BFMenu.create($("lobby"), {
    rahmen: "karte",
    titel: "Durak",
    untertitel: { key: "durak.menuIntro", fallback: "Angreifen, schlagen, zulegen – wer zuletzt Karten hat, ist der Durak. Online mit Freunden oder gegen Bots, 2–6 Spieler." },
    spiel: "durak",
    stuhl: true,
    oeffentlich: true,
    figur: true,
    bots: { min: 0, max: 5, wert: 2 },
    felder: [{ id: "mode", typ: "auswahl", label: { key: "durak.mode", fallback: "Variante" }, optionen: [
      { wert: "perevodnoy", text: { key: "durak.mode.perevodnoy", fallback: "Weiterschieben (Perevodnoy)" } },
      { wert: "podkidnoy", text: { key: "durak.mode.podkidnoy", fallback: "Anlegen (Podkidnoy)" } }] },
      { id: "lowest", typ: "auswahl", label: { key: "durak.deckFrom", fallback: "Kartensatz" }, optionen: LOWEST_OPTIONS.map(function (r) {
        return { wert: String(r), text: { key: "durak.deckFrom.opt", fallback: "Ab der {rank} ({n} Karten)", vars: { rank: r, n: (15 - r) * 4 } } };
      }) },
      { id: "reveal", typ: "schalter", label: { key: "durak.reveal", fallback: "Wer fertig ist, sieht alle Karten" } }],
    knoepfe: [{ icon: "📖", text: { key: "durak.rulesBtn", fallback: "Regeln" }, onClick: function () { $("rulesBox").hidden = false; } }],
    name: function () { return GameKit.autoName("durak"); },
    on: {
      erstellen: function () { connect(GameKit.roomCode()); },
      beitreten: function (w) { connect(w.code); },
      aendern: function (w) {
        if (!inRoom()) return;
        if (w.name && w.name !== kit.me.name) kit.setName(w.name);
        // Stuhl folgt der Figur (jede Figur hat ihren Standardstuhl, wie in
        // LevelUp), bis man selbst einen Stuhl anklickt.
        var chairClicked = w.stuhl && w.stuhl !== menuChair;
        if (chairClicked) chairOwn = true;
        var newChar = w.figur && charById(w.figur) ? w.figur : myChar;
        var newChair = chairClicked ? w.stuhl : chairOwn ? myChair : CHAR_DEFAULT_SEAT[newChar];
        if (newChair !== w.stuhl) { menuChair = newChair; menu.setze({ stuhl: newChair }); }
        else menuChair = w.stuhl;
        if (newChar !== myChar || newChair !== myChair) {
          myChar = newChar; myChair = newChair;
          renderLobby.at = Date.now(); act({ t: "pick", character: myChar, chair: myChair });
        }
        if (kit.host) {
          var set = S().settings || defaultSettings();
          if (w.bots !== set.bots || w.felder.mode !== set.mode || validLowest(w.felder.lowest) !== validLowest(set.lowest) || !!w.felder.reveal !== !!set.reveal || !!w.oeffentlich !== !!set.public || JSON.stringify(w.botNamen || []) !== JSON.stringify(set.botNames || []))
            act({ t: "settings", bots: w.bots, mode: w.felder.mode, lowest: validLowest(w.felder.lowest), reveal: !!w.felder.reveal, public: !!w.oeffentlich, botNames: w.botNamen || [] });
        } else {
          // „Bereit“ des Gasts (assets/menu): erst wenn alle bereit sind, kann der Host starten.
          var ichM = (S().members || []).filter(function (m) { return m.id === kit.me.id; })[0];
          if (ichM && !!w.bereit !== !!ichM.ready) act({ t: "ready", ready: !!w.bereit });
        }
      },
      start: function () { act({ t: "start" }); },
      verlassen: leaveRoom   // zurück ins Hauptmenü
    }
  });
  var myChar = menu.wahl().figur;
  if (!charById(myChar)) myChar = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)].id;
  // Stuhl: Standardstuhl der Figur, bis man in dieser Sitzung selbst einen wählt.
  var chairOwn = false;
  var myChair = CHAR_DEFAULT_SEAT[myChar];
  var menuChair = myChair;
  if (menu.wahl().figur !== myChar || menu.wahl().stuhl !== myChair) menu.setze({ figur: myChar, stuhl: myChair });
  function validChair(c) {
    for (var k in CHAR_DEFAULT_SEAT) if (CHAR_DEFAULT_SEAT[k] === c) return c;
    return null;
  }

  function defaultSettings() { return { bots: 2, mode: "perevodnoy", lowest: 6, reveal: false, public: !!menu.wahl().oeffentlich, botNames: menu.wahl().botNamen }; }

  function hostSyncMembers() {
    var st = clone(S());
    if (!st.phase) st.phase = "lobby";
    if (!st.settings) st.settings = defaultSettings();
    var changed = false;
    if (st.phase === "lobby") {
      var prev = {};
      (st.members || []).forEach(function (m) { prev[m.id] = m; });
      var members = lastPlayers.map(function (p) {
        var old = prev[p.id] || {};
        return { id: p.id, name: p.name, character: old.character || (p.me ? myChar : null), chair: old.chair || (p.me ? myChair : null), ready: !!old.ready };
      });
      if (JSON.stringify(members) !== JSON.stringify(st.members || [])) { st.members = members; changed = true; }
    } else if (st.seats) {
      // Abwesende Spieler übernimmt ein Bot; wer mit gleichem Namen
      // zurückkommt (neue Sitzungs-ID nach Neuladen), bekommt den Platz zurück.
      var present = {};
      lastPlayers.forEach(function (p) { present[p.id] = p; });
      st.seats.forEach(function (seat) {
        if (seat.bot) return;
        var here = !!present[seat.id];
        if (!here) {
          var back = lastPlayers.filter(function (p) {
            return p.name === seat.name && !st.seats.some(function (s2) { return s2.id === p.id; });
          })[0];
          if (back) { seat.id = back.id; here = true; changed = true; }
        }
        if (seat.away === here) { seat.away = !here; changed = true; }
      });
    }
    if (changed || !kit.state.phase) commit(st);
  }

  function opPick(st, from, character, chair) {
    if (st.phase !== "lobby" || !charById(character)) return false;
    var m = (st.members || []).filter(function (x) { return x.id === from; })[0];
    if (!m) return false;
    m.character = character;
    if (validChair(chair)) m.chair = chair;
    return true;
  }

  function startGame(st) {
    var members = (st.members || []).slice(0, MAX_PLAYERS);
    var bots = Math.max(0, Math.min(MAX_PLAYERS - members.length, (st.settings && st.settings.bots) | 0));
    if (members.length + bots < 2) bots = 2 - members.length;
    var used = {};
    var seats = members.map(function (m) {
      var ch = m.character && !used[m.character] ? m.character : null;
      if (!ch) ch = CHARACTERS.filter(function (c) { return !used[c.id]; })[0].id;
      used[ch] = true;
      return { id: m.id, name: m.name, bot: false, character: ch, chair: validChair(m.chair) || CHAR_DEFAULT_SEAT[ch], hand: [], out: false, away: false };
    });
    var free = CHARACTERS.filter(function (c) { return !used[c.id]; });
    var keep = (st.prevBots || []).slice();
    for (var i = 0; i < bots; i++) {
      // Bots der letzten Runde behalten ihre Figur, sofern noch frei.
      var fi = -1;
      while (keep.length && fi < 0) { var want = keep.shift(); free.forEach(function (c, x) { if (c.id === want) fi = x; }); }
      if (fi < 0) fi = Math.floor(Math.random() * free.length);
      var pick = free.splice(fi, 1)[0];
      var eigen = st.settings && st.settings.botNames && st.settings.botNames[i];
      seats.push({ id: "bot-" + i + "-" + Date.now().toString(36), name: eigen ? String(eigen).slice(0, 24) : charName(pick.id) + " 🤖", botName: pick.id,
        bot: true, character: pick.id, chair: CHAR_DEFAULT_SEAT[pick.id], hand: [], out: false, away: false });
    }
    // Sitzordnung mischen, damit Bots nicht immer hinten sitzen.
    for (var k = seats.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)); var t = seats[k]; seats[k] = seats[j]; seats[j] = t; }

    var deck = freshDeck(st.settings && st.settings.lowest);
    var trumpCard = deck[0];             // unterste Karte = offener Trumpf, wird zuletzt gezogen
    seats.forEach(function (s) { s.hand = deck.splice(deck.length - HAND_MAX, HAND_MAX); });

    // Niedrigster Trumpf beginnt — außer in einer Folgerunde: dann wird der
    // Durak der letzten Runde zuerst angegriffen (vom Spieler vor ihm).
    var first = 0, low = 99;
    seats.forEach(function (s, idx) {
      s.hand.forEach(function (c) { if (c.s === trumpCard.s && c.r < low) { low = c.r; first = idx; } });
    });
    var pf = st.prevFool, foolIdx = -1;
    if (pf) seats.forEach(function (s, idx) {
      if (foolIdx < 0 && (pf.bot ? s.bot && s.character === pf.character : !s.bot && s.id === pf.id)) foolIdx = idx;
    });
    delete st.prevFool; delete st.prevBots;
    st.phase = "play";
    st.seats = seats;
    st.deck = deck;
    st.trump = trumpCard;
    st.trumpSuit = trumpCard.s;
    st.discard = 0;
    st.finished = [];
    st.durak = -1;
    st.log = [];
    st.round = (st.round || 0) + 1;
    if (foolIdx >= 0) {
      beginBout(st, (foolIdx - 1 + seats.length) % seats.length);
      log(st, "durak.log.foolFirst", { name: seats[foolIdx].name });
    } else beginBout(st, first);
    if (foolIdx < 0 && low < 99) log(st, "durak.log.lowTrump", { name: seats[first].name, card: cardText({ r: low, s: trumpCard.s }) });
    stamp(st, "deal");
  }

  // ===== Spielablauf (Host) =====
  function activeIdx(st) {
    var out = [];
    st.seats.forEach(function (s, i) { if (!s.out) out.push(i); });
    return out;
  }
  function nextActive(st, from) {
    var n = st.seats.length;
    for (var k = 1; k <= n; k++) { var i = (from + k) % n; if (!st.seats[i].out) return i; }
    return from;
  }
  function beginBout(st, attacker) {
    st.attacker = attacker;
    st.defender = nextActive(st, attacker);
    st.table = [];
    st.taking = false;
    st.passed = {};
    st.boutStart = st.seats[st.defender].hand.length;
    st.throwers = [attacker];
  }
  function boutLimit(st) { return Math.min(BOUT_MAX, st.boutStart); }
  function tableRanks(st) {
    var r = {};
    st.table.forEach(function (p) { r[p.a.r] = true; if (p.d) r[p.d.r] = true; });
    return r;
  }
  function uncovered(st) { return st.table.filter(function (p) { return !p.d; }).length; }
  function roomForMore(st) {
    return st.table.length < boutLimit(st) && uncovered(st) < st.seats[st.defender].hand.length;
  }
  function handIndex(hand, c) { for (var i = 0; i < hand.length; i++) if (sameCard(hand[i], c)) return i; return -1; }

  // Darf Sitz i gerade angreifen/zulegen (unabhängig von der Karte)?
  function mayAttack(st, i) {
    if (st.phase !== "play" || i === st.defender) return false;
    var s = st.seats[i];
    if (!s || s.out || !s.hand.length) return false;
    if (!st.table.length) return i === st.attacker;
    if (!isNeighbor(st, i)) return false;
    return !st.passed[i];
  }
  // Zulegen dürfen nur die beiden Nachbarn des Verteidigers: rechts der
  // Angreifer (sitzt immer direkt vor ihm), links der nächste aktive Spieler.
  function isNeighbor(st, i) {
    return i === st.attacker || i === nextActive(st, st.defender);
  }
  // Prüft eine Gruppe von Angriffskarten für Sitz i.
  function validAttack(st, i, cards) {
    if (!cards.length || !mayAttack(st, i)) return false;
    var hand = st.seats[i].hand;
    if (cards.some(function (c) { return handIndex(hand, c) < 0; })) return false;
    var room = Math.min(boutLimit(st) - st.table.length, st.seats[st.defender].hand.length - uncovered(st));
    if (cards.length > room) return false;
    if (!st.table.length) {
      // Eröffnung: eine oder mehrere Karten GLEICHEN Rangs.
      return cards.every(function (c) { return c.r === cards[0].r; });
    }
    var ranks = tableRanks(st);
    return cards.every(function (c) { return ranks[c.r]; });
  }
  function canTransfer(st, i, cards) {
    if (!st.settings || st.settings.mode !== "perevodnoy") return false;
    if (i !== st.defender || st.taking || !st.table.length || !cards.length) return false;
    if (st.table.some(function (p) { return p.d; })) return false;
    var r = st.table[0].a.r;
    if (!st.table.every(function (p) { return p.a.r === r; })) return false;
    if (!cards.every(function (c) { return c.r === r && handIndex(st.seats[i].hand, c) >= 0; })) return false;
    // Zu zweit geht der Angriff an den Angreifer zurück — erlaubt, wenn er genug Karten hat.
    var next = nextActive(st, i);
    var total = st.table.length + cards.length;
    return total <= BOUT_MAX && total <= st.seats[next].hand.length;
  }
  // Mögliche Ziele für eine Verteidigungskarte.
  function defendTargets(st, card) {
    var out = [];
    st.table.forEach(function (p, idx) { if (!p.d && beats(card, p.a, st.trumpSuit)) out.push(idx); });
    return out;
  }
  function hasAnyAttack(st, i) {
    if (!mayAttack(st, i)) return false;
    if (!roomForMore(st)) return false;
    var ranks = tableRanks(st);
    return st.seats[i].hand.some(function (c) { return !st.table.length || ranks[c.r]; });
  }

  function applyOp(op, from) {
    if (!op || !op.t) return;
    var st = clone(S());
    var ok = false;
    if (op.t === "pick") ok = opPick(st, from, op.character, op.chair);
    else if (op.t === "settings" && from === kit.me.id && st.phase === "lobby") {
      st.settings = st.settings || defaultSettings();
      if (op.bots != null) st.settings.bots = Math.max(0, Math.min(5, op.bots | 0));
      if (op.mode === "podkidnoy" || op.mode === "perevodnoy") st.settings.mode = op.mode;
      if (op.lowest != null) st.settings.lowest = validLowest(op.lowest);
      if (op.reveal != null) st.settings.reveal = !!op.reveal;
      if (op.public != null) st.settings.public = !!op.public;
      if (Array.isArray(op.botNames)) st.settings.botNames = op.botNames.slice(0, 5).map(function (n) { return String(n || "").slice(0, 24); });
      ok = true;
    } else if (op.t === "ready" && st.phase === "lobby") {
      var rm = (st.members || []).filter(function (x) { return x.id === from; })[0];
      if (rm && !!rm.ready !== !!op.ready) { rm.ready = !!op.ready; ok = true; }
    } else if (op.t === "start" && from === kit.me.id && st.phase === "lobby") {
      // Alle Gäste müssen „Bereit“ gedrückt haben (der Host zählt als bereit).
      if ((st.members || []).some(function (m) { return m.id !== kit.me.id && !m.ready; })) { toast(tr("menu.notAllReady", null, "Noch nicht alle sind bereit.")); return; }
      startGame(st); ok = true;
    }
    else if (op.t === "lobby" && from === kit.me.id) { st = lobbyState(st); ok = true; }
    else if (op.t === "again" && from === kit.me.id && st.phase === "over") {
      // Neue Runde in EINEM Schritt (Lobby + Start). Zwei Zustände direkt
      // hintereinander kamen nicht zuverlässig bei den Gästen an.
      st = lobbyState(st); startGame(st); ok = true;
    } else if (st.phase === "play") {
      var i = seatOf(st, from, op.seat);
      if (i < 0) return;
      ok = playMove(st, i, op);
    }
    if (ok) { commit(st); }
  }
  function lobbyState(st) {
    var chars = {}, chairs = {};
    (st.seats || []).forEach(function (s) { if (!s.bot) { chars[s.id] = s.character; chairs[s.id] = s.chair; } });
    (st.members || []).forEach(function (m) { if (m.character) chars[m.id] = m.character; if (m.chair) chairs[m.id] = m.chair; });
    // Für die nächste Runde merken: wer Durak war (wird zuerst angegriffen) und
    // welche Figuren die Bots hatten (damit ein Bot-Durak wiederzuerkennen ist).
    var fool = st.phase === "over" && st.seats && st.durak >= 0 ? st.seats[st.durak] : null;
    var prevFool = fool ? { id: fool.id, bot: !!fool.bot, character: fool.character } : (st.prevFool || null);
    var prevBots = st.seats ? st.seats.filter(function (s) { return s.bot; }).map(function (s) { return s.character; }) : (st.prevBots || []);
    return { phase: "lobby", settings: st.settings || defaultSettings(), round: st.round || 0, seq: st.seq || 0,
      prevFool: prevFool, prevBots: prevBots,
      members: lastPlayers.map(function (p) { return { id: p.id, name: p.name, character: chars[p.id] || (p.me ? myChar : null),
        chair: chairs[p.id] || (p.me ? myChair : null) }; }) };
  }
  // Sitz des Absenders; Bots/Abwesende darf nur der Host (über op.seat) steuern.
  function seatOf(st, from, seatHint) {
    if (from === kit.me.id && seatHint != null) {
      var s = st.seats[seatHint];
      if (s && (s.bot || s.away || s.id === from)) return seatHint;
    }
    for (var i = 0; i < st.seats.length; i++) if (st.seats[i].id === from) return i;
    return -1;
  }

  function playMove(st, i, op) {
    var seat = st.seats[i];
    var cards = (op.cards || []).map(function (c) { return { r: c.r | 0, s: String(c.s) }; });
    if (op.t === "attack") {
      if (!validAttack(st, i, cards)) return false;
      cards.forEach(function (c) {
        seat.hand.splice(handIndex(seat.hand, c), 1);
        st.table.push({ a: c, d: null, by: i });
      });
      if (st.throwers.indexOf(i) < 0) st.throwers.push(i);
      log(st, st.table.length === cards.length ? "durak.log.attack" : "durak.log.throw",
        { name: seat.name, cards: cards.map(cardText).join(" ") });
      stamp(st, "attack", { seat: i });
    } else if (op.t === "defend") {
      if (i !== st.defender || st.taking || cards.length !== 1) return false;
      var c = cards[0], t = op.target | 0;
      if (handIndex(seat.hand, c) < 0) return false;
      var pair = st.table[t];
      if (!pair || pair.d || !beats(c, pair.a, st.trumpSuit)) return false;
      seat.hand.splice(handIndex(seat.hand, c), 1);
      pair.d = c;
      st.passed = {};      // neue Ränge liegen — alle dürfen wieder zulegen
      log(st, "durak.log.defend", { name: seat.name, card: cardText(c), target: cardText(pair.a) });
      stamp(st, "defend", { seat: i });
    } else if (op.t === "transfer") {
      if (!canTransfer(st, i, cards)) return false;
      cards.forEach(function (c2) {
        seat.hand.splice(handIndex(seat.hand, c2), 1);
        st.table.push({ a: c2, d: null, by: i });
      });
      st.attacker = i;
      st.defender = nextActive(st, i);
      st.boutStart = st.seats[st.defender].hand.length;
      st.passed = {};
      if (st.throwers.indexOf(i) < 0) st.throwers.push(i);
      log(st, "durak.log.transfer", { name: seat.name, to: st.seats[st.defender].name });
      stamp(st, "transfer", { seat: i });
    } else if (op.t === "take") {
      if (i !== st.defender || st.taking || !uncovered(st)) return false;
      st.taking = true;
      st.passed = {};
      log(st, "durak.log.takes", { name: seat.name });
      stamp(st, "taking", { seat: i });
    } else if (op.t === "pass") {
      if (i === st.defender || !st.table.length || st.passed[i]) return false;
      st.passed[i] = true;
      stamp(st, "pass", { seat: i });
    } else return false;
    // Letzte Karte ausgespielt und nichts mehr nachzuziehen → Animation bei allen.
    if (op.t !== "pass" && op.t !== "take" && !seat.hand.length && !st.deck.length)
      st.lastCard = { id: Date.now().toString(36) + "-" + i, seat: i, t: Date.now() };
    resolveBout(st);
    return true;
  }

  // Prüft, ob der Stich vorbei ist, und schließt ihn ab.
  function resolveBout(st) {
    if (st.phase !== "play" || !st.table.length) return;
    var def = st.seats[st.defender];
    var open = uncovered(st);
    var full = !roomForMore(st);
    var waiting = st.seats.some(function (s, i) { return hasAnyAttack(st, i) && !st.passed[i]; });
    if (st.taking) {
      if (full || !waiting) endBout(st, true);
    } else if (!open) {
      if (full || !def.hand.length || !waiting) endBout(st, false);
    }
  }

  function endBout(st, taken) {
    var def = st.seats[st.defender];
    var cards = [];
    st.table.forEach(function (p) { cards.push(p.a); if (p.d) cards.push(p.d); });
    if (taken) {
      def.hand = def.hand.concat(cards);
      log(st, "durak.log.took", { name: def.name, n: cards.length });
    } else {
      st.discard += cards.length;
      log(st, "durak.log.beaten", { name: def.name });
    }
    st.table = [];
    // Nachziehen: zuerst der Angreifer, dann die übrigen Zuleger reihum, der Verteidiger zuletzt.
    var order = [st.attacker];
    var n = st.seats.length;
    for (var k = 1; k < n; k++) {
      var j = (st.attacker + k) % n;
      if (j !== st.defender && order.indexOf(j) < 0 && !st.seats[j].out) order.push(j);
    }
    order.push(st.defender);
    order.forEach(function (idx) {
      var s = st.seats[idx];
      while (s.hand.length < HAND_MAX && st.deck.length) s.hand.push(st.deck.pop());
    });
    // Wer keine Karten mehr hat (und der Stapel leer ist), ist raus.
    st.seats.forEach(function (s, idx) {
      if (!s.out && !s.hand.length && !st.deck.length) {
        s.out = true;
        st.finished.push(idx);
        log(st, "durak.log.out", { name: s.name });
      }
    });
    var left = activeIdx(st);
    if (left.length <= 1) {
      st.phase = "over";
      st.durak = left.length ? left[0] : -1;
      if (st.durak >= 0) log(st, "durak.log.fool", { name: st.seats[st.durak].name });
      else log(st, "durak.log.draw");
      stamp(st, "over", { taken: taken });
      return;
    }
    var nextAttacker;
    if (taken) nextAttacker = nextActive(st, st.defender);
    else nextAttacker = st.seats[st.defender].out ? nextActive(st, st.defender) : st.defender;
    beginBout(st, nextAttacker);
    stamp(st, taken ? "took" : "beaten");
  }

  // ===== Bots (Host) =====
  var botTimer = null;
  function controlledByHost(s) { return s.bot || s.away || (window.__durakAuto && s.id === kit.me.id); }   // __durakAuto: nur für Tests
  function scheduleBots() {
    clearTimeout(botTimer);
    if (!kit.host) return;
    var st = S();
    if (st.phase !== "play") return;
    botTimer = setTimeout(botStep, 750 + Math.random() * 450);
  }
  function botStep() {
    if (!kit.host) return;
    var st = S();
    if (st.phase !== "play") return;
    var op = null;
    // 1. Verteidiger
    var d = st.seats[st.defender];
    if (controlledByHost(d) && st.table.length && !st.taking && uncovered(st)) op = botDefend(st, st.defender);
    // 2. Eröffnung
    if (!op && !st.table.length && controlledByHost(st.seats[st.attacker])) op = botLead(st, st.attacker);
    // 3. Zulegen oder passen
    if (!op && st.table.length) {
      var n = st.seats.length;
      for (var k = 0; k < n && !op; k++) {
        var i = (st.attacker + k) % n;
        if (i === st.defender || !controlledByHost(st.seats[i]) || !mayAttack(st, i)) continue;
        if (!st.taking && uncovered(st) && !controlledByHost(d)) {
          // Menschlicher Verteidiger ist dran — Bots legen nur zu, wenn es passt,
          // und passen erst, wenn alles gedeckt ist.
          var th = botThrow(st, i);
          if (th) op = th;
          continue;
        }
        op = botThrow(st, i) || { t: "pass", seat: i };
      }
    }
    if (op) applyOp(op, kit.me.id);
  }
  function botLead(st, i) {
    var trump = st.trumpSuit, hand = st.seats[i].hand;
    var room = Math.min(boutLimit(st), st.seats[st.defender].hand.length);
    var plain = hand.filter(function (c) { return c.s !== trump; });
    var pool = plain.length ? plain : hand;
    var low = pool.slice().sort(function (a, b) { return cardValue(a, trump) - cardValue(b, trump); })[0];
    var group = pool.filter(function (c) { return c.r === low.r; });
    // Niedrige Paare/Drillinge gleich gemeinsam ausspielen.
    if (low.r > 10 && st.deck.length) group = [low];
    return { t: "attack", seat: i, cards: group.slice(0, Math.max(1, room)) };
  }
  function botThrow(st, i) {
    if (!roomForMore(st)) return null;
    var trump = st.trumpSuit, ranks = tableRanks(st), late = st.deck.length < 4;
    var opts = st.seats[i].hand.filter(function (c) {
      if (!ranks[c.r]) return false;
      if (c.s === trump) return late && !st.taking;
      return st.taking ? c.r <= 11 || late : c.r <= 12 || late;
    }).sort(function (a, b) { return cardValue(a, trump) - cardValue(b, trump); });
    return opts.length ? { t: "attack", seat: i, cards: [opts[0]] } : null;
  }
  function botDefend(st, i) {
    var trump = st.trumpSuit, hand = st.seats[i].hand.slice();
    // Weiterschieben, wenn eine Nicht-Trumpf-Karte des Rangs vorhanden ist.
    if (st.settings && st.settings.mode === "perevodnoy" && st.table.length) {
      var tr0 = hand.filter(function (c) { return c.r === st.table[0].a.r && c.s !== trump; })[0];
      if (tr0 && canTransfer(st, i, [tr0])) return { t: "transfer", seat: i, cards: [tr0] };
    }
    // Planen: alle offenen Karten (die stärksten zuerst) mit der billigsten passenden Karte decken.
    var openIdx = [];
    st.table.forEach(function (p, idx) { if (!p.d) openIdx.push(idx); });
    openIdx.sort(function (a, b) { return cardValue(st.table[b].a, trump) - cardValue(st.table[a].a, trump); });
    var plan = [], expensive = false;
    for (var k = 0; k < openIdx.length; k++) {
      var att = st.table[openIdx[k]].a;
      var best = null;
      hand.forEach(function (c) { if (beats(c, att, trump) && (!best || cardValue(c, trump) < cardValue(best, trump))) best = c; });
      if (!best) return { t: "take", seat: i };
      if (best.s === trump && best.r >= 13 && st.deck.length > 6) expensive = true;
      plan.push({ target: openIdx[k], card: best });
      hand.splice(handIndex(hand, best), 1);
    }
    if (expensive && st.table.length <= 2) return { t: "take", seat: i };
    var step = plan[0];
    return { t: "defend", seat: i, cards: [step.card], target: step.target };
  }

  // ===== Oberfläche =====
  var selected = [];   // ausgewählte eigene Karten (ids)
  var mySeatIdx = -1;
  var Z = null;        // Drag & Drop aus der Hand (BFKartenZiehen), siehe unten

  function mySeat(st) {
    if (!st.seats) return -1;
    for (var i = 0; i < st.seats.length; i++) if (st.seats[i].id === kit.me.id) return i;
    return -1;
  }
  function selectedCards(st) {
    var me = st.seats && st.seats[mySeatIdx];
    if (!me) return [];
    return me.hand.filter(function (c) { return selected.indexOf(cardId(c)) >= 0; });
  }

  function render() {
    var st = inRoom() ? S() : NOKIT.state;
    var phase = st.phase || "lobby";
    document.body.dataset.phase = phase;
    mySeatIdx = mySeat(st);
    renderLobby(st);
    renderPlay(st);
    renderOver(st);
    renderLog(st);
    sync3d(st);
    renderLastCard(st);
  }

  // Animation „Letzte Karte“ an der Position des Spielers (3D: projizierter
  // Sitz, 2D: sein Namensschild, ich selbst: über der Hand).
  var lastCardShown = null;
  function renderLastCard(st) {
    var lc = st.lastCard;
    if (!lc || lc.id === lastCardShown) return;
    lastCardShown = lc.id;
    if (Date.now() - (lc.t || 0) > 8000) return;   // alter Stand beim Beitreten
    var seat = st.seats && st.seats[lc.seat];
    if (!seat) return;
    var stage = document.querySelector(".stage").getBoundingClientRect();
    var x = stage.width / 2, y = stage.height * 0.42, mine = lc.seat === mySeatIdx;
    if (mine) { var hr = $("hand").getBoundingClientRect(); if (hr.height) { x = hr.left + hr.width / 2 - stage.left; y = hr.top - stage.top - 30; } }
    else if (document.body.classList.contains("view2d") || document.body.classList.contains("no3d")) {
      var chip = $("seats2d").querySelector("[data-seat='" + lc.seat + "']");
      if (chip) { var cr = chip.getBoundingClientRect(); x = cr.left + cr.width / 2 - stage.left; y = cr.bottom - stage.top + 34; }
    } else if (window.Durak3D && window.Durak3D.seatScreen) {
      var n = st.seats.length, my = mySeatIdx < 0 ? 0 : mySeatIdx;
      var p = window.Durak3D.seatScreen((lc.seat - my + n) % n);
      if (p) { x = p.x - stage.left; y = p.y - stage.top; }
    }
    x = Math.max(110, Math.min(stage.width - 110, x)); y = Math.max(70, Math.min(stage.height - 60, y));
    var el = document.createElement("div");
    el.className = "lastcard" + (mine ? " mine" : "");
    el.style.left = x + "px"; el.style.top = y + "px";
    var sparks = "";
    for (var k = 0; k < 12; k++) sparks += "<i style='--a:" + (k * 30) + "deg;--d:" + (60 + (k % 3) * 18) + "px'></i>";
    el.innerHTML = "<div class='lc-card'>🂠</div><div class='lc-sparks'>" + sparks + "</div>" +
      "<div class='lc-badge'><b>" + esc(tr("durak.lastCard.title", null, "Letzte Karte!")) + "</b><span>" +
      esc(mine ? tr("durak.lastCard.you", null, "Du bist raus – geschafft! 🎉") : tr("durak.lastCard.out", { name: seat.name }, "{name} ist raus! 🎉")) + "</span></div>";
    document.querySelector(".stage").appendChild(el);
    sfx("victory");
    setTimeout(function () { el.remove(); }, 3200);
  }

  var lobbyShown = null;
  function renderLobby(st) {
    if (!inRoom()) {
      // Hauptmenü bzw. Beitreten — die Bibliothek wechselt dazwischen selbst.
      if (menu.ansicht() !== "start" && menu.ansicht() !== "beitreten") menu.zeige("start");
      lobbyShown = null;
      return;
    }
    var inLobby = (st.phase || "lobby") === "lobby";
    if (inLobby !== lobbyShown) { lobbyShown = inLobby; menu.zeige(inLobby ? "lobby" : null); }
    // Raumliste: nur offene Lobbys, laufende Partien nicht.
    var wantPublic = inLobby && !!(st.settings && st.settings.public);
    if (kit.host && kit.public !== wantPublic) kit.setPublic(wantPublic);
    if (!inLobby) return;
    var members = st.members || lastPlayers.map(function (p) { return { id: p.id, name: p.name, character: p.me ? myChar : null }; });
    var mine = members.filter(function (m) { return m.id === kit.me.id; })[0];
    var set = st.settings || defaultSettings();
    var maxBots = Math.max(0, MAX_PLAYERS - members.length);
    var total = members.length + Math.min(set.bots, maxBots);
    var lobbyData = {
      raum: kit.room,
      link: kit.inviteLink(),
      istHost: kit.host,
      bots: Math.min(set.bots, maxBots), botNamen: set.botNames,
      felder: { mode: set.mode, lowest: String(validLowest(set.lowest)), reveal: !!set.reveal },
      oeffentlich: !!set.public,
      hinweis: kit.connected ? (kit.host && total < 2 ? tr("durak.lobby.needMore", null, "Mindestens 2 Spieler – lade jemanden ein oder nimm Bots dazu.")
        : kit.host ? tr("durak.lobby.ready", { n: total }, "{n} Spieler am Tisch.") : "") : tr("durak.msg.connecting", null, "verbinde …"),
      spieler: members.map(function (m) {
        return { id: m.id, name: m.name, figur: m.character, ich: m.id === kit.me.id,
          host: lastPlayers.some(function (p) { return p.id === m.id && p.host; }), bereit: !!m.ready };
      })
    };
    menu.lobby(lobbyData);
    keepLobbyFresh(lobbyData);
    // Eigene Wahl beim Host nachtragen, falls sie dort noch fehlt.
    if (mine && (mine.character !== myChar || mine.chair !== myChair) && kit.connected) {
      if (kit.host) { var s2 = clone(st); if (opPick(s2, kit.me.id, myChar, myChair)) commit(s2); }
      else if (!renderLobby.at || Date.now() - renderLobby.at > 2000) { renderLobby.at = Date.now(); kit.send({ t: "pick", character: myChar, chair: myChair }); }
    }
  }

  // BFMenu zeichnet die Lobby nicht neu, solange ein Eingabefeld (Name,
  // Variante) den Fokus hat — dann blieben neue Mitspieler unsichtbar, bis man
  // woanders hinklickt. Ändert sich die Spielerliste, zeichnen wir trotzdem
  // neu und stellen Fokus und Cursor wieder her.
  var lobbySig = "";
  function keepLobbyFresh(L) {
    var sig = JSON.stringify([L.spieler, L.hinweis, L.istHost]);
    if (sig === lobbySig) return;
    lobbySig = sig;
    var root = $("lobby"), a = document.activeElement;
    if (!a || !root.contains(a) || !/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) || a.type === "checkbox") return;
    var key = a.id ? "#" + a.id : a.getAttribute("data-bfm-einst") ? "[data-bfm-einst='" + a.getAttribute("data-bfm-einst") + "']" : null;
    var s0 = null, s1 = null;
    try { s0 = a.selectionStart; s1 = a.selectionEnd; } catch (e) {}
    // Erst sauber verlassen: das löst die „change“-Meldung (z. B. neuer Name)
    // aus, bevor das Feld beim Neuzeichnen verschwindet.
    a.blur();
    menu.zeige("lobby");
    var n = key && root.querySelector(key);
    if (!n) return;
    n.focus({ preventScroll: true });
    try { if (s0 != null) n.setSelectionRange(s0, s1); } catch (e) {}
  }

  function statusText(st, i) {
    var me = st.seats[i];
    if (!me) return tr("durak.status.spectator", null, "Du schaust zu.");
    if (me.out) return tr("durak.status.out", null, "Du bist raus – geschafft!");
    var def = st.seats[st.defender];
    if (i === st.defender) {
      if (!st.table.length) return tr("durak.status.waitAttack", { name: st.seats[st.attacker].name }, "{name} greift dich gleich an …");
      if (st.taking) return tr("durak.status.taking", null, "Du nimmst auf – die anderen dürfen noch zulegen.");
      if (uncovered(st)) return tr("durak.status.defend", null, "Verteidige dich: Karte auf die Angriffskarte ziehen (oder antippen) – oder aufnehmen.");
      return tr("durak.status.covered", null, "Alles gedeckt. Warte, ob noch jemand zulegt.");
    }
    if (!st.table.length) {
      if (i === st.attacker) return tr("durak.status.lead", { name: def.name }, "Du greifst {name} an: Karte auf den Tisch ziehen – auch mehrere gleichen Rangs (erst antippen, dann ziehen).");
      return tr("durak.status.othersLead", { name: st.seats[st.attacker].name, def: def.name }, "{name} greift {def} an.");
    }
    if (!isNeighbor(st, i)) return tr("durak.status.watch", { def: def.name }, "{def} wird angegriffen – zulegen dürfen nur seine beiden Nachbarn.");
    if (st.taking) return tr("durak.status.throwTaking", { name: def.name }, "{name} nimmt auf – du darfst noch passende Karten zulegen.");
    if (st.passed[i]) return tr("durak.status.passed", { name: def.name }, "Du hast gepasst. {name} verteidigt sich.");
    return tr("durak.status.throw", { name: def.name }, "{name} verteidigt sich. Du darfst passende Ränge zulegen.");
  }

  function renderPlay(st) {
    var hud = $("hud");
    hud.hidden = st.phase !== "play" && st.phase !== "over";
    if (hud.hidden) { selected = []; return; }
    var i = mySeatIdx, me = st.seats[i];
    var trumpSuit = st.trumpSuit;
    $("trumpOut").innerHTML = "<span class='" + (trumpSuit === "h" || trumpSuit === "d" ? "red" : "") + "'>" + SUIT_SYMBOL[trumpSuit] + "</span>";
    $("deckOut").textContent = st.deck.length;
    $("statusOut").textContent = st.phase === "over" ? "" : statusText(st, i);

    var hand = me ? sortHand(me.hand, trumpSuit) : [];
    selected = selected.filter(function (id) { return hand.some(function (c) { return cardId(c) === id; }); });
    var sel = selectedCards(st);
    var canAtt = me && st.phase === "play" ? validAttack(st, i, sel) : false;
    var canTr = me && st.phase === "play" ? canTransfer(st, i, sel) : false;
    var isDef = me && st.phase === "play" && i === st.defender && !st.taking && uncovered(st) > 0;
    var targets = isDef && sel.length === 1 ? defendTargets(st, sel[0]) : [];

    var ranks = st.table ? tableRanks(st) : {};
    $("hand").innerHTML = hand.map(function (c, k) {
      var id = cardId(c);
      var playable = false;
      if (st.phase === "play" && me) {
        if (isDef) playable = defendTargets(st, c).length > 0 || canTransfer(st, i, [c]);
        else if (mayAttack(st, i) && roomForMore(st)) playable = !st.table.length || !!ranks[c.r];
      }
      return cardHtml(c, trumpSuit, "hcard" + (selected.indexOf(id) >= 0 ? " sel" : "") + (playable ? " ok" : ""), id, k, hand.length);
    }).join("");
    $("hand").style.setProperty("--n", hand.length);
    renderPeek(st, me);

    var btns = [];
    if (me && st.phase === "play") {
      if (canAtt) btns.push(["attack", st.table.length ? tr("durak.btn.throw", { n: sel.length }, "Zulegen ({n})") : tr("durak.btn.attack", { n: sel.length }, "Ausspielen ({n})"), "primary"]);
      if (canTr) btns.push(["transfer", tr("durak.btn.transfer", null, "Weiterschieben"), "primary"]);
      if (isDef && targets.length) btns.push(["beat", tr("durak.btn.beat", null, "Schlagen"), "primary"]);
      if (isDef) btns.push(["take", tr("durak.btn.take", null, "Aufnehmen"), "warn"]);
      if (i !== st.defender && st.table.length && mayAttack(st, i))
        btns.push(["pass", st.taking ? tr("durak.btn.done", null, "Fertig") : tr("durak.btn.pass", null, "Passen / Bito"), ""]);
    }
    $("actions").innerHTML = btns.map(function (b) {
      return "<button type='button' class='" + b[2] + "' data-act='" + b[0] + "'>" + esc(b[1]) + "</button>";
    }).join("");
    window.__durakTargets = targets;

    // 2D-Tisch (bei 2D-Ansicht oder ohne WebGL)
    var t2 = (st.table || []).map(function (p, idx) {
      var a = cardHtml(p.a, trumpSuit, "hcard" + (targets.indexOf(idx) >= 0 ? " tgt" : ""), "t" + idx, 0, 1).replace("data-card=", "data-pair='" + idx + "' data-x=");
      var d = p.d ? cardHtml(p.d, trumpSuit, "hcard def", "", 0, 1).replace("<button", "<span").replace("</button>", "</span>") : "";
      return "<div class='pair'>" + a + d + "</div>";
    }).join("");
    $("seats2d").innerHTML = st.seats.map(function (s, idx) {
      if (idx === mySeatIdx) return "";
      var ch = charById(s.character);
      var role = st.phase === "play" ? (idx === st.attacker ? "att" : idx === st.defender ? "def" : "") : "";
      var info = s.out ? "✓" : (st.phase === "over" && idx === st.durak ? "🃏" : s.hand.length + " 🂠");
      return "<span data-seat='" + idx + "' class='seat2d " + role + (s.out ? " out" : "") + (s.away ? " away" : "") + "'>" + (ch ? ch.emoji : "") +
        "<span class='nm'>" + esc(s.name) + "</span><b>" + (role === "att" ? "⚔ " : role === "def" ? "🛡 " : "") + info + "</b></span>";
    }).join("");
    $("table2d").innerHTML = t2 + "<div class='info'>" + tr("durak.deck", null, "Stapel") + ": " + st.deck.length +
      (st.trump ? " · " + tr("durak.trump", null, "Trumpf") + ": " + cardText(st.trump) : "") + "</div>";
    if (Z && Z.aktiv) { mark2d(); Z.nachRender(); }
  }

  // Lobby-Option „Wer fertig ist, sieht alle Karten“: Wer raus ist, sieht die
  // Hände der Mitspieler, die noch spielen (dort, wo sonst die eigene Hand liegt).
  function renderPeek(st, me) {
    var box = $("peek");
    var show = st.phase === "play" && me && me.out && st.settings && st.settings.reveal;
    box.hidden = !show;
    if (!show) { box.innerHTML = ""; return; }
    box.innerHTML = "<div class='peek-title'>" + esc(tr("durak.peek.title", null, "Karten der Mitspieler")) + "</div>" +
      st.seats.map(function (s, idx) {
        if (idx === mySeatIdx || s.out) return "";
        var role = idx === st.attacker ? "⚔ " : idx === st.defender ? "🛡 " : "";
        return "<div class='peek-row'><span class='peek-name'>" + role + esc(s.name) + "</span><span class='peek-cards'>" +
          sortHand(s.hand, st.trumpSuit).map(function (c) {
            return "<span class='pcard" + (c.s === "h" || c.s === "d" ? " red" : "") + (c.s === st.trumpSuit ? " trump" : "") + "'>" +
              rankLabel(c.r) + SUIT_SYMBOL[c.s] + "</span>";
          }).join("") + "</span></div>";
      }).join("");
  }

  function cardHtml(c, trump, cls, id, k, n) {
    var red = c.s === "h" || c.s === "d";
    return "<button type='button' class='" + cls + (red ? " red" : "") + (c.s === trump ? " trump" : "") +
      "' data-card='" + id + "' style='" + BFKartenZiehen.faecher(k, n, { grad: 6, gesamt: 40, bogen: 1.4 }).stil + "' aria-label='" + cardText(c) + "'>" +
      "<span class='tl'>" + rankLabel(c.r) + "<br>" + SUIT_SYMBOL[c.s] + "</span><span class='mid'>" + SUIT_SYMBOL[c.s] + "</span></button>";
  }

  function renderOver(st) {
    var box = $("overBox");
    box.hidden = st.phase !== "over";
    if (box.hidden) return;
    if (st.ev && renderOver.ev !== st.ev.id) {
      renderOver.ev = st.ev.id;
      if (mySeatIdx >= 0 && st.durak !== mySeatIdx) sfx("victory");
    }
    var title;
    if (st.durak < 0) title = tr("durak.over.draw", null, "Unentschieden – kein Durak!");
    else if (st.durak === mySeatIdx) title = tr("durak.over.youFool", null, "Du bist der Durak! 🃏");
    else title = tr("durak.over.fool", { name: st.seats[st.durak].name }, "{name} ist der Durak!");
    var places = st.finished.map(function (idx, k) { return (k + 1) + ". " + esc(st.seats[idx].name); });
    if (st.durak >= 0) places.push("🃏 " + esc(st.seats[st.durak].name));
    $("overTitle").textContent = title;
    $("overList").innerHTML = places.join("<br>");
    $("againBtn").hidden = !kit.host;
    $("lobbyBtn").hidden = !kit.host;
    $("overWait").hidden = kit.host;
  }

  function renderLog(st) {
    $("log").innerHTML = (st.log || []).slice(-5).map(function (l) {
      return "<li>" + esc(tr(l.k, l.v, l.k)) + "</li>";
    }).join("");
  }

  function sync3d(st) {
    var api = window.Durak3D;
    if (!api || !api.ready) return;
    if (st.phase !== "play" && st.phase !== "over") {
      api.sync({ lobby: true, members: (st.members || []).map(function (m) { return { name: m.name, character: m.character, chair: m.chair || CHAR_DEFAULT_SEAT[m.character], isMe: m.id === kit.me.id }; }) });
      return;
    }
    var my = mySeatIdx < 0 ? 0 : mySeatIdx;
    api.sync({
      seats: st.seats.map(function (s, idx) {
        var role = "";
        if (st.phase === "play") role = idx === st.attacker ? "att" : idx === st.defender ? "def" : "";
        return { name: s.name, character: s.character, chair: s.chair, count: s.hand.length, isMe: idx === mySeatIdx,
          out: s.out, away: s.away, role: role, fool: st.phase === "over" && idx === st.durak };
      }),
      myIndex: my,
      table: st.table || [],
      deckCount: st.deck.length,
      trump: st.trump,
      discard: st.discard,
      targets: window.__durakTargets || [],
      ev: st.ev || null
    });
  }

  // ===== Eingaben =====
  $("hand").addEventListener("click", function (e) {
    var b = e.target.closest("[data-card]");
    if (!b) return;
    if (Z && Z.klickSperre()) return;   // Klick nach einem Drag ignorieren
    var st = S(), id = b.dataset.card, me = st.seats && st.seats[mySeatIdx];
    if (!me || st.phase !== "play") return;
    var isDef = mySeatIdx === st.defender && !st.taking && uncovered(st) > 0;
    var k = selected.indexOf(id);
    if (k >= 0) {
      // Erneutes Antippen wählt die Karte wieder ab (ausgespielt wird per Ziehen oder Knopf).
      selected.splice(k, 1);
    } else {
      var card = me.hand.filter(function (c) { return cardId(c) === id; })[0];
      if (isDef) {
        // Verteidigung: eine Karte (oder mehrere gleiche zum Weiterschieben).
        selected = selectedCards(st).filter(function (c) { return c.r === card.r; }).map(cardId);
      } else if (!st.table.length) {
        // Angriff: nur Karten gleichen Rangs gemeinsam, solange der Tisch leer ist.
        selected = selectedCards(st).filter(function (c) { return c.r === card.r; }).map(cardId);
      }
      selected.push(id);
    }
    render();
  });
  $("actions").addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]");
    if (b) doAction(b.dataset.act);
  });
  function doAction(a) {
    var st = S(), sel = selectedCards(st);
    if (a === "attack") act({ t: "attack", cards: sel });
    else if (a === "transfer") act({ t: "transfer", cards: sel });
    else if (a === "beat") {
      var tg = defendTargets(st, sel[0]);
      if (!tg.length) return;
      // Ohne Tipp aufs Ziel: die stärkste schlagbare Karte nehmen.
      tg.sort(function (x, y) { return cardValue(st.table[y].a, st.trumpSuit) - cardValue(st.table[x].a, st.trumpSuit); });
      return doDefend(tg[0]);
    } else if (a === "take") act({ t: "take" });
    else if (a === "pass") act({ t: "pass" });
    selected = [];
    sfx("card");
    render();
  }
  function doDefend(target) {
    var st = S(), sel = selectedCards(st);
    if (sel.length !== 1) return;
    act({ t: "defend", cards: sel, target: target });
    selected = [];
    sfx("card");
    render();
  }

  // ===== Drag & Drop (Maus und Finger, über Pointer Events) =====
  // Karte aus der Hand ziehen:
  //   · Verteidiger: auf eine Angriffskarte ziehen → schlägt genau diese. Fangradius,
  //     damit man am Handy nicht exakt treffen muss; das Ziel leuchtet gelb.
  //     Irgendwo auf den Tisch → Weiterschieben (falls möglich) oder, wenn es nur ein
  //     mögliches Ziel gibt, dieses.
  //   · Angreifer/Zuleger: irgendwo auf den Tisch → ausspielen (ist die Karte Teil der
  //     Auswahl, die ganze Auswahl).
  // Am Handy schwebt die Karte über dem Finger; gezielt wird mit der Karte, nicht dem Finger.
  // Zeiger, Schwelle, Geist und Fingerversatz: ../../assets/tisch3d/karten-ziehen.js.
  var SNAP_PX = 90;
  function dragState(d) { return { targets: d.targets, hover: d.hover }; }
  function refreshTargets(d) {
    var st = S();
    d.isDef = mySeatIdx === st.defender && !st.taking && uncovered(st) > 0;
    d.targets = d.isDef ? defendTargets(st, d.card) : [];
  }
  Z = BFKartenZiehen.create({
    hand: $("hand"),
    fingerVersatz: 0.75, skala: 1.08,
    darf: function () { return S().phase === "play" && mySeatIdx >= 0; },
    start: function (d) {
      var me = S().seats && S().seats[mySeatIdx];
      d.card = me && me.hand.filter(function (c) { return cardId(c) === d.id; })[0];
      if (!d.card) return false;
      refreshTargets(d);
    },
    gestartet: function (d) {
      if (window.Durak3D && Durak3D.setDrag) Durak3D.setDrag(dragState(d));
      mark2d();
    },
    bewegen: function (d, p) {
      // Ziele neu bestimmen — während des Ziehens können Mitspieler Karten zulegen.
      refreshTargets(d);
      var hover = d.isDef ? findTarget(p.x, p.y, d.targets) : -1;
      if (window.Durak3D && Durak3D.setDrag) Durak3D.setDrag({ targets: d.targets, hover: hover });
      return { hover: hover, ablegbar: hover >= 0 || (!d.isDef && overTable(p.y)) };
    },
    wechsel: function () { mark2d(); },
    ablegen: function (d, p) { endDrag(); dropCard(d, p); },
    abbrechen: function () { endDrag(); }
  });
  function endDrag() {
    if (window.Durak3D && Durak3D.setDrag) Durak3D.setDrag(null);
    mark2d(true);
  }
  function use2d() { return document.body.classList.contains("no3d") || document.body.classList.contains("view2d"); }
  function findTarget(x, y, only) {
    if (!only.length) return -1;
    if (!use2d()) return window.Durak3D && Durak3D.pickAt ? Durak3D.pickAt(x, y, only, SNAP_PX) : -1;
    return BFKartenZiehen.naechstesElement(x, y, document.querySelectorAll("#table2d [data-pair]"),
      function (el) { return +el.dataset.pair; }, only, SNAP_PX);
  }
  // Über dem Tisch = oberhalb der Knopf-/Handleiste und unterhalb der Kopfzeile.
  function overTable(y) {
    var stage = document.querySelector(".stage").getBoundingClientRect();
    var bar = $("actions").getBoundingClientRect();
    var limit = bar.height ? bar.top : $("hand").getBoundingClientRect().top;
    return y > stage.top && y < limit - 4;
  }
  function mark2d(clear) {
    var d = !clear && Z && Z.aktiv;
    Array.prototype.forEach.call(document.querySelectorAll("#table2d [data-pair]"), function (el) {
      var idx = +el.dataset.pair;
      el.classList.toggle("tgt", !!d && (d.targets || []).indexOf(idx) >= 0);
      el.classList.toggle("hover", !!d && d.hover === idx);
    });
  }
  function dropCard(d, p) {
    var st = S();
    if (st.phase !== "play" || !d.card) return;
    var card = d.card, id = cardId(card);
    if (d.isDef) {
      var target = d.hover;
      if (target < 0 && overTable(p.y)) {
        var group = selected.indexOf(id) >= 0 ? selectedCards(st).filter(function (c) { return c.r === card.r; }) : [card];
        if (canTransfer(st, mySeatIdx, group)) {
          act({ t: "transfer", cards: group }); selected = []; sfx("card"); render(); return;
        }
        if (d.targets.length === 1) target = d.targets[0];
      }
      if (target >= 0) { selected = [id]; doDefend(target); return; }
      if (overTable(p.y)) toast(d.targets.length ? tr("durak.msg.dropOnCard", null, "Zieh die Karte direkt auf die Karte, die du schlagen willst.") : tr("durak.msg.cantBeat", null, "Diese Karte schlägt das nicht."));
      return;
    }
    if (!overTable(p.y)) return;   // zurück in die Hand gelegt
    var cards = selected.indexOf(id) >= 0 ? selectedCards(st) : [card];
    if (!validAttack(st, mySeatIdx, cards) && cards.length > 1) cards = [card];
    if (validAttack(st, mySeatIdx, cards)) {
      act({ t: "attack", cards: cards }); selected = []; sfx("card"); render();
    } else toast(tr("durak.msg.notNow", null, "Diese Karte kannst du gerade nicht spielen."));
  }

  // Tipp auf eine Angriffskarte im 3D-Tisch.
  window.addEventListener("durak3d-pick", function (e) {
    var st = S();
    if (st.phase !== "play" || mySeatIdx !== st.defender) return;
    var sel = selectedCards(st);
    if (sel.length !== 1) { toast(tr("durak.msg.pickCard", null, "Wähle zuerst eine Karte aus deiner Hand.")); return; }
    if (defendTargets(st, sel[0]).indexOf(e.detail.index) < 0) { toast(tr("durak.msg.cantBeat", null, "Diese Karte schlägt das nicht.")); return; }
    doDefend(e.detail.index);
  });
  $("table2d").addEventListener("click", function (e) {
    var b = e.target.closest("[data-pair]");
    if (b) window.dispatchEvent(new CustomEvent("durak3d-pick", { detail: { index: +b.dataset.pair } }));
  });
  window.addEventListener("durak3d-ready", function () { document.body.classList.remove("no3d"); render(); loadThumbs(); });
  // 3D-Vorschaubilder der Figuren fürs Menü (wie LevelUp), einmal pro Seite.
  var thumbsAsked = false;
  function loadThumbs() {
    if (thumbsAsked || !window.Durak3D || !window.Durak3D.loadCharacterThumbnails) return;
    thumbsAsked = true;
    window.Durak3D.loadCharacterThumbnails().then(function (map) { menu.bilder(map); }, function () {});
  }

  // 2D/3D-Umschalter, pro Browser gemerkt.
  var view2d = false;
  try { view2d = localStorage.getItem("durak.view") === "2d"; } catch (e) {}
  function applyView() {
    document.body.classList.toggle("view2d", view2d);
    $("viewBtn").textContent = view2d ? "3D" : "2D";
    $("viewBtn").title = view2d ? tr("durak.view.to3d", null, "Zum 3D-Tisch wechseln") : tr("durak.view.to2d", null, "Zum 2D-Tisch wechseln");
  }
  $("viewBtn").addEventListener("click", function () {
    view2d = !view2d;
    try { localStorage.setItem("durak.view", view2d ? "2d" : "3d"); } catch (e) {}
    applyView();
    render();
  });
  applyView();
  window.addEventListener("brettspiele-language-change", applyView);

  // Vollbild: gemeinsamer Schalter ../../assets/tisch3d/vollbild.js (BFVollbild).
  BFVollbild.init({ knoepfe: [$("fsBtn"), $("fsExit")] });

  $("againBtn").addEventListener("click", function () { act({ t: "again" }); });
  $("lobbyBtn").addEventListener("click", function () { act({ t: "lobby" }); });
  $("rulesBtn").addEventListener("click", function () { $("rulesBox").hidden = !$("rulesBox").hidden; });
  $("rulesClose").addEventListener("click", function () { $("rulesBox").hidden = true; });
  window.addEventListener("brettspiele-language-change", render);

  // Zurück-Knopf der Seite: Beitreten → Hauptmenü, im Raum → Raum verlassen.
  // Spielmenü während der Partie (assets/menu): Weiter, Regeln, Zur Lobby (Host), Verlassen.
  function spielmenue() {
    BFMenu.spielmenue({ knoepfe: [
      { std: "weiter" },
      { std: "regeln", onClick: function () { $("rulesBox").hidden = false; } },
      { std: "lobby", sichtbar: function () { return kit.host; }, onClick: function () { act({ t: "lobby" }); } },
      { std: "verlassen", onClick: function () {
        BFMenu.frage(tr("menu.leaveAsk", null, "Spiel wirklich verlassen? Die Partie läuft ohne dich weiter."), { gefahr: true })
          .then(function (ok) { if (ok) leaveRoom(); });
      } }
    ] });
  }
  window.__brettBack = {
    atTop: function () { return !inRoom() && menu.ansicht() === "start"; },
    up: function () {
      if (BFMenu.offen()) { BFMenu.schliesseAlle(); return; }
      var ph = S().phase || "lobby";
      if (inRoom() && ph !== "lobby" && ph !== "over" && ph !== "menu") { spielmenue(); return; }
      if (inRoom()) leaveRoom(); else menu.zeige("start");
    }
  };

  // Geteilte Klänge (assets/sounds/sound.js): nur "draw" und "victory" vorhanden.
  function sfx(name) {
    var file = name === "card" ? "draw" : name === "victory" ? "victory" : null;
    try { if (file && window.BrettSounds) BrettSounds.play(file); } catch (e) {}
  }
  function toast(m) {
    var t = $("toast");
    t.textContent = m;
    t.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { t.classList.remove("show"); }, 2200);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c];
    });
  }

  // Für Tests in der Konsole.
  window.__durak = { kit: kit, commit: function (st) { commit(st); }, rules: { beats: beats, validAttack: validAttack, canTransfer: canTransfer } };
  render();
  // Wiedereinstieg nach Neuladen: war dieser Tab schon im Raum aus der Adresse,
  // gleich wieder hinein (sonst öffnet ?room= nur „Beitreten“ mit dem Code).
  var again = GameKit.letzterRaum && GameKit.letzterRaum("durak");
  if (again) connect(again);
  else window.addEventListener("brettspiele-auth-change", function nachAnmeldung() {
    window.removeEventListener("brettspiele-auth-change", nachAnmeldung);
    var r2 = !inRoom() && GameKit.letzterRaum("durak");
    if (r2) connect(r2);
  });
})();
