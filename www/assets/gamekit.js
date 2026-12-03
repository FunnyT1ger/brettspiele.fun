/* GameKit — Grundfunktionen für Mehrspieler-Spiele auf brettspiele.fun.
 *
 * Warum es das gibt: Das Relay (relay.py) ist ein reiner Broadcast pro
 * `game:room` und kennt keinen Host, keine Spielerliste und keine Namen. Jedes
 * bestehende Spiel hat sich das deshalb selbst gebaut — mit dem Ergebnis, dass
 * es NIRGENDS eine Host-Weitergabe gibt: verlässt der Gastgeber die Runde,
 * steht sie. Dieses Modul erledigt das ein für alle Mal und wird neuen Spielen
 * automatisch mitgegeben (scaffold_new_game in codeterm.py).
 *
 * Was drin ist:
 *   · Raum anlegen/beitreten, Einladungslink, Raumcode aus der Adresszeile
 *   · Spielername automatisch (Konto → localStorage → „Spieler N")
 *   · Anwesenheitsliste mit Herzschlag, Ausscheiden nach Zeitablauf
 *   · HOST-WEITERGABE: fällt der Host aus, übernimmt deterministisch der
 *     nächste — ohne Server, ohne Absprache, ohne zwei Hosts
 *   · Spielstand verteilen und beim Beitreten/Übernehmen wiederherstellen
 *   · Automatischer Wiederaufbau der Verbindung
 *
 * Benutzung:
 *   const kit = GameKit.start({ game: "mein-spiel", onPlayers, onState });
 *   kit.setState({...})   // nur der Host; verteilt UND sichert serverseitig
 *   kit.send({t:"zug", ...})  // beliebiger Spieler
 *
 * Seit 2026-10-14 zusätzlich (rückwärtskompatibel):
 *   · Neuladen behält den Platz: die eigene ID wird je Tab und Raum in
 *     sessionStorage gemerkt (gleiche ID → gleicher Platz, gleiche Host-Reihenfolge).
 *   · Der Raumcode steht in der Adresszeile (?room=…), sodass Neuladen und
 *     Teilen funktionieren (abschaltbar mit opts.urlRoom: false).
 *   · kit.setPublic(true) listet den Raum in der Raumliste (/api/rooms).
 *   · GameKit.letzterRaum(game) → Raumcode, falls dieser Tab gerade in einem
 *     Raum war und die Adresse ihn noch trägt (zum automatischen Wiedereinstieg).
 *     Für Angemeldete zusätzlich nach einem Absturz: Raum + ID liegen 12 h lang
 *     an das Konto gebunden in localStorage; ein neuer Tab übernimmt die alte ID.
 * Fertiges Paket mit Menü + Lobby obendrauf: assets/menu/raum.js (BFRaum).
 *
 * Seit 2026-10-16: Leitung, Raumcodes (6 Zeichen), IDs und Wiedereinstieg
 * kommen aus assets/netz.js (BFNetz) — muss VOR gamekit.js geladen werden.
 */
