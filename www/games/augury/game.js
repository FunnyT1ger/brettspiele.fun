/* Augury — Ablauf, Netz, KI-Steuerung und Oberfläche.

   Aufteilung:
     logic.js            Regeln (rein, getestet: tests/logic.test.mjs)
     ki.js               KI-Heuristik (rein)
     karten/gesicht.js   Kartengesichter (Canvas) für 3D und HTML-Hand
     karten/bilder.js    Bildzuordnung je Karte (austauschbar)
     render3d.js         3D-Tisch (gemeinsame Bibliothek assets/tisch3d/)
     game.js             dieses Skript: Spielablauf (Host), Netz (BFRaum), Oberfläche

   Netz: BFRaum (assets/menu/raum.js, Regel 10) — Menü, Lobby, Raumcode, Host-Weitergabe.
   Den Stand ändert nur der Host (commit → kit.setState); Gäste schicken Züge (kit.send).
   Bots und abwesende Spieler steuert der Host (planen()). */
(function () {
  "use strict";
  const GAME = "augury";
  const R = window.AugurRegeln, KI = window.AugurKI, AK = window.AugurKarten;
  const $ = id => document.getElementById(id);
  const tr = (key, vars, fb) => {
    const I = window.BFI18N;
    let s = I && I.t ? I.t(key, vars || {}, fb) : fb || key;
    if (vars) s = String(s).replace(/\{(\w+)\}/g, (m, k) => vars[k] != null ? vars[k] : m);
    return s;
  };
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = o => JSON.parse(JSON.stringify(o || {}));
  const KIT3D = window.BFTisch3D || { figuren: [], stuehle: [], stuhlZuFigur: {} };
  // Diese Meeple-Figur bietet Augury bewusst nicht an (Abgrenzung, siehe CLAUDE.md).
  const OHNE_FIGUREN = ["zauberer"];
  // Ältere Menü-Stände (live bis zum nächsten Site-Deploy) kennen ohneFiguren noch nicht → per CSS ausblenden.
  document.head.appendChild(Object.assign(document.createElement("style"), {
    textContent: OHNE_FIGUREN.map(id => `[data-bfm-pick="figur"] [data-id="${id}"]{display:none}`).join("") }));
  const pickId = (list, v) => (list.indexOf(v) >= 0 && OHNE_FIGUREN.indexOf(v) < 0 ? v : null);
  const MIN_SPIELER = 3, MAX_SPIELER = 6;
  const BOT_NAMEN = ["Aulus", "Livia", "Marcus", "Octavia", "Gaius", "Julia"];

  // ======================================================================
  // Spielablauf (nur der Host führt das aus)
  // ======================================================================
  function startzustand(lobby) {
    const menschen = lobby.spieler.slice(0, MAX_SPIELER).map(p => ({
      id: p.id, name: p.name, bot: false,
      fig: pickId(KIT3D.figuren, p.figur), stuhl: pickId(KIT3D.stuehle, p.stuhl)
    }));
    const gesamt = Math.max(MIN_SPIELER, Math.min(MAX_SPIELER, menschen.length + (lobby.bots || 0)));
    const wahl = raum.menu.wahl();
    const namen = (wahl.botNamen || []).concat(BOT_NAMEN);
    const frei = KIT3D.figuren.filter(f => OHNE_FIGUREN.indexOf(f) < 0 && !menschen.some(m => m.fig === f)).sort(() => Math.random() - 0.5);
    const spieler = menschen.slice();
    for (let i = 0; spieler.length < gesamt; i++) {
      const fig = frei[i % Math.max(1, frei.length)] || null;
      spieler.push({ id: "bot" + i, name: namen[i] || "Bot " + (i + 1), bot: true, fig, stuhl: (KIT3D.stuhlZuFigur || {})[fig] || null });
    }
    const modus = ["voll", "kurz", "auf"].indexOf((lobby.felder || {}).modus) >= 0 ? lobby.felder.modus : "voll";
    const st = {
      phase: "spiel", modus, plan: R.rundenPlan(spieler.length, modus), runde: 0,
      geber: Math.floor(Math.random() * spieler.length),
      spieler: spieler.map(p => Object.assign(p, { punkte: 0 })), blatt: [], seq: 0, ev: null
    };
    rundeStarten(st);
    return st;
  }
  function rundeStarten(st) {
    const n = st.spieler.length, karten = st.plan[st.runde];
    const a = R.austeilen(n, karten, st.geber);
    st.spieler.forEach((p, i) => Object.assign(p, { hand: a.haende[i], ansage: null, ursprung: null, stiche: 0 }));
    st.karten = karten;
    st.stapel = a.stapel.length;
    st.oben = a.stapel[0] || null;
    st.trumpf = R.trumpfVon(a.stapel).farbe;
    st.teil = "ansage";
    st.amZug = st.ausspieler = (st.geber + 1) % n;
    st.stich = []; st.stichGewinner = -1; st.stichNr = 0; st.letzter = null; st.omenSitz = -1;
  }
  const summeAnsagen = (st, ohne) => st.spieler.reduce((s, p, i) => s + (i !== ohne && p.ansage != null ? p.ansage : 0), 0);
  const stichKarten = st => st.stich.map(s => s.karte);

  // Zug anwenden → true, wenn gültig (st wird verändert).
  function anwenden(st, op, s) {
    if (!st || st.phase !== "spiel" || s < 0 || !st.spieler[s]) return false;
    const n = st.spieler.length, p = st.spieler[s];
    if (op.t === "weiter") {
      if (st.teil !== "wertung" || p.bereit) return false;
      p.bereit = true;
      if (st.spieler.every(x => x.bereit)) naechsteRunde(st);
      return true;
    }
    if (op.t === "ansage") {
      if (st.teil !== "ansage" || st.amZug !== s) return false;
      if (!R.ansageErlaubt(op.wert, st.karten, s === st.geber, summeAnsagen(st, s))) return false;
      p.ansage = p.ursprung = op.wert;
      ereignis(st, "ansage", s, op.wert);
      if (s === st.geber) { st.teil = "stich"; st.amZug = st.ausspieler; }
      else st.amZug = (s + 1) % n;
      return true;
    }
    if (op.t === "karte") {
      if (st.teil !== "stich" || st.amZug !== s) return false;
      const i = p.hand.indexOf(op.id);
      if (i < 0 || !R.darfSpielen(p.hand, stichKarten(st), op.id)) return false;
      p.hand.splice(i, 1);
      st.stich.push({ sitz: s, karte: op.id });
      ereignis(st, "karte", s, op.id);
      if (R.info(op.id).art === "omen") { st.teil = "omen"; st.omenSitz = s; return true; }
      nachKarte(st);
      return true;
    }
    if (op.t === "omen") {
      if (st.teil !== "omen" || st.omenSitz !== s) return false;
      if (R.omenOptionen(p.ansage, st.karten, R.summeAnsagen(st.spieler)).indexOf(op.d) < 0) return false;
      p.ansage += op.d;
      ereignis(st, "omen", s, op.d);
      st.teil = "stich"; st.omenSitz = -1;
      nachKarte(st);
      return true;
    }
    return false;
  }
  function nachKarte(st) {
    const n = st.spieler.length;
    if (st.stich.length === n) {
      st.teil = "stichende";
      st.stichGewinner = R.gewinner(stichKarten(st), st.trumpf);
    } else st.amZug = (st.amZug + 1) % n;
  }
  // Stich einsammeln (Host, nach einer kurzen Pause zum Ansehen).
  function abschluss(st) {
    if (st.teil !== "stichende") return false;
    const w = st.stich[st.stichGewinner].sitz;
    st.spieler[w].stiche++;
    st.letzter = { nr: st.stichNr, gewinner: w };
    st.stichNr++;
    st.stich = []; st.stichGewinner = -1;
    if (st.spieler.every(p => !p.hand.length)) {
      const zeilen = st.spieler.map(p => {
        const w2 = R.wertung(p.ansage, p.stiche, st.karten, p.ursprung);
        p.punkte += w2.punkte;
        return { ansage: p.ansage, ursprung: p.ursprung, stiche: p.stiche, punkte: w2.punkte, bonus: w2.bonus, summe: p.punkte };
      });
      st.blatt.push({ karten: st.karten, trumpf: st.trumpf, geber: st.geber, zeilen });
      st.teil = "wertung";
      // zwischen den Runden: alle Menschen klicken „Weiter“ (Bots sind sofort bereit)
      st.spieler.forEach(p => { p.bereit = !!p.bot; });
    } else { st.amZug = st.ausspieler = w; st.teil = "stich"; }
    return true;
  }
  function naechsteRunde(st) {
    if (st.teil !== "wertung") return false;
    if (st.runde + 1 >= st.plan.length) {
      const best = Math.max.apply(null, st.spieler.map(p => p.punkte));
      const sieger = st.spieler.filter(p => p.punkte === best).map(p => p.name);
      st.phase = "ende";
      st.ende = {
        titel: sieger.length > 1 ? tr("augur.end.tie", { names: sieger.join(" & ") }, sieger.join(" & ") + " teilen sich den Sieg!")
                                 : tr("augur.end.win", { name: sieger[0] }, sieger[0] + " deutet die Zeichen am besten!"),
        zeilen: st.spieler.slice().sort((a, b) => b.punkte - a.punkte).map(p => ({ name: p.name, wert: p.punkte, sieger: p.punkte === best }))
      };
      return true;
    }
    st.runde++;
    st.geber = (st.geber + 1) % st.spieler.length;
    rundeStarten(st);
    return true;
  }
  function ereignis(st, typ, sitz, wert) { st.ev = { id: ((st.ev && st.ev.id) || 0) + 1, typ, sitz, wert }; }

  // ======================================================================
  // Netz (BFRaum)
  // ======================================================================
  // Erst ganz unten gestartet (raumStarten()), damit alle Teile der Oberfläche schon stehen.
  let raum = null;
  function raumStarten() { raum = window.BFRaum.start({
    spiel: GAME,
    element: $("menu"),
    menu: {
      rahmen: "karte",
      titel: { key: "augur.title", fallback: "Augury" },
      untertitel: { key: "augur.menuIntro", fallback: "Sag voraus, wie viele Stiche du machst – nicht mehr, nicht weniger. Stichspiel mit Sehern, Nebel und Omen für 3–6 Spieler." },
      logo: "./button.svg",
      akzent: "#e9c46a",
      figur: true, stuhl: true, ohneFiguren: OHNE_FIGUREN,
      oeffentlich: true,
      bots: { min: 0, max: 5, wert: 2 },
      felder: [{ id: "modus", typ: "auswahl", label: { key: "augur.mode", fallback: "Spiellänge" }, optionen: [
        { wert: "voll", text: { key: "augur.mode.full", fallback: "Ganze Pyramide (1 → Max → 1)" } },
        { wert: "kurz", text: { key: "augur.mode.short", fallback: "Kurz (in Zweierschritten)" } },
        { wert: "auf", text: { key: "augur.mode.up", fallback: "Nur aufwärts (1 → Max)" } }] }]
    },
    regeln: () => $("regelnBox").innerHTML,
    onStart: (lobby, kit) => commit(startzustand(lobby)),
    onOp: (op, von, kit) => { if (kit.host) hostOp(op, von, false); },
    onPlayers: (liste, kit) => {
      const jetzt = Date.now();
      Object.keys(abwesendSeit).forEach(id => { if (liste.some(p => p.id === id)) delete abwesendSeit[id]; });
      const st = kit.state;
      if (st && st.spieler) st.spieler.forEach(p => { if (!p.bot && !liste.some(x => x.id === p.id) && !abwesendSeit[p.id]) abwesendSeit[p.id] = jetzt; });
      planSig = ""; render();
    },
    onState: () => render(),
    onHost: () => { planSig = ""; render(); }
  }); }

  function commit(st) { st.seq = (st.seq || 0) + 1; raum.kit.setState(st); }
  function sitzVon(st, id) { return st && st.spieler ? st.spieler.findIndex(p => p.id === id) : -1; }
  // Host wendet einen Zug an. hostZug = vom Host selbst (darf op.sitz für Bots setzen).
  function hostOp(op, von, hostZug) {
    const kit = raum.kit;
    if (!kit || !kit.host || !op) return;
    const st = clone(kit.state);
    let ok = false;
    if (op.t === "abschluss" && hostZug) ok = abschluss(st);
    else ok = anwenden(st, op, hostZug && op.sitz != null ? op.sitz : sitzVon(st, von));
    if (ok) commit(st);
  }
  function zug(op) {
    const kit = raum.kit;
    if (!kit) return;
    if (kit.host) hostOp(op, kit.me.id, true);
    else kit.send(op);
  }

  // ----- KI / Abwesende / Pausen (nur Host) -----
  const abwesendSeit = {};
  const ABWESEND_MS = 8000;
  let planTimer = null, planSig = "";
  function hostSteuert(p, kit) {
    if (p.bot || (window.__augurAuto && p.id === kit.me.id)) return 0;
    if (kit.players().some(x => x.id === p.id)) return -1;
    const seit = abwesendSeit[p.id] || (abwesendSeit[p.id] = Date.now());
    const rest = ABWESEND_MS - (Date.now() - seit);
    return rest > 0 ? rest : 0;     // ≥0: Host übernimmt nach rest ms
  }
  function planen() {
    const kit = raum.kit;
    if (!kit || !kit.host) { clearTimeout(planTimer); planSig = ""; return; }
    const st = kit.state;
    if (!st || st.phase !== "spiel") return;
    const sig = st.seq + ":" + st.teil;
    if (sig === planSig) return;
    planSig = sig;
    clearTimeout(planTimer);
    if (st.teil === "stichende") { planTimer = setTimeout(() => hostOp({ t: "abschluss" }, kit.me.id, true), 1700); return; }
    if (st.teil === "wertung") {
      // Abwesende (bzw. der Host im Testlauf) werden nach der Frist als „bereit“ gemeldet
      let s = -1, warte = Infinity;
      st.spieler.forEach((p, i) => { if (p.bereit) return; const w = hostSteuert(p, kit); if (w >= 0 && w < warte) { warte = w; s = i; } });
      if (s < 0) return;
      planTimer = setTimeout(() => {
        const cur = raum.kit && raum.kit.state;
        if (!cur || cur.seq !== st.seq) return;
        if (hostSteuert(cur.spieler[s], raum.kit) !== 0) { planSig = ""; planen(); return; }
        hostOp({ t: "weiter", sitz: s }, raum.kit.me.id, true);
      }, warte + 400);
      return;
    }
    const s = st.teil === "omen" ? st.omenSitz : st.amZug;
    const p = st.spieler[s];
    if (!p || (st.teil !== "ansage" && st.teil !== "stich" && st.teil !== "omen")) return;
    const warte = hostSteuert(p, kit);
    if (warte < 0) return;
    planTimer = setTimeout(() => {
      const cur = raum.kit && raum.kit.state;
      if (!cur || cur.seq !== st.seq) return;
      if (warte > 0 && hostSteuert(cur.spieler[s], raum.kit) !== 0) { planSig = ""; planen(); return; }
      hostOp(botZug(cur, s), raum.kit.me.id, true);
    }, warte + 650 + Math.random() * 500);
  }
  function botZug(st, s) {
    const p = st.spieler[s], n = st.spieler.length;
    if (st.teil === "ansage") return { t: "ansage", sitz: s, wert: KI.ansage(p.hand, st.trumpf, n, s === st.geber, summeAnsagen(st, s)) };
    if (st.teil === "omen") return { t: "omen", sitz: s, d: KI.omenWahl(p.ansage, p.stiche, p.hand, st.trumpf, n, st.karten, R.summeAnsagen(st.spieler)) };
    return { t: "karte", sitz: s, id: KI.spielen(p.hand, stichKarten(st), st.trumpf, p.ansage - p.stiche, n) };
  }

  // ======================================================================
  // Oberfläche
  // ======================================================================
  let gewaehlt = null, letztesEv = 0, letzteRunde = null;
  const FARB_REIHE = { so: 0, mo: 1, st: 2, wo: 3 };
  function sortiert(hand, trumpf) {
    const rang = id => {
      const k = R.info(id);
      if (k.art === "seher") return -100;
      if (k.art === "omen") return 900;
      if (k.art === "nebel") return 1000;
      return (k.farbe === trumpf ? -50 : FARB_REIHE[k.farbe] * 20) + k.wert;
    };
    return hand.slice().sort((a, b) => rang(a) - rang(b));
  }
  const symbolUrls = {};
  function symbolBild(art, farbe) {
    const key = art + farbe;
    if (!symbolUrls[key]) {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      AK.symbol(c.getContext("2d"), art, 32, 32, 56, farbe);
      symbolUrls[key] = c.toDataURL();
    }
    return `<img class="au-sym" src="${symbolUrls[key]}" alt="">`;
  }
  function trumpfHtml(st) {
    if (!st.trumpf) return `<span class="au-trumpf au-kein">${esc(tr("augur.noTrump", {}, "Kein Trumpf"))}</span>`;
    const stil = AK.STIL[st.trumpf];
    return `<span class="au-trumpf" style="--tf:${stil.bis}">${symbolBild(AK.symbolVon(st.oben), stil.glanz)} ${esc(tr("augur.suit." + st.trumpf, {}, st.trumpf))}</span>`;
  }
  function meinSitz(st) { const kit = raum.kit; return kit && st && st.spieler ? sitzVon(st, kit.me.id) : -1; }
  function name(st, s) { return st.spieler[s] ? st.spieler[s].name : "?"; }

  function render() {
    if (!raum) return;
    const kit = raum.kit, st = kit && kit.state;
    const imSpiel = !!st && st.phase === "spiel" && !!st.spieler;
    $("spiel").classList.toggle("hidden", !imSpiel);
    if (!imSpiel) { klapp && klapp.aktualisiere(); return; }
    const ich = meinSitz(st);
    if (st.runde !== letzteRunde) { gewaehlt = null; letzteRunde = st.runde; }
    sync3d(st, ich);
    renderSpieler(st, ich);
    $("infoLeiste").innerHTML =
      `<span class="pill">${esc(tr("augur.round", { n: st.runde + 1, of: st.plan.length }, "Runde " + (st.runde + 1) + "/" + st.plan.length))}</span>` +
      `<span class="pill">${esc(st.karten === 1 ? tr("augur.cardsOne", {}, "1 Karte") : tr("augur.cards", { n: st.karten }, st.karten + " Karten"))}</span>` +
      `<span class="pill">${esc(tr("augur.trump", {}, "Trumpf"))}: ${trumpfHtml(st)}</span>` +
      `<span class="pill">${esc(tr("augur.bidSum", { n: R.summeAnsagen(st.spieler), of: st.karten }, "Angesagt: " + R.summeAnsagen(st.spieler) + "/" + st.karten))}</span>`;
    renderStatus(st, ich);
    renderAktionen(st, ich);
    renderHand(st, ich);
    renderWertung(st, ich);
    renderBlatt(st);
    $("raumOut").textContent = window.BFNetz.zeige(kit.room);
    zeigeEreignis(st, ich);
    planen();
  }

  function sync3d(st, ich) {
    if (!window.Augur3D) return;
    const n = st.spieler.length;
    window.Augur3D.sync({
      myIndex: ich >= 0 ? ich : 0,
      seats: st.spieler.map((p, i) => ({
        name: p.name, fig: p.fig, stuhl: p.stuhl, count: p.hand.length, isMe: i === ich, stiche: p.stiche,
        aktiv: (st.teil === "omen" ? st.omenSitz : st.amZug) === i && st.teil !== "stichende" && st.teil !== "wertung",
        geber: i === st.geber,
        sub: (i === st.geber ? "◆ " : "") + (p.ansage == null ? "…" : tr("augur.bidShort", { a: p.ansage, s: p.stiche }, p.stiche + "/" + p.ansage))
      })),
      stich: st.stich, stichGewinner: st.stichGewinner, letzter: st.letzter,
      stapel: st.stapel, oben: st.oben, n
    });
  }

  function renderSpieler(st, ich) {
    $("spielerListe").innerHTML = st.spieler.map((p, i) => {
      const dran = (st.teil === "omen" ? st.omenSitz : st.amZug) === i && (st.teil === "ansage" || st.teil === "stich" || st.teil === "omen");
      const ziel = p.ansage == null ? "" : p.stiche === p.ansage ? " au-genau" : p.stiche > p.ansage ? " au-drueber" : "";
      const zeile2 = p.ansage == null
        ? esc(tr("augur.noBidYet", {}, "noch keine Ansage"))
        : `<span class="au-stand${ziel}">${esc(tr("augur.col.bid", {}, "Ansage"))} ${p.ansage} · ${esc(tr("augur.col.tricks", {}, "Stiche"))} ${p.stiche}</span>`;
      return `<div class="item au-spieler${i === ich ? " me" : ""}${dran ? " active" : ""}">
        <div class="row1"><span class="au-name">${i === st.geber ? '<span class="au-geber" title="' + esc(tr("augur.dealer", {}, "Geber")) + '">◆</span>' : ""}${esc(p.name)}</span>
          <span class="au-punkte">${esc(p.punkte)}</span></div>
        <div class="row2">${zeile2}</div></div>`;
    }).join("");
  }

  function renderStatus(st, ich) {
    let t = "";
    const s = st.teil === "omen" ? st.omenSitz : st.amZug;
    if (st.teil === "ansage") {
      if (s === ich) {
        t = tr("augur.st.yourBid", {}, "Sag voraus, wie viele Stiche du machst.");
        const v = ich === st.geber ? R.verboteneAnsage(summeAnsagen(st, ich), st.karten) : null;
        if (v != null) t += " " + tr("augur.st.dealerBan", { n: v }, "Als Geber darfst du nicht " + v + " ansagen.");
      } else t = tr("augur.st.otherBid", { name: name(st, s) }, name(st, s) + " sagt an …");
    } else if (st.teil === "stich") {
      if (s === ich) {
        const f = R.stichFarbe(stichKarten(st));
        t = tr("augur.st.yourPlay", {}, "Du bist dran – spiel eine Karte.");
        if (f && st.spieler[ich].hand.some(k => R.info(k).farbe === f)) t += " " + tr("augur.st.follow", { suit: tr("augur.suit." + f, {}, f) }, "Bedienen: " + f + " (Sonderkarten gehen immer).");
      } else t = tr("augur.st.otherPlay", { name: name(st, s) }, name(st, s) + " ist am Zug.");
    } else if (st.teil === "omen") {
      t = s === ich ? tr("augur.st.yourOmen", {}, "Dein Omen! Willst du deine Vorhersage ändern?")
                    : tr("augur.st.otherOmen", { name: name(st, s) }, name(st, s) + " deutet das Omen …");
    } else if (st.teil === "stichende") {
      const w = st.stich[st.stichGewinner].sitz;
      t = w === ich ? tr("augur.st.youWin", {}, "Du gewinnst den Stich!") : tr("augur.st.otherWin", { name: name(st, w) }, name(st, w) + " gewinnt den Stich.");
    } else if (st.teil === "wertung") t = tr("augur.st.roundOver", {}, "Runde vorbei – so haben alle gedeutet.");
    $("status").textContent = t;
  }

  function renderAktionen(st, ich) {
    const box = $("aktionen");
    let html = "";
    if (st.teil === "ansage" && st.amZug === ich) {
      const verboten = ich === st.geber ? R.verboteneAnsage(summeAnsagen(st, ich), st.karten) : null;
      const b = [];
      for (let v = 0; v <= st.karten; v++)
        b.push(`<button type="button" class="au-bid" data-bid="${v}"${v === verboten ? ` disabled title="${esc(tr("augur.dealerBanShort", {}, "Geberregel"))}"` : ""}>${v}</button>`);
      html = `<div class="au-bids">${b.join("")}</div>`;
    } else if (st.teil === "omen" && st.omenSitz === ich) {
      const p = st.spieler[ich];
      html = R.omenOptionen(p.ansage, st.karten, R.summeAnsagen(st.spieler)).map(d => `<button type="button" class="au-omen${d ? "" : " ghost"}" data-omen="${d}">${
        d ? esc((d > 0 ? "+" + d : "−" + -d) + " → " + (p.ansage + d)) : esc(tr("augur.keep", { n: p.ansage }, "Bei " + p.ansage + " bleiben"))}</button>`).join("");
    } else if (st.teil === "stich" && st.amZug === ich && gewaehlt) {
      html = `<button type="button" class="au-play" data-play="1">${esc(tr("augur.playSel", { card: AK.name(gewaehlt) }, AK.name(gewaehlt) + " ausspielen"))}</button>`;
    }
    if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
    box.hidden = !html;
  }
  $("aktionen").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.dataset.bid != null) zug({ t: "ansage", wert: +b.dataset.bid });
    else if (b.dataset.omen != null) zug({ t: "omen", d: +b.dataset.omen });
    else if (b.dataset.play && gewaehlt) spielen(gewaehlt);
  });

  // ----- eigene Hand (BFKartenHand, Regel 14) -----
  function legal(st, ich) {
    if (!st || ich < 0 || st.teil !== "stich" || st.amZug !== ich) return [];
    return R.erlaubt(st.spieler[ich].hand, stichKarten(st));
  }
  function spielbar(id) { const st = raum && raum.kit && raum.kit.state; return legal(st, meinSitz(st)).indexOf(id) >= 0; }
  function spielen(id) {
    if (!spielbar(id)) { toast(tr("augur.msg.notNow", {}, "Diese Karte kannst du gerade nicht spielen.")); return; }
    gewaehlt = null;
    try { window.BrettSounds && BrettSounds.play("draw"); } catch (e) {}
    zug({ t: "karte", id });
  }
  const hand = window.BFKartenHand.create({
    tisch: $("tisch"),
    id: k => k,
    breite: "clamp(56px, 12.5vw, 106px)",
    inhalt: k => `<img src="${AK.url(k)}" alt="" draggable="false">`,
    klasse: () => "au-hk",
    titel: k => AK.name(k),
    ok: k => spielbar(k),
    aus: k => { const st = raum.kit && raum.kit.state, ich = meinSitz(st); return !!st && st.teil === "stich" && st.amZug === ich && !spielbar(k); },
    sel: k => k === gewaehlt,
    tippen: id => {
      if (!spielbar(id)) {
        const st = raum.kit.state;
        if (st.teil === "stich" && st.amZug === meinSitz(st)) toast(tr("augur.msg.follow", {}, "Du musst die Farbe bedienen."));
        return;
      }
      if (gewaehlt === id) spielen(id);
      else { gewaehlt = id; render(); }
    },
    von: () => window.Augur3D ? window.Augur3D.stapelScreen() : null,
    ziehen: {
      darf: k => spielbar(k),
      ablegen: (z, p) => { if (hand.ueberTisch(p)) spielen(z.karte); }
    }
  });
  function renderHand(st, ich) {
    hand.setzen(ich >= 0 ? sortiert(st.spieler[ich].hand, st.trumpf) : []);
  }

  // ----- Rundenwertung über dem Tisch + Punkteblatt (Ausklapp-Leiste) -----
  function renderWertung(st, ich) {
    const box = $("wertung");
    if (st.teil !== "wertung") { box.hidden = true; return; }
    const r = st.blatt[st.blatt.length - 1];
    const kit = raum.kit;
    box.hidden = false;
    box.innerHTML = `<h3>${esc(tr("augur.roundResult", { n: st.runde + 1, k: r.karten }, "Runde " + (st.runde + 1) + " · " + r.karten + " Karten"))}</h3>
      <table class="au-tab"><thead><tr><th></th><th>${esc(tr("augur.col.bid", {}, "Ansage"))}</th><th>${esc(tr("augur.col.tricks", {}, "Stiche"))}</th><th>${esc(tr("augur.col.points", {}, "Punkte"))}</th><th>Σ</th></tr></thead><tbody>
      ${st.spieler.map((p, i) => {
        const z = r.zeilen[i];
        const omen = z.ursprung !== z.ansage ? ` <small title="${esc(tr("augur.omenChanged", {}, "per Omen geändert"))}">(${z.ursprung}→)</small>` : "";
        return `<tr class="${i === ich ? "me" : ""}"><td>${p.bereit ? '<span class="au-bereit" aria-hidden="true">✓</span> ' : ""}${esc(p.name)}</td><td>${omen}${z.ansage}</td><td>${z.stiche}</td>
          <td class="${z.punkte >= 0 ? "plus" : "minus"}">${z.punkte > 0 ? "+" : ""}${z.punkte}${z.bonus ? " ★" : ""}</td><td><b>${z.summe}</b></td></tr>`;
      }).join("")}</tbody></table>
      ${ich >= 0 && st.spieler[ich] && !st.spieler[ich].bereit
        ? `<button type="button" id="weiterBtn" class="au-play">${esc(st.runde + 1 >= st.plan.length ? tr("augur.toResult", {}, "Zum Ergebnis") : tr("augur.nextRound", {}, "Nächste Runde"))}</button>`
        : `<p class="muted">${esc(tr("augur.waitFor", { names: st.spieler.filter(p => !p.bereit).map(p => p.name).join(", ") }, "Warte auf …"))}</p>`}`;
    const b = $("weiterBtn");
    if (b) b.onclick = () => zug({ t: "weiter" });
  }
  function renderBlatt(st) {
    const kopf = st.spieler.map(p => `<th>${esc(p.name)}</th>`).join("");
    const zeilen = st.blatt.map((r, ri) => `<tr><td>${ri + 1}<small> · ${r.karten}</small></td>${r.zeilen.map(z =>
      `<td><span class="${z.punkte >= 0 ? "plus" : "minus"}">${z.summe}</span><small> ${z.stiche}/${z.ansage}</small></td>`).join("")}</tr>`).join("");
    $("blatt").innerHTML = `<table class="au-tab au-blatt"><thead><tr><th>#</th>${kopf}</tr></thead><tbody>${zeilen ||
      `<tr><td colspan="${st.spieler.length + 1}" class="muted">${esc(tr("augur.noRounds", {}, "Noch keine Runde gewertet."))}</td></tr>`}</tbody></table>
      <p class="muted">${esc(tr("augur.sheetHint", {}, "Zelle: Gesamtpunkte · Stiche/Ansage"))}</p>`;
  }

  function zeigeEreignis(st, ich) {
    const ev = st.ev;
    if (!ev || ev.id === letztesEv) return;
    const erstes = letztesEv === 0;
    letztesEv = ev.id;
    if (erstes) return;   // beim Beitreten nichts nachholen
    if (ev.typ === "omen" && ev.sitz !== ich)
      toast(ev.wert ? tr("augur.msg.omenChange", { name: name(st, ev.sitz), n: st.spieler[ev.sitz].ansage }, name(st, ev.sitz) + " deutet das Omen um: neue Vorhersage " + st.spieler[ev.sitz].ansage)
                    : tr("augur.msg.omenKeep", { name: name(st, ev.sitz) }, name(st, ev.sitz) + " bleibt bei der Vorhersage."));
  }

  let toastTimer = null;
  function toast(m) {
    const el = $("toast");
    el.textContent = m; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // ----- Ausklapp-Leiste (Regel 11), Spielansicht (Regel 12), Vollbild (Regel 13) -----
  const klapp = window.BFKlapp ? BFKlapp.leiste($("klappLeiste"), { eintraege: [
    { id: "blatt", symbol: "📜", titel: { key: "augur.sheet", fallback: "Punkteblatt" }, inhalt: $("blatt"), wann: "immer" },
    { id: "regeln", symbol: "📖", titel: { key: "augur.rulesBtn", fallback: "Regeln" }, inhalt: $("regelnBox"), wann: "immer" },
    { id: "raum", symbol: "🏠", titel: { key: "augur.room", fallback: "Raum" }, inhalt: $("raumBox"), wann: "immer" }
  ] }) : null;
  if (window.BFAnsicht) BFAnsicht.create({
    kopf: document.querySelector(".app > .top"), buehne: $("spiel"), tisch: $("tisch"),
    werkzeuge: [$("fsBtn")], spieler: $("spielerListe"), oben: [$("infoLeiste")],
    unten: [{ el: $("status"), frei: true }, { el: $("aktionen"), frei: true }]
  });
  window.BFVollbild && BFVollbild.init({ knoepfe: [$("fsBtn")], wechsel: on => {
    const b = $("fsBtn"), k = on ? "augur.fullscreenExit" : "augur.fullscreen", t = tr(k, {}, on ? "Vollbild beenden" : "Vollbild");
    b.textContent = on ? "✕" : "⛶"; b.dataset.i18nTitle = k; b.dataset.i18nAria = k; b.title = t; b.setAttribute("aria-label", t);
  } });
  $("inviteBtn").addEventListener("click", () => {
    const kit = raum.kit; if (!kit) return;
    const link = kit.inviteLink();
    (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(
      () => toast(tr("augur.msg.copied", {}, "Einladungslink kopiert.")), () => toast(link));
  });

  // Figurenbilder für die Menüwahl (gemeinsame Bibliothek, wie Durak/LevelUp/Hold'em)
  let bilderGefragt = false;
  function figurenBilder() {
    if (bilderGefragt || !window.Augur3D) return;
    bilderGefragt = true;
    window.Augur3D.figurenBilder({ ohne: OHNE_FIGUREN }).then(map => raum.menu.bilder(map), () => {});
  }
  window.addEventListener("augur3d-ready", () => { figurenBilder(); render(); });
  window.addEventListener("load", () => { if (window.Augur3D) { figurenBilder(); render(); } });
  
  window.addEventListener("brettspiele-language-change", () => { $("aktionen").dataset.sig = ""; render(); });
  AK.beiAenderung(() => { const st = raum.kit && raum.kit.state; if (st && st.spieler) renderHand(st, meinSitz(st)); });
  AK.vorladen();

  raumStarten();
  if (window.Augur3D) figurenBilder();   // render3d.js lädt vor diesem Skript
  // Konsole/Tests
  window.__augur = { raum, regeln: R, ki: KI, render, zug, neuPlanen: () => { planSig = ""; render(); },
    commit: st => commit(st) };   // nur für Tests (Host)
  render();
})();
