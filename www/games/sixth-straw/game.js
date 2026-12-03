/* Sixth Straw — Steuerung: Menü/Netz (BFRaum), Host-Ablauf, Bots, Bedienleiste.

   Regeln: logic.js (SixthLogic, rein). Darstellung: welt3d.js (Sixth3D) + skins/*.js.
   Mehrspieler aus der gemeinsamen Bibliothek (Regel 10): nur der Host verändert den
   Stand (kit.setState), alle anderen schicken Züge mit kit.send({ t: … }).
   Kein Tisch, keine Kartenhand: gewählt wird durch Antippen der eigenen Figur in der Welt. */
(function () {
  "use strict";
  var GAME = "sixth-straw";
  var R = window.SixthLogic, SKINS = window.SixthSkins || {};
  var $ = function (id) { return document.getElementById(id); };
  var I18N = window.BFI18N || null;
  function tr(key, vars, fallback) { return I18N ? I18N.t(key, vars || {}, fallback) : (fallback || key).replace(/\{(\w+)\}/g, function (_, k) { return vars && vars[k] != null ? vars[k] : ""; }); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clone(o) { return JSON.parse(JSON.stringify(o || {})); }
  var W3 = function () { return window.Sixth3D || null; };
  function skinVon(st) { return SKINS[(st && st.skin) || "pinguine"] || SKINS.pinguine; }
  function wort(st, k) { var w = skinVon(st).worte[k]; return tr(w[0], {}, w[1]); }
  var FIGUREN = (window.BFTisch3D && window.BFTisch3D.figuren) || [];

  // ======================================================================
  // Host: Start, Züge, Ablauf
  // ======================================================================
  function startzustand(lobby) {
    var f = lobby.felder || {};
    var modus = f.modus === "angepasst" ? "angepasst" : "klassisch";
    var stufe = f.botStufe === "leicht" ? 1 : 2;
    var spieler = lobby.spieler.map(function (p) { return { id: p.id, name: p.name, fig: FIGUREN.indexOf(p.figur) >= 0 ? p.figur : null, bot: 0 }; });
    var frei = FIGUREN.filter(function (id) { return !spieler.some(function (p) { return p.fig === id; }); });
    for (var i = 0; i < (lobby.bots || 0); i++) {
      var fig = frei.length ? frei.splice(Math.floor(Math.random() * frei.length), 1)[0] : FIGUREN[i % FIGUREN.length];
      spieler.push({ id: "bot" + i, name: tr("sixth.bot", { n: i + 1 }, "Bot " + (i + 1)), fig: fig, bot: stufe });
    }
    var max = R.maxSpieler(modus);
    if (spieler.length < 2) return { fehler: tr("sixth.err.tooFew", {}, "Mindestens 2 Spieler – füge Bots hinzu.") };
    if (spieler.length > max) return { fehler: modus === "klassisch"
      ? tr("sixth.err.classicMax", {}, "Klassisch erlaubt höchstens 10 Spieler – wähle „Angepasst“ für bis zu 16.")
      : tr("sixth.err.max", { n: max }, "Höchstens {n} Spieler.") };
    var skin = SKINS[f.skin] && SKINS[f.skin].umgebung ? f.skin : "pinguine";
    var st = R.neuesSpiel(spieler, { modus: modus, skin: skin });
    st.einst = { hilfe: f.hilfe !== false };
    return st;
  }
  function commit(st) {
    st.seq = (st.seq || 0) + 1;
    if (st.teil === "fertig") {
      var liste = R.rangliste(st), sieger = liste.filter(function (p) { return p.sieger; });
      st.phase = "ende";
      st.ende = {
        titel: sieger.length > 1 ? tr("sixth.end.tie", { p: sieger[0].punkte }, "Gleichstand mit {p} Punkten!")
          : tr("sixth.end.win", { name: sieger[0].name, p: sieger[0].punkte }, "{name} gewinnt mit {p} Punkten!"),
        text: tr("sixth.end.text", {}, "Wenigste Strafpunkte gewinnen."),
        zeilen: liste.map(function (p) { return { name: p.name, wert: p.punkte + " " + (skinVon(st).zeichen || "❄"), sieger: p.sieger }; })
      };
    }
    raum.kit.setState(st);
  }
  function hostOp(op, von) {
    var kit = raum.kit;
    if (!kit || !kit.host || !op || !kit.state || kit.state.phase !== "spiel") return;
    var st = clone(kit.state), ok = false;
    if (op.t === "wahl") ok = R.waehle(st, von, +op.n);
    else if (op.t === "reihe") ok = R.reiheWaehlen(st, von, +op.r);
    else if (op.t === "weiter" && op.seq === st.seq) ok = R.naechster(st);
    else if (op.t === "vorschlag" && von === kit.me.id) ok = vorschlagen(st, op, von);
    else if (op.t === "stimme") ok = abstimmen(st, op, von);
    else if (op.t === "abstimmungEnde" && st.abstimmung && st.abstimmung.id === op.id) ok = auswerten(st, true);
    if (ok) commit(st);
  }
  // ----- Abstimmung über Einstellungen während der Partie -----
  // Nur der Spielleiter (Host) schlägt vor; alle echten Spieler stimmen ab (Bots nicht).
  // Mehrheit (mehr als die Hälfte der echten Spieler) → wird übernommen. Frist 30 s.
  var FRIST_MS = 30000;
  function echte(st) { return st.spieler.filter(function (p) { return !p.bot; }); }
  function vorschlagen(st, op, von) {
    if (st.abstimmung) return false;
    var einst = st.einst || (st.einst = { hilfe: true });
    if (op.art === "hilfe") { if (!!op.wert === !!einst.hilfe) return false; }
    else if (op.art === "skin") { if (!SKINS[op.wert] || !SKINS[op.wert].umgebung || op.wert === st.skin) return false; }
    else return false;
    var stimmen = {}; stimmen[von] = true;   // der Spielleiter ist dafür
    st.abstimmung = { id: (st.abstimmungNr = (st.abstimmungNr || 0) + 1), art: op.art, wert: op.art === "hilfe" ? !!op.wert : op.wert,
                      von: von, stimmen: stimmen, bis: Date.now() + FRIST_MS };
    auswerten(st, false);
    return true;
  }
  function abstimmen(st, op, von) {
    var A = st.abstimmung;
    if (!A || A.id !== op.id || !echte(st).some(function (p) { return p.id === von; })) return false;
    A.stimmen[von] = !!op.ja;
    auswerten(st, false);
    return true;
  }
  function auswerten(st, fristAus) {
    var A = st.abstimmung; if (!A) return false;
    var n = echte(st).length, ja = 0, nein = 0;
    echte(st).forEach(function (p) { if (A.stimmen[p.id] === true) ja++; else if (A.stimmen[p.id] === false) nein++; });
    var an = ja * 2 > n, unmoeglich = (n - nein) * 2 <= n;
    if (!an && !unmoeglich && !fristAus) return true;
    if (an) { if (A.art === "hilfe") st.einst.hilfe = A.wert; else st.skin = A.wert; }
    st.abstimmungErgebnis = { id: A.id, art: A.art, wert: A.wert, ok: an, ja: ja, n: n };
    st.abstimmung = null;
    return true;
  }
  function vorschlagText(art, wert) {
    if (art === "hilfe") return wert ? tr("sixth.vote.hintOn", {}, "Zielhinweis einschalten") : tr("sixth.vote.hintOff", {}, "Zielhinweis ausschalten");
    var sk = SKINS[wert];
    return tr("sixth.vote.skin", { skin: sk ? tr(sk.name.key, {}, sk.name.fallback) : wert }, "Welt wechseln zu {skin}");
  }

  function zug(op) {
    var kit = raum.kit;
    if (!kit) return;
    if (kit.host) hostOp(op, kit.me.id);
    else kit.send(op);
  }

  // Bots, Abwesende und das Weiterschalten nach der Animation plant nur der Host.
  var planTimer = [], planSig = "", abwesendSeit = {};
  var ABWESEND_MS = 20000;
  function leere() { planTimer.forEach(clearTimeout); planTimer = []; }
  function spaeter(ms, fn) { planTimer.push(setTimeout(fn, ms)); }
  function steuertHost(p, kit) {      // -1: Mensch ist da; sonst ms bis der Host für ihn zieht
    if (p.bot) return 0;
    if (kit.players().some(function (x) { return x.id === p.id; })) return -1;
    var seit = abwesendSeit[p.id] || (abwesendSeit[p.id] = Date.now());
    return Math.max(0, ABWESEND_MS - (Date.now() - seit));
  }
  function planen() {
    var kit = raum && raum.kit;
    if (!kit || !kit.host) { leere(); planSig = ""; return; }
    var st = kit.state;
    if (!st || st.phase !== "spiel") { leere(); planSig = ""; return; }
    var sig = st.seq + ":" + st.teil;
    if (sig === planSig) return;
    planSig = sig; leere();
    if (st.abstimmung) {
      var abst = st.abstimmung;
      spaeter(Math.max(0, abst.bis - Date.now()) + 200, function () { hostOp({ t: "abstimmungEnde", id: abst.id }, kit.me.id); });
    }
    if (st.teil === "zeigen") {
      var A = st.aufdeck;
      var ms = R.animDauer(A ? A.schritte.slice(A.ab || 0) : [], !A || !A.ab) * 1000 + 500;
      spaeter(ms, function () { hostOp({ t: "weiter", seq: st.seq }, kit.me.id); });
      return;
    }
    if (st.teil === "waehlen") {
      st.spieler.forEach(function (p, i) {
        if (st.wahl[p.id] != null) return;
        var w = steuertHost(p, kit);
        if (w < 0) return;
        spaeter(w + 700 + Math.random() * 1800 + i * 120, function () {
          var cur = raum.kit && raum.kit.state;
          if (!cur || cur.seq == null || cur.teil !== "waehlen" || cur.wahl[p.id] != null) return;
          if (!p.bot && steuertHost(p, raum.kit) !== 0) { planSig = ""; planen(); return; }
          var c = clone(cur);
          if (R.waehle(c, p.id, R.botWahl(c, p.id, p.bot || 2))) commit(c);
        });
      });
      return;
    }
    if (st.teil === "reihe") {
      var p = st.spieler.find(function (x) { return x.id === st.warteAuf; });
      var w = p ? steuertHost(p, kit) : -1;
      if (w < 0) return;
      spaeter(w + 900, function () {
        var cur = raum.kit && raum.kit.state;
        if (!cur || cur.teil !== "reihe" || cur.warteAuf !== p.id) return;
        var c = clone(cur);
        if (R.reiheWaehlen(c, p.id, R.botReihe(c.reihen))) commit(c);
      });
    }
  }

  // ======================================================================
  // Netz (BFRaum)
  // ======================================================================
  var skinOptionen = Object.keys(SKINS).filter(function (id) { return id.charAt(0) !== "_" && SKINS[id].umgebung; }).map(function (id) { return { wert: id, text: SKINS[id].name }; });
  var raum = window.BFRaum.start({
    spiel: GAME,
    element: $("menu"),
    menu: {
      rahmen: "karte",
      titel: { key: "sixth.title", fallback: "Sixth Straw" },
      untertitel: { key: "sixth.menuIntro", fallback: "Alle wählen geheim eine Figur – aufsteigend stellen sie sich in vier Reihen an. Wer die sechste anstellt, sammelt Strafpunkte." },
      logo: "./button.svg",
      akzent: "#7cc8ff",
      figur: true, stuhl: false,
      oeffentlich: true,
      bots: { min: 0, max: 15, wert: 3 },
      felder: [
        { id: "skin", typ: "auswahl", label: { key: "sixth.skin", fallback: "Welt" }, optionen: skinOptionen },
        { id: "modus", typ: "auswahl", label: { key: "sixth.mode", fallback: "Figuren" }, optionen: [
          { wert: "klassisch", text: { key: "sixth.mode.classic", fallback: "Klassisch: 1–104 (2–10 Spieler)" } },
          { wert: "angepasst", text: { key: "sixth.mode.custom", fallback: "Angepasst: Spieler × 10 + 4 (2–16 Spieler)" } }] },
        { id: "botStufe", typ: "auswahl", label: { key: "sixth.botLevel", fallback: "Bots" }, optionen: [
          { wert: "mittel", text: { key: "sixth.bot.medium", fallback: "Mittel" } },
          { wert: "leicht", text: { key: "sixth.bot.easy", fallback: "Leicht" } }] },
        { id: "hilfe", typ: "schalter", wert: true, label: { key: "sixth.hint", fallback: "Zielhinweis zeigen (wohin deine Figur gehen würde)" } }
      ]
    },
    regeln: function () { return $("regelnBox").innerHTML; },
    onStart: function (lobby, kit) {
      var st = startzustand(lobby);
      if (st.fehler) { raum.menu.toast(st.fehler); return; }
      commit(st);
    },
    onOp: function (op, von, kit) { if (kit.host) hostOp(op, von); },
    onPlayers: function (liste) {
      Object.keys(abwesendSeit).forEach(function (id) { if (liste.some(function (p) { return p.id === id; })) delete abwesendSeit[id]; });
      planSig = ""; render();
    },
    onState: function () { render(); },
    onHost: function () { planSig = ""; render(); },
    // Nach „Verlassen“ ist raum.kit weg — ohne neues render() bliebe body.ss-imspiel
    // stehen und blendet das Hauptmenü aus.
    onVerlassen: function () { planSig = ""; abwesendSeit = {}; render(); }
  });

  // ======================================================================
  // Oberfläche
  // ======================================================================
  var auswahl = null, letzterZug = null, musikLaeuft = false;
  function ich() { return raum.kit ? raum.kit.me.id : null; }
  function imSpiel(st) { return !!st && st.phase === "spiel"; }

  function render() {
    var kit = raum.kit, st = kit && kit.state;
    var spiel = imSpiel(st);
    document.body.classList.toggle("ss-imspiel", spiel);
    $("spiel").classList.toggle("hidden", !spiel);
    if (!spiel) auswahl = null;
    var meine = spiel && st.haende ? st.haende[ich()] : null;
    if (spiel && st.teil !== "waehlen") auswahl = null;
    if (auswahl != null && (!meine || meine.indexOf(auswahl) < 0)) auswahl = null;
    var w = W3();
    if (w) w.sync({
      st: spiel ? st : null, ich: ich(), auswahl: auswahl, hilfe: !spiel || !st.einst || st.einst.hilfe !== false,
      skin: (raum.menu.wahl().felder || {}).skin,
      reihenWahl: spiel && st.teil === "reihe" && st.warteAuf === ich(),
      onFigur: tippeFigur, onReihe: function (r) { zug({ t: "reihe", r: r }); }
    });
    if (spiel) {
      if (!musikLaeuft && w) { musikLaeuft = true; w.musik(true); }
      renderHud(st);
    } else if (musikLaeuft && w) { musikLaeuft = false; w.musik(false); }
    if (raum.kit && raum.kit.host) planen();
  }

  function tippeFigur(n) {
    var st = raum.kit && raum.kit.state;
    if (!imSpiel(st) || st.teil !== "waehlen" || st.wahl[ich()] != null) return;
    if (auswahl === n) { senden(); return; }
    auswahl = n;
    if (W3()) W3().klang("wahl", { volume: 0.5 });
    render();
  }
  function senden() {
    if (auswahl == null) return;
    var n = auswahl;
    auswahl = null;
    zug({ t: "wahl", n: n });
    render();
  }

  function hilfeAn(st) { return !st.einst || st.einst.hilfe !== false; }

  // Abstimmung oben im Bild + Einstellungen in der Ausklapp-Leiste
  var letztesErgebnis = null;
  function renderAbstimmung(st) {
    var el = $("abstimmung"), A = st.abstimmung, me = ich(), html = "";
    if (A) {
      var echteSp = echte(st), ja = 0;
      echteSp.forEach(function (p) { if (A.stimmen[p.id] === true) ja++; });
      var leiter = st.spieler.find(function (p) { return p.id === A.von; });
      var darf = echteSp.some(function (p) { return p.id === me; }), meine = A.stimmen[me];
      html = '<span class="ss-abst-text">🗳 ' + esc(tr("sixth.vote.propose", { name: leiter ? leiter.name : "?", was: vorschlagText(A.art, A.wert) }, "{name} schlägt vor: {was}")) +
        ' <small>' + esc(tr("sixth.vote.count", { ja: ja, n: echteSp.length }, "{ja} von {n} dafür")) + "</small></span>";
      if (darf && meine == null) html += '<button type="button" class="ss-knopf primaer" data-stimme="1">' + esc(tr("sixth.vote.yes", {}, "Ja")) +
        '</button><button type="button" class="ss-knopf" data-stimme="0">' + esc(tr("sixth.vote.no", {}, "Nein")) + "</button>";
      else if (darf) html += "<small>" + esc(tr("sixth.vote.youVoted", { s: meine ? tr("sixth.vote.yes", {}, "Ja") : tr("sixth.vote.no", {}, "Nein") }, "Deine Stimme: {s}")) + "</small>";
    }
    if (el.dataset.sig !== html) { el.innerHTML = html; el.dataset.sig = html; }
    el.hidden = !html;
    var E = st.abstimmungErgebnis;
    if (E && letztesErgebnis !== E.id) {
      if (letztesErgebnis !== null) toast((E.ok ? tr("sixth.vote.accepted", { was: vorschlagText(E.art, E.wert) }, "Angenommen: {was}")
        : tr("sixth.vote.rejected", { was: vorschlagText(E.art, E.wert) }, "Abgelehnt: {was}")) + " (" + E.ja + "/" + E.n + ")");
      letztesErgebnis = E.id;
    } else if (!E && letztesErgebnis === null) letztesErgebnis = 0;
  }
  function renderEinst(st) {
    var host = raum.kit && raum.kit.host, A = st.abstimmung;
    var optionen = Object.keys(SKINS).filter(function (id) { return id.charAt(0) !== "_" && SKINS[id].umgebung; }).map(function (id) {
      return '<option value="' + id + '"' + (id === st.skin ? " selected" : "") + ">" + esc(tr(SKINS[id].name.key, {}, SKINS[id].name.fallback)) + "</option>";
    }).join("");
    var aus = !host || !!A ? " disabled" : "";
    var html = '<label class="ss-einst"><input type="checkbox" id="einstHilfe"' + (hilfeAn(st) ? " checked" : "") + aus + "> " +
      esc(tr("sixth.hint", {}, "Zielhinweis zeigen (wohin deine Figur gehen würde)")) + "</label>" +
      '<label class="ss-einst">' + esc(tr("sixth.skin", {}, "Welt")) + ' <select id="einstSkin"' + aus + ">" + optionen + "</select></label>" +
      '<p class="ss-klein">' + esc(A ? tr("sixth.vote.busy", {}, "Es läuft gerade eine Abstimmung.") : tr("sixth.settings.info", {}, "Nur der Spielleiter kann während der Partie eine Änderung vorschlagen. Alle echten Spieler stimmen ab, die Mehrheit entscheidet.")) + "</p>";
    var box = $("einstBox");
    if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
  }

  function renderHud(st) {
    renderAbstimmung(st); renderEinst(st);
    var me = ich(), p = st.spieler.find(function (x) { return x.id === me; });
    // Kopf: Durchgang/Zug + Reihen-Übersicht
    $("info").innerHTML = '<span class="ss-pill">' + esc(tr("sixth.hud.round", { d: st.durchgang, z: st.zugNr, max: R.HAND }, "Durchgang {d} · Zug {z}/{max}")) + "</span>" +
      '<span class="ss-pill">' + esc(tr("sixth.hud.deck", { n: st.deck }, "Figuren 1–{n}")) + "</span>" +
      '<span class="ss-pill">' + esc(tr("sixth.hud.goal", { n: st.ziel }, "Ende bei {n}")) + "</span>";
    $("reihenInfo").innerHTML = st.reihen.map(function (r, i) {
      var voll = r.length >= R.PLAETZE, punkte = R.summe(r);
      var dots = ""; for (var k = 0; k < R.PLAETZE; k++) dots += '<i class="' + (k < r.length ? "an" : "") + '"></i>';
      return '<div class="ss-reihe' + (voll ? " voll" : "") + '"><b>' + (i + 1) + '</b><span class="ss-ende">' + r[r.length - 1] +
        '</span><span class="ss-dots">' + dots + '<i class="gefahr"></i></span><span class="ss-strafe">' + (skinVon(st).zeichen || "❄") + punkte + "</span></div>";
    }).join("");
    // Spieler
    $("spielerListe").innerHTML = st.spieler.map(function (s, i) {
      var farbe = W3() ? W3().farbe(i) : "#888";
      var zeichen = st.teil === "waehlen" ? (st.wahl[s.id] != null ? "✓" : "…") : st.teil === "reihe" && st.warteAuf === s.id ? "?" : "";
      return '<div class="ss-sp' + (s.id === me ? " ich" : "") + '" style="--f:' + farbe + '"><span class="ss-farbe"></span><span class="ss-name">' +
        (s.bot ? "🤖 " : "") + esc(s.name) + '</span><b>' + s.punkte + '</b><span class="ss-zeichen">' + zeichen + "</span></div>";
    }).join("");
    // Status + Knöpfe
    var status = "", knoepfe = "";
    var figur = wort(st, "figur"), reihe = wort(st, "reihe");
    if (!p) status = tr("sixth.st.spectate", {}, "Du schaust zu.");
    else if (st.teil === "waehlen") {
      if (st.wahl[me] != null) {
        var warten = st.spieler.filter(function (s) { return st.wahl[s.id] == null; }).map(function (s) { return s.name; });
        status = tr("sixth.st.waitOthers", { namen: warten.join(", ") }, "Warte auf: {namen}");
      } else if (auswahl != null) {
        var r = R.zielReihe(st.reihen, auswahl), info;
        if (r < 0) info = tr("sixth.st.hintLow", { reihe: reihe }, "kleiner als alle Reihen – du müsstest eine {reihe} nehmen");
        else if (st.reihen[r].length >= R.PLAETZE) info = tr("sixth.st.hintFull", { r: r + 1, p: R.summe(st.reihen[r]) }, "würde Reihe {r} überlaufen lassen (+{p})");
        else info = tr("sixth.st.hintOk", { r: r + 1, platz: st.reihen[r].length + 1 }, "geht in Reihe {r} auf Platz {platz}");
        status = hilfeAn(st) ? tr("sixth.st.selected", { figur: figur, n: auswahl, info: info }, "{figur} {n}: {info}. Nochmal antippen oder losschicken.")
          : tr("sixth.st.selectedPlain", { figur: figur, n: auswahl }, "{figur} {n} ausgewählt. Nochmal antippen oder losschicken.");
        knoepfe = '<button type="button" class="ss-knopf primaer" data-aktion="senden">' + esc(tr("sixth.btn.send", { n: auswahl }, "{n} losschicken")) + "</button>";
      } else status = tr("sixth.st.pick", { figuren: wort(st, "figuren") }, "Tippe einen deiner {figuren} hinter dem Sichtschutz an.");
    } else if (st.teil === "reihe") {
      var k = st.aufdeck && st.aufdeck.karten[st.aufdeck.pos];
      if (st.warteAuf === me) {
        status = tr("sixth.st.chooseRow", { n: k ? k.n : "", reihe: reihe }, "Deine {n} ist kleiner als jedes Reihenende – tippe die {reihe} an, die du nimmst.");
        knoepfe = st.reihen.map(function (rr, i) {
          return '<button type="button" class="ss-knopf" data-aktion="reihe" data-r="' + i + '">' + esc(tr("sixth.btn.take", { r: i + 1, p: R.summe(rr) }, "Reihe {r} (+{p})")) + "</button>";
        }).join("");
      } else {
        var wer = st.spieler.find(function (s) { return s.id === st.warteAuf; });
        status = tr("sixth.st.waitRow", { name: wer ? wer.name : "?" }, "{name} wählt eine Reihe …");
      }
    } else status = tr("sixth.st.reveal", {}, "Aufgedeckt! Die Figuren stellen sich an.");
    $("status").textContent = status;
    var ak = $("aktionen");
    if (ak.dataset.sig !== knoepfe) { ak.innerHTML = knoepfe; ak.dataset.sig = knoepfe; }
    ak.hidden = !knoepfe;
    // Punktetabelle (Ausklapp-Leiste)
    $("punkteBox").innerHTML = '<table class="ss-tabelle"><tr><th>' + esc(tr("sixth.scores.player", {}, "Spieler")) + "</th><th>" +
      esc(tr("sixth.scores.points", {}, "Punkte")) + "</th><th>" + esc(tr("sixth.scores.taken", { figuren: wort(st, "figuren") }, "Genommen")) + "</th></tr>" +
      st.spieler.slice().sort(function (a, b) { return a.punkte - b.punkte; }).map(function (s) {
        return "<tr" + (s.id === me ? ' class="ich"' : "") + "><td>" + esc(s.name) + "</td><td>" + s.punkte + "</td><td>" + s.genommen + "</td></tr>";
      }).join("") + "</table>" +
      '<p class="ss-klein">' + esc(tr("sixth.scores.rule", {}, "66 = 7 · Schnapszahl = 5 · Vielfache von 12 = 3 · Vielfache von 6 = 2 · sonst 1")) + "</p>";
    $("raumOut").textContent = raum.kit ? window.BFNetz.zeige(raum.kit.room) : "—";
    if (st.aufdeck && st.aufdeck.zug !== letzterZug) letzterZug = st.aufdeck.zug;
  }

  // Knöpfe
  $("aktionen").addEventListener("click", function (e) {
    var b = e.target.closest("[data-aktion]");
    if (!b) return;
    if (b.dataset.aktion === "senden") senden();
    if (b.dataset.aktion === "reihe") zug({ t: "reihe", r: +b.dataset.r });
  });
  $("abstimmung").addEventListener("click", function (e) {
    var b = e.target.closest("[data-stimme]"), st = raum.kit && raum.kit.state;
    if (!b || !st || !st.abstimmung) return;
    zug({ t: "stimme", id: st.abstimmung.id, ja: b.dataset.stimme === "1" });
  });
  $("einstBox").addEventListener("change", function (e) {
    if (!raum.kit || !raum.kit.host) return;
    if (e.target.id === "einstHilfe") zug({ t: "vorschlag", art: "hilfe", wert: e.target.checked });
    if (e.target.id === "einstSkin") zug({ t: "vorschlag", art: "skin", wert: e.target.value });
  });
  $("basisBtn").addEventListener("click", function () { if (W3()) W3().zurBasis(); });
  $("mitteBtn").addEventListener("click", function () { if (W3()) W3().uebersicht(); });
  $("inviteBtn").addEventListener("click", function () {
    var kit = raum.kit; if (!kit) return;
    var link = kit.inviteLink();
    (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(
      function () { toast(tr("sixth.copied", {}, "Einladungslink kopiert.")); }, function () { toast(link); });
  });
  var toastT = null;
  function toast(m) {
    var el = $("toast"); el.textContent = m; el.classList.add("zeigen");
    clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove("zeigen"); }, 2600);
  }

  // Ausklapp-Leiste (Regel 11) und Vollbild (Regel 13)
  if (window.BFKlapp) BFKlapp.leiste($("klappLeiste"), { eintraege: [
    { id: "einst", symbol: "⚙️", titel: { key: "sixth.settings", fallback: "Einstellungen" }, inhalt: $("einstBox"), wann: "immer" },
    { id: "punkte", symbol: "📊", titel: { key: "sixth.klapp.scores", fallback: "Punkte" }, inhalt: $("punkteBox"), wann: "immer" },
    { id: "regeln", symbol: "📖", titel: { key: "sixth.klapp.rules", fallback: "Regeln" }, inhalt: $("regelnBox"), wann: "immer" },
    { id: "raum", symbol: "🏠", titel: { key: "sixth.klapp.room", fallback: "Raum" }, inhalt: $("raumBox"), wann: "immer" }
  ] });
  if (window.BFVollbild) BFVollbild.init({ knoepfe: [$("fsBtn")], wechsel: function (on) {
    var b = $("fsBtn"), k = on ? "sixth.fullscreenExit" : "sixth.fullscreen", t = tr(k, {}, on ? "Vollbild beenden" : "Vollbild");
    b.textContent = on ? "✕" : "⛶"; b.dataset.i18nTitle = k; b.dataset.i18nAria = k; b.title = t; b.setAttribute("aria-label", t);
  } });

  // Figurenbilder für die Meeple-Wahl im Menü (gemeinsame Bibliothek)
  var bilderGefragt = false;
  function figurenBilder() {
    if (bilderGefragt || !W3()) return;
    bilderGefragt = true;
    W3().figurenBilder({}).then(function (map) { raum.menu.bilder(map); }, function () {});
  }
  window.addEventListener("sixth3d-ready", function () { figurenBilder(); render(); });
  window.addEventListener("sixth3d-fehlt", function () { $("ohne3d").hidden = false; });
  window.addEventListener("brettspiele-language-change", function () { $("aktionen").dataset.sig = "x"; render(); });
  if (W3()) figurenBilder();
  if (window.THREE === undefined && window.Sixth3D === null) $("ohne3d").hidden = false;

  // Konsole/Tests
  window.__sixth = { raum: raum, regeln: R, render: render, zug: zug, auswahl: function (n) { tippeFigur(n); } };
  render();
})();