(function (global) {
  "use strict";

  var HEARTBEAT_MS = 3000;    // wie oft „ich bin noch da"
  var PEER_TIMEOUT_MS = 9000; // ohne Lebenszeichen gilt ein Spieler als weg
  var HOST_GRACE_MS = 6000;   // so lange wird auf ein Lebenszeichen des Hosts gewartet
  var RECONNECT_MS = 1500;

  // BFNetz gehört VOR gamekit.js. Fehlt es (ältere Seiten, ältere Gerüste),
  // wird es direkt dahinter nachgeladen — document.write hält die Reihenfolge
  // ein, d. h. es steht bereit, bevor die nächsten Skripte der Seite laufen.
  if (!global.BFNetz && document.readyState === "loading" && document.currentScript) {
    var src = document.currentScript.src.replace(/gamekit\.js(\?.*)?$/, "netz.js$1");
    document.write('<script src="' + src + '"><\/script>');
  }
  var N = null;
  function net() {
    if (!N) N = global.BFNetz;
    if (!N) throw new Error("GameKit braucht assets/netz.js (BFNetz) — vor gamekit.js laden");
    return N;
  }

  function roomCode() { return net().neuerRaum(); }
  function readRoomFromUrl() { return net().raumAusAdresse(); }

  /* Name in dieser Reihenfolge: angemeldetes Konto → zuletzt benutzter Name →
     neutraler Platzhalter. Das Konto gewinnt, weil es der Name ist, unter dem
     einen die Mitspieler ohnehin kennen. */
  function autoName(gameId) {
    try {
      var st = global.BrettAuth && BrettAuth.getState && BrettAuth.getState();
      if (st && st.authenticated && st.user) {
        var n = String(st.user.displayName || st.user.username || "").trim();
        if (n) return n.slice(0, 24);
      }
    } catch (e) {}
    try {
      var saved = localStorage.getItem("gamekit." + gameId + ".name");
      if (saved && saved.trim()) return saved.trim().slice(0, 24);
    } catch (e) {}
    return "Spieler " + (1 + Math.floor(Math.random() * 89));
  }

  // Raum, in den dieser Tab zurück soll (Neuladen; angemeldet auch nach Absturz).
  function letzterRaum(gameId) {
    var d = net().wiedereinstieg(gameId);
    return d ? d.raum : "";
  }

  function start(opts) {
    net();
    opts = opts || {};
    var gameId = String(opts.game || "spiel");
    var room0 = N.norm(opts.room || readRoomFromUrl() || roomCode());
    var kit = {
      game: gameId,
      room: room0,
      me: { id: N.id(gameId, room0), name: opts.name || autoName(gameId), since: Date.now() },
      public: false,
      host: false,
      connected: false,
      state: opts.initialState || {},
      peers: {}   // id → {id, name, since, host, lastSeen}
    };
    var ws = null, hbTimer = null, lastHostSeen = 0, claimTimer = null;

    function emit(name, a, b) {
      var fn = opts["on" + name];
      if (typeof fn === "function") { try { fn(a, b); } catch (e) { console.error(e); } }
    }
    // Züge und Stände puffert die Leitung bei einem Abriss; Lebenszeichen nicht
    // (die würden sich sonst stapeln und beim Wiederverbinden alle auf einmal kommen).
    function send(obj, nurOnline) {
      if (!ws || (nurOnline && !ws.verbunden)) return false;
      obj.game = gameId; obj.room = kit.room; obj.from = kit.me.id;
      return ws.send(JSON.stringify(obj));
    }

    /* ── Anwesenheit ── */
    function alivePeers() {
      var now = Date.now(), out = [];
      Object.keys(kit.peers).forEach(function (id) {
        if (now - kit.peers[id].lastSeen <= PEER_TIMEOUT_MS) out.push(kit.peers[id]);
      });
      return out.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    }
    function players() {
      var mine = { id: kit.me.id, name: kit.me.name, since: kit.me.since, host: kit.host, me: true };
      var list = alivePeers().filter(function (p) { return p.id !== kit.me.id; })
                            .map(function (p) { return { id: p.id, name: p.name, since: p.since, host: !!p.host, me: false }; });
      list.push(mine);
      return list.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    }
    function announcePlayers() { emit("Players", players(), kit); }

    function hello(host) {
      var m = { type: "hello", name: kit.me.name, since: kit.me.since, host: host };
      if (host) { m.public = !!kit.public; m.hostName = kit.me.name; }   // Raumliste (/api/rooms)
      return m;
    }
    function heartbeat() {
      send(hello(kit.host), true);
      N.merke(gameId, { raum: kit.room, id: kit.me.id, name: kit.me.name });
      var now = Date.now();
      // Abgelaufene Mitspieler entfernen und die Runde darüber informieren.
      var before = alivePeers().length;
      Object.keys(kit.peers).forEach(function (id) {
        if (now - kit.peers[id].lastSeen > PEER_TIMEOUT_MS) delete kit.peers[id];
      });
      if (alivePeers().length !== before) announcePlayers();
      maybeClaimHost();
    }

    /* ── Host-Weitergabe ──
       Kein Server entscheidet das. Jeder Teilnehmer prüft: ist seit
       HOST_GRACE_MS ein Host zu sehen? Wenn nicht, übernimmt derjenige mit der
       KLEINSTEN ID unter den Anwesenden — die IDs beginnen mit dem
       Beitrittszeitpunkt, also übernimmt, wer am längsten dabei ist. Weil alle
       dieselbe Liste und dieselbe Regel haben, kommt genau einer zum Zug. */
    function maybeClaimHost() {
      if (kit.host) return;
      // Wer selbst keine Verbindung hat, hört den Host nur nicht — er ist nicht
      // weg. Ohne diese Sperre erklärt sich ein Gast im Funkloch zum Host und
      // verteilt nach dem Wiederverbinden seinen veralteten Stand an alle.
      if (!kit.connected || !ws || !ws.hostWahlErlaubt(HOST_GRACE_MS)) return;
      if (Date.now() - lastHostSeen < HOST_GRACE_MS) return;
      var candidates = alivePeers().map(function (p) { return p.id; }).concat([kit.me.id]).sort();
      if (candidates[0] !== kit.me.id) return;
      becomeHost(true);
    }
    function becomeHost(takeover) {
      if (kit.host) return;
      kit.host = true;
      lastHostSeen = Date.now();
      send(hello(true), true);
      // Der neue Host verteilt sofort den Stand, den er hat — sonst wäre für
      // Beitretende unklar, wer gerade die Wahrheit besitzt.
      if (kit.state && Object.keys(kit.state).length) pushState();
      announcePlayers();
      emit("Host", { takeover: !!takeover }, kit);
    }

    /* ── Spielstand ── */
    function pushState() {
      // type "state" mit snapshot: das Relay legt ihn ab und spielt ihn
      // Beitretenden von sich aus als "sessionState" wieder ein.
      send({ type: "state", snapshot: kit.state });
    }
    kit.setState = function (next) {
      kit.state = next || {};
      if (kit.host) pushState();
      emit("State", kit.state, { local: true, host: kit.host });
    };
    kit.send = function (op) {
      var m = { type: "op", op: op };
      send(m);
      return m;
    };
    kit.setName = function (name) {
      kit.me.name = String(name || "").trim().slice(0, 24) || kit.me.name;
      try { localStorage.setItem("gamekit." + gameId + ".name", kit.me.name); } catch (e) {}
      send(hello(kit.host), true);
      announcePlayers();
    };
    // Raum in der öffentlichen Raumliste zeigen (nur der Host meldet das).
    kit.setPublic = function (on) {
      kit.public = !!on;
      if (kit.host) send(hello(true), true);
    };
    kit.inviteLink = function () { return N.einladung(kit.room); };
    kit.players = players;

    /* ── Verbindung ── */
    function handle(msg) {
      if (!msg || msg.from === kit.me.id) return;   // eigene Nachrichten ignorieren
      if (msg.type === "sessionState" && msg.snapshot) {
        // Vom Server beim Beitreten: bisheriger Stand der Runde.
        kit.state = msg.snapshot;
        emit("State", kit.state, { local: false, restored: true });
        return;
      }
      if (msg.from) {
        var p = kit.peers[msg.from] || (kit.peers[msg.from] = { id: msg.from, name: "", since: 0, host: false });
        p.lastSeen = Date.now();
        if (msg.name) p.name = String(msg.name).slice(0, 24);
        if (msg.since) p.since = msg.since;
        if (msg.type === "hello") {
          var wasHost = p.host;
          p.host = !!msg.host;
          if (p.host) {
            lastHostSeen = Date.now();
            // Zwei Hosts können nur kurz gleichzeitig auftreten (Netzriss);
            // es gewinnt die kleinere ID, der andere tritt zurück.
            if (kit.host && msg.from < kit.me.id) {
              kit.host = false;
              emit("Host", { takeover: false, resigned: true }, kit);
            }
          }
          if (wasHost !== p.host) announcePlayers();
          else announcePlayers();
          return;
        }
      }
      if (msg.type === "bye") { delete kit.peers[msg.from]; announcePlayers(); return; }
      if (msg.type === "state" && msg.snapshot) {
        kit.state = msg.snapshot;
        emit("State", kit.state, { local: false, host: false });
        return;
      }
      if (msg.type === "op") { emit("Op", msg.op, msg.from); return; }
      emit("Message", msg, msg.from);
    }

    function connect() {
      // Die Leitung verbindet sich selbst neu (Backoff, „online“, Tab wieder
      // sichtbar, eingeschlafene Verbindung nach 15 s Stille — die eigenen
      // Lebenszeichen kommen alle 3 s als Echo zurück).
      ws = N.socket({ spiel: gameId, raum: kit.room, stille: 15000, hinweis: opts.hinweis !== false });
      ws.onopen = function () {
        kit.connected = true;
        // Gnadenfrist neu beginnen: die Lebenszeichen des Hosts kommen erst jetzt wieder an.
        lastHostSeen = Date.now();
        emit("Connection", { connected: true }, kit);
        // "join" lässt sich das Relay als Anlass nehmen, den gesicherten Stand
        // zu schicken; "hello" macht uns bei den Mitspielern bekannt.
        send({ type: "join", name: kit.me.name }, true);
        send(hello(kit.host), true);
        // Ist außer uns niemand da, werden wir nach der Gnadenfrist Host.
        clearTimeout(claimTimer);
        claimTimer = setTimeout(maybeClaimHost, HOST_GRACE_MS);
        announcePlayers();
      };
      ws.onmessage = function (ev) {
        var msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
        handle(msg);
      };
      ws.onstatus = function (info) {
        if (info.verbunden) return;
        kit.connected = false;
        emit("Connection", { connected: false }, kit);
      };
    }

    kit.leave = function () {
      if (kit.host && kit.public) send({ type: "hello", host: true, public: false, hostName: kit.me.name, name: kit.me.name, since: kit.me.since });
      send({ type: "bye" }, true);
      N.vergiss(gameId);
      if (opts.urlRoom !== false) N.setzeAdresse(null);
      clearInterval(hbTimer); clearTimeout(claimTimer);
      if (ws) ws.close();
      kit.connected = false;
    };
    // Beim Schließen des Tabs abmelden, damit die Runde nicht auf ein
    // Zeitfenster warten muss, um den Host neu zu wählen.
    global.addEventListener("pagehide", function () { try { send({ type: "bye" }, true); } catch (e) {} });

    if (opts.urlRoom !== false) N.setzeAdresse(kit.room);
    N.merke(gameId, { raum: kit.room, id: kit.me.id, name: kit.me.name });
    connect();
    hbTimer = setInterval(heartbeat, HEARTBEAT_MS);
    // Kontoanmeldung kann nach dem Start eintreffen — Namen dann nachziehen.
    global.addEventListener("brettspiele-auth-change", function () {
      var n = autoName(gameId);
      if (n && n !== kit.me.name && !opts.name) kit.setName(n);
    });
    return kit;
  }

  global.GameKit = { start: start, autoName: autoName, roomCode: roomCode, letzterRaum: letzterRaum, version: "2026-10-16" };
})(window);
