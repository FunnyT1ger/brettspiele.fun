/* Hellhound — Lobby, Netz und Bedienung.
 *
 * Regeln: engine.js (window.HHEngine) — reine Logik, in Node simulierbar.
 * Karten: cards.js (Mechanik) + cards/<lang>.js (Texte).
 * Netz: assets/gamekit.js. Den Spielstand ändert NUR der Host (kit.setState);
 *   alle Züge — auch die eigenen des Hosts — laufen durch applyOp(op, fromId),
 *   damit nach einer Host-Weitergabe derselbe Code weiterläuft. Bots und
 *   abwesende Spieler steuert der jeweilige Host (hostLoop).
 *   Bekannte Grenze (wie bei Durak): der Snapshot enthält alle Handkarten.
 * 3D: render3d.js (ES-Modul) stellt window.HH3D bereit, meldet "hh3d-ready";
 *   Tipp auf einen Hund → Ereignis "hh3d-hound" {seat}.
 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var E = window.HHEngine, CARDS = window.HH_CARDS;
  var I18N = window.BFI18N || null;
  function tr(key, vars, fallback) {
    var v = I18N ? I18N.t(key, vars || {}, fallback || "") : "";
    if (!v || v === key) {
      v = fallback || key;
      if (vars) v = String(v).replace(/\{(\w+)\}/g, function (_, k) { return vars[k] != null ? vars[k] : ""; });
    }
    return v;
  }
  function lang() { return document.documentElement.dataset.language || document.documentElement.lang || "de"; }
  function ctext(id) {
    var T = window.HH_TEXT || {};
    // Fehlt eine Sprache, lieber Englisch als Deutsch (außer für Deutsch selbst).
    return (T[lang()] && T[lang()][id]) || (T.en && T.en[id]) || (T.de && T.de[id]) || { n: id };
  }
  function cname(id) { return ctext(id).n; }
  var FIELDS = ["glut", "biss", "stur", "rudel"];
  var ICON = { glut: "🔥", biss: "🦷", stur: "🐾", rudel: "🌑" };
  function fieldName(f) { return tr("hh.f." + f, null, { glut: "Glut", biss: "Biss", stur: "Sturkopf", rudel: "Rudel" }[f]); }
  function typeName(t) { return tr("hh.type." + t, null, { dressur: "Dressur", trick: "Trick", knurren: "Knurren" }[t]); }
  function phaseName(p) { return tr("hh.phase." + p, null, { 1: "Welpe", 2: "Junghund", 3: "Höllenhund" }[p]); }

  // ===== Figuren, Stühle, Hunde =====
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
  var CHAR_NAMES = { zauberer: "Zauberer", roboter: "Roboter", pirat: "Pirat", astronaut: "Astronautin", koch: "Koch",
    ninja: "Ninja", wikinger: "Wikinger", ritter: "Ritter", cowgirl: "Cowgirl", alien: "Alien", detektiv: "Detektiv",
    taucher: "Taucher", koenigin: "Königin", rockstar: "Rockstar", feuerwehr: "Feuerwehrfrau", yeti: "Yeti",
    pharao: "Pharao", pilot: "Pilotin", vampir: "Vampir", superheldin: "Superheldin" };
  function charById(id) { for (var i = 0; i < CHARACTERS.length; i++) if (CHARACTERS[i].id === id) return CHARACTERS[i]; return null; }
  function charName(id) { return id ? tr("hh.char." + id, null, CHAR_NAMES[id] || id) : "?"; }
  function houndById(id) { for (var i = 0; i < CARDS.hounds.length; i++) if (CARDS.hounds[i].id === id) return CARDS.hounds[i]; return null; }
  var DOG_NAMES = ["Krümel", "Satansbraten", "Luzi", "Pfötchen", "Brutus", "Schnuffel", "Inferno", "Mausi", "Asche",
    "Zerbi", "Wuffi", "Funke", "Bello", "Teufelchen", "Glutbert", "Sir Sabber", "Prinzessin", "Fiffi", "Kokelino", "Wauzi"];
  function randomDogName() { return DOG_NAMES[Math.floor(Math.random() * DOG_NAMES.length)]; }

  // ===== Netz =====
  // Wie Durak (BFRaum-Ablauf): erst Hauptmenü → „Spiel erstellen“ oder „Beitreten“,
  // erst dann verbinden. Bis dahin ist `kit` ein Platzhalter ohne Verbindung.
  var lastPlayers = [];
  var NOKIT = { me: { id: "", name: "" }, room: "", host: false, connected: false, public: false, state: { phase: "menu" },
    send: function () { return false; }, setState: function () {}, setName: function () {}, setPublic: function () {},
    leave: function () {}, inviteLink: function () { return ""; }, players: function () { return []; } };
  var kit = NOKIT;
  function inRoom() { return kit !== NOKIT; }
  function connect(room) {
    if (inRoom()) { try { kit.leave(); } catch (e) {} }
    lastPlayers = []; lobbyShown = undefined;
    kit = GameKit.start(kitOptions(room));
    try {
      var u = new URL(location.href);
      if (u.searchParams.get("room") !== kit.room) { u.searchParams.set("room", kit.room); history.replaceState(null, "", u); }
    } catch (e) {}
    render();
  }
  function leaveRoom() {
    if (inRoom()) { try { kit.leave(); } catch (e) {} }
    kit = NOKIT; lastPlayers = []; lobbyShown = undefined;
    try { var u = new URL(location.href); u.searchParams.delete("room"); history.replaceState(null, "", u); } catch (e) {}
    render();
  }
  function kitOptions(room) { return {
    game: "hellhound",
    room: room,
    name: menu.wahl().name || undefined,
    initialState: { phase: "lobby" },
    onPlayers: function (list) { lastPlayers = list; if (kit && kit.host) hostSyncMembers(); render(); },
    onState: function () { render(); },
    onOp: function (op, from) { if (kit.host) applyOp(op, from); },
    onHost: function (info) {
      if (info.takeover && (S().phase || "lobby") !== "lobby") {
        toast(tr("hh.msg.takeover", null, "Der Gastgeber ist weg – du führst die Runde jetzt."));
        // Uhren der Geräte gehen unterschiedlich: Knurr-Fenster neu starten.
        var st = S();
        if (st.pending) { var s2 = clone(st); s2.pending.deadline = Date.now() + E.windowMs(s2); s2.pending.opened = Date.now(); commit(s2); }
      }
      if (kit.host) hostSyncMembers();
      render();
    },
    onConnection: function () { render(); }
  }; }
  function act(op) {
    if (kit.host) applyOp(op, kit.me.id);
    else if (!kit.send(op)) toast(tr("hh.msg.offline", null, "Keine Verbindung."));
  }
  function S() { return kit.state || {}; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function commit(st) { kit.setState(st); }

  // ===== Lobby (Host) =====
  var me = { character: null, hound: null, dog: "" };
  try { var saved = JSON.parse(localStorage.getItem("hellhound.me") || "{}"); me.character = saved.character; me.hound = saved.hound; me.dog = saved.dog || ""; } catch (e) {}
  // Lobby-Oberfläche: gemeinsame Menü-Bibliothek (assets/menu/). GameKit öffnet beim
  // Laden sofort einen Raum, also gleich die Lobby. Hellhound-eigen: die Hundewahl
  // (#houndBox) als eigener Baustein; Figur/Name/Bots/Knurr-Zeit macht die Bibliothek.
  var menu = BFMenu.create($("lobby"), {
    rahmen: "karte",
    figur: true,
    bots: { min: 0, max: 5, wert: 2 },
    felder: [
      { id: "hund", typ: "eigen", label: { key: "hh.chooseHound", fallback: "Dein Höllenhund-Welpe" }, element: $("houndBox") },
      { id: "react", typ: "auswahl", label: { key: "hh.react", fallback: "Knurr-Zeit" },
        optionen: [3, 5, 8, 12, 20, 30].map(function (n) { return { wert: String(n), text: n + " s" }; }), wert: "5" }
    ],
    spiel: "hellhound",
    oeffentlich: true,
    name: function () { return GameKit.autoName("hellhound"); },
    on: {
      erstellen: function () { connect(GameKit.roomCode()); },
      beitreten: function (w) { connect(w.code); },
      aendern: function (w) {
        if (!inRoom()) return;
        if (w.name !== kit.me.name) kit.setName(w.name);
        if (w.figur && w.figur !== me.character) { me.character = w.figur; sendMe(); }
        if (kit.host) {
          var set = S().settings || defaultSettings();
          if (w.bots !== set.bots || +w.felder.react !== (set.react || 5) || JSON.stringify(w.botNamen || []) !== JSON.stringify(set.botNames || []))
            act({ t: "settings", bots: w.bots, react: +w.felder.react, botNames: w.botNamen || [] });
        } else {
          // „Bereit“ des Gasts (assets/menu): erst wenn alle bereit sind, kann der Host starten.
          var ichM = (S().members || []).filter(function (m) { return m.id === kit.me.id; })[0];
          if (ichM && !!w.bereit !== !!ichM.ready) act({ t: "ready", ready: !!w.bereit });
        }
      },
      start: function () { act({ t: "start" }); },
      verlassen: function () { leaveRoom(); }
    }
  });
  if (menu.wahl().figur) me.character = menu.wahl().figur;
  if (!charById(me.character)) me.character = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)].id;
  if (menu.wahl().name && menu.wahl().name !== kit.me.name) kit.setName(menu.wahl().name);
  if (!houndById(me.hound)) me.hound = CARDS.hounds[Math.floor(Math.random() * CARDS.hounds.length)].id;
  if (!me.dog) me.dog = randomDogName();
  function saveMe() { try { localStorage.setItem("hellhound.me", JSON.stringify(me)); } catch (e) {} }
  function defaultSettings() { return { bots: 2, react: 5, botNames: menu.wahl().botNamen }; }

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
        return { id: p.id, name: p.name,
          character: old.character || (p.me ? me.character : null),
          hound: old.hound || (p.me ? me.hound : null),
          dog: old.dog || (p.me ? me.dog : ""), ready: !!old.ready };
      });
      if (JSON.stringify(members) !== JSON.stringify(st.members || [])) { st.members = members; changed = true; }
    } else if (st.seats) {
      var present = {};
      lastPlayers.forEach(function (p) { present[p.id] = p; });
      st.seats.forEach(function (seat) {
        if (seat.bot) return;
        var here = !!present[seat.id];
        if (!here) {
          var back = lastPlayers.filter(function (p) { return p.name === seat.name && !st.seats.some(function (s2) { return s2.id === p.id; }); })[0];
          if (back) { seat.id = back.id; here = true; changed = true; }
        }
        if (seat.away === here) { seat.away = !here; changed = true; }
      });
    }
    if (changed || !kit.state.phase) commit(st);
  }
  function opPick(st, from, op) {
    if (st.phase !== "lobby") return false;
    var m = (st.members || []).filter(function (x) { return x.id === from; })[0];
    if (!m) return false;
    if (op.character && charById(op.character)) m.character = op.character;
    if (op.hound && houndById(op.hound)) m.hound = op.hound;
    if (typeof op.dog === "string") m.dog = op.dog.trim().slice(0, 16);
    return true;
  }
  function startGame(st) {
    var members = (st.members || []).slice(0, E.MAX_PLAYERS);
    var bots = Math.max(0, Math.min(E.MAX_PLAYERS - members.length, (st.settings && st.settings.bots) | 0));
    if (members.length + bots < 2) bots = 2 - members.length;
    var usedC = {}, usedH = {};
    var players = members.map(function (m) {
      var ch = m.character && !usedC[m.character] ? m.character : CHARACTERS.filter(function (c) { return !usedC[c.id]; })[0].id;
      usedC[ch] = true;
      var h = m.hound && !usedH[m.hound] ? m.hound : CARDS.hounds.filter(function (x) { return !usedH[x.id]; })[0].id;
      usedH[h] = true;
      return { id: m.id, name: m.name, bot: false, character: ch, chair: CHAR_DEFAULT_SEAT[ch], hound: h, dog: m.dog || cname(h) };
    });
    var freeC = CHARACTERS.filter(function (c) { return !usedC[c.id]; });
    var freeH = CARDS.hounds.filter(function (x) { return !usedH[x.id]; });
    var names = DOG_NAMES.slice().sort(function () { return Math.random() - 0.5; });
    for (var i = 0; i < bots; i++) {
      var pc = freeC.splice(Math.floor(Math.random() * freeC.length), 1)[0];
      var ph = freeH.splice(Math.floor(Math.random() * freeH.length), 1)[0];
      var eigen = st.settings && st.settings.botNames && st.settings.botNames[i];
      players.push({ id: "bot-" + i + "-" + Date.now().toString(36), name: eigen ? String(eigen).slice(0, 24) : charName(pc.id) + " 🤖", bot: true,
        character: pc.id, chair: CHAR_DEFAULT_SEAT[pc.id], hound: ph.id, dog: names[i] });
    }
    for (var k = players.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)); var t = players[k]; players[k] = players[j]; players[j] = t; }
    var g = E.newGame(players, st.settings || defaultSettings(), Date.now());
    g.games = (st.games || 0) + 1;
    return g;
  }

  function applyOp(op, from) {
    if (!op || !op.t) return;
    var st = clone(S());
    var ok = false;
    if (op.t === "pick") ok = opPick(st, from, op);
    else if (op.t === "settings" && from === kit.me.id && st.phase === "lobby") {
      st.settings = st.settings || defaultSettings();
      if (op.bots != null) st.settings.bots = Math.max(0, Math.min(5, op.bots | 0));
      if (op.react != null) st.settings.react = Math.max(2, Math.min(30, op.react | 0));
      if (Array.isArray(op.botNames)) st.settings.botNames = op.botNames.slice(0, 5).map(function (n) { return String(n || "").slice(0, 24); });
      ok = true;
    } else if (op.t === "ready" && st.phase === "lobby") {
      var rm = (st.members || []).filter(function (x) { return x.id === from; })[0];
      if (rm && !!rm.ready !== !!op.ready) { rm.ready = !!op.ready; ok = true; }
    } else if (op.t === "start" && from === kit.me.id && st.phase === "lobby") {
      // Alle Gäste müssen „Bereit“ gedrückt haben (der Host zählt als bereit).
      if ((st.members || []).some(function (m) { return m.id !== kit.me.id && !m.ready; })) { toast(tr("menu.notAllReady", null, "Noch nicht alle sind bereit.")); return; }
      st = startGame(st); ok = true;
    }
    else if (op.t === "lobby" && from === kit.me.id) {
      var keep = {};
      (st.members || []).forEach(function (m) { keep[m.id] = m; });
      (st.seats || []).forEach(function (s) { if (!s.bot) keep[s.id] = { character: s.character, hound: s.hound, dog: s.dog }; });
      st = { phase: "lobby", settings: st.settings || defaultSettings(), games: st.games || 0,
        members: lastPlayers.map(function (p) {
          var k = keep[p.id] || {};
          return { id: p.id, name: p.name, character: k.character || (p.me ? me.character : null), hound: k.hound || (p.me ? me.hound : null), dog: k.dog || (p.me ? me.dog : "") };
        }) };
      ok = true;
    } else if (op.t === "again" && from === kit.me.id && st.phase === "over") {
      var settings = st.settings;
      var players = st.seats.map(function (s) { return { id: s.id, name: s.name, bot: s.bot, character: s.character, chair: s.chair, hound: s.hound, dog: s.dog }; });
      var games = st.games || 0;
      st = E.newGame(players, settings, Date.now());
      st.games = games + 1;
      ok = true;
    } else if (op.t === "ready" && st.phase === "interlude") {
      // Zwischen den Phasen bestätigt jeder selbst; weiter geht es, wenn alle Anwesenden bereit sind.
      var ri = seatOf(st, from);
      if (ri < 0 || (st.ready && st.ready[ri])) return;
      st.ready = st.ready || {};
      st.ready[ri] = true;
      if (!waitingFor(st).length) { st.ready = null; E.apply(st, 0, { t: "next" }, Date.now()); }
      ok = true;
    } else if (op.t === "next") {
      if (from !== kit.me.id) return;
      st.ready = null;
      ok = E.apply(st, 0, op, Date.now());
    } else if (st.phase === "play") {
      var i = seatOf(st, from, op.seat);
      if (i < 0) return;
      var clean = {};
      for (var key in op) if (key !== "seat") clean[key] = op[key];
      ok = E.apply(st, i, clean, Date.now());
    }
    if (ok) { st.lastAct = Date.now(); commit(st); }
  }
  function seatOf(st, from, seatHint) {
    if (from === kit.me.id && seatHint != null) {
      var s = st.seats[seatHint];
      if (s && (s.bot || s.away || s.id === from)) return seatHint;
    }
    for (var i = 0; i < (st.seats || []).length; i++) if (st.seats[i].id === from) return i;
    return -1;
  }

  // ===== Host-Takt: Knurr-Fenster schließen, Bots ziehen lassen =====
  var botReady = {}, botPendSig = "", nextBotAt = 0, interAt = 0;
  function controlled(s) { return s.bot || s.away; }
  // Wer zwischen den Phasen noch nicht „Bereit“ gedrückt hat (Bots und Abwesende zählen nicht).
  function waitingFor(st) {
    var out = [];
    (st.seats || []).forEach(function (s, i) { if (!controlled(s) && !(st.ready && st.ready[i])) out.push(i); });
    return out;
  }
  function hostLoop() {
    if (!kit.host) return;
    var st = S(), now = Date.now();
    if (st.phase === "interlude") {
      // Alle bereit (oder die Nicht-Bereiten sind inzwischen weg)? Notbremse nach 2 Minuten.
      if (!interAt) interAt = now + 120000;
      if (!waitingFor(st).length || now >= interAt) { interAt = 0; applyOp({ t: "next" }, kit.me.id); }
      return;
    }
    interAt = 0;
    if (st.phase !== "play") return;
    if (st.reveal) {
      // Knurr-Ergebnis: warten, bis alle Menschen „Weiter“ gedrückt haben (Abwesende zählen nicht). Notbremse 60 s.
      var rsig = JSON.stringify(st.reveal.items.map(function (it) { return it.c; }));
      if (rsig !== hostLoop.revealSig) { hostLoop.revealSig = rsig; hostLoop.revealAt = now; }
      if (E.revealDone(st) || now - hostLoop.revealAt > 60000) { var cr = clone(st); cr.reveal = null; cr.lastAct = now; commit(cr); }
      return;
    }
    if (st.pending) {
      var c = clone(st);
      if (E.tick(c, now)) { commit(c); return; }
      var items = st.pending.items, top = items[items.length - 1];
      var sig = items.length + ":" + top.c;
      if (sig !== botPendSig) {
        botPendSig = sig; botReady = {};
        st.seats.forEach(function (s, i) { botReady[i] = now + (s.away ? 150 : 500 + Math.random() * 1300); });
      }
      for (var i = 0; i < st.seats.length; i++) {
        var s = st.seats[i];
        if (!controlled(s) || i === top.seat || st.pending.passed[i] || now < botReady[i]) continue;
        var op = s.away ? { t: "pass" } : E.botOp(clone(st), i, now);
        if (op) { op.seat = i; applyOp(op, kit.me.id); return; }
      }
      return;
    }
    if (now < nextBotAt) return;
    var seat = -1;
    if (st.asks) {
      // Wer 40 s nicht antwortet, bekommt die Antwort vom Bot (sonst hängt die Runde).
      var askSig = JSON.stringify(st.asks.map(function (q) { return [q.seat, q.kind, q.done]; }));
      if (askSig !== hostLoop.askSig) { hostLoop.askSig = askSig; hostLoop.askAt = now; }
      var slow = now - hostLoop.askAt > 40000;
      st.asks.forEach(function (q) { if (!q.done && seat < 0 && (controlled(st.seats[q.seat]) || slow)) seat = q.seat; });
    } else if (st.turn && !st.turn.done && controlled(st.seats[st.turn.seat])) seat = st.turn.seat;
    if (seat < 0) return;
    if (now - (st.lastAct || 0) < 650) return;
    var bop = E.botOp(clone(st), seat, now);
    nextBotAt = now + 600 + Math.random() * 500;
    if (!bop) return;
    if (controlled(st.seats[seat])) { bop.seat = seat; applyOp(bop, kit.me.id); }
    else { var c2 = clone(st); if (E.apply(c2, seat, bop, now)) { c2.lastAct = now; commit(c2); } }
  }
  setInterval(hostLoop, 200);

  // ===== Oberfläche: Zustand =====
  var selected = null;       // gewählte Handkarte (id)
  var aim = null;            // laufende Zielauswahl {mode, card, steps, k, p, pick}
  var askSel = null;         // Auswahl in einer Rückfrage {own:[], take:[], from}
  var mySeatIdx = -1;
  var viewCard = null;       // nur ansehen (Fundstück, fremde Karte)
  var viewHound = -1;        // Stapel eines Hundes ansehen (Sitzindex)
  var pendLocal = { sig: "", at: 0, autoPassed: false };
  var Z = null;              // Drag & Drop aus der Hand (BFKartenZiehen), siehe unten

  function mySeat(st) {
    if (!st.seats) return -1;
    for (var i = 0; i < st.seats.length; i++) if (st.seats[i].id === kit.me.id) return i;
    return -1;
  }
  function myHand(st) { var s = st.seats && st.seats[mySeatIdx]; return s ? s.hand : []; }

  function render() {
    var st = S();
    var phase = st.phase || "lobby";
    document.body.dataset.phase = phase;
    mySeatIdx = mySeat(st);
    if (phase !== "play") { aim = null; askSel = null; }
    renderLobby(st);
    renderPlay(st);
    renderScores(st);
    turnPop(st);
    sync3d(st);
  }

  // ----- Lobby -----
  var lobbyShown;
  function renderLobby(st) {
    var inLobby = inRoom() && (st.phase || "lobby") === "lobby";
    var ansicht = !inRoom() ? "start" : inLobby ? "lobby" : null;
    if (ansicht !== lobbyShown) {
      lobbyShown = ansicht;
      // Ohne Raum: Hauptmenü (aber „Beitreten“ nicht wegklicken, falls man gerade dort ist).
      if (ansicht !== "start" || menu.ansicht() !== "beitreten") menu.zeige(ansicht);
    }
    if (!inLobby) return;
    var members = st.members || lastPlayers.map(function (p) { return { id: p.id, name: p.name, character: p.me ? me.character : null, hound: p.me ? me.hound : null, dog: p.me ? me.dog : "" }; });
    var mine = members.filter(function (m) { return m.id === kit.me.id; })[0];
    var set = st.settings || defaultSettings();
    var maxBots = Math.max(0, E.MAX_PLAYERS - members.length);
    var total = members.length + Math.min(set.bots, maxBots);
    menu.lobby({
      raum: kit.room,
      link: kit.inviteLink(),
      istHost: kit.host,
      bots: Math.min(set.bots, maxBots), botNamen: set.botNames,
      felder: { react: String(set.react || 5) },
      hinweis: !kit.connected ? tr("hh.msg.connecting", null, "verbinde …")
        : kit.host ? (total < 2 ? tr("hh.lobby.needMore", null, "Mindestens 2 Spieler – lade jemanden ein oder nimm Bots dazu.") : tr("hh.lobby.ready", { n: total }, "{n} Hunde am Tisch.")) : "",
      spieler: members.map(function (m) {
        return { id: m.id, name: m.name, zusatz: m.dog ? "& " + m.dog : "", figur: m.character, ich: m.id === kit.me.id,
          host: lastPlayers.some(function (p) { return p.id === m.id && p.host; }), bereit: !!m.ready };
      })
    });
    var takenH = {}, takenC = {};
    members.forEach(function (m) { if (m.id !== kit.me.id) { if (m.hound) takenH[m.hound] = true; if (m.character) takenC[m.character] = true; } });
    $("houndGrid").innerHTML = CARDS.hounds.map(function (h) {
      return "<button type='button' class='hound" + (h.id === me.hound ? " on" : "") + (takenH[h.id] ? " taken" : "") +
        "' data-hound='" + h.id + "'><i class='dot' style='background:" + h.color + "'></i><small>" + esc(cname(h.id)) + "</small></button>";
    }).join("");
    $("houndDesc").textContent = ctext(me.hound).d || "";
    if (document.activeElement !== $("dogInput")) $("dogInput").value = me.dog;
    if (mine && kit.connected && (mine.character !== me.character || mine.hound !== me.hound || mine.dog !== me.dog)) {
      if (kit.host) { var s2 = clone(st); if (opPick(s2, kit.me.id, me)) commit(s2); }
      else if (!renderLobby.at || Date.now() - renderLobby.at > 2000) { renderLobby.at = Date.now(); kit.send({ t: "pick", character: me.character, hound: me.hound, dog: me.dog }); }
    }
  }

  // ----- Spiel -----
  function legalTargets(st, id) {
    var c = E.card(id), out = [];
    if (!c || c.type !== "dressur" || !E.isMyTurn(st, mySeatIdx) || st.turn.dressurLeft <= 0) return out;
    st.seats.forEach(function (_, t) { if (E.canDressurOn(st, mySeatIdx, t, true)) out.push(t); });
    return out;
  }
  function canTrick(st, id) {
    var c = E.card(id);
    return c && c.type === "trick" && E.isMyTurn(st, mySeatIdx) && !st.turn.trick && (st.noTricks == null || st.noTricks === mySeatIdx);
  }
  function canKnurr(st, id) { return mySeatIdx >= 0 && E.knurrApplicable(st, mySeatIdx, id); }

  function renderPlay(st) {
    var hud = $("hud");
    hud.hidden = st.phase !== "play" && st.phase !== "interlude" && st.phase !== "over";
    if (hud.hidden) { selected = null; return; }
    var hand = myHand(st);
    if (selected && hand.indexOf(selected) < 0) selected = null;
    if (aim && (!st.seats || (aim.mode === "play" && !E.isMyTurn(st, mySeatIdx)) || (aim.mode === "knurr" && !st.pending) || hand.indexOf(aim.card) < 0)) aim = null;
    $("phaseOut").textContent = st.stage ? phaseName(st.stage) + " · " + tr("hh.roundOf", { r: Math.min(st.round, 4), n: 4 }, "Runde {r}/{n}") : "—";
    $("deckOut").textContent = (st.deck || []).length;
    $("deckPill").classList.toggle("go", E.mustDraw(st, mySeatIdx));
    $("roundCardOut").textContent = st.roundCard ? cname(st.roundCard) : "—";
    renderHounds(st);
    renderLog(st);
    renderPending(st);
    renderAsk(st);
    renderHand(st);
    renderDetail(st);
    renderActions(st);
  }

  function houndTargetsForUI(st) {
    if (aim) return aimTargets(st);
    if (Z && Z.aktiv) return Z.aktiv.targets;
    if (selected) return legalTargets(st, selected);
    return [];
  }
  function renderHounds(st) {
    var targets = houndTargetsForUI(st);
    $("hounds").innerHTML = (st.seats || []).map(function (s, i) {
      var vis = E.visible(s.stack), tot = E.total(s.stack), h = houndById(s.hound);
      var cls = "hchip" + (st.turn && st.turn.seat === i && st.phase === "play" ? " turn" : "") + (i === mySeatIdx ? " mine" : "") +
        (targets.indexOf(i) >= 0 ? " tgt" : "") + (Z && Z.aktiv && Z.aktiv.hover === i ? " hover" : "") + (s.away ? " away" : "");
      var prot = (st.prot || []).some(function (p) { return p.seat === i; });
      return "<button type='button' class='" + cls + "' data-seat='" + i + "'>" +
        "<span class='hn'><i class='dot' style='background:" + (h ? h.color : "#888") + "'></i>" + (prot ? "🛡 " : "") + esc(s.dog) + "</span>" +
        "<span class='ho'>" + esc(s.name) + (s.skip ? " ⏸" : "") + " · " + s.hand.length + "🂠</span>" +
        "<span class='hv'>" + FIELDS.map(function (f) {
          return "<b class='" + (vis[f] > 0 ? "pos" : vis[f] < 0 ? "neg" : "") + "' title='" + esc(fieldName(f)) + "'>" + ICON[f] + (vis[f] > 0 ? "+" : "") + vis[f] + "</b>";
        }).join("") + "</span>" +
        "<span class='ht " + (tot > 0 ? "pos" : tot < 0 ? "neg" : "") + "'>" + (tot > 0 ? "+" : "") + tot +
        (st.stage > 1 || st.phase !== "play" ? "<small> Σ" + (E.sumScores(s) + (st.phase === "play" ? tot : 0)) + "</small>" : "") + "</span></button>";
    }).join("");
  }
  function logText(l) {
    var v = {};
    for (var k in l.v) v[k] = l.v[k];
    if (v.card) v.card = "»" + cname(v.card) + "«";
    if (v.phase) v.phase = phaseName(v.phase);
    return tr(l.k, v, LOG_DE[l.k] || l.k);
  }
  var LOG_DE = {
    "hh.log.phase": "Phase {phase} beginnt – {name} fängt an.",
    "hh.log.round": "Runde {round}: neues Fundstück liegt aus.",
    "hh.log.skipped": "{name} setzt aus.",
    "hh.log.extraTurn": "{name} ist gleich noch mal dran.",
    "hh.log.phaseEnd": "Phase {phase} ist vorbei – abgerechnet wird.",
    "hh.log.knurr": "{name} knurrt: {card}",
    "hh.log.swap": "{name} tauscht und nimmt {card}.",
    "hh.log.endTurn": "{name} beendet den Zug.",
    "hh.log.dressur": "{name}: {card} → {dog}",
    "hh.log.trick": "{name} spielt den Trick {card}.",
    "hh.log.lands": "{card} sitzt bei {dog}.",
    "hh.log.cancelled": "{card} wurde weggeknurrt!"
  };
  function renderLog(st) {
    $("log").innerHTML = (st.log || []).slice(-4).map(function (l) { return "<li>" + esc(logText(l)) + "</li>"; }).join("");
  }

  function itemText(st, it) {
    var s = st.seats[it.seat];
    if (it.type === "dressur") return tr("hh.pend.dressur", { name: s.name, card: "»" + cname(it.c) + "«", dog: st.seats[it.target].dog }, "{name} spielt {card} auf {dog}");
    if (it.type === "trick") {
      var tg = it.p && typeof it.p.target === "number" ? " → " + st.seats[it.p.target].dog : "";
      return tr("hh.pend.trick", { name: s.name, card: "»" + cname(it.c) + "«" }, "{name} spielt den Trick {card}") + tg;
    }
    return tr("hh.pend.knurr", { name: s.name, card: "»" + cname(it.c) + "«" }, "{name} knurrt mit {card}");
  }
  // Was die oberste Karte im Knurr-Fenster bewirkt (Werte bzw. Regeltext + Ziel).
  function pendInfo(st, it) {
    var c = E.card(it.c), t = ctext(it.c), body = "";
    if (it.type === "dressur") {
      var s = st.seats[it.target], v = it.v || c.v;
      var before = E.total(s.stack), after = E.total(s.stack.concat([{ c: it.c, v: v }]));
      body = valuesHtml(v) + "<span class='pi-eff'>" + esc(tr("hh.pend.effect", { dog: s.dog, from: (before > 0 ? "+" : "") + before, to: (after > 0 ? "+" : "") + after },
        "{dog}: {from} → {to}")) + "</span>";
    } else {
      body = "<span class='pi-rule'>" + esc(t.t || "") + "</span>";
      if (it.p && typeof it.p.target === "number" && st.seats[it.p.target])
        body += "<span class='pi-eff'>" + esc(tr("hh.pend.target", { dog: st.seats[it.p.target].dog }, "Ziel: {dog}")) + "</span>";
    }
    return "<div class='pend-info " + c.type + "'><div class='pi-head'><b>" + esc(t.n) + "</b> <small>" + esc(typeName(c.type)) + "</small></div>" + body +
      (t.d ? "<i class='pi-joke'>" + esc(t.d) + "</i>" : "") + "</div>";
  }
  function renderReveal(st, bar) {
    var rv = st.reveal, items = rv.items;
    var lines = items.map(function (it, k) {
      var t = ctext(it.c), off = rv.active && rv.active[k] === false;
      return "<li class='" + (off ? "off" : "") + (it.type === "knurren" ? " kn" : "") + "'>" + esc(itemText(st, it)) +
        (it.type === "knurren" && t.t ? "<small>" + esc(t.t) + "</small>" : "") + "</li>";
    }).join("");
    var res = (rv.lines || []).map(function (l) { return "<li>" + esc(logText(l)) + "</li>"; }).join("");
    var me = mySeatIdx >= 0 ? st.seats[mySeatIdx] : null, mine = me && !me.bot && !me.away && !rv.ack[mySeatIdx];
    var waiting = st.seats.map(function (s, i) { return !s.bot && !s.away && !rv.ack[i] && i !== mySeatIdx ? s.name : null; }).filter(Boolean);
    bar.innerHTML = "<div class='pend-head'>🐺 " + esc(tr("hh.reveal.title", null, "Es wurde geknurrt!")) + "</div><ul class='rv-items'>" + lines + "</ul>" +
      (res ? "<ul class='rv-res'>" + res + "</ul>" : "") +
      (mine ? "<div class='row center'><button type='button' class='primary' data-act='ack'>" + esc(tr("hh.btn.ack", null, "Weiter")) + "</button></div>" : "") +
      (waiting.length ? "<p class='muted center'>" + esc(tr("hh.waitReady", { names: waiting.join(", ") }, "Warte auf: {names}")) + "</p>" : "");
  }
  function renderPending(st) {
    var bar = $("pendingBar"), pd = st.phase === "play" ? st.pending : null;
    var rv = st.phase === "play" && !pd && st.reveal;
    bar.hidden = !pd && !rv;
    bar.classList.toggle("reveal", !!rv);
    if (rv) { pendLocal.sig = ""; return renderReveal(st, bar); }
    if (!pd) { pendLocal.sig = ""; return; }
    var top = pd.items[pd.items.length - 1];
    var sig = pd.items.length + ":" + top.c;
    if (sig !== pendLocal.sig) { pendLocal = { sig: sig, at: Date.now(), autoPassed: false }; }
    var iPassed = mySeatIdx < 0 || !!pd.passed[mySeatIdx] || top.seat === mySeatIdx;
    var options = mySeatIdx >= 0 && !iPassed ? myHand(st).filter(function (id) { return canKnurr(st, id); }) : [];
    // Ohne passende Karte nach kurzer Zeit von selbst durchlassen (Fenster bleibt für alle gleich lang offen).
    if (!iPassed && !options.length && !pendLocal.autoPassed) {
      pendLocal.autoPassed = true;
      var mySig = sig;
      setTimeout(function () { var s2 = S(); if (s2.pending && pendLocal.sig === mySig && !s2.pending.passed[mySeatIdx]) act({ t: "pass" }); }, 500 + Math.random() * 1100);
    }
    var lines = pd.items.map(function (it, k) { return "<li class='" + (k === pd.items.length - 1 ? "top" : "") + "'>" + esc(itemText(st, it)) + "</li>"; }).join("");
    var info = pendInfo(st, top);
    var btns = "";
    if (!iPassed && options.length) {
      var sel = selected && options.indexOf(selected) >= 0;
      // Passende Knurren-Karten direkt im Fenster: antippen = auswählen, dann „Knurren“.
      btns = "<div class='kopts'>" + options.map(function (id) {
        var t = ctext(id);
        return "<button type='button' class='kopt" + (id === selected ? " sel" : "") + "' data-kcard='" + id + "'><b>🐺 " + esc(t.n) + "</b><span>" + esc(t.t || "") + "</span></button>";
      }).join("") + "</div>" + "<div class='row center'>" +
        (sel ? "<button type='button' class='warn' data-act='knurr'>" + esc(tr("hh.btn.knurr", { card: cname(selected) }, "Knurren: {card}")) + "</button>" :
          "<span class='muted'>" + esc(tr("hh.pend.pickKnurr", null, "Du kannst knurren: wähle oben eine Karte.")) + "</span>") +
        "<button type='button' data-act='pass'>" + esc(tr("hh.btn.pass", null, "Durchlassen")) + "</button></div>";
    } else if (!iPassed) btns = "<p class='muted center'>" + esc(tr("hh.pend.noKnurr", null, "Keine passende Knurren-Karte …")) + "</p>";
    else btns = "<p class='muted center'>" + esc(tr("hh.pend.waiting", null, "Die anderen dürfen noch knurren …")) + "</p>";
    var win = E.windowMs(st), left = Math.max(0, win - (Date.now() - pendLocal.at));
    bar.innerHTML = "<div class='pend-head'>🐺 " + esc(tr("hh.pend.title", null, "Knurr-Fenster")) + "</div><ul>" + lines + "</ul>" + info + btns +
      "<div class='timer'><i style='--w:" + (left / win * 100).toFixed(1) + "%;animation-duration:" + Math.round(left) + "ms'></i></div>";
  }

  // ----- Rückfragen (Karte abwerfen, abgeben, schnüffeln …) -----
  function renderAsk(st) {
    var box = $("askBox");
    var q = mySeatIdx >= 0 && st.phase === "play" ? E.myAsk(st, mySeatIdx) : null;
    var waiting = st.phase === "play" && st.asks && !q;
    box.hidden = !q && !waiting;
    if (!q) { askSel = null; }
    if (waiting) {
      var who = st.asks.filter(function (x) { return !x.done; }).map(function (x) { return st.seats[x.seat].name; });
      box.innerHTML = "<p class='center muted'>" + esc(tr("hh.ask.waiting", { names: who.join(", ") }, "Warte auf {names} …")) + "</p>";
      return;
    }
    if (!q) return;
    if (!askSel || askSel.key !== askKey(st, q)) askSel = { key: askKey(st, q), own: [], take: [], from: null };
    var hand = myHand(st), html = "", need = needCounts(st, q), ok = false;
    var title = {
      discard: tr("hh.ask.discard", { n: need.own }, "Wirf {n} Karte(n) ab – tippe sie in deiner Hand an."),
      give: q.data && q.data.to != null
        ? tr("hh.ask.giveTo", { n: need.own, name: st.seats[q.data.to].name }, "Gib {name} {n} Karte(n) – tippe sie in deiner Hand an.")
        : tr("hh.ask.pass", { n: need.own }, "Gib {n} Karte(n) an deinen Nachbarn weiter – tippe sie an."),
      giveBack: tr("hh.ask.giveBack", { n: need.own }, "Gib {n} Karte(n) zurück – je eine an jeden, der dir etwas gegeben hat."),
      peekTake: tr("hh.ask.peekTake", { name: st.seats[(q.data || {}).target] ? st.seats[q.data.target].name : "" }, "Nimm 1 Karte von {name} – und gib 1 deiner Karten zurück."),
      peekSwap: tr("hh.ask.peekSwap", { n: q.n, name: st.seats[(q.data || {}).target] ? st.seats[q.data.target].name : "" }, "Tausche bis zu {n} Karten mit {name}: oben wählen, was du nimmst, unten in deiner Hand, was du gibst."),
      peekAll: tr("hh.ask.peekAll", null, "Nimm dir 1 Karte aus einer fremden Hand."),
      fromDiscard: tr("hh.ask.fromDiscard", { n: q.n }, "Nimm {n} Karte(n) vom Ablagestapel."),
      forceDressur: tr("hh.ask.force", { dog: st.seats[(q.data || {}).hound] ? st.seats[q.data.hound].dog : "" }, "Du musst eine Dressur auf {dog} spielen – tippe sie in deiner Hand an.")
    }[q.kind] || "";
    html += "<p class='ask-title'>" + esc(title) + "</p>";
    var pool = [];
    if (q.kind === "peekTake" || q.kind === "peekSwap") pool = st.seats[q.data.target].hand.map(function (id) { return { id: id, from: q.data.target }; });
    if (q.kind === "peekAll") st.seats.forEach(function (s, i) { if (i !== mySeatIdx) s.hand.forEach(function (id) { pool.push({ id: id, from: i }); }); });
    if (q.kind === "fromDiscard") pool = (st.discard || []).slice().reverse().map(function (id) { return { id: id, from: -1 }; });
    if (pool.length) {
      html += "<div class='pool'>" + pool.map(function (x) {
        var on = askSel.take.indexOf(x.id) >= 0;
        return miniCard(x.id, "pick" + (on ? " sel" : ""), "data-take='" + x.id + "' data-from='" + x.from + "'", q.kind === "peekAll" ? st.seats[x.from].name : null);
      }).join("") + "</div>";
    }
    ok = askSel.own.length === need.own && (need.take < 0 ? askSel.take.length === askSel.own.length : askSel.take.length === need.take);
    if (q.kind === "peekSwap") ok = askSel.take.length <= q.n && askSel.take.length === askSel.own.length;
    if (q.kind === "forceDressur") ok = askSel.own.length === 1 && E.card(askSel.own[0]).type === "dressur";
    html += "<div class='row center'><button type='button' class='primary' data-act='answer'" + (ok ? "" : " disabled") + ">" + esc(tr("hh.btn.ok", null, "Bestätigen")) + "</button></div>";
    box.innerHTML = html;
    void hand;
  }
  function askKey(st, q) { return q.kind + ":" + st.asks.length + ":" + JSON.stringify(q.data || {}); }
  // Wie viele eigene Karten (own) und fremde Karten (take) muss ich wählen? take −1 = so viele wie own.
  function needCounts(st, q) {
    var hand = myHand(st);
    switch (q.kind) {
      case "discard": case "give": return { own: Math.min(q.n, hand.length), take: 0 };
      case "giveBack": return { own: Math.min(q.data.givers.length, hand.length), take: 0 };
      case "peekTake": return { own: hand.length ? 1 : 0, take: 1 };
      case "peekSwap": return { own: askSel ? askSel.take.length : 0, take: -1 };
      case "peekAll": return { own: 0, take: 1 };
      case "fromDiscard": return { own: 0, take: q.n };
      case "forceDressur": return { own: 1, take: 0 };
    }
    return { own: 0, take: 0 };
  }

  // ----- Hand und Kartendetails -----
  function valuesHtml(v) {
    return "<span class='vals'>" + FIELDS.map(function (f) {
      if (!(f in v)) return "<i class='free'>" + ICON[f] + "</i>";
      var x = v[f];
      return "<i class='" + (x > 0 ? "pos" : x < 0 ? "neg" : "zero") + "'>" + (x > 0 ? "+" : "") + x + "<small>" + ICON[f] + "</small></i>";
    }).join("") + "</span>";
  }
  function miniCard(id, cls, attrs, owner) {
    var c = E.card(id), t = ctext(id);
    return "<button type='button' class='mcard " + c.type + " " + (cls || "") + "' " + (attrs || "") + ">" +
      "<span class='mt'>" + esc(typeName(c.type)) + "</span><span class='mn'>" + esc(t.n) + "</span>" +
      (c.type === "dressur" ? valuesHtml(c.v) : "") + (owner ? "<span class='mo'>" + esc(owner) + "</span>" : "") + "</button>";
  }
  function renderHand(st) {
    var hand = myHand(st), q = mySeatIdx >= 0 ? E.myAsk(st, mySeatIdx) : null;
    var pend = st.phase === "play" && st.pending;
    $("hand").innerHTML = hand.map(function (id, k) {
      var c = E.card(id), t = ctext(id);
      var ok = false;
      if (q) ok = q.kind !== "forceDressur" || c.type === "dressur";
      else if (pend) ok = canKnurr(st, id);
      else if (aim && aim.steps[aim.k] === "ownCard") ok = id !== aim.card;
      else if (aim && aim.steps[aim.k] === "counterCard") ok = c.type === "dressur" && id !== aim.card;
      else ok = legalTargets(st, id).length > 0 || canTrick(st, id);
      var sel = q ? askSel && askSel.own.indexOf(id) >= 0 : id === selected || (aim && aim.card === id);
      return "<button type='button' class='hcard " + c.type + (ok ? " ok" : "") + (sel ? " sel" : "") + "' data-card='" + id +
        "' style='" + BFKartenZiehen.faecher(k, hand.length, { grad: 5, gesamt: 30, bogen: 1.2 }).stil + "'>" +
        "<span class='mt'>" + esc(typeName(c.type)) + "</span><span class='mn'>" + esc(t.n) + "</span>" +
        (c.type === "dressur" ? valuesHtml(c.v) : "<span class='mi'>" + (c.type === "trick" ? "✨" : "🐺") + "</span>") + "</button>";
    }).join("");
    $("hand").style.setProperty("--n", hand.length);
    if (Z) Z.nachRender();
    // Neue Karten fliegen vom Stapel (bzw. vom Fundstück) in die Hand.
    if (handPrev && handPrev.seat === mySeatIdx && st.phase === "play") {
      var fresh = hand.filter(function (id) { return handPrev.ids.indexOf(id) < 0 && !flying[id]; });
      var fromSwap = st.ev && st.ev.type === "swap" && st.ev.seat === mySeatIdx;
      fresh.forEach(function (id, k) { flyIn(id, k * 140, fromSwap); });
    }
    handPrev = { seat: mySeatIdx, ids: hand.slice() };
    Object.keys(flying).forEach(function (id) { var el = handEl(id); if (el) el.classList.add("incoming"); });
  }
  var handPrev = null, flying = {};
  function handEl(id) { return $("hand").querySelector(".hcard[data-card='" + id + "']"); }
  function flySource(fromSwap) {
    if (!fromSwap && !use2d() && window.HH3D && HH3D.deckScreen) { var d = HH3D.deckScreen(); if (d) return d; }
    var r = $(fromSwap ? "roundCardBtn" : "deckOut").getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  // Flug vom Stapel in die Hand: gemeinsame Bibliothek (assets/tisch3d/karten-anim.js).
  function flyIn(id, delay, fromSwap) {
    var el = handEl(id);
    if (!el || !el.animate || !window.BFKartenAnim) return;
    el.classList.add("incoming");
    flying[id] = true;
    BFKartenAnim.htmlFlug(el, flySource(fromSwap), {
      verzoegerung: delay,
      klasse: "flycard",
      ohneKlassen: ["sel", "ok", "incoming"],
      start: function () { sfx("card"); }
    }).then(function () {
      delete flying[id];
      var cur = handEl(id);
      if (cur) { cur.classList.remove("incoming"); cur.classList.add("landed"); setTimeout(function () { cur.classList.remove("landed"); }, 400); }
    });
  }
  function renderDetail(st) {
    // Im Knurr-Fenster steht die gewählte Knurren-Karte schon im Fenster selbst.
    var knurrSel = st.phase === "play" && st.pending && selected && E.card(selected).type === "knurren";
    var box = $("detail"), id = viewCard || (knurrSel ? null : selected) || (aim && aim.card);
    if (!id && viewHound >= 0 && st.seats && st.seats[viewHound]) return renderStack(st, box);
    viewHound = -1;
    box.hidden = !id;
    if (!id) return;
    var c = E.card(id), t = ctext(id);
    box.className = "detail " + c.type;
    box.innerHTML = "<button type='button' class='close' data-act='closeDetail' aria-label='×'>×</button>" +
      "<div class='dt'>" + esc(typeName(c.type)) + " · " + esc(phaseName(c.phase)) + (viewCard && viewCard === st.roundCard ? " · " + esc(tr("hh.roundCard", null, "Fundstück")) : "") + "</div>" +
      "<div class='dn'>" + esc(t.n) + "</div>" +
      (c.type === "dressur" ? valuesHtml(c.v) : "<div class='dr'>" + esc(t.t || "") + "</div>") +
      (t.d ? "<div class='dq'>" + esc(t.d) + "</div>" : "");
  }

  // Stapel eines Hundes: oberste Dressur groß, darunter die verdeckten (Werte wie sie wirken —
  // Knurren wie „Verkehrte Welt“ können sie gegenüber der gedruckten Karte verändert haben).
  function renderStack(st, box) {
    var s = st.seats[viewHound], stack = s.stack;
    box.hidden = false;
    box.className = "detail dressur stack";
    var html = "<button type='button' class='close' data-act='closeDetail' aria-label='×'>×</button>" +
      "<div class='dt'>" + esc(tr("hh.stack.title", { dog: s.dog, n: stack.length }, "{dog} – Stapel ({n})")) + "</div>";
    if (!stack.length) html += "<div class='dr'>" + esc(tr("hh.stack.empty", null, "Noch keine Dressur auf diesem Hund.")) + "</div>";
    else {
      var top = stack[stack.length - 1], t = ctext(top.c);
      html += "<div class='dsub'>" + esc(tr("hh.stack.top", null, "Oberste Karte")) + "</div>" +
        "<div class='dn'>" + esc(t.n) + "</div>" + valuesHtml(top.v) + (t.d ? "<div class='dq'>" + esc(t.d) + "</div>" : "");
      if (stack.length > 1) {
        html += "<div class='dsub'>" + esc(tr("hh.stack.below", null, "Darunter")) + "</div><ul class='layers'>" +
          stack.slice(0, -1).reverse().map(function (l) { return "<li><span>" + esc(cname(l.c)) + "</span>" + valuesHtml(l.v) + "</li>"; }).join("") + "</ul>";
      }
    }
    box.innerHTML = html;
  }

  // ----- Statuszeile und Knöpfe -----
  function renderActions(st) {
    var btns = [], status = "";
    var i = mySeatIdx, meS = st.seats && st.seats[i];
    if (st.phase !== "play") { $("statusOut").textContent = ""; $("actions").innerHTML = ""; return; }
    if (!meS) status = tr("hh.status.spectator", null, "Du schaust zu.");
    else if (aim) {
      status = aimPrompt(st);
      if (aim.steps[aim.k] === "fields") {
        FIELDS.forEach(function (f) {
          var on = aim.pick.indexOf(f) >= 0;
          btns.push(["field:" + f, ICON[f] + " " + fieldName(f), on ? "primary" : ""]);
        });
        if (aim.pick.length) btns.push(["aimNext", tr("hh.btn.done", null, "Fertig"), "primary"]);
      }
      if ((aim.steps[aim.k] === "targets" || aim.steps[aim.k] === "others") && aim.pick.length) btns.push(["aimNext", tr("hh.btn.done", null, "Fertig"), "primary"]);
      if (aim.steps[aim.k] === "counterCard") btns.push(["aimSkip", tr("hh.btn.skip", null, "Überspringen"), ""]);
      if (aim.steps[aim.k] === "layer") {
        meS.stack.forEach(function (l, k) { btns.push(["layer:" + k, cname(l.c), ""]); });
      }
      btns.push(["aimCancel", tr("hh.btn.cancel", null, "Abbrechen"), "ghost"]);
    } else if (st.pending || st.asks) {
      status = "";
    } else if (E.mustDraw(st, i)) {
      status = tr("hh.status.draw", null, "Du bist dran: Zieh zuerst eine Karte vom Stapel.");
      btns.push(["draw", "🂠 " + tr("hh.btn.draw", null, "Karte ziehen"), "primary"]);
    } else if (E.isMyTurn(st, i)) {
      var t = st.turn;
      var sel = selected ? E.card(selected) : null;
      if (sel && sel.type === "dressur" && t.dressurLeft > 0) status = tr("hh.status.pickHound", null, "Tippe auf einen Hund – oder zieh die Karte hin.");
      else if (sel && sel.type === "trick") status = canTrick(st, selected) ? tr("hh.status.trick", null, "Trick spielen?") : tr("hh.status.noTrick", null, "Diesen Zug kannst du keinen Trick mehr spielen.");
      else if (sel && sel.type === "knurren") status = tr("hh.status.knurrLater", null, "Knurren spielst du, wenn jemand anders eine Karte ausspielt.");
      else if (t.dressurLeft > 0 && E.hasLegalDressur(st, i)) status = tr("hh.status.yourTurn", null, "Du bist dran: Tauschen und Trick sind freiwillig – dann eine Dressur auf einen Hund.") + (st.round === 4 && !t.ownOk ? " " + tr("hh.status.last", null, "Letzte Runde: nicht auf den eigenen Hund!") : "");
      else status = tr("hh.status.noDressur", null, "Keine passende Dressur – beende deinen Zug.");
      if (sel && sel.type === "trick" && canTrick(st, selected)) btns.push(["trick", tr("hh.btn.trick", null, "Trick spielen"), "primary"]);
      if (sel && !t.swapped && st.roundCard) btns.push(["swap", tr("hh.btn.swap", null, "Gegen Fundstück tauschen"), ""]);
      if (!(t.dressurLeft > 0 && E.hasLegalDressur(st, i))) btns.push(["end", tr("hh.btn.end", null, "Zug beenden"), "warn"]);
    } else if (st.turn) {
      var ts = st.seats[st.turn.seat];
      status = tr("hh.status.waitTurn", { name: ts.name, dog: ts.dog }, "{name} ist dran (mit {dog}).");
    }
    $("statusOut").textContent = status;
    $("actions").innerHTML = btns.map(function (b) {
      return "<button type='button' class='" + b[2] + "' data-act='" + esc(b[0]) + "'>" + esc(b[1]) + "</button>";
    }).join("");
  }

  // ===== Zielauswahl für Tricks und besondere Knurren-Karten =====
  function stepsFor(mode, id, st) {
    var c = E.card(id);
    if (mode === "play") return E.fxNeeds(c.fx);
    var k = c.fx.k;
    if (k === "redirect") return ["rtarget"];
    if (k === "copy") { var top = st.pending.items[st.pending.items.length - 1]; return E.fxNeeds(E.card(top.c).fx); }
    if (k === "cancelCounter") return ["counterCard", "counterHound"];
    return [];
  }
  function fxOf(st) {
    if (aim.mode === "play") return E.card(aim.card).fx;
    var top = st.pending.items[st.pending.items.length - 1];
    return E.card(aim.card).fx.k === "copy" ? E.card(top.c).fx : E.card(aim.card).fx;
  }
  function startAim(mode, id) {
    var st = S();
    var steps = stepsFor(mode, id, st);
    aim = { mode: mode, card: id, steps: steps, k: 0, p: {}, pick: [] };
    if (!steps.length) return finishAim();
    selected = null;
    render();
  }
  function aimTargets(st) {
    if (!aim) return [];
    var step = aim.steps[aim.k], out = [], n = (st.seats || []).length, me = mySeatIdx, fx = fxOf(st);
    for (var i = 0; i < n; i++) {
      var s = st.seats[i];
      if (step === "hound") { if (fx.k === "removeTop" || fx.k === "flipHound" ? s.stack.length : true) out.push(i); }
      else if (step === "hound2") { if (i !== aim.p.target) out.push(i); }
      else if (step === "other") {
        if (i === me) continue;
        if ((fx.k === "stealTop") && !s.stack.length) continue;
        if ((fx.k === "peekTake" || fx.k === "peekSwap" || fx.k === "demandCard") && !s.hand.length) continue;
        out.push(i);
      } else if (step === "others") { if (i !== me && aim.pick.indexOf(i) < 0) out.push(i); }
      else if (step === "source") { if (s.stack.length) out.push(i); }
      else if (step === "targets") { if (i !== aim.p.source) out.push(i); }
      else if (step === "rtarget") {
        var top = st.pending.items[st.pending.items.length - 1];
        var cur = top.type === "dressur" ? top.target : (typeof top.p.target === "number" ? top.p.target : top.p.source);
        if (i !== cur) out.push(i);
      } else if (step === "counterHound") { if (E.canDressurOn(st, me, i, false)) out.push(i); }
    }
    return out;
  }
  function aimPrompt(st) {
    var step = aim.steps[aim.k], fx = fxOf(st), n = fx.n || 1;
    var P = {
      hound: tr("hh.aim.hound", null, "Wähle einen Hund."),
      hound2: tr("hh.aim.hound2", null, "Wähle den zweiten Hund."),
      other: tr("hh.aim.other", null, "Wähle einen Mitspieler (tippe seinen Hund an)."),
      others: tr("hh.aim.others", { n: n }, "Wähle bis zu {n} Mitspieler, dann „Fertig“."),
      fields: tr("hh.aim.fields", { n: n }, "Wähle bis zu {n} Wert(e), dann „Fertig“."),
      ownCard: tr("hh.aim.ownCard", null, "Welche deiner Karten gibst du her? Tippe sie an."),
      layer: tr("hh.aim.layer", null, "Welche Dressur deines Hundes schiebst du weg?"),
      source: tr("hh.aim.source", null, "Von welchem Hund nimmst du die oberste Dressur?"),
      targets: tr("hh.aim.targets", { n: n }, "Auf welche Hunde? Bis zu {n}, dann „Fertig“."),
      rtarget: tr("hh.aim.rtarget", null, "Wohin lenkst du die Karte um? Wähle einen Hund."),
      counterCard: tr("hh.aim.counterCard", null, "Gegenbiss: Wähle eine Dressur aus deiner Hand – oder überspringen."),
      counterHound: tr("hh.aim.counterHound", null, "Auf welchen Hund?")
    };
    return "»" + cname(aim.card) + "«: " + (P[step] || "");
  }
  function aimPickSeat(i) {
    var st = S(), step = aim.steps[aim.k];
    if (aimTargets(st).indexOf(i) < 0) { toast(tr("hh.msg.notThere", null, "Das geht hier nicht.")); return; }
    var n = fxOf(st).n || 1;
    if (step === "hound" && fxOf(st).k === "forcePlay") aim.p.hound = i;
    else if (step === "hound" || step === "other" || step === "rtarget") aim.p.target = i;
    else if (step === "hound2") aim.p.target2 = i;
    else if (step === "source") aim.p.source = i;
    else if (step === "counterHound") aim.p.target = i;
    else if (step === "targets" || step === "others") {
      aim.pick.push(i);
      if (aim.pick.length < n) { render(); return; }
    }
    aimNext();
  }
  function aimNext() {
    var step = aim.steps[aim.k];
    if (step === "fields") aim.p.fields = aim.pick.slice();
    if (step === "targets") aim.p.targets = aim.pick.slice();
    if (step === "others") aim.p.targets = aim.pick.slice();
    aim.pick = [];
    aim.k++;
    // forcePlay: Schritte other → hound (hound = Zielhund, target = Spieler)
    if (aim.k >= aim.steps.length) return finishAim();
    render();
  }
  function finishAim() {
    var a = aim;
    aim = null;
    var p = a.p;
    if (a.mode === "play") act({ t: "play", card: a.card, p: p });
    else act({ t: "knurr", card: a.card, p: p });
    selected = null;
    sfx("card");
    render();
  }

  // ===== Eingaben =====
  function onHoundTap(i) {
    var st = S();
    if (st.phase !== "play") return;
    if (aim) return aimPickSeat(i);
    if (selected && legalTargets(st, selected).indexOf(i) >= 0) {
      act({ t: "play", card: selected, target: i });
      selected = null; sfx("card"); render();
      return;
    }
    if (selected && E.card(selected).type === "dressur" && E.isMyTurn(st, mySeatIdx)) { toast(tr("hh.msg.notThere", null, "Das geht hier nicht.")); return; }
    // Sonst: Stapel dieses Hundes ansehen (nochmal tippen schließt).
    viewCard = null; selected = null;
    viewHound = viewHound === i ? -1 : i;
    render();
  }
  $("hounds").addEventListener("click", function (e) {
    var b = e.target.closest("[data-seat]");
    if (b) onHoundTap(+b.dataset.seat);
  });
  window.addEventListener("hh3d-hound", function (e) { onHoundTap(e.detail.seat); });

  $("hand").addEventListener("click", function (e) {
    var b = e.target.closest("[data-card]");
    if (!b) return;
    if (Z && Z.klickSperre()) return;   // Klick nach einem Drag ignorieren
    var st = S(), id = b.dataset.card;
    viewCard = null; viewHound = -1;
    var q = mySeatIdx >= 0 && st.phase === "play" ? E.myAsk(st, mySeatIdx) : null;
    if (q && askSel) {
      var need = needCounts(st, q), k = askSel.own.indexOf(id);
      if (k >= 0) askSel.own.splice(k, 1);
      else {
        if (q.kind === "forceDressur" && E.card(id).type !== "dressur") { toast(tr("hh.msg.needDressur", null, "Das muss eine Dressur sein.")); return; }
        var max = q.kind === "peekSwap" ? askSel.take.length : need.own;
        if (askSel.own.length >= max) askSel.own.shift();
        if (max > 0) askSel.own.push(id);
      }
      selected = id;
      render();
      return;
    }
    if (aim && aim.steps[aim.k] === "ownCard") {
      if (id === aim.card) return;
      aim.p.card = id; aimNext(); return;
    }
    if (aim && aim.steps[aim.k] === "counterCard") {
      if (E.card(id).type !== "dressur" || id === aim.card) { toast(tr("hh.msg.needDressur", null, "Das muss eine Dressur sein.")); return; }
      aim.p.card = id; aimNext(); return;
    }
    selected = selected === id ? null : id;
    render();
  });
  $("askBox").addEventListener("click", function (e) {
    var t = e.target.closest("[data-take]");
    var st = S(), q = mySeatIdx >= 0 ? E.myAsk(st, mySeatIdx) : null;
    if (t && q && askSel) {
      var id = t.dataset.take, from = +t.dataset.from;
      var k = askSel.take.indexOf(id);
      if (k >= 0) { askSel.take.splice(k, 1); }
      else {
        var max = q.kind === "peekSwap" ? q.n : needCounts(st, q).take;
        if (q.kind === "peekAll") { askSel.take = []; }
        if (askSel.take.length >= max) askSel.take.shift();
        askSel.take.push(id);
        askSel.from = from;
      }
      if (q.kind === "peekSwap") while (askSel.own.length > askSel.take.length) askSel.own.pop();
      viewCard = id;
      render();
      return;
    }
    var b = e.target.closest("[data-act]");
    if (b && b.dataset.act === "answer" && q && askSel) {
      var op = { t: "answer", cards: askSel.own.slice(), take: askSel.take.slice() };
      if (q.kind === "peekAll") op.from = askSel.from;
      act(op);
      askSel = null; selected = null; viewCard = null;
      sfx("card");
      render();
    }
  });
  $("pendingBar").addEventListener("click", function (e) {
    var k = e.target.closest("[data-kcard]");
    if (k) { selected = selected === k.dataset.kcard ? null : k.dataset.kcard; viewCard = null; viewHound = -1; return render(); }
    var b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "pass") { act({ t: "pass" }); pendLocal.autoPassed = true; render(); }
    if (b.dataset.act === "ack") { act({ t: "ack" }); render(); }
    if (b.dataset.act === "knurr" && selected) startAim("knurr", selected);
  });
  $("detail").addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]");
    if (b && b.dataset.act === "closeDetail") { viewCard = null; selected = null; viewHound = -1; render(); }
  });
  $("actions").addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]");
    if (!b) return;
    var a = b.dataset.act, st = S();
    if (a === "trick" && selected) return startAim("play", selected);
    if (a === "swap" && selected) { act({ t: "swap", card: selected }); selected = null; return render(); }
    if (a === "end") { act({ t: "end" }); selected = null; return render(); }
    if (a === "draw") return drawCard();
    if (a === "aimCancel") { aim = null; return render(); }
    if (a === "aimNext") return aimNext();
    if (a === "aimSkip") { aim.p = {}; aim.k = aim.steps.length; return finishAim(); }
    if (a.indexOf("field:") === 0 && aim) {
      var f = a.slice(6), n = fxOf(st).n || 1, k = aim.pick.indexOf(f);
      if (k >= 0) aim.pick.splice(k, 1); else { if (aim.pick.length >= n) aim.pick.shift(); aim.pick.push(f); }
      if (n === 1 && aim.pick.length === 1) return aimNext();
      return render();
    }
    if (a.indexOf("layer:") === 0 && aim) { aim.p.layer = +a.slice(6); return aimNext(); }
  });
  function drawCard() {
    if (!E.mustDraw(S(), mySeatIdx)) return;
    selected = null; aim = null;
    act({ t: "draw" });
    render();
  }
  $("deckPill").addEventListener("click", drawCard);
  window.addEventListener("hh3d-deck", drawCard);
  $("roundCardBtn").addEventListener("click", function () {
    var st = S();
    if (!st.roundCard) return;
    viewCard = viewCard === st.roundCard ? null : st.roundCard;
    viewHound = -1;
    render();
  });

  // ----- Drag & Drop für Dressuren (Maus und Finger) -----
  // Zeiger, Schwelle, Geist und Fingerversatz: ../../assets/tisch3d/karten-ziehen.js.
  var SNAP_PX = 70;
  Z = BFKartenZiehen.create({
    hand: $("hand"),
    fingerVersatz: 0.7, skala: 1.05,
    darf: function () {
      var st = S();
      return !aim && st.phase === "play" && mySeatIdx >= 0 && !E.myAsk(st, mySeatIdx);
    },
    start: function (d) {
      d.targets = legalTargets(S(), d.id);
      return d.targets.length > 0;
    },
    gestartet: function (d) { selected = d.id; render(); },
    bewegen: function (d, p) { return { hover: findHound(p.x, p.y, d.targets) }; },
    wechsel: function (d) {
      if (window.HH3D) HH3D.setHighlight({ targets: d.targets, hover: d.hover });
      renderHounds(S());
    },
    ablegen: function (d) {
      if (d.hover >= 0) { act({ t: "play", card: d.id, target: d.hover }); selected = null; sfx("card"); }
      render();
    },
    abbrechen: function () { render(); }
  });
  function findHound(x, y, only) {
    var best = BFKartenZiehen.naechstesElement(x, y, document.querySelectorAll("#hounds [data-seat]"),
      function (el) { return +el.dataset.seat; }, only, SNAP_PX);
    if (best < 0 && !use2d() && window.HH3D && HH3D.pickAt) best = HH3D.pickAt(x, y, only, SNAP_PX);
    return best;
  }
  function use2d() { return document.body.classList.contains("no3d") || document.body.classList.contains("view2d"); }

  // ----- Zugbeginn: kurz einblenden, wer dran ist -----
  var turnPopKey = null, lastTurnEv = "";
  function turnPop(st) {
    var t = st.phase === "play" && st.turn && !st.turn.skipped ? st.turn : null;
    if (!t) { turnPopKey = null; return; }
    if (st.reveal) return;   // erst zeigen, wenn das Knurr-Ergebnis weggeklickt ist
    // Neuer Zug = anderer Sitz/Runde/Phase oder neues "turn"-Ereignis (Extrazug desselben Spielers).
    if (st.ev && st.ev.type === "turn") lastTurnEv = st.ev.id;
    var key = st.stage + ":" + st.round + ":" + t.seat + ":" + lastTurnEv;
    if (key === turnPopKey) return;
    turnPopKey = key;
    var s = st.seats[t.seat], mine = t.seat === mySeatIdx, el = $("turnPop");
    el.innerHTML = mine
      ? "<b>" + esc(tr("hh.pop.you", null, "Du bist dran!")) + "</b><small>" + esc(s.dog) + "</small>"
      : "<b>" + esc(tr("hh.pop.turn", { name: s.name }, "{name} ist dran")) + "</b><small>" + esc(s.dog) + "</small>";
    el.className = "turn-pop" + (mine ? " mine" : "");
    void el.offsetWidth;   // Animation neu starten
    el.classList.add("go");
  }

  // ----- Punkte zwischen den Phasen und am Ende -----
  function renderScores(st) {
    var box = $("scoreBox");
    box.hidden = st.phase !== "interlude" && st.phase !== "over";
    if (box.hidden) return;
    var over = st.phase === "over";
    if (st.ev && renderScores.ev !== st.ev.id) {
      renderScores.ev = st.ev.id;
      if (over && st.winners && st.winners.indexOf(mySeatIdx) >= 0) sfx("victory");
    }
    var rows = st.seats.map(function (s, i) { return { s: s, i: i, sum: E.sumScores(s) }; })
      .sort(function (a, b) { return b.sum - a.sum; });
    if (over) {
      var w = st.winners.map(function (i) { return st.seats[i]; });
      $("scoreTitle").textContent = w.length === 1
        ? tr("hh.over.win", { name: w[0].name, dog: w[0].dog }, "🏆 {dog} von {name} ist der höllischste Hund!")
        : tr("hh.over.tie", null, "🏆 Gleichstand in der Hölle!");
      var last = rows[rows.length - 1];
      $("scoreSub").textContent = tr("hh.over.sweet", { dog: last.s.dog }, "Und {dog} ist leider ein Schoßhündchen geworden.");
    } else {
      $("scoreTitle").textContent = tr("hh.inter.title", { phase: phaseName(st.stage) }, "Phase {phase} ist vorbei!");
      $("scoreSub").textContent = tr("hh.inter.next", { phase: phaseName(st.stage + 1) }, "Gleich geht es weiter: Die Hunde wachsen zum {phase}.");
    }
    var head = "<tr><th></th>" + [1, 2, 3].map(function (p) { return "<th>" + esc(phaseName(p)) + "</th>"; }).join("") + "<th>Σ</th></tr>";
    $("scoreTable").innerHTML = head + rows.map(function (r) {
      var h = houndById(r.s.hound);
      return "<tr" + (r.i === mySeatIdx ? " class='me'" : "") + "><td><i class='dot' style='background:" + (h ? h.color : "#888") + "'></i>" + esc(r.s.dog) +
        " <small class='muted'>" + esc(r.s.name) + "</small></td>" +
        [0, 1, 2].map(function (k) { var v = r.s.scores[k]; return "<td>" + (v == null ? "–" : (v > 0 ? "+" : "") + v) + "</td>"; }).join("") +
        "<td><b>" + (r.sum > 0 ? "+" : "") + r.sum + "</b></td></tr>";
    }).join("");
    var waiting = over ? [] : waitingFor(st), iWait = waiting.indexOf(mySeatIdx) >= 0;
    $("nextBtn").hidden = over || !iWait;
    $("againBtn").hidden = !over || !kit.host;
    $("lobbyBtn").hidden = !over || !kit.host;
    if (over) { $("scoreWait").textContent = tr("hh.waitHost", null, "Warte auf den Gastgeber …"); $("scoreWait").hidden = kit.host; }
    else {
      var names = waiting.filter(function (i) { return i !== mySeatIdx; }).map(function (i) { return st.seats[i].name; });
      $("scoreWait").textContent = names.length ? tr("hh.waitReady", { names: names.join(", ") }, "Warte auf: {names}") : "";
      $("scoreWait").hidden = !names.length;
    }
  }

  // ----- 3D -----
  function sync3d(st) {
    var api = window.HH3D;
    if (!api || !api.ready) return;
    if (st.phase !== "play" && st.phase !== "interlude" && st.phase !== "over") {
      api.sync({ lobby: true, members: (st.members || []).map(function (m) {
        var h = houndById(m.hound);
        return { name: m.name, character: m.character, chair: CHAR_DEFAULT_SEAT[m.character], isMe: m.id === kit.me.id, dog: m.dog, hound: m.hound, color: h ? h.color : "#5a1c14" };
      }) });
      return;
    }
    var my = mySeatIdx < 0 ? 0 : mySeatIdx;
    api.sync({
      stage: st.stage,
      seats: st.seats.map(function (s, idx) {
        var h = houndById(s.hound);
        return { name: s.name, character: s.character, chair: s.chair, count: s.hand.length, isMe: idx === mySeatIdx,
          away: s.away, skip: s.skip, turn: st.phase === "play" && st.turn && st.turn.seat === idx,
          dog: s.dog, hound: s.hound, color: h ? h.color : "#5a1c14", total: E.total(s.stack), vals: E.visible(s.stack), sum: E.sumScores(s),
          winner: st.phase === "over" && st.winners && st.winners.indexOf(idx) >= 0,
          shield: (st.prot || []).some(function (p) { return p.seat === idx; }),
          layers: s.stack.map(function (l) { var x = 0; for (var f in l.v) x += l.v[f]; return { c: l.c, s: x }; }) };
      }),
      myIndex: my,
      deckCount: (st.deck || []).length,
      discardCount: (st.discard || []).length,
      roundCard: st.roundCard ? cardInfo(st.roundCard) : null,
      ev: st.ev || null
    });
    api.setHighlight({ targets: houndTargetsForUI(st), hover: Z && Z.aktiv ? Z.aktiv.hover : -1, deck: E.mustDraw(st, mySeatIdx) });
  }
  function cardInfo(id) {
    var c = E.card(id), t = ctext(id);
    return { id: id + ":" + lang(), type: c.type, typeLabel: typeName(c.type), name: t.n, v: c.v || null, text: t.t || "" };
  }
  window.addEventListener("hh3d-ready", function () { document.body.classList.remove("no3d"); render(); });

  // 2D/3D-Umschalter, pro Browser gemerkt.
  var view2d = false;
  try { view2d = localStorage.getItem("hellhound.view") === "2d"; } catch (e) {}
  function applyView() {
    document.body.classList.toggle("view2d", view2d);
    $("viewBtn").textContent = view2d ? "3D" : "2D";
    $("viewBtn").title = view2d ? tr("hh.view.to3d", null, "Zum 3D-Tisch wechseln") : tr("hh.view.to2d", null, "Zur 2D-Ansicht wechseln");
  }
  $("viewBtn").addEventListener("click", function () {
    view2d = !view2d;
    try { localStorage.setItem("hellhound.view", view2d ? "2d" : "3d"); } catch (e) {}
    applyView();
    render();
  });
  applyView();

  // ----- Lobby-Eingaben -----
  function sendMe() { saveMe(); renderLobby.at = Date.now(); act({ t: "pick", character: me.character, hound: me.hound, dog: me.dog }); render(); }
  $("houndGrid").addEventListener("click", function (e) {
    var b = e.target.closest("[data-hound]");
    if (b) { me.hound = b.dataset.hound; sendMe(); }
  });
  $("dogInput").addEventListener("change", function () { me.dog = this.value.trim().slice(0, 16) || randomDogName(); sendMe(); });
  $("dogRandom").addEventListener("click", function () { me.dog = randomDogName(); $("dogInput").value = me.dog; sendMe(); });
  $("nextBtn").addEventListener("click", function () { act({ t: "ready" }); });
  $("againBtn").addEventListener("click", function () { act({ t: "again" }); });
  $("lobbyBtn").addEventListener("click", function () { act({ t: "lobby" }); });
  $("rulesBtn").addEventListener("click", function () { $("rulesBox").hidden = !$("rulesBox").hidden; });

  // Vollbild wie bei Durak: gemeinsamer Schalter ../../assets/tisch3d/vollbild.js (BFVollbild).
  BFVollbild.init({ knoepfe: [$("fsBtn"), $("fsExit")] });
  $("rulesClose").addEventListener("click", function () { $("rulesBox").hidden = true; });
  window.addEventListener("brettspiele-language-change", function () { applyView(); render(); });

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

  window.__hellhound = { get kit() { return kit; }, E: E, state: S, act: act, me: function () { return mySeatIdx; } };
  render();
  // Wiedereinstieg nach Neuladen: war dieser Tab schon im Raum aus der Adresse, gleich wieder
  // hinein (sonst öffnet ?room= nur „Beitreten“ mit dem Code). Angemeldet auch nach Absturz.
  var again = GameKit.letzterRaum && GameKit.letzterRaum("hellhound");
  if (again) connect(again);
  else window.addEventListener("brettspiele-auth-change", function nachAnmeldung() {
    window.removeEventListener("brettspiele-auth-change", nachAnmeldung);
    var r2 = !inRoom() && GameKit.letzterRaum("hellhound");
    if (r2) connect(r2);
  });
})();
