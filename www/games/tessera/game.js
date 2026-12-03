/* Tessera — Steuerung: Menü/Netz (BFRaum), Host-Ablauf, Bots, Zugzeit, Bedienleiste.

   Regeln: logik.js (TesseraLogik, rein). Plättchen: plaettchen.js. Darstellung: welt3d.js
   (Tessera3D) + skins/*.js. Mehrspieler aus der gemeinsamen Bibliothek (Regel 10): nur der
   Host verändert den Stand (kit.setState), alle anderen schicken Züge mit kit.send({ t: … }).
   Der Stapel steht nicht im Stand — der Host zieht erst im Moment des Ziehens aus den Restzahlen. */
(function () {
  "use strict";
  var GAME = "tessera";
  var R = window.TesseraLogik, SKINS = window.TesseraSkins || {};
  var $ = function (id) { return document.getElementById(id); };
  var I18N = window.BFI18N || null;
  function tr(key, vars, fallback) {
    if (I18N) return I18N.t(key, vars || {}, fallback);
    return (fallback || key).replace(/\{(\w+)\}/g, function (_, k) { return vars && vars[k] != null ? vars[k] : ""; });
  }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clone(o) { return JSON.parse(JSON.stringify(o || {})); }
  var W3 = function () { return window.Tessera3D || null; };
  var FIGUREN = (window.BFTisch3D && window.BFTisch3D.figuren) || [];
  var MAX_SPIELER = 6;
  function skinVon(id) { return SKINS[id] || SKINS.insel; }
  // Logo + Akzentfarbe je Welt: button.svg (Inselfarben) wird mit der Palette des Skins umgefärbt
  var LOGO_INSEL = { "#22b8c8": 0, "#5fd3c7": 1, "#ffd27a": 2, "#ff8a78": 2, "#1b93b5": 3, "#2a6fb6": 3, "#8fd16f": 4 };
  var logoSvg = null, logoCache = {}, logoSkin = "";
  fetch("./button.svg").then(function (r) { return r.text(); }).then(function (t) { logoSvg = t; logoSkin = ""; render(); }).catch(function () {});
  function logoFuer(id) {
    var sk = skinVon(id), F = sk.farben || {};
    if (!logoSvg || id === "insel" || !F.logo) return "./button.svg";
    if (logoCache[id]) return logoCache[id];
    var svg = logoSvg.replace(/fill="(#[0-9a-fA-F]{6})"/g, function (all, c) {
      var i = LOGO_INSEL[c.toLowerCase()];
      if (i != null && F.logo[i]) return 'fill="' + F.logo[i] + '"';
      if (c.toLowerCase() === "#0b3a52" && F.grund) return 'fill="' + F.grund + '"';
      return all;
    });
    return (logoCache[id] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
  }
  function weltFarben(id) {
    var sk = skinVon(id), F = sk.farben || {}, url = logoFuer(id);
    if (id !== logoSkin) {
      if (logoSvg) logoSkin = id;
      document.body.style.setProperty("--tes-akzent", F.akzent || "#22b8c8");
      var m = $("menu"); if (m) m.style.setProperty("--bfm-akzent", F.akzent || "#22b8c8");
    }
    // Das Menü baut sein Logo bei jedem Neuzeichnen neu → jedes Mal prüfen
    document.querySelectorAll(".tes-titel img, #menu .bfm-logo").forEach(function (img) { if (img.getAttribute("src") !== url) img.setAttribute("src", url); });
  }
  function wort(skinId, k) { var w = skinVon(skinId).worte[k]; return tr(w[0], {}, w[1]); }
  function wortMehr(skinId, k) { var w = skinVon(skinId).worte[k]; return tr(w[0] + ".pl", {}, w[1]); }

  // Bots bekommen feste, freie Figuren — dieselben in Lobby und Spiel
  var BOT_FOLGE = ["roboter", "alien", "astronaut", "pirat", "taucher", "yeti", "koch", "pilot", "ninja", "detektiv", "wikinger", "cowgirl"];
  function botFiguren(belegt, n) {
    var frei = BOT_FOLGE.concat(FIGUREN).filter(function (id, i, a) { return a.indexOf(id) === i && FIGUREN.indexOf(id) >= 0 && belegt.indexOf(id) < 0; });
    var out = []; for (var i = 0; i < n; i++) out.push(frei[i % Math.max(1, frei.length)] || "roboter");
    return out;
  }

  // ======================================================================
  // Host: Start, Züge, Ablauf
  // ======================================================================
  // Bot-Namen: was der Gastgeber im Menü eingetragen hat (sonst „Bot n“)
  // (steht seit raum.js 2026-11-10 auch in lobby.botNamen → Gäste sehen dieselben Namen)
  function botName(i, lobby) {
    var n = (lobby && lobby.botNamen && lobby.botNamen[i]) || (raum && raum.kit && raum.kit.host ? ((raum.menu.wahl().botNamen || [])[i] || "") : "");
    return n || tr("tes.bot", { n: i + 1 }, "Bot " + (i + 1));
  }
  function startzustand(lobby) {
    var f = lobby.felder || {};
    var stufe = f.botStufe === "leicht" ? 1 : 2;
    var spieler = lobby.spieler.map(function (p) { return { id: p.id, name: p.name, fig: FIGUREN.indexOf(p.figur) >= 0 ? p.figur : null, bot: 0 }; });
    var bf = botFiguren(spieler.map(function (p) { return p.fig; }), lobby.bots || 0);
    for (var i = 0; i < (lobby.bots || 0); i++) spieler.push({ id: "bot" + i, name: botName(i, lobby), fig: bf[i], bot: stufe });
    if (spieler.length < 2) return { fehler: tr("tes.err.tooFew", {}, "Mindestens 2 Spieler – füge Bots hinzu.") };
    if (spieler.length > MAX_SPIELER) return { fehler: tr("tes.err.max", { n: MAX_SPIELER }, "Höchstens {n} Spieler.") };
    var doppelt = f.sets === "zwei" || (f.sets !== "eins" && spieler.length >= 5);
    var st = R.neuesSpiel(spieler, { doppelt: doppelt });
    st.skin = SKINS[f.skin] ? f.skin : "insel";
    st.einst = { zugzeit: +f.zugzeit || 0, acc: f.acc !== false };
    return st;
  }
  function commit(st) {
    st.seq = (st.seq || 0) + 1;
    var z = st.einst && st.einst.zugzeit;
    if (st.teil === "legen" && z) { if (st.fristZug !== st.zugNr) { st.frist = Date.now() + z * 1000; st.fristZug = st.zugNr; } }
    else if (st.teil !== "figur") st.frist = 0;
    raum.kit.setState(st);
  }
  function endeSetzen(st) {
    var liste = R.rangliste(st), sieger = liste.filter(function (p) { return p.sieger; });
    st.phase = "ende";
    st.ende = {
      titel: sieger.length > 1 ? tr("tes.end.tie", { p: sieger[0].punkte }, "Gleichstand mit {p} Punkten!")
        : tr("tes.end.win", { name: sieger[0].name, p: sieger[0].punkte }, "{name} gewinnt mit {p} Punkten!"),
      text: tr("tes.end.text", { n: Object.keys(st.brett).length }, "{n} Plättchen bilden die fertige Welt."),
      zeilen: liste.map(function (p) { return { name: p.name, wert: p.punkte, sieger: p.sieger }; })
    };
  }
  function hostOp(op, von) {
    var kit = raum.kit;
    if (!kit || !kit.host || !op || !kit.state || kit.state.phase !== "spiel") return;
    var st = clone(kit.state), ok = false;
    if (op.t === "lege") { ok = R.lege(st, von, op.x, op.y, op.r); if (ok) delete st.zeige; }
    else if (op.t === "zeige") {          // Wahl des Spielers am Zug, damit die anderen zusehen können
      if (st.teil !== "legen" || !st.ziehung || R.index(st, von) !== st.am) return;
      var zg = { nr: st.ziehung.nr, x: op.x | 0, y: op.y | 0, r: ((op.r | 0) % 4 + 4) % 4 };
      if (st.zeige && st.zeige.nr === zg.nr && st.zeige.x === zg.x && st.zeige.y === zg.y && st.zeige.r === zg.r) return;
      st.zeige = zg; ok = true;
    }
    else if (op.t === "figur") ok = R.setze(st, von, op.s);
    else if (op.t === "ende" && op.seq === st.seq && st.teil === "fertig") { endeSetzen(st); ok = true; }
    if (ok) commit(st);
  }
  function zug(op) {
    var kit = raum.kit;
    if (!kit) return;
    if (kit.host) hostOp(op, kit.me.id);
    else kit.send(op);
  }

  // Bots, Abwesende, Zugzeit und das Spielende plant nur der Host.
  var planTimer = [], planSig = "", abwesendSeit = {};
  var ABWESEND_MS = 20000;
  function leere() { planTimer.forEach(clearTimeout); planTimer = []; }
  function spaeter(ms, fn) { planTimer.push(setTimeout(fn, Math.max(0, ms))); }
  function steuertHost(p, kit) {      // -1: Mensch ist da; sonst ms, bis der Host für ihn zieht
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
    if (st.teil === "fertig") {
      var dauer = endeDauer(st);
      spaeter(dauer, function () { hostOp({ t: "ende", seq: st.seq }, kit.me.id); });
      return;
    }
    var p = st.spieler[st.am]; if (!p) return;
    var w = steuertHost(p, kit), stufe = p.bot || 1;
    var frist = st.frist ? st.frist - Date.now() : -1;
    if (w < 0 && frist < 0) return;            // Mensch ist da, keine Zugzeit
    var zeigt = st.teil === "legen" && st.zeige && st.ziehung && st.zeige.nr === st.ziehung.nr && st.zeige.bot;
    var warte = w >= 0 ? w + (p.bot ? (st.teil === "legen" ? (zeigt ? 1000 : 900 + Math.random() * 700) : 750) : 400) : frist;
    if (w >= 0 && frist >= 0) warte = Math.min(warte, frist);
    var mitFigur = w >= 0;                     // Zeit abgelaufen: Plättchen legen, keine Figur
    spaeter(warte, function () {
      var cur = raum.kit && raum.kit.state;
      if (!cur || cur.seq !== st.seq) return;
      if (!p.bot && w >= 0 && steuertHost(p, raum.kit) !== 0 && !(cur.frist && cur.frist <= Date.now())) { planSig = ""; planen(); return; }
      var c = clone(cur);
      if (c.teil === "legen") {
        // Bots zeigen erst, wo sie legen wollen (die anderen sehen das Plättchen dort schweben), dann legen sie
        var zg = c.zeige && c.zeige.nr === c.ziehung.nr && c.zeige.bot && botPlan[p.id] != null ? c.zeige : null;
        if (zg) { var bs = botPlan[p.id]; delete c.zeige; if (R.lege(c, p.id, zg.x, zg.y, zg.r)) { botPlan[p.id] = bs; commit(c); } return; }
        var z = R.botZug(c, mitFigur ? stufe : 1);
        if (!z) return;
        botPlan[p.id] = mitFigur ? z.s : -1;
        if (p.bot) { c.zeige = { nr: c.ziehung.nr, x: z.x, y: z.y, r: z.r, bot: 1 }; commit(c); return; }
        delete c.zeige;
        if (R.lege(c, p.id, z.x, z.y, z.r)) commit(c);
      } else if (c.teil === "figur") {
        var s = botPlan[p.id] != null ? botPlan[p.id] : -1;
        if (R.figurOptionen(c).indexOf(s) < 0) s = -1;
        delete botPlan[p.id];
        if (R.setze(c, p.id, s)) commit(c);
      }
    });
  }
  var botPlan = {};

  // ======================================================================
  // Netz (BFRaum)
  // ======================================================================
  var skinOptionen = Object.keys(SKINS).map(function (id) { return { wert: id, text: SKINS[id].name }; });
  var raum = window.BFRaum.start({
    spiel: GAME,
    element: $("menu"),
    menu: {
      rahmen: "karte",
      titel: { key: "tes.title", fallback: "Tessera" },
      untertitel: { key: "tes.menuIntro", fallback: "Lege Plättchen an, lass eine Welt wachsen und setze deine Figuren klug: Wer Dörfer, Routen und Wahrzeichen vollendet, punktet." },
      logo: "./button.svg",
      akzent: "#22b8c8",
      figur: true, stuhl: false,
      oeffentlich: true,
      bots: { min: 0, max: 5, wert: 2 },
      felder: [
        { id: "skin", typ: "auswahl", label: { key: "tes.skin", fallback: "Welt" }, optionen: skinOptionen },
        { id: "botStufe", typ: "auswahl", label: { key: "tes.botLevel", fallback: "Bots" }, optionen: [
          { wert: "mittel", text: { key: "tes.bot.medium", fallback: "Mittel" } },
          { wert: "leicht", text: { key: "tes.bot.easy", fallback: "Leicht" } }] },
        { id: "zugzeit", typ: "auswahl", label: { key: "tes.turnTime", fallback: "Zugzeit" }, optionen: [
          { wert: "0", text: { key: "tes.turnTime.off", fallback: "Ohne Limit" } },
          { wert: "30", text: { key: "tes.turnTime.30", fallback: "30 Sekunden" } },
          { wert: "60", text: { key: "tes.turnTime.60", fallback: "60 Sekunden" } },
          { wert: "90", text: { key: "tes.turnTime.90", fallback: "90 Sekunden" } }] },
        { id: "sets", typ: "auswahl", label: { key: "tes.sets", fallback: "Plättchen" }, optionen: [
          { wert: "auto", text: { key: "tes.sets.auto", fallback: "Automatisch (ab 5 Spielern zwei Sets)" } },
          { wert: "eins", text: { key: "tes.sets.one", fallback: "Ein Set (73 Plättchen)" } },
          { wert: "zwei", text: { key: "tes.sets.two", fallback: "Zwei Sets gemischt (145 Plättchen)" } }] },
        { id: "acc", typ: "schalter", wert: true, label: { key: "tes.acc", fallback: "Welt-Accessoires für die Figuren (z. B. Strohhut)" } }
      ]
    },
    regeln: function () { return $("regelnBox").innerHTML; },
    onStart: function (lobby) {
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
    // „Spiel verlassen“: die Bibliothek setzt nur ihr Menü zurück — Spielansicht, Welt und Musik
    // setzt das Spiel selbst zurück, sonst bliebe die Partie unter dem Startmenü stehen.
    onVerlassen: function () {
      endeStop();
      leere(); planSig = ""; auswahl = null; figurWahl = null; botPlan = {};
      render();
    }
  });

  // ======================================================================
  // Oberfläche
  // ======================================================================
  var auswahl = null, drehung = 0, figurWahl = null, uiZug = "", musikLaeuft = false, gebiete = false;
  var bilder = {}, letzteZiehung = 0;
  function kit() { return raum.kit; }
  function ichIndex(st) { var k = kit(); return k && st && st.spieler ? R.index(st, k.me.id) : -1; }
  function imSpiel(st) { return !!st && st.phase === "spiel"; }
  function mitWelt(st) { return !!st && (st.phase === "spiel" || st.phase === "ende") && !!st.brett; }

  function lobbyListe(st) {
    var k = kit(); if (!k || !st || !st.lobby) return [];
    var l = st.lobby, looks = l.looks || {}, bereit = l.bereit || {};
    var liste = k.players().map(function (p) {
      return { name: p.name, fig: (looks[p.id] || {}).figur || "pirat", bot: false, bereit: p.host ? true : !!bereit[p.id] };
    });
    var bf = botFiguren(liste.map(function (p) { return p.fig; }), l.bots || 0);
    for (var i = 0; i < (l.bots || 0); i++) liste.push({ name: botName(i, l), fig: bf[i], bot: true, bereit: true });
    return liste.slice(0, MAX_SPIELER + 4);
  }

  function render() {
    var k = kit(), st = k && k.state;
    var spiel = imSpiel(st), welt = mitWelt(st);
    document.body.classList.toggle("tes-imspiel", spiel);
    document.body.classList.toggle("tes-lobby", !!k && (!st || !st.phase || st.phase === "lobby"));
    $("spiel").classList.toggle("hidden", !spiel);
    var ich = ichIndex(st);
    // Zug-bezogene Auswahl zurücksetzen, wenn sich der Zug ändert
    var zSig = spiel ? st.zugNr + ":" + st.teil : "";
    if (zSig !== uiZug) { uiZug = zSig; auswahl = null; figurWahl = null; }
    if (spiel && st.teil === "legen" && st.ziehung && ich === st.am) { vorschlag(st); meldeAuswahl(st); }
    if (spiel && st.teil === "figur" && ich === st.am && nahZug !== st.zugNr && W3()) { nahZug = st.zugNr; W3().nahAn(st.letzte.x, st.letzte.y); }
    else if (W3() && !(spiel && st.teil === "figur" && ich === st.am)) W3().nahEnde();
    var w = W3();
    if (w) {
      var lobbyFelder = st && st.lobby && st.lobby.felder || {};
      w.sync({
        modus: welt ? "spiel" : (k && (!st || !st.phase || st.phase === "lobby")) ? "lobby" : "menu",
        skin: welt ? st.skin : (lobbyFelder.skin || (raum.menu.wahl().felder || {}).skin || "insel"),
        st: welt ? st : null, ich: ich,
        lobby: k ? lobbyListe(st) : null,
        accessoires: welt ? !(st.einst && st.einst.acc === false) : lobbyFelder.acc !== false,
        auswahl: spiel && st.teil === "legen" && ich === st.am ? (auswahl ? { x: auswahl.x, y: auswahl.y, r: drehung } : null) : null,
        figurWahl: figurWahl,
        onFeld: tippeFeld, onFigur: tippeFigur, onVorschau: function () { drehen(1); }
      });
    }
    if (spiel) {
      if (!musikLaeuft && w) { musikLaeuft = true; w.musik(true); }
      renderHud(st, ich);
      if (st.ziehung && st.ziehung.nr !== letzteZiehung) {
        if (letzteZiehung && st.ziehung.zurueck && st.ziehung.zurueck.length)
          toast(tr("tes.toast.returned", { n: st.ziehung.zurueck.length }, "{n} Plättchen passte nirgends – zurück in den Stapel, neu gezogen."));
        letzteZiehung = st.ziehung.nr;
      }
    } else {
      if (musikLaeuft && w && !(st && st.phase === "ende")) { musikLaeuft = false; w.musik(false); }
      letzteZiehung = 0;
    }
    if (spiel && st.teil === "fertig" && st.endwertung) endeStart(st);
    else if (endSeq) endeStop();
    weltFarben(welt ? st.skin : (st && st.lobby && st.lobby.felder && st.lobby.felder.skin) || (raum.menu.wahl().felder || {}).skin || "insel");
    if (k && k.host) planen();
  }

  // Eigene Wahl (Feld + Drehung) kurz verzögert melden → die anderen sehen das Plättchen dort schweben
  var meldeSig = "", meldeTimer = 0;
  function meldeAuswahl(st) {
    if (!auswahl) return;
    var sig = st.ziehung.nr + ":" + auswahl.x + "," + auswahl.y + "," + drehung;
    if (sig === meldeSig) return;
    meldeSig = sig; clearTimeout(meldeTimer);
    var a = { x: auswahl.x, y: auswahl.y, r: drehung };
    meldeTimer = setTimeout(function () { if (meinLegen()) zug({ t: "zeige", x: a.x, y: a.y, r: a.r }); }, 250);
  }

  // ----- Eingaben -----
  function meinLegen() { var st = kit() && kit().state; return imSpiel(st) && st.teil === "legen" && ichIndex(st) === st.am ? st : null; }
  function meinFigur() { var st = kit() && kit().state; return imSpiel(st) && st.teil === "figur" && ichIndex(st) === st.am ? st : null; }
  // Feld antippen/hinziehen: Plättchen dorthin. Nochmal auf dasselbe Feld tippen = drehen.
  function tippeFeld(x, y, rots, gezogen) {
    var st = meinLegen(); if (!st) return;
    if (auswahl && auswahl.x === x && auswahl.y === y) { if (!gezogen) drehen(1); return; }
    auswahl = { x: x, y: y };
    if (rots.indexOf(drehung) < 0) drehung = rots[0];
    if (W3()) W3().klang("figur", { volume: 0.25, rate: 1.6 });
    render();
  }
  function drehungenHier(st) {
    if (!auswahl) return [];
    return [0, 1, 2, 3].filter(function (r) { return R.passt(st.brett, st.ziehung.t, auswahl.x, auswahl.y, r); });
  }
  // Drehen springt nur zwischen den Drehungen, die an diesem Feld passen
  function drehen(d) {
    var st = meinLegen(); if (!st) return;
    var gueltig = drehungenHier(st);
    if (!auswahl || !gueltig.length) { drehung = (drehung + d + 4) % 4; render(); return; }
    if (gueltig.length === 1 && gueltig[0] === drehung) {
      if (W3()) W3().klang("fehler", { volume: 0.5 });
      toast(tr("tes.toast.oneRot", {}, "Hier passt nur diese Drehung – tippe ein anderes Feld an oder zieh das Plättchen dorthin."));
      return;
    }
    var r = drehung;
    for (var i = 0; i < 4; i++) { r = (r + d + 4) % 4; if (gueltig.indexOf(r) >= 0) break; }
    drehung = r;
    if (W3()) W3().klang("figur", { volume: 0.2, rate: 2 });
    render();
  }
  // Zu Beginn des eigenen Zuges: Plättchen gleich auf ein passendes Feld nahe dem Blickpunkt legen
  // (gültig gedreht) und die Kamera so stellen, dass alle Anlegestellen zu sehen sind.
  var autoZug = "", nahZug = -1;
  function vorschlag(st) {
    var sig = st.zugNr + ":" + st.ziehung.nr;
    if (autoZug === sig || auswahl) return;
    autoZug = sig;
    var moegl = R.moeglichkeiten(st.brett, st.ziehung.t);
    if (!moegl.length || !W3()) return;
    var felder = {}, liste = [];
    moegl.forEach(function (m) { var k = m.x + "," + m.y; if (!felder[k]) { felder[k] = []; liste.push({ x: m.x, y: m.y }); } felder[k].push(m.r); });
    var bp = st.letzte || W3().blickpunkt(), best = liste[0], bd = Infinity;
    liste.forEach(function (f) { var d = Math.hypot(f.x - bp.x, f.y - bp.y); if (d < bd) { bd = d; best = f; } });
    auswahl = { x: best.x, y: best.y };
    drehung = felder[best.x + "," + best.y][0];
    W3().zeigeFelder(liste.concat([{ x: st.letzte.x, y: st.letzte.y }]));
  }
  function legen() {
    var st = meinLegen(); if (!st || !auswahl) return;
    if (!R.passt(st.brett, st.ziehung.t, auswahl.x, auswahl.y, drehung)) { if (W3()) W3().klang("fehler"); toast(tr("tes.st.invalidRot", {}, "In dieser Drehung passt es hier nicht – drehe weiter.")); return; }
    var a = auswahl; auswahl = null;
    zug({ t: "lege", x: a.x, y: a.y, r: drehung });
  }
  function tippeFigur(s) {
    var st = meinFigur(); if (!st) return;
    if (figurWahl === s) { setzen(); return; }
    figurWahl = s; render();
  }
  function setzen() { if (!meinFigur() || figurWahl == null) return; var s = figurWahl; figurWahl = null; zug({ t: "figur", s: s }); }
  function ohneFigur() { if (!meinFigur()) return; figurWahl = null; zug({ t: "figur", s: -1 }); }

  // ----- HUD -----
  function figurBild(fig) { return bilder[fig] ? '<img src="' + bilder[fig] + '" alt="">' : '<span class="tes-sp-emoji">🙂</span>'; }
  function renderHud(st, ich) {
    var skin = st.skin, w = W3();
    var rest = R.restAnzahl(st);
    var info = '<span class="tes-pill" title="' + esc(tr("tes.hud.stackTitle", {}, "Plättchen im Stapel")) + '">🂠 ' + rest + "</span>";
    if (st.frist && st.teil !== "fertig") {
      var s = Math.max(0, Math.ceil((st.frist - Date.now()) / 1000));
      info += '<span class="tes-pill' + (s <= 10 ? " knapp" : "") + '">⏱ ' + s + "s</span>";
    }
    $("info").innerHTML = info;
    // Spieler: Figur, Name, Punkte, freie Figuren
    $("spielerListe").innerHTML = st.spieler.map(function (p, i) {
      var farbe = w ? w.farbe(i) : "#888", dran = i === st.am && st.teil !== "fertig";
      var punkte = ""; for (var f = 0; f < R.FIGUREN; f++) punkte += '<i class="' + (f < p.frei ? "an" : "") + '"></i>';
      return '<div class="tes-sp' + (i === ich ? " ich" : "") + (dran ? " dran" : "") + '" style="--f:' + farbe + '">' +
        '<span class="tes-sp-bild">' + figurBild(p.fig) + "</span>" +
        '<span class="tes-sp-text"><span class="tes-sp-name">' + (p.bot ? "🤖 " : "") + esc(p.name) + "</span>" +
        '<span class="tes-sp-figuren" title="' + esc(tr("tes.hud.free", { n: p.frei, figur: wortMehr(skin, "figur") }, "{n} freie {figur}")) + '">' + punkte + "</span></span>" +
        '<b data-sp="' + i + '">' + punkteAnzeige(st, i) + "</b></div>";
    }).join("");
    // Status + Knöpfe
    var status = "", knoepfe = "", dran = st.spieler[st.am], meins = ich === st.am;
    if (st.teil === "fertig") {
      status = tr("tes.st.final", {}, "Alle Plättchen liegen – Endwertung!");
      if (endSeq && !endSeq.fertig) knoepfe = '<button type="button" class="tes-knopf" data-aktion="endeweiter">' + esc(tr("tes.btn.skipEnd", {}, "⏩ Überspringen")) + "</button>";
    }
    else if (ich < 0) status = tr("tes.st.spectate", { name: dran.name }, "Du schaust zu. {name} ist am Zug.");
    else if (st.teil === "legen" && meins) {
      var gueltig = auswahl && R.passt(st.brett, st.ziehung.t, auswahl.x, auswahl.y, drehung);
      if (!auswahl) status = tr("tes.st.place", {}, "Tippe auf ein leuchtendes Feld, um dein Plättchen dort anzulegen.");
      else if (gueltig && drehungenHier(st).length === 1) status = tr("tes.st.placeOk1", {}, "Passt! Hier geht nur diese Drehung. Anderes Feld antippen oder das Plättchen hinziehen – dann ✓ Legen.");
      else if (gueltig) status = tr("tes.st.placeOk", { n: drehungenHier(st).length }, "Passt! ⟳ dreht ({n} Drehungen passen hier). Anderes Feld antippen oder das Plättchen hinziehen – dann ✓ Legen.");
      else status = tr("tes.st.invalidRot", {}, "In dieser Drehung passt es hier nicht – drehe weiter.");
      knoepfe = '<button type="button" class="tes-kachel" data-aktion="drehen" title="' + esc(tr("tes.btn.rotate", {}, "Drehen")) + '"><canvas id="kachelBild" width="152" height="152"></canvas></button>' +
        '<button type="button" class="tes-knopf rund" data-aktion="links" aria-label="' + esc(tr("tes.btn.rotLeft", {}, "Nach links drehen")) + '">⟲</button>' +
        '<button type="button" class="tes-knopf rund" data-aktion="rechts" aria-label="' + esc(tr("tes.btn.rotRight", {}, "Nach rechts drehen")) + '">⟳</button>' +
        '<button type="button" class="tes-knopf primaer" data-aktion="legen"' + (gueltig ? "" : " disabled") + ">" + esc(tr("tes.btn.place", {}, "✓ Legen")) + "</button>";
    } else if (st.teil === "legen") status = tr("tes.st.othersPlace", { name: dran.name }, "{name} legt ein Plättchen …");
    else if (st.teil === "figur" && meins) {
      var A = R.analysiere(st.brett), k0 = R.key(st.letzte.x, st.letzte.y);
      if (figurWahl != null) {
        var art = R.typ(st.brett[k0].t).gebiete[figurWahl].a;
        status = tr("tes.st.figureChosen", { gebiet: wort(skin, art) }, "{gebiet}: nochmal tippen oder ✓ Setzen.");
      } else status = tr("tes.st.figure", { figur: wort(skin, "figur") }, "Setze einen {figur} auf ein markiertes Gebiet – oder weiter ohne.");
      knoepfe = '<button type="button" class="tes-knopf" data-aktion="ohne">' + esc(tr("tes.btn.skip", {}, "Ohne Figur weiter")) + "</button>" +
        '<button type="button" class="tes-knopf primaer" data-aktion="setzen"' + (figurWahl == null ? " disabled" : "") + ">" + esc(tr("tes.btn.set", {}, "✓ Setzen")) + "</button>";
      void A;
    } else if (st.teil === "figur") status = tr("tes.st.othersFigure", { name: dran.name, figur: wort(skin, "figur") }, "{name} überlegt, wohin der {figur} kommt …");
    $("status").textContent = status;
    var ak = $("aktionen"), sig = knoepfe + "|" + (st.ziehung ? st.ziehung.t : "");
    if (ak.dataset.sig !== sig) { ak.innerHTML = knoepfe; ak.dataset.sig = sig; }
    ak.hidden = !knoepfe;
    var kb = $("kachelBild");
    if (kb && st.ziehung && w) {
      var c = kb.getContext("2d"), kbSig = st.ziehung.t + ":" + drehung + ":" + skin;
      if (kb.dataset.sig !== kbSig) { kb.dataset.sig = kbSig; c.clearRect(0, 0, 152, 152); c.drawImage(w.kachelBild(st.ziehung.t, drehung, 152, skin), 0, 0); }
    }
    // Ausklapp-Inhalte
    renderPunkte(st, ich); renderStapel(st); renderLegende(st);
    $("raumOut").textContent = kit() ? window.BFNetz.zeige(kit().room) : "—";
    $("gebieteBtn").setAttribute("aria-pressed", gebiete ? "true" : "false");
    renderTipp(st, ich);
  }
  function renderPunkte(st, ich) {
    var w = W3();
    $("punkteBox").innerHTML = '<table class="tes-tabelle"><tr><th></th><th>' + esc(tr("tes.scores.player", {}, "Spieler")) + "</th><th>" +
      esc(tr("tes.scores.points", {}, "Punkte")) + "</th><th>" + esc(wortMehr(st.skin, "figur")) + "</th></tr>" +
      st.spieler.map(function (p, i) { return { p: p, i: i }; }).sort(function (a, b) { return b.p.punkte - a.p.punkte; }).map(function (o) {
        return "<tr" + (o.i === ich ? ' class="ich"' : "") + '><td><span class="tes-punkt" style="background:' + (w ? w.farbe(o.i) : "#888") + '"></span></td><td>' +
          esc(o.p.name) + "</td><td>" + o.p.punkte + "</td><td>" + o.p.frei + "/" + R.FIGUREN + "</td></tr>";
      }).join("") + "</table>";
  }
  var stapelSig = "";
  function renderStapel(st) {
    var w = W3(); if (!w) return;
    var sig = st.skin + JSON.stringify(st.rest);
    if (sig === stapelSig) return;
    stapelSig = sig;
    var box = $("stapelBox"); box.innerHTML = "";
    var p = document.createElement("p"); p.className = "tes-klein";
    p.textContent = tr("tes.stack.info", { n: R.restAnzahl(st), gesamt: st.gesamt }, "Noch {n} von {gesamt} Plättchen im Stapel. Gezogen wird zufällig – erst in dem Moment, in dem jemand zieht.");
    box.appendChild(p);
    var gitter = document.createElement("div"); gitter.className = "tes-stapel";
    Object.keys(st.rest).forEach(function (id) {
      var el = document.createElement("div"); el.className = "tes-stapel-eintrag" + (st.rest[id] ? "" : " leer");
      el.appendChild(w.kachelBild(id, 0, 112, st.skin));
      var n = document.createElement("b"); n.textContent = "×" + st.rest[id]; el.appendChild(n);
      gitter.appendChild(el);
    });
    box.appendChild(gitter);
  }
  function renderLegende(st) {
    var sk = st.skin, wo = { S: "S", W: "W", M: "M", L: "L" };
    var html = '<ul class="tes-legende">' +
      '<li><b>' + esc(wort(sk, "S")) + "</b> – " + esc(tr("tes.legend.S", { bonus: wort(sk, "bonus") }, "fertig: 2 Punkte je Plättchen + 2 je {bonus}")) + "</li>" +
      '<li><b>' + esc(wort(sk, "W")) + "</b> – " + esc(tr("tes.legend.W", {}, "fertig: 1 Punkt je Plättchen")) + "</li>" +
      '<li><b>' + esc(wort(sk, "M")) + "</b> – " + esc(tr("tes.legend.M", {}, "von 8 Plättchen umgeben: 9 Punkte")) + "</li>" +
      '<li><b>' + esc(wort(sk, "L")) + "</b> – " + esc(tr("tes.legend.L", { S: wortMehr(sk, "S") }, "erst am Ende: 3 Punkte je angrenzendem fertigen {S}")) + "</li></ul>";
    void wo;
    var box = $("legendeBox");
    if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
  }
  // Regeltext mit den Begriffen der gewählten Welt
  function renderRegeln() {
    var k = kit(), st = k && k.state;
    var sk = (st && st.skin) || (st && st.lobby && st.lobby.felder && st.lobby.felder.skin) || (raum.menu.wahl().felder || {}).skin || "insel";
    var v = { S: wort(sk, "S"), Spl: wortMehr(sk, "S"), W: wort(sk, "W"), Wpl: wortMehr(sk, "W"), M: wort(sk, "M"), Mpl: wortMehr(sk, "M"),
      L: wort(sk, "L"), Lpl: wortMehr(sk, "L"), bonus: wort(sk, "bonus"), figur: wort(sk, "figur"), figuren: wortMehr(sk, "figur") };
    $("regelnBox").innerHTML = "<h2>" + esc(tr("tes.rules.title", {}, "So spielt man Tessera")) + "</h2>" +
      "<p>" + esc(tr("tes.rules.goal", v, "Aus vielen Plättchen wächst eine gemeinsame Welt. Wer seine {figuren} in die richtigen Gebiete stellt und diese vollendet, sammelt die meisten Punkte.")) + "</p><ul>" +
      ["turn", "fit", "figure", "complete", "majority", "scoreS", "scoreW", "scoreM", "land", "end", "camera"].map(function (id) {
        return "<li>" + esc(tr("tes.rules." + id, v, REGEL_FALLBACK[id])) + "</li>";
      }).join("") + "</ul>";
  }
  var REGEL_FALLBACK = {
    turn: "Wer dran ist, bekommt ein zufälliges Plättchen aus dem Stapel und legt es an die Welt an. Drehen ist erlaubt.",
    fit: "Jede berührte Kante muss passen: {W} an {W}, {S} an {S}, {L} an {L}. Passt ein Plättchen nirgends, kommt es zurück in den Stapel und es wird neu gezogen.",
    figure: "Danach darfst du einen deiner 7 {figuren} auf ein Gebiet des gerade gelegten Plättchens setzen – aber nur, wenn in diesem zusammenhängenden Gebiet noch niemand steht.",
    complete: "Wird ein Gebiet fertig, wird es sofort gewertet und alle {figuren} darin kehren zu ihren Besitzern zurück.",
    majority: "Wer im Gebiet die meisten {figuren} hat, bekommt die Punkte. Bei Gleichstand bekommen alle Beteiligten die vollen Punkte.",
    scoreS: "{S} (ganz umschlossen): 2 Punkte je Plättchen und 2 je {bonus}.",
    scoreW: "{W} (beide Enden abgeschlossen): 1 Punkt je Plättchen.",
    scoreM: "{M} (alle 8 Nachbarfelder belegt): 9 Punkte.",
    land: "{L} wird erst am Schluss gewertet – {figuren} dort bleiben bis zum Ende liegen.",
    end: "Sind alle Plättchen gelegt, folgt die Endwertung: Unfertige {Wpl} und {Spl} bringen 1 Punkt je Plättchen bzw. {bonus}, ein unfertiges {M} 1 Punkt plus 1 je Nachbar, {L} 3 Punkte je angrenzendem fertigen {S}.",
    camera: "Kamera: ziehen = drehen (am Handy: verschieben), Mausrad oder zwei Finger = zoomen, rechte Maustaste oder zwei Finger = verschieben/drehen. 🎯 zeigt die ganze Welt, 🗺 färbt die Gebiete nach Besitzer."
  };

  // ----- Endwertung Schritt für Schritt: Kamera zum Gebiet, Rechnung als Karte, Punkte zählen hoch -----
  function endeTakt(n) { return n <= 10 ? 2100 : n <= 20 ? 1600 : 1150; }
  function endeDauer(st) { var n = st.endwertung ? st.endwertung.length : 0; return 1400 + n * endeTakt(n) + 2600; }
  var endSeq = null;
  function punkteAnzeige(st, i) {
    if (st.teil === "fertig" && endSeq && endSeq.seq === st.seq && !endSeq.fertig) return endSeq.punkte[i];
    return st.spieler[i].punkte;
  }
  function endeText(st, ev) {
    var sk = st.skin, R2 = ev.rechnung || {}, n = R2.n || 0;
    var namen = ev.sieger.map(function (sp) { return st.spieler[sp] ? st.spieler[sp].name : "?"; }).join(" & ");
    var v = { name: namen, n: n, b: R2.b || 0, p: ev.punkte, W: wort(sk, "W"), S: wort(sk, "S"), M: wort(sk, "M"), L: wort(sk, "L"),
      Spl: wortMehr(sk, "S"), bonus: wortMehr(sk, "bonus") };
    var T = {
      W: ["tes.end.calcW", "{W}, noch offen: {n} Plättchen × 1 = {p}"],
      S: ["tes.end.calcS", "{S}, noch offen: {n} Plättchen + {b} {bonus} = {p}"],
      M: ["tes.end.calcM", "{M} mit {n} Nachbarn: 1 + {n} = {p}"],
      L: ["tes.end.calcL", "{L} an {n} fertigen {Spl}: {n} × 3 = {p}"]
    }[ev.art];
    return { wer: namen, rechnung: tr(T[0], v, T[1]) };
  }
  function endeStart(st) {
    if (endSeq && endSeq.seq === st.seq) return;
    endeStop();
    var evs = st.endwertung || [], takt = endeTakt(evs.length);
    endSeq = { seq: st.seq, punkte: (st.vorEnde || st.spieler.map(function (p) { return p.punkte; })).slice(), i: -1, n: evs.length, timer: [], fertig: false };
    if (!st.vorEnde) endSeq.fertig = true;           // alter Stand ohne Vorher-Punkte: nichts hochzuzählen
    var E = endSeq;
    zeigeEndKarte(st, null);
    evs.forEach(function (ev, i) {
      E.timer.push(setTimeout(function () {
        if (endSeq !== E) return;
        E.i = i; if (W3()) W3().endeSchritt(ev);
        zeigeEndKarte(st, ev);
        E.timer.push(setTimeout(function () {
          if (endSeq !== E) return;
          ev.sieger.forEach(function (sp) { E.punkte[sp] += ev.punkte; });
          render(); hupf(ev.sieger);
        }, 750));
      }, 1400 + i * takt));
    });
    E.timer.push(setTimeout(function () { if (endSeq === E) endeAbschluss(); }, 1400 + evs.length * takt + 400));
  }
  function endeAbschluss() {
    if (!endSeq) return;
    endSeq.fertig = true; endSeq.timer.forEach(clearTimeout); endSeq.timer = [];
    $("endKarte").hidden = true;
    if (W3()) W3().endeFertig();
    render();
  }
  function endeStop() { if (endSeq) endSeq.timer.forEach(clearTimeout); endSeq = null; var k = $("endKarte"); if (k) k.hidden = true; }
  function endeUeberspringen() {
    endeAbschluss();
    var k = kit(); if (k && k.host && k.state && k.state.teil === "fertig") hostOp({ t: "ende", seq: k.state.seq }, k.me.id);
  }
  function hupf(liste) {
    liste.forEach(function (sp) { var b = document.querySelector('#spielerListe b[data-sp="' + sp + '"]'); if (b) { b.classList.remove("tes-plus"); void b.offsetWidth; b.classList.add("tes-plus"); } });
  }
  function zeigeEndKarte(st, ev) {
    var el = $("endKarte"), w = W3();
    var kopf = '<div class="tes-end-kopf">' + esc(tr("tes.end.title", {}, "Endwertung")) +
      (endSeq && endSeq.n ? ' <span>' + (ev ? endSeq.i + 1 : 0) + " / " + endSeq.n + "</span>" : "") + "</div>";
    if (!ev) {
      el.innerHTML = kopf + "<p>" + esc(endSeq && endSeq.n ? tr("tes.end.intro", {}, "Jetzt zählen alle Gebiete mit Figuren, die noch nicht fertig sind – und das Land.")
        : tr("tes.end.none", {}, "Keine offenen Gebiete mit Figuren – der Punktestand steht.")) + "</p>";
    } else {
      var t = endeText(st, ev), farbe = ev.sieger.length && w ? w.farbe(ev.sieger[0]) : "#ffffff";
      el.innerHTML = kopf + '<p class="tes-end-zeile"><span class="tes-end-art" style="--f:' + farbe + '">' + esc(t.wer || "–") + "</span>" +
        '<b style="color:' + farbe + '">+' + ev.punkte + "</b></p><p>" + esc(t.rechnung) + "</p>";
    }
    el.hidden = false;
  }

  // ----- Tipps beim ersten Spielen (je Tipp einmal; abschaltbar; unter „Regeln“ wieder an) -----
  var TIPP_SPEICHER = "tessera.tipps.v1";
  var tipps = (function () { try { return JSON.parse(localStorage.getItem(TIPP_SPEICHER)) || {}; } catch (e) { return {}; } })();
  tipps.gesehen = tipps.gesehen || {};
  var tippAktiv = null, tippPhase = "", tippSeit = 0, eigeneZuege = 0, zugGezaehlt = "";
  function tippsMerken() { try { localStorage.setItem(TIPP_SPEICHER, JSON.stringify(tipps)); } catch (e) {} }
  var TIPP_FALLBACK = {
    legen: "Dein Plättchen liegt schon an einer passenden Stelle. Die hellen Felder sind weitere Möglichkeiten – antippen oder das Plättchen hinziehen. ⟳ dreht, ✓ Legen macht es fest.",
    figur: "Jetzt darfst du einen {figur} auf ein Gebiet dieses Plättchens setzen ({S}, {W}, {M} oder {L}) – tippe einen Ring an. Er punktet, sobald das Gebiet fertig ist, und kommt dann zurück.",
    andere: "Die anderen sind dran: Ihr Plättchen schwebt über dem Feld, das sie gerade wählen – so siehst du, was sie vorhaben.",
    punkte: "Punkte! Fertige Gebiete zählen sofort: {W} 1 je Plättchen, {S} 2 je Plättchen (+2 je {bonus}), {M} 9. {Lpl} zählen erst am Ende.",
    kamera: "🗺 färbt die Gebiete nach Besitzer, 🎯 zeigt die ganze Welt. Ziehen verschiebt die Ansicht, zwei Finger oder Mausrad zoomen."
  };
  function tippText(id, st) {
    var sk = st.skin, v = { S: wort(sk, "S"), W: wort(sk, "W"), M: wort(sk, "M"), L: wort(sk, "L"), Lpl: wortMehr(sk, "L"), bonus: wort(sk, "bonus"), figur: wort(sk, "figur") };
    return tr("tes.tip." + id, v, TIPP_FALLBACK[id]);
  }
  // Welcher Tipp passt gerade? (Reihenfolge = Wichtigkeit)
  function tippWahl(st, ich) {
    if (tipps.aus || ich < 0 || st.teil === "fertig") return null;
    var meins = ich === st.am, sp = st.spieler[ich];
    var faelle = [
      ["legen", meins && st.teil === "legen"],
      ["figur", meins && st.teil === "figur" && R.figurOptionen(st).length > 0],
      ["punkte", sp && sp.punkte > 0],
      ["andere", !meins && st.teil === "legen" && eigeneZuege >= 1],
      ["kamera", meins && st.teil === "legen" && eigeneZuege >= 3]
    ];
    for (var i = 0; i < faelle.length; i++) if (faelle[i][1] && !tipps.gesehen[faelle[i][0]]) return faelle[i][0];
    return null;
  }
  function renderTipp(st, ich) {
    var el = $("tipp");
    var zk = st.zugNr + ":" + st.am;
    if (ich >= 0 && ich === st.am && st.teil === "figur" && zugGezaehlt !== zk) { zugGezaehlt = zk; eigeneZuege++; }
    // Ein gezeigter Tipp gilt als gelesen, sobald seine Situation vorbei ist
    var phase = st.zugNr + ":" + st.teil;
    // (Hinweise zum eigenen Zug sofort, die übrigen erst nach 7 s — Bots spielen schnell weiter)
    if (tippAktiv && tippPhase !== phase && (/^(legen|figur|kamera)$/.test(tippAktiv) || Date.now() - tippSeit > 7000)) { tipps.gesehen[tippAktiv] = 1; tippsMerken(); tippAktiv = null; }
    if (!tippAktiv) { tippAktiv = tippWahl(st, ich); tippPhase = phase; tippSeit = Date.now(); }
    if (!tippAktiv) { el.hidden = true; return; }
    var text = tippText(tippAktiv, st);
    if (el.dataset.text !== text) {
      el.dataset.text = text;
      el.innerHTML = '<p><b>💡</b> ' + esc(text) + '</p><div class="tes-tipp-knoepfe">' +
        '<button type="button" class="tes-knopf" data-tipp="aus">' + esc(tr("tes.tip.off", {}, "Keine Tipps mehr")) + "</button>" +
        '<button type="button" class="tes-knopf primaer" data-tipp="ok">' + esc(tr("tes.tip.ok", {}, "Verstanden")) + "</button></div>";
    }
    el.hidden = false;
  }
  $("tipp").addEventListener("click", function (e) {
    var b = e.target.closest("[data-tipp]"); if (!b) return;
    if (b.dataset.tipp === "aus") tipps.aus = true;
    if (tippAktiv) tipps.gesehen[tippAktiv] = 1;
    tippAktiv = null; tippsMerken(); $("tipp").hidden = true;
  });
  $("tippReset").addEventListener("click", function () {
    tipps = { gesehen: {} }; tippAktiv = null; eigeneZuege = 0; tippsMerken();
    toast(tr("tes.tip.resetDone", {}, "Tipps sind wieder an."));
    render();
  });

  // ----- Knöpfe -----
  $("aktionen").addEventListener("click", function (e) {
    var b = e.target.closest("[data-aktion]"); if (!b || b.disabled) return;
    var a = b.dataset.aktion;
    if (a === "drehen" || a === "rechts") drehen(1);
    else if (a === "links") drehen(-1);
    else if (a === "legen") legen();
    else if (a === "setzen") setzen();
    else if (a === "ohne") ohneFigur();
    else if (a === "endeweiter") endeUeberspringen();
  });
  window.addEventListener("keydown", function (e) {
    if (/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) return;
    if (e.key === "r" || e.key === "R") { drehen(e.shiftKey ? -1 : 1); }
    else if (e.key === "Enter") { if (meinLegen()) legen(); else if (meinFigur()) { if (figurWahl != null) setzen(); } }
  });
  $("zentrumBtn").addEventListener("click", function () { if (W3()) W3().zentriere(); });
  $("gebieteBtn").addEventListener("click", function () { if (W3()) { gebiete = W3().gebietsansicht(!gebiete); render(); } });
  $("inviteBtn").addEventListener("click", function () {
    var k = kit(); if (!k) return;
    var link = k.inviteLink();
    (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(
      function () { toast(tr("tes.copied", {}, "Einladungslink kopiert.")); }, function () { toast(link); });
  });
  var toastT = null;
  function toast(m) {
    var el = $("toast"); el.textContent = m; el.classList.add("zeigen");
    clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove("zeigen"); }, 3200);
  }
  // Zugzeit sichtbar herunterzählen
  setInterval(function () { var st = kit() && kit().state; if (imSpiel(st) && st.frist) renderHud(st, ichIndex(st)); }, 1000);

  // Ausklapp-Leiste (Regel 11) und Vollbild (Regel 13)
  if (window.BFKlapp) BFKlapp.leiste($("klappLeiste"), { eintraege: [
    { id: "punkte", symbol: "📊", titel: { key: "tes.klapp.scores", fallback: "Punkte" }, inhalt: $("punkteBox"), wann: "immer" },
    { id: "stapel", symbol: "🂠", titel: { key: "tes.klapp.stack", fallback: "Stapel" }, inhalt: $("stapelBox"), wann: "immer" },
    { id: "regeln", symbol: "📖", titel: { key: "tes.klapp.rules", fallback: "Regeln" }, inhalt: $("regelnHuelle"), wann: "immer" },
    { id: "raum", symbol: "🏠", titel: { key: "tes.klapp.room", fallback: "Raum" }, inhalt: $("raumBox"), wann: "immer" }
  ] });
  if (window.BFVollbild) BFVollbild.init({ knoepfe: [$("fsBtn")], wechsel: function (on) {
    var b = $("fsBtn"), k = on ? "tes.fullscreenExit" : "tes.fullscreen", t = tr(k, {}, on ? "Vollbild beenden" : "Vollbild");
    b.textContent = on ? "✕" : "⛶"; b.dataset.i18nTitle = k; b.dataset.i18nAria = k; b.title = t; b.setAttribute("aria-label", t);
  } });

  // Figurenbilder für die Meeple-Wahl im Menü und die Spielerleiste
  var bilderGefragt = false;
  function figurenBilder() {
    if (bilderGefragt || !W3()) return;
    bilderGefragt = true;
    W3().figurenBilder({}).then(function (map) { bilder = map || {}; raum.menu.bilder(map); render(); }, function () {});
  }
  window.addEventListener("tessera3d-ready", function () { figurenBilder(); render(); });
  window.addEventListener("tessera3d-fehlt", function () { $("ohne3d").hidden = false; });
  window.addEventListener("brettspiele-language-change", function () { $("aktionen").dataset.sig = "x"; stapelSig = ""; renderRegeln(); render(); });
  if (W3()) figurenBilder();
  if (window.Tessera3D === null) $("ohne3d").hidden = false;
  renderRegeln();

  // Konsole/Tests
  window.__tessera = { raum: raum, regeln: R, render: render, zug: zug, feld: tippeFeld, drehen: drehen, legen: legen, figur: tippeFigur, ohne: ohneFigur,
    zustand: function () { return { auswahl: auswahl, drehung: drehung, figurWahl: figurWahl }; } };
  render();
})();
