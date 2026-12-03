/* brettspiele.fun — BFRaum: das Mehrspieler-Paket für neue Spiele.

   = gemeinsame Menüs (assets/menu/menu.js, BFMenu) + gemeinsames Netz
     (assets/gamekit.js, GameKit). Ein Aufruf, und das Spiel hat:
     · Hauptmenü, Raum erstellen, Beitreten (mit offenen Räumen), Lobby
     · Einladungslink, Raumcode in der Adresse
     · Neuladen behält den Platz (gleiche ID je Tab), automatischer Wiedereinstieg;
       angemeldet auch nach einem Absturz (neuer Tab, gleiches Konto, 12 h)
     · Beitreten mitten in der Partie (der Server spielt den letzten Stand ein)
     · Wiederverbinden nach Netzabriss, Host-Weitergabe, wenn der Host geht
     · Figur/Stuhl, Bots, Spiel-Einstellungen und „öffentlich“ in der Lobby
     · „Bereit“: Gäste melden sich startklar, erst dann kann der Host starten
       (menu.bereit: false schaltet das ab)
     · Hotseat (menu.lokal): weitere Menschen am selben Gerät — sie stehen in
       lobby.spieler mit lokal: true und geraet: <ID des Geräts>
   Regel 10 in assets/SPIELFLAECHE.md: neue Mehrspieler-Spiele bauen darauf auf
   und schreiben keinen eigenen WebSocket-Code.

   Benutzung:
     <script src="../../assets/netz.js?v=…"></script>      (Leitung, Raumcodes, Wiedereinstieg)
     <script src="../../assets/gamekit.js?v=…"></script>
     <script src="../../assets/menu/menu.js?v=…"></script>
     <script src="../../assets/menu/raum.js?v=…"></script>
     const raum = BFRaum.start({
       spiel: "mein-spiel",
       element: document.getElementById("menu"),
       menu: { rahmen: "karte", titel: "Mein Spiel", figur: true, bots: { min: 0, max: 5, wert: 1 }, felder: [...] },
       onStart(lobby, kit) {      // nur beim Host, wenn er „Spiel starten“ drückt
         // lobby = { spieler: [{id,name,figur,stuhl,lokal,geraet}], bots, botNamen, felder }
         kit.setState({ phase: "spiel", ...meinStartzustand(lobby) });
       },
       onState(state, info, kit) { render(state); },     // jeder Client, bei jedem neuen Stand
       onOp(op, from, kit) { ... }                        // nur der Host: Züge der Gäste anwenden
     });
     raum.kit.send({ t: "zug", ... });       // Gast → Host
     raum.kit.setState(next);                // nur Host: neuen Stand an alle
     raum.zurLobby();                        // nur Host: alle zurück in die Lobby
     raum.spielmenue();                      // Spielmenü (Weiter, Anleitung, Zur Lobby, Verlassen)

   Weitere Optionen:
     regeln: "<h2>…</h2>" | () => html   — Anleitung (Hauptmenü-Knopf + Spielmenü)
     spielmenue: [{ std|icon,text, onClick }] — zusätzliche Knöpfe im Spielmenü (z. B. Einstellungen)
     onNochmal(kit)                       — Host drückt „Nochmal“ im Ergebnis (Standard: onStart
                                            mit derselben Lobby)
     zurueck: false                       — Zurück-Knopf der Site NICHT übernehmen (eigenes __brettBack)

   Konvention für den Stand: state.phase === "lobby" zeigt die Lobby (die
   Bibliothek pflegt state.lobby), state.phase === "ende" mit
   state.ende = { titel, text, zeilen: [{ name, wert, sieger }] } zeigt das
   Ergebnis (Nochmal / Zur Lobby / Hauptmenü), jede andere Phase gehört dem
   Spiel — das Menü verschwindet dann.

   Zurück-Knopf der Site (assets/game-chrome.js): im Spiel öffnet er das
   Spielmenü, in der Lobby verlässt er den Raum, im Hauptmenü geht es zur Site. */
(function (g) {
  "use strict";

  function t(key, fallback) { var I = g.BFI18N; return I && I.t ? I.t(key, {}, fallback) : fallback; }
  function clone(o) { return JSON.parse(JSON.stringify(o || {})); }

  function start(opt) {
    opt = opt || {};
    var M = g.BFMenu, GK = g.GameKit;
    if (!M || !GK || !g.BFNetz || !opt.element) throw new Error("BFRaum braucht assets/netz.js, assets/gamekit.js, assets/menu/menu.js und opt.element");
    var mopt = opt.menu || {};
    var kit = null, menu = null;

    function lobbyStd() {
      return { bots: mopt.bots ? mopt.bots.wert || 0 : 0, felder: {}, oeffentlich: false, looks: {}, lokal: {}, bereit: {} };
    }
    function L() { return (kit && kit.state && kit.state.lobby) || lobbyStd(); }
    function phase() { return (kit && kit.state && kit.state.phase) || "lobby"; }

    // Nur der Host verändert die Lobby (wie jeden Stand).
    function aendereLobby(fn) {
      if (!kit || !kit.host) return;
      var st = clone(kit.state);
      st.phase = st.phase || "lobby";
      st.lobby = st.lobby || lobbyStd();
      st.lobby.looks = st.lobby.looks || {};
      fn(st.lobby);
      kit.setState(st);
    }
    function setzeLook(id, look) {
      aendereLobby(function (l) { l.looks[id] = { figur: look.figur || null, stuhl: look.stuhl || null }; });
    }
    function meldeLook() {
      if (!kit) return;
      var w = menu.wahl(), alt = L().looks[kit.me.id] || {};
      if (alt.figur === w.figur && alt.stuhl === w.stuhl) return;
      if (kit.host) setzeLook(kit.me.id, w);
      else kit.send({ t: "bfm.look", figur: w.figur, stuhl: w.stuhl });
    }
    // Hotseat: Namen je Gerät in lobby.lokal[geräteId] — Gäste melden sie dem Host.
    function meldeLokal() {
      if (!kit || !mopt.lokal) return;
      var namen = menu.wahl().lokal, alt = (L().lokal || {})[kit.me.id] || [];
      if (JSON.stringify(alt) === JSON.stringify(namen)) return;
      if (kit.host) aendereLobby(function (l) { l.lokal = l.lokal || {}; l.lokal[kit.me.id] = namen; });
      else if (mopt.lokal.alle) kit.send({ t: "bfm.lokal", namen: namen });
    }
    // „Bereit“ der Gäste in lobby.bereit[id] — der Host zählt immer als bereit.
    var mitBereit = mopt.bereit !== false;
    function istBereit(p, l) { return !!((l.bereit || {})[p.id]); }
    function meldeBereit() {
      if (!kit || kit.host || !mitBereit || phase() !== "lobby") return;
      var b = !!menu.wahl().bereit;
      if (b !== istBereit(kit.me, L())) kit.send({ t: "bfm.bereit", bereit: b });
    }
    function fehlenBereit() {
      if (!mitBereit) return [];
      var l = L();
      return kit.players().filter(function (p) { return !p.host && !istBereit(p, l); });
    }
    function mitLokalen(p, l, extra) {
      var namen = ((l.lokal || {})[p.id] || []).slice(0, (mopt.lokal && mopt.lokal.max) || 3);
      return namen.map(function (n, i) {
        return Object.assign({ id: p.id + ":" + (i + 1), name: String(n).slice(0, 24), lokal: true, geraet: p.id }, extra || {});
      });
    }
    function botsListe(l) {
      var out = [];
      for (var i = 0; i < (l.bots || 0); i++) out.push({ id: "bot" + i, name: (l.botNamen && l.botNamen[i]) || t("menu.bot", "Bot") + " " + (i + 1), bot: true });
      return out;
    }
    function lobbyFuerStart() {
      var l = L();
      return {
        spieler: kit.players().reduce(function (alle, p) {
          var lk = l.looks[p.id] || {};
          alle.push({ id: p.id, name: p.name, figur: lk.figur || null, stuhl: lk.stuhl || null, host: p.host });
          return alle.concat(mitLokalen(p, l));
        }, []),
        bots: l.bots || 0,
        botNamen: (l.botNamen || []).slice(0, l.bots || 0),   // vom Host vergebene Bot-Namen ("" = keiner)
        felder: clone(l.felder)
      };
    }

    function render() {
      if (!kit) {
        if (menu.ansicht() === "lobby" || menu.ansicht() === null) menu.zeige("start");
        return;
      }
      if (phase() === "lobby") {
        if (menu.ansicht() !== "lobby") menu.zeige("lobby");
        var l = L();
        menu.lobby({
          raum: kit.room, link: kit.inviteLink(), istHost: kit.host,
          bots: l.bots, felder: l.felder, oeffentlich: l.oeffentlich,
          hinweis: kit.connected ? "" : t("menu.connecting", "Verbinde …"),
          spieler: kit.players().reduce(function (alle, p) {
            alle.push({ id: p.id, name: p.name, host: p.host, ich: p.me, figur: (l.looks[p.id] || {}).figur,
                        bereit: mitBereit && !p.host ? istBereit(p, l) : undefined });
            return alle.concat(mitLokalen(p, l));
          }, []).concat(botsListe(l))
        });
        if (kit.host && kit.public !== !!l.oeffentlich) kit.setPublic(!!l.oeffentlich);
        // Bot-Namen des Host-Menüs (auch die vorgeschlagenen) in den Stand, damit Gäste sie sehen
        if (kit.host && opt.menu && mopt.bots) {
          var bn = (menu.wahl().botNamen || []).slice(0, l.bots || 0);
          if (JSON.stringify(bn) !== JSON.stringify(l.botNamen || [])) aendereLobby(function (x) { x.botNamen = bn; });
        }
      } else if (phase() === "ende" && kit.state.ende) {
        var E = kit.state.ende;
        menu.ende({ titel: E.titel, text: E.text, zeilen: E.zeilen, istHost: kit.host, lobby: kit.host, verlassen: true });
        if (kit.host && kit.public) kit.setPublic(false);
      } else {
        if (menu.ansicht()) menu.zeige(null);
        if (kit.host && kit.public) kit.setPublic(false);   // laufende Partien nicht in der Raumliste
      }
    }

    function verbinden(room) {
      if (kit) kit.leave();
      var w = menu.wahl();
      kit = GK.start({
        game: opt.spiel, room: room, name: w.name,
        initialState: { phase: "lobby", lobby: lobbyStd() },
        onPlayers: function (list) { render(); if (opt.onPlayers) opt.onPlayers(list, kit); },
        onState: function (st, info) { render(); if (!kit.host && phase() === "lobby") meldeLook(); if (opt.onState) opt.onState(st, info, kit); },
        onOp: function (op, from) {
          if (op && op.t === "bfm.look") { if (kit.host) setzeLook(from, op); return; }
          if (op && op.t === "bfm.bereit") {
            if (kit.host && phase() === "lobby") aendereLobby(function (l) { l.bereit = l.bereit || {}; l.bereit[from] = !!op.bereit; });
            return;
          }
          if (op && op.t === "bfm.lokal") {
            if (kit.host && mopt.lokal && mopt.lokal.alle && Array.isArray(op.namen))
              aendereLobby(function (l) { l.lokal = l.lokal || {}; l.lokal[from] = op.namen.slice(0, mopt.lokal.max || 3).map(function (n) { return String(n).slice(0, 24); }); });
            return;
          }
          if (opt.onOp) opt.onOp(op, from, kit);
        },
        onHost: function (info) {
          if (kit.host) {
            // Neuer Host: eigene Wahl und Menü-Einstellungen in die Lobby übernehmen.
            if (!kit.state || !kit.state.lobby) kit.setState({ phase: "lobby", lobby: lobbyStd() });
            meldeLook(); meldeLokal();
          }
          render();
          if (opt.onHost) opt.onHost(info, kit);
        },
        onConnection: function () { render(); meldeLook(); meldeLokal(); meldeBereit(); if (opt.onConnection) opt.onConnection(kit.connected, kit); }
      });
      // Die Lobby (Bots, Einstellungen, Hotseat-Namen) wandert in jedem Stand mit, auch
      // wenn das Spiel einen ganz neuen Stand setzt — sonst verlieren „Nochmal“ und
      // „Zur Lobby“ die Hotseat-Mitspieler und Einstellungen.
      var setzeStand = kit.setState;
      kit.setState = function (next) {
        if (next && typeof next === "object" && !next.lobby && kit.state && kit.state.lobby)
          next = Object.assign({}, next, { lobby: kit.state.lobby });
        return setzeStand.call(kit, next);
      };
      api.kit = kit;
      render();
    }

    function regelnHtml() { return typeof opt.regeln === "function" ? opt.regeln() : opt.regeln; }
    function anleitung() { if (opt.regeln) menu.regeln(regelnHtml()); }
    var knoepfe = (mopt.knoepfe || []).slice();
    if (opt.regeln && !knoepfe.some(function (k) { return k.std === "regeln"; }))
      knoepfe.push({ icon: "📖", text: { key: "menu.howto", fallback: "Anleitung" }, onClick: anleitung });

    menu = M.create(opt.element, Object.assign({}, mopt, {
      knoepfe: knoepfe,
      spiel: opt.spiel,
      oeffentlich: mopt.oeffentlich !== false,
      on: {
        erstellen: function () { verbinden(GK.roomCode()); },
        beitreten: function (w) { verbinden(w.code); },
        start: function () {
          if (!kit || !kit.host || !opt.onStart) return;
          if (fehlenBereit().length) { menu.toast(t("menu.notAllReady", "Noch nicht alle sind bereit.")); return; }
          opt.onStart(lobbyFuerStart(), kit);
        },
        aendern: function (w) {
          if (!kit) return;
          if (w.name && w.name !== kit.me.name) kit.setName(w.name);
          meldeLook(); meldeLokal(); meldeBereit();
          if (kit.host && phase() === "lobby") aendereLobby(function (l) {
            l.bots = w.bots; l.felder = clone(w.felder); l.oeffentlich = !!w.oeffentlich;
            l.botNamen = (w.botNamen || []).map(function (n) { return String(n || "").trim().slice(0, 24); });
          });
        },
        nochmal: function () {
          if (!kit || !kit.host) return;
          if (opt.onNochmal) opt.onNochmal(kit);
          else if (opt.onStart) opt.onStart(lobbyFuerStart(), kit);
        },
        zurLobby: function () { api.zurLobby(); },
        verlassen: function () {
          if (kit) kit.leave();
          kit = null; api.kit = null;
          render();
          if (opt.onVerlassen) opt.onVerlassen();
        }
      }
    }));

    var api = {
      kit: null,
      menu: menu,
      istHost: function () { return !!(kit && kit.host); },
      // Host: alle zurück in die Lobby (Einstellungen bleiben erhalten, „Bereit“ nicht).
      zurLobby: function () {
        if (!kit || !kit.host) return;
        var st = { phase: "lobby", lobby: Object.assign(clone(L()), { bereit: {} }) };
        kit.setState(st);
      },
      verlassen: function () { menu.element.querySelector('[data-bfm="verlassen"]') ? menu.element.querySelector('[data-bfm="verlassen"]').click() : (kit && kit.leave(), kit = null, api.kit = null, render(), opt.onVerlassen && opt.onVerlassen()); },
      // Spielmenü während der Partie — alles aus der Bibliothek.
      spielmenue: function (extra) {
        var k = [{ std: "weiter" }];
        if (opt.regeln) k.push({ std: "regeln", onClick: anleitung });
        k = k.concat(opt.spielmenue || [], extra || []);
        k.push({ std: "lobby", sichtbar: function () { return api.istHost(); }, onClick: api.zurLobby });
        k.push({ std: "verlassen", onClick: function () {
          menu.frage(t("menu.leaveAsk", "Spiel wirklich verlassen? Die Partie läuft ohne dich weiter."), { gefahr: true })
            .then(function (ok) { if (ok) api.verlassen(); });
        } });
        return menu.spielmenue({ knoepfe: k });
      },
      // Für den Zurück-Knopf der Site (assets/game-chrome.js)
      zurueck: {
        atTop: function () { return !kit && menu.ansicht() === "start"; },
        up: function () {
          if (M.offen()) { M.schliesseAlle(); return; }
          if (kit && phase() !== "lobby" && phase() !== "ende") { api.spielmenue(); return; }
          if (kit) { api.verlassen(); return; }
          menu.zeige("start");
        }
      }
    };
    if (opt.zurueck !== false) g.__brettBack = api.zurueck;

    // Wiedereinstieg nach Neuladen: war dieser Tab im Raum aus der Adresse, gleich wieder hinein.
    var r = GK.letzterRaum && GK.letzterRaum(opt.spiel);
    if (r) verbinden(r);
    else g.addEventListener("brettspiele-auth-change", function nachAnmeldung() {
      // Anmeldung kommt oft erst nach dem Start an — dann Absturz-Wiedereinstieg nachholen.
      g.removeEventListener("brettspiele-auth-change", nachAnmeldung);
      if (kit) return;
      var r2 = GK.letzterRaum(opt.spiel);
      if (r2) verbinden(r2);
    });
    return api;
  }

  g.BFRaum = { version: "2026-10-26", start: start };
})(window);
