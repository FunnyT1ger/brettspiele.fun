/* Aegis — Spielablauf: Menü/Lobby (BFRaum), Deckwahl, Spielschleife, Netz-Abgleich,
   Anzeigen, Eingabe, Töne, Tutorial.

   Aufteilung:
     daten/*.json   alle Werte (Einheiten, Gegner, Wellen, Regeln, Skins) → balancieren ohne Code
     sim.js         Simulation (Gastgeber rechnet, fester Takt, deterministischer Zufall)
     welt3d.js      3D-Darstellung (zeigt Stand + Ereignisse, rechnet nichts)
     speicher.js    Speicher-Schicht (jetzt lokal, später Server)
     game.js        dieses Skript

   Netz (Regel 10, gemeinsames Paket BFRaum): Der Gastgeber führt die Simulation.
     · kit.setState alle 2 s: vollständiger Schnappschuss (Wiedereinstieg, Host-Wechsel)
     · kit.send({t:"ae.v"}) 5× pro Sekunde: schlanke Ansicht + Ereignisse für die Gäste
     · Gäste schicken nur Aktionen ({t:"b"|"m"|"s"|"sab"|"gabe"|"gabeE"} bzw. "ae.*" in der Wahl)
   Getrennte Spieler vertritt ein Bot, bis sie zurück sind.
   Schnellspiel und Tutorial laufen nur lokal (ohne Raum). */
(function () {
  "use strict";
  var GAME = "aegis";
  var DATEN_V = "20261112c";
  var $ = function (id) { return document.getElementById(id); };
  var I18 = window.BFI18N || null;
  function tr(k, v, f) { return I18 ? I18.t(k, v || {}, f) : f; }
  function lok(o) { return !o ? "" : I18 && I18.localizeValue ? I18.localizeValue(o) : (o.de || o.en || ""); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function mischen(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
  var Sim = window.AegisSim, Sp = window.AegisSpeicher;

  // ---------- Daten ----------
  var CFG = null;
  var datenFertig = Promise.all(["regeln", "einheiten", "gegner", "wellen", "skins"].map(function (n) {
    return fetch("daten/" + n + ".json?v=" + DATEN_V).then(function (r) { return r.json(); });
  })).then(function (a) {
    CFG = { regeln: a[0], einheiten: a[1], gegner: a[2], wellen: a[3], skins: a[4] };
    ["regeln", "einheiten", "gegner", "wellen", "skins"].forEach(function (k) { delete CFG[k]._info; });
    return CFG;
  });
  function alleEinheiten() { return Object.keys(CFG.einheiten).filter(function (t) { return CFG.einheiten[t].aktiv; }); }
  function punkte(deck) { return deck.reduce(function (s, t) { return s + (CFG.einheiten[t] ? CFG.einheiten[t].deckpunkte : 0); }, 0); }
  function budget(groesse) { return Math.round(CFG.regeln.deckBudget * groesse / 5); }
  function zufallsDeck(groesse, ohne) {
    var a = mischen(alleEinheiten().filter(function (t) { return !ohne || ohne.indexOf(t) < 0; }));
    return a.slice(0, groesse);
  }
  // Deck an Regeln anpassen: Größe, keine Doppelten, gebannte raus, ggf. Punktebudget
  function deckPruefen(deck, groesse, regel, gebannt) {
    var alle = alleEinheiten(), d = [];
    (deck || []).forEach(function (t) { if (alle.indexOf(t) >= 0 && d.indexOf(t) < 0 && (!gebannt || gebannt.indexOf(t) < 0)) d.push(t); });
    var rest = mischen(alle.filter(function (t) { return d.indexOf(t) < 0 && (!gebannt || gebannt.indexOf(t) < 0); }));
    if (regel === "budget") rest.sort(function (a, b) { return CFG.einheiten[a].deckpunkte - CFG.einheiten[b].deckpunkte; });
    while (d.length < groesse && rest.length) d.push(rest.shift());
    d = d.slice(0, groesse);
    if (regel === "budget") {
      var b = budget(groesse), guenstig = alle.filter(function (t) { return d.indexOf(t) < 0 && (!gebannt || gebannt.indexOf(t) < 0); })
        .sort(function (a, c) { return CFG.einheiten[a].deckpunkte - CFG.einheiten[c].deckpunkte; });
      var schutz = 20;
      while (punkte(d) > b && schutz--) {
        var teuer = d.slice().sort(function (a, c) { return CFG.einheiten[c].deckpunkte - CFG.einheiten[a].deckpunkte; })[0];
        var ersatz = guenstig.shift();
        if (!ersatz || CFG.einheiten[ersatz].deckpunkte >= CFG.einheiten[teuer].deckpunkte) break;
        d[d.indexOf(teuer)] = ersatz;
      }
    }
    return d;
  }
  var ROLLEN = {
    einzel: ["aegis.role.single", "Einzelschaden"], flaeche: ["aegis.role.area", "Flächenschaden"], kontrolle: ["aegis.role.control", "Verlangsamen"],
    gift: ["aegis.role.poison", "Gift"], unterstuetzung: ["aegis.role.support", "Unterstützung"], mana: ["aegis.role.mana", "Mana"], spezial: ["aegis.role.special", "Spezialist"]
  };
  function rolle(r) { var x = ROLLEN[r] || [r, r]; return tr(x[0], {}, x[1]); }
  function tempoName(m) { return tr("aegis.tempo." + m, {}, { schnell: "Blitz", normal: "Normal", episch: "Episch" }[m] || m); }
  var BOT_FIGUREN = ["roboter", "alien", "astronaut", "pilot", "ninja", "yeti", "pharao", "wikinger"];

  // ---------- Einstellungen + gespeicherte Decks ----------
  var EIN = { qualitaet: "hoch", wackeln: true, tutorialFertig: false };
  var DECKS = null;   // { liste: [{ name, e: [...] }], aktiv }
  Sp.lade("einstellungen", {}).then(function (e) { Object.assign(EIN, e || {}); });
  function decksLaden() {
    return datenFertig.then(function () { return Sp.lade("decks", null); }).then(function (d) {
      if (!d || !d.liste || !d.liste.length) {
        var R = CFG.regeln.decks;
        d = { aktiv: 0, liste: [
          { name: tr("aegis.deck.ausgewogen", {}, "Ausgewogen"), e: R.ausgewogen.slice() },
          { name: tr("aegis.deck.sturm", {}, "Sturm & Eis"), e: R.sturm.slice() },
          { name: tr("aegis.deck.gift", {}, "Gift & Glut"), e: R.gift.slice() },
          { name: tr("aegis.deck.jaeger", {}, "Bossjäger"), e: R.jaeger.slice() }] };
      }
      DECKS = d;
      return d;
    });
  }
  function aktivesDeck() { return DECKS ? DECKS.liste[Math.min(DECKS.aktiv, DECKS.liste.length - 1)].e.slice() : CFG.regeln.decks.ausgewogen.slice(); }
  function decksSpeichern() { Sp.speichere("decks", DECKS); deckFeldMalen(); meldeDeck(); }

  // ---------- Anleitung ----------
  function regeln() {
    function h(sym, key, fb, tkey, tfb) { return "<h3>" + sym + " " + esc(tr(key, {}, fb)) + "</h3><p>" + esc(tr(tkey, {}, tfb)) + "</p>"; }
    return "<h2>" + esc(tr("aegis.rules.title", {}, "So spielst du Aegis")) + "</h2>" +
      "<p>" + esc(tr("aegis.rules.goal", {}, "Monster laufen auf einem Pfad um deine schwebende Festung. Halte sie auf, bevor sie das Tor erreichen – jeder Durchbruch kostet ein Leben.")) + "</p>" +
      h("✦", "aegis.summon", "Beschwören", "aegis.rules.summon", "Kostet Mana und setzt eine zufällige Einheit aus deinem Deck (Rang 1) auf ein freies Feld. Jede Beschwörung wird etwas teurer.") +
      h("⇄", "aegis.merge", "Verschmelzen", "aegis.rules.merge", "Ziehe eine Einheit auf eine gleiche Einheit mit gleichem Rang. Daraus entsteht eine ZUFÄLLIGE Einheit deines Decks mit dem nächsthöheren Rang (bis Rang 7).") +
      h("▲", "aegis.empower", "Verstärken", "aegis.rules.empower", "Tippe unten auf eine Einheit deines Decks: Alle Einheiten dieses Typs werden für den Rest der Partie stärker (5 Stufen).") +
      h("☠", "aegis.boss", "Boss", "aegis.rules.boss", "Alle 5 Wellen kommt ein Boss mit einer besonderen Fähigkeit. Die nächste Welle wartet, bis er besiegt ist.") +
      h("↻", "aegis.rules.echoTitle", "Echos", "aegis.rules.echo", "Im Mehrspieler schickt jeder 5. besiegte Gegner (und jeder Boss) ein geschwächtes Echo zum nächsten Gegenspieler.") +
      h("🎯", "aegis.sabotage", "Sabotage", "aegis.rules.sabotage", "Für Mana schickst du Sondermonster gezielt zu einem Gegner. Danach gilt eine Abklingzeit, und das Ziel ist kurz geschützt.") +
      h("🤝", "aegis.rules.teamTitle", "Teams", "aegis.rules.team", "Im Teammodus kannst du deinem Partner einmal pro Welle Mana und einmal pro Welle eine Einheit schenken.") +
      h("⌨", "aegis.rules.keysTitle", "Tasten", "aegis.rules.keys", "Leertaste = Beschwören, 1–6 = Verstärken, A = Arena, H = eigene Insel, ←/→ = andere Festungen, Mausrad/Pinch = zoomen, Ziehen auf freier Fläche = drehen.");
  }

  // ---------- Lexikon ----------
  var vorschau = null;
  function einheitWerte(d) {
    var R = CFG.regeln, w = [];
    if (d.schaden) w.push([tr("aegis.stat.damage", {}, "Schaden"), Math.round(d.schaden) + " → " + Math.round(d.schaden * R.rangSchaden[6]) + " (" + tr("aegis.rank", {}, "Rang") + " 7)"]);
    if (d.tempo) w.push([tr("aegis.stat.speed", {}, "Angriffe/s"), d.tempo]);
    if (d.reichweite) w.push([tr("aegis.stat.range", {}, "Reichweite"), d.reichweite + " " + tr("aegis.fields", {}, "Felder")]);
    if (d.flaeche) w.push([tr("aegis.stat.area", {}, "Fläche"), Math.round(d.flaeche.anteil * 100) + "% · r " + d.flaeche.radius]);
    if (d.verlangsamen) w.push([tr("aegis.stat.slow", {}, "Verlangsamen"), Math.round(d.verlangsamen.faktor * 100) + "% (+" + Math.round(d.verlangsamen.proRang * 100) + "%/" + tr("aegis.rank", {}, "Rang") + ")"]);
    if (d.aura) w.push([tr("aegis.stat.slow", {}, "Verlangsamen"), Math.round(d.aura.faktor * 100) + "% Aura"]);
    if (d.gift) w.push([tr("aegis.stat.poison", {}, "Gift/s"), d.gift.dps + " · " + d.gift.dauer + " s"]);
    if (d.giftwolke) w.push([tr("aegis.stat.poison", {}, "Gift/s"), d.giftwolke.dps + " · r " + d.giftwolke.radius]);
    if (d.brand) w.push([tr("aegis.stat.burn", {}, "Brand/s"), d.brand.dps + " · r " + d.brand.radius]);
    if (d.kette) w.push([tr("aegis.stat.chain", {}, "Sprünge"), d.kette.spruenge + "+"]);
    if (d.krit) w.push([tr("aegis.stat.crit", {}, "Kritisch"), Math.round(d.krit.chance * 100) + "% ×" + d.krit.mult]);
    if (d.frieren) w.push([tr("aegis.stat.freeze", {}, "Einfrieren"), Math.round(d.frieren.chance * 100) + "% · " + d.frieren.dauer + " s"]);
    if (d.fluch) w.push([tr("aegis.stat.curse", {}, "Fluch"), "+" + Math.round(d.fluch.faktor * 100) + "%"]);
    if (d.hinrichten) w.push([tr("aegis.stat.execute", {}, "Hinrichten unter"), Math.round(d.hinrichten.schwelle * 100) + "%"]);
    if (d.unterstuetzung) {
      var U = d.unterstuetzung;
      if (U.tempo) w.push([tr("aegis.stat.buff", {}, "Tempo Nachbarn"), "+" + Math.round(U.tempo * 100) + "%"]);
      if (U.schaden) w.push([tr("aegis.stat.buffDmg", {}, "Schaden Nachbarn"), "+" + Math.round(U.schaden * 100) + "%"]);
      if (U.krit) w.push([tr("aegis.stat.buffCrit", {}, "Krit Nachbarn"), "+" + Math.round(U.krit * 100) + "%"]);
    }
    if (d.mana) w.push([tr("aegis.stat.mana", {}, "Mana"), d.mana.menge + " / " + d.mana.intervall + " s"]);
    if (d.schatz) w.push([tr("aegis.stat.mana", {}, "Mana"), "+" + d.schatz.menge + " / Kill"]);
    if (d.boss) w.push([tr("aegis.stat.boss", {}, "Gegen Bosse"), "×" + d.boss.faktor]);
    if (d.bann) w.push([tr("aegis.stat.echo", {}, "Gegen Echos"), "×" + d.bann.faktor]);
    w.push([tr("aegis.stat.points", {}, "Deckpunkte"), d.deckpunkte]);
    return w;
  }
  function lexikon(start) {
    datenFertig.then(function () {
      var box = document.createElement("div");
      box.className = "ae-lex";
      var liste = Object.keys(CFG.einheiten);
      box.innerHTML = '<div class="ae-lex-liste">' + liste.map(function (t) {
        var d = CFG.einheiten[t];
        return '<button type="button" class="ae-lex-eintrag" data-t="' + t + '" style="--f:' + esc(d.farbe) + '">' +
          '<span class="ae-sym">' + d.symbol + "</span><span>" + esc(lok(d.name)) + "<small>" + esc(rolle(d.rolle)) + "</small></span></button>";
      }).join("") + '</div><div class="ae-lex-detail"><canvas class="ae-lex-3d"></canvas><div class="ae-lex-text"></div></div>';
      BFMenu.dialog({ titel: { key: "aegis.lexicon", fallback: "Einheiten-Lexikon" }, inhalt: box, breit: true, thema: "dunkel", klasse: "ae-lex-fenster",
        onZu: function () { if (vorschau) { vorschau.stopp(); vorschau = null; } } });
      if (window.THREE && window.AegisWelt) vorschau = window.AegisWelt.vorschau(box.querySelector(".ae-lex-3d"), CFG);
      function zeige(t) {
        var d = CFG.einheiten[t];
        box.querySelectorAll(".ae-lex-eintrag").forEach(function (b) { b.classList.toggle("an", b.dataset.t === t); });
        if (vorschau) vorschau.zeige(t);
        box.querySelector(".ae-lex-text").innerHTML =
          "<h3>" + d.symbol + " " + esc(lok(d.name)) + "</h3><p class=\"ae-rolle\" style=\"--f:" + esc(d.farbe) + "\">" + esc(rolle(d.rolle)) + "</p>" +
          "<p>" + esc(lok(d.text)) + "</p><table>" + einheitWerte(d).map(function (w) { return "<tr><th>" + esc(w[0]) + "</th><td>" + esc(w[1]) + "</td></tr>"; }).join("") + "</table>" +
          "<p class=\"ae-syn\">🔗 " + esc(lok(d.synergie)) + "</p>";
      }
      box.addEventListener("click", function (e) { var b = e.target.closest(".ae-lex-eintrag"); if (b) zeige(b.dataset.t); });
      zeige(start && CFG.einheiten[start] ? start : liste[0]);
    });
  }

  // ---------- Deckbau ----------
  function deckbau() {
    Promise.all([datenFertig, decksLaden()]).then(function () {
      var box = document.createElement("div"), sel = DECKS.aktiv;
      box.className = "ae-deckbau";
      function malen() {
        var D = DECKS.liste[sel], pk = punkte(D.e), b = budget(5);
        var rollen = {};
        D.e.forEach(function (t) { rollen[CFG.einheiten[t].rolle] = 1; });
        var fehlt = ["einzel", "flaeche"].filter(function (r) { return !rollen[r] && !rollen.spezial; });
        box.innerHTML =
          '<div class="ae-db-tabs">' + DECKS.liste.map(function (x, i) {
            return '<button type="button" data-tab="' + i + '" class="' + (i === sel ? "an" : "") + '">' + (i === DECKS.aktiv ? "★ " : "") + esc(x.name) + "</button>";
          }).join("") + (DECKS.liste.length < 8 ? '<button type="button" data-neu="1">＋</button>' : "") + "</div>" +
          '<div class="ae-db-kopf"><input class="bfm-input" data-name maxlength="20" value="' + esc(D.name) + '" aria-label="Name">' +
          '<span class="ae-db-pkt' + (pk > b ? " zuviel" : "") + '">' + pk + " / " + b + " " + esc(tr("aegis.points", {}, "Punkte")) + "</span></div>" +
          '<div class="ae-db-slots">' + [0, 1, 2, 3, 4, 5].map(function (k) {
            var t = D.e[k], d = t && CFG.einheiten[t];
            return '<button type="button" class="ae-db-slot' + (d ? " voll" : "") + (k === 5 ? " extra" : "") + '" data-weg="' + (t || "") + '" style="--f:' + (d ? d.farbe : "#555") + '">' +
              (d ? '<span class="ae-sym">' + d.symbol + "</span><small>" + esc(lok(d.name)) + "</small>" : "<small>" + (k === 5 ? "6" : "+") + "</small>") + "</button>";
          }).join("") + "</div>" +
          '<p class="ae-klein">' + esc(tr("aegis.db.hint", {}, "Tippe Einheiten zum Hinzufügen/Entfernen. 4–6 Einheiten, Standard 5. Punkte zählen nur im Punktebudget-Modus.")) +
          (fehlt.length ? " ⚠ " + esc(tr("aegis.db.noDamage", {}, "Dem Deck fehlt Schaden.")) : "") + "</p>" +
          '<div class="ae-db-grid">' + alleEinheiten().map(function (t) {
            var d = CFG.einheiten[t], drin = D.e.indexOf(t) >= 0;
            return '<button type="button" class="ae-db-karte' + (drin ? " drin" : "") + '" data-t="' + t + '" style="--f:' + d.farbe + '" title="' + esc(lok(d.text)) + '">' +
              '<span class="ae-sym">' + d.symbol + '</span><span class="ae-db-n">' + esc(lok(d.name)) + "</span><small>" + esc(rolle(d.rolle)) + " · " + d.deckpunkte + "P</small></button>";
          }).join("") + "</div>" +
          '<div class="ae-db-aktionen"><button type="button" class="bfm-knopf primaer" data-aktiv>' + esc(tr("aegis.db.use", {}, "Als aktives Deck nutzen")) + "</button>" +
          '<button type="button" class="bfm-knopf" data-lex>📚 ' + esc(tr("aegis.lexicon", {}, "Einheiten-Lexikon")) + "</button>" +
          (DECKS.liste.length > 1 ? '<button type="button" class="bfm-knopf zurueck" data-loeschen>🗑</button>' : "") + "</div>";
      }
      box.addEventListener("click", function (e) {
        var D = DECKS.liste[sel], b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.tab != null) sel = +b.dataset.tab;
        else if (b.dataset.neu) { DECKS.liste.push({ name: tr("aegis.db.new", {}, "Neues Deck") + " " + (DECKS.liste.length + 1), e: zufallsDeck(5) }); sel = DECKS.liste.length - 1; }
        else if (b.dataset.t) {
          var t = b.dataset.t, k = D.e.indexOf(t);
          if (k >= 0) { if (D.e.length > 4) D.e.splice(k, 1); }
          else if (D.e.length < 6) D.e.push(t);
        } else if (b.dataset.weg) { if (D.e.length > 4) D.e.splice(D.e.indexOf(b.dataset.weg), 1); }
        else if (b.hasAttribute("data-aktiv")) DECKS.aktiv = sel;
        else if (b.hasAttribute("data-lex")) { lexikon(D.e[0]); return; }
        else if (b.hasAttribute("data-loeschen")) { DECKS.liste.splice(sel, 1); sel = 0; DECKS.aktiv = Math.min(DECKS.aktiv, DECKS.liste.length - 1); }
        else return;
        decksSpeichern(); malen();
      });
      box.addEventListener("change", function (e) {
        if (e.target.hasAttribute("data-name")) { DECKS.liste[sel].name = e.target.value.trim().slice(0, 20) || DECKS.liste[sel].name; decksSpeichern(); malen(); }
      });
      malen();
      BFMenu.dialog({ titel: { key: "aegis.deckbuild", fallback: "Deckbau" }, inhalt: box, breit: true, thema: "dunkel", klasse: "ae-lex-fenster" });
    });
  }

  function statistik() {
    Sp.statistik().then(function (s) {
      var b = s.besteWelle || {};
      var zeilen = ["solo", "koop"].map(function (m) {
        return ["schnell", "normal", "episch"].map(function (t) {
          return "<tr><th>" + esc(tr("aegis.stats.best", {}, "Beste Welle")) + " · " + esc(m === "solo" ? "Solo" : "Koop") + " · " + esc(tempoName(t)) + "</th><td>" + (b[m + "-" + t] || "–") + "</td></tr>";
        }).join("");
      }).join("");
      BFMenu.dialog({ titel: { key: "aegis.stats", fallback: "Deine Statistik" }, thema: "dunkel",
        inhalt: "<table class=\"ae-stat\"><tr><th>" + esc(tr("aegis.stats.games", {}, "Partien")) + "</th><td>" + s.partien + "</td></tr>" +
          "<tr><th>" + esc(tr("aegis.stats.wins", {}, "Siege")) + "</th><td>" + (s.siege || 0) + "</td></tr>" +
          "<tr><th>" + esc(tr("aegis.stats.kills", {}, "Besiegte Gegner")) + "</th><td>" + s.kills + "</td></tr>" + zeilen +
          "</table><p class=\"ae-klein\">" + esc(tr("aegis.stats.local", {}, "Gespeichert in diesem Browser.")) + "</p>" });
    });
  }
  function einstellungen() {
    var box = document.createElement("div");
    box.className = "ae-einst";
    function malen() {
      box.innerHTML = '<label class="bfm-feld"><span>' + esc(tr("aegis.set.quality", {}, "Grafik")) + '</span><select class="bfm-input" data-q>' +
        ["hoch", "mittel", "niedrig"].map(function (q) { return '<option value="' + q + '"' + (EIN.qualitaet === q ? " selected" : "") + ">" + esc(tr("aegis.set.q." + q, {}, { hoch: "Hoch", mittel: "Mittel", niedrig: "Niedrig (schwache Geräte)" }[q])) + "</option>"; }).join("") +
        '</select></label><label class="ae-schalter"><input type="checkbox" data-w' + (EIN.wackeln ? " checked" : "") + "> " + esc(tr("aegis.set.shake", {}, "Kamera wackelt bei Treffern")) + "</label>" +
        '<p class="ae-klein">' + esc(tr("aegis.set.sound", {}, "Lautstärke und Ton stellst du oben in der Leiste der Seite ein.")) + "</p>";
    }
    box.addEventListener("change", function (e) {
      if (e.target.hasAttribute("data-q")) EIN.qualitaet = e.target.value;
      if (e.target.hasAttribute("data-w")) EIN.wackeln = e.target.checked;
      Sp.speichere("einstellungen", EIN);
      if (welt) welt.qualitaet(EIN.qualitaet, EIN.wackeln);
    });
    malen();
    BFMenu.dialog({ titel: { key: "aegis.settings", fallback: "Einstellungen" }, inhalt: box, thema: "dunkel" });
  }

  // ---------- Lobby: eigenes Feld mit Deck + Meeple-Bühne ----------
  var deckFeld = document.createElement("div");
  deckFeld.className = "ae-lobbydeck";
  deckFeld.innerHTML = '<canvas class="ae-buehne" aria-hidden="true"></canvas><div class="ae-ld-ich"></div><div class="ae-ld-alle"></div>';
  deckFeld.addEventListener("change", function (e) {
    if (e.target.hasAttribute("data-deckwahl") && DECKS) { DECKS.aktiv = +e.target.value; decksSpeichern(); }
  });
  deckFeld.addEventListener("click", function (e) {
    if (e.target.closest("[data-deckbau]")) deckbau();
  });
  function deckFeldMalen() {
    if (!CFG || !DECKS) return;
    var deck = aktivesDeck();
    deckFeld.querySelector(".ae-ld-ich").innerHTML =
      '<div class="ae-ld-zeile"><select class="bfm-input" data-deckwahl aria-label="Deck">' + DECKS.liste.map(function (d, i) {
        return '<option value="' + i + '"' + (i === DECKS.aktiv ? " selected" : "") + ">" + esc(d.name) + "</option>";
      }).join("") + '</select><button type="button" class="bfm-knopf" data-deckbau>✎ ' + esc(tr("aegis.deckbuild", {}, "Deckbau")) + "</button></div>" +
      '<div class="ae-ld-symbole">' + deck.map(function (t) { var d = CFG.einheiten[t]; return '<span title="' + esc(lok(d.name)) + '" style="--f:' + d.farbe + '">' + d.symbol + "</span>"; }).join("") +
      " <small>" + punkte(deck) + "P</small></div>";
    var k = raum && raum.kit, st = k && k.state, alle = (st && st.aeDecks) || {};
    var namen = {};
    if (k) k.players().forEach(function (p) { namen[p.id] = p.name; });
    deckFeld.querySelector(".ae-ld-alle").innerHTML = Object.keys(alle).filter(function (id) { return namen[id] && (!k || id !== k.me.id); }).map(function (id) {
      return '<div class="ae-ld-andere"><b>' + esc(namen[id]) + "</b> " + alle[id].map(function (t) { var d = CFG.einheiten[t]; return d ? d.symbol : ""; }).join(" ") + "</div>";
    }).join("");
    buehneMalen();
  }
  var gesendetesDeck = "";
  function meldeDeck() {
    var k = raum && raum.kit;
    if (!k || !DECKS || !k.state || k.state.phase !== "lobby") return;
    var deck = aktivesDeck(), key = JSON.stringify(deck);
    var da = k.state.aeDecks && k.state.aeDecks[k.me.id];
    if (da && JSON.stringify(da) === key) return;
    if (k.host) {
      var s = Object.assign({}, k.state, { aeDecks: Object.assign({}, k.state.aeDecks || {}) });
      s.aeDecks[k.me.id] = deck;
      k.setState(s);
    } else if (gesendetesDeck !== key + k.me.id || Math.random() < 0.2) { gesendetesDeck = key + k.me.id; k.send({ t: "ae.deck", deck: deck }); }
  }
  // Kleine 3D-Bühne mit den Meeples aller Spieler (Lobby)
  var buehne = null;
  function buehneMalen() {
    if (!window.THREE || !window.BFTisch3D || !raum || !raum.kit) return;
    var cv = deckFeld.querySelector(".ae-buehne");
    if (!cv.isConnected) return;
    var k = raum.kit, st = k.state || {}, L = st.lobby || {}, looks = L.looks || {};
    var figs = k.players().map(function (p) { return { f: (looks[p.id] || {}).figur || "ritter", bot: false, id: p.id }; });
    for (var b = 0; b < (L.bots || 0); b++) figs.push({ f: BOT_FIGUREN[b % BOT_FIGUREN.length], bot: true, id: "bot" + b });
    var key = JSON.stringify(figs);
    if (buehne && buehne.key === key) return;
    if (!buehne) {
      var THREE = window.THREE, r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
      r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      var sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 3, 0.1, 50);
      sc.add(new THREE.HemisphereLight(0xffffff, 0x554433, 2.4));
      var dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(2, 4, 3); sc.add(dl);
      var T = window.BFTisch3D.create(THREE, { GLTFLoader: THREE.GLTFLoader }), grp = new THREE.Group(); sc.add(grp);
      buehne = { r: r, sc: sc, cam: cam, T: T, grp: grp, key: "" };
      (function loop(t) {
        if (!cv.isConnected || !(raum.kit && raum.kit.state && raum.kit.state.phase === "lobby")) { buehne.lauf = false; return; }
        buehne.lauf = true;
        var w = cv.clientWidth || 300, h = cv.clientHeight || 110;
        if (cv.width !== Math.round(w * r.getPixelRatio())) { r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
        grp.children.forEach(function (m, i) { m.position.y = Math.abs(Math.sin(t / 400 + i)) * 0.04; m.rotation.y = Math.sin(t / 900 + i) * 0.4; });
        r.render(sc, cam);
        requestAnimationFrame(loop);
      })(0);
    } else if (!buehne.lauf) {
      buehne.key = ""; buehne = null; buehneMalen(); return;
    }
    buehne.key = key;
    var B = buehne;
    while (B.grp.children.length) B.grp.remove(B.grp.children[0]);
    var n = figs.length, abst = 0.7;
    B.cam.position.set(0, 0.75, Math.max(2.4, n * 0.55)); B.cam.lookAt(0, 0.4, 0);
    figs.forEach(function (x, i) {
      B.T.stehend(x.f).then(function (m) {
        if (B.key !== key) return;
        var g2 = new window.THREE.Group(); g2.add(m);
        g2.position.x = (i - (n - 1) / 2) * abst;
        if (x.bot) {
          var ant = new window.THREE.Mesh(new window.THREE.SphereGeometry(0.05, 8, 6), new window.THREE.MeshBasicMaterial({ color: 0x5af0ff }));
          ant.position.y = 0.98; g2.add(ant);
        }
        B.grp.add(g2);
      }).catch(function () {});
    });
  }

  // ---------- Lobby-Einstellungen ----------
  function opt(wert, key, fb) { return { wert: wert, text: { key: key, fallback: fb } }; }
  var FELDER = [
    { id: "modus", typ: "auswahl", label: { key: "aegis.opt.mode", fallback: "Modus" }, wert: "koop", optionen: [
      opt("koop", "aegis.mode.koop", "Koop / Solo – gemeinsam gegen die Wellen"), opt("duell", "aegis.mode.duell", "Duell 1 gegen 1"),
      opt("ffa", "aegis.mode.ffa", "Jeder gegen jeden"), opt("team2", "aegis.mode.team2", "Teams 2 gegen 2"), opt("team3", "aegis.mode.team3", "Teams 3 gegen 3"),
      opt("team4", "aegis.mode.team4", "Teams 4 gegen 4"), opt("team2x4", "aegis.mode.team2x4", "Teams 2 gegen 2 gegen 2 gegen 2")] },
    { id: "deckregel", typ: "auswahl", label: { key: "aegis.opt.deckrule", fallback: "Deck-Regel" }, wert: "frei", optionen: [
      opt("frei", "aegis.rule.frei", "Frei – jeder wählt sein Deck"), opt("budget", "aegis.rule.budget", "Punktebudget"),
      opt("draft", "aegis.rule.draft", "Draft – abwechselnd wählen, jede Einheit nur einmal"), opt("zufall", "aegis.rule.zufall", "Zufallsdecks")] },
    { id: "bann", typ: "schalter", label: { key: "aegis.opt.ban", fallback: "Bann-Phase" }, wert: false, info: { key: "aegis.opt.banInfo", fallback: "Vor der Deckwahl sperrt jeder eine Einheit für alle." } },
    { id: "deckGroesse", typ: "zahl", label: { key: "aegis.opt.decksize", fallback: "Einheiten pro Deck" }, wert: 5, min: 4, max: 6 },
    { id: "eigen", typ: "eigen", label: { key: "aegis.opt.yourDeck", fallback: "Dein Deck" }, element: deckFeld },
    { id: "tempo", typ: "auswahl", label: { key: "aegis.opt.tempo", fallback: "Tempo" }, wert: "normal", optionen: [
      opt("schnell", "aegis.tempo.schnellLang", "Blitz – 20 s pro Welle"), opt("normal", "aegis.tempo.normalLang", "Normal – 30 s pro Welle"), opt("episch", "aegis.tempo.epischLang", "Episch – 40 s pro Welle")] },
    { id: "leben", typ: "zahl", label: { key: "aegis.opt.lives", fallback: "Leben" }, wert: 3, min: 1, max: 9 },
    { id: "startMana", typ: "zahl", label: { key: "aegis.opt.mana", fallback: "Startmana" }, wert: 100, min: 50, max: 500 },
    { id: "raster", typ: "auswahl", label: { key: "aegis.opt.grid", fallback: "Raster" }, wert: "3x5", optionen: [
      opt("3x4", "aegis.grid.3x4", "3 × 4"), opt("3x5", "aegis.grid.3x5", "3 × 5"), opt("4x5", "aegis.grid.4x5", "4 × 5"), opt("4x6", "aegis.grid.4x6", "4 × 6")] },
    { id: "sabotage", typ: "schalter", label: { key: "aegis.opt.sabotage", fallback: "Sabotage" }, wert: true, info: { key: "aegis.opt.sabInfo", fallback: "Sondermonster gezielt zu Gegnern schicken." } },
    { id: "echo", typ: "schalter", label: { key: "aegis.opt.echo", fallback: "Wellen-Weitergabe (Echos)" }, wert: true, info: { key: "aegis.opt.echoInfo", fallback: "Jeder 5. besiegte Gegner zieht geschwächt weiter." } },
    { id: "echoZiel", typ: "auswahl", label: { key: "aegis.opt.echoTarget", fallback: "Echos gehen an" }, wert: "naechster", optionen: [
      opt("naechster", "aegis.echo.next", "Nächsten Spieler (Uhrzeigersinn)"), opt("zufall", "aegis.echo.random", "Zufälligen Spieler"), opt("meiste", "aegis.echo.most", "Spieler mit den meisten Leben")] },
    { id: "botStaerke", typ: "auswahl", label: { key: "aegis.opt.bots", fallback: "Bot-Stärke" }, wert: "mittel", optionen: [
      opt("leicht", "aegis.bot.leicht", "Leicht"), opt("mittel", "aegis.bot.mittel", "Mittel"), opt("schwer", "aegis.bot.schwer", "Schwer")] },
    { id: "skin", typ: "auswahl", label: { key: "aegis.opt.arena", fallback: "Arena" }, wert: "himmel", optionen: [
      opt("himmel", "aegis.skin.himmel", "Himmelsfestung"), opt("vulkan", "aegis.skin.vulkan", "Vulkanreich"), opt("eis", "aegis.skin.eis", "Eiswelt"), opt("sterne", "aegis.skin.sterne", "Sternenstation")] }
  ];
  var MODUS = {
    koop: { sim: "koop", n: 0, teams: 1 }, duell: { sim: "ffa", n: 2, teams: 0 }, ffa: { sim: "ffa", n: 0, teams: 0 },
    team2: { sim: "team", n: 4, teams: 2 }, team3: { sim: "team", n: 6, teams: 2 }, team4: { sim: "team", n: 8, teams: 2 }, team2x4: { sim: "team", n: 8, teams: 4 }
  };
  var BOT_STUFE = { leicht: 1, mittel: 2, schwer: 3 };

  // Teilnehmer aus der Lobby (Menschen + Bots), aufgefüllt nach Modus
  function teilnehmer(lobby) {
    var f = lobby.felder || {}, M = MODUS[f.modus] || MODUS.koop;
    var sp = (lobby.spieler || []).filter(function (p) { return !p.lokal; }).slice(0, 8).map(function (p) { return { id: p.id, name: p.name, figur: p.figur, bot: 0 }; });
    var bots = Math.max(0, Math.min(8 - sp.length, lobby.bots || 0));
    var ziel = M.n ? M.n : Math.max(sp.length + bots, f.modus === "ffa" ? 2 : 1);
    if (M.n && sp.length > M.n) sp = sp.slice(0, M.n);
    var stufe = BOT_STUFE[f.botStaerke] || 2, k = 0;
    while (sp.length < ziel) {
      var nm = (lobby.botNamen && lobby.botNamen[k]) || ("Bot " + (k + 1));
      sp.push({ id: "bot" + k, name: nm, figur: BOT_FIGUREN[k % BOT_FIGUREN.length], bot: stufe });
      k++;
    }
    sp.forEach(function (p, i) { p.team = M.teams > 1 ? i % M.teams : M.teams === 1 ? 0 : i; });
    return sp;
  }

  // ---------- Menü + Netz (gemeinsames Paket) ----------
  var raum = window.BFRaum.start({
    spiel: GAME,
    element: $("menu"),
    menu: {
      rahmen: "szene", thema: "dunkel",
      titel: { key: "aegis.title", fallback: "Aegis" },
      untertitel: { key: "aegis.subtitle", fallback: "Verschmelzen. Verteidigen. Die Wellen brechen." },
      logo: "./button.svg", akzent: "#f2c14e",
      figur: true,
      bots: { min: 0, max: 7, wert: 0 },
      felder: FELDER,
      knoepfe: [
        { icon: "⚡", text: { key: "aegis.quick", fallback: "Schnellspiel" }, sub: { key: "aegis.quickSub", fallback: "Sofort allein gegen die Wellen" }, onClick: schnellspiel },
        { icon: "🎓", text: { key: "aegis.tutorial", fallback: "Tutorial" }, onClick: tutorialStart },
        { icon: "🃏", text: { key: "aegis.deckbuild", fallback: "Deckbau" }, onClick: deckbau },
        { icon: "📚", text: { key: "aegis.lexicon", fallback: "Einheiten-Lexikon" }, onClick: function () { lexikon(); } },
        { icon: "📊", text: { key: "aegis.stats", fallback: "Deine Statistik" }, onClick: statistik },
        { icon: "⚙️", text: { key: "aegis.settings", fallback: "Einstellungen" }, onClick: einstellungen }
      ]
    },
    regeln: regeln,
    spielmenue: [{ icon: "⚙️", text: { key: "aegis.settings", fallback: "Einstellungen" }, onClick: einstellungen }],
    onStart: function (lobby, kit) {
      Promise.all([datenFertig, decksLaden()]).then(function () { wahlBeginnen(lobby, kit); });
    },
    onNochmal: function (kit) {
      var st = kit.state || {};
      if (st.aeStart) wahlBeginnen(st.aeStart, kit);
    },
    onOp: function (op, von, kit) {
      if (!op || !CFG) return;
      if (op.t === "ae.v") { if (!kit.host) gastAnsicht(op); return; }
      if (!kit.host) return;
      if (op.t === "ae.deck") { lobbyDeck(von, op.deck); return; }
      if (op.t === "ae.bann" || op.t === "ae.pick" || op.t === "ae.deckOk") { wahlOp(von, op); return; }
      if (!sim) return;
      var i = sim.inseln.findIndex(function (x) { return x.id === von; });
      if (i >= 0) Sim.aktion(sim, CFG, i, op);
    },
    onPlayers: function (liste, kit) {
      if (kit.host && sim) {
        var da = {};
        liste.forEach(function (p) { da[p.id] = 1; });
        sim.inseln.forEach(function (ins) { if (!ins.bot) ins.vt = da[ins.id] ? 0 : 1; });
      }
      if (kit.state && kit.state.phase === "lobby") datenFertig.then(deckFeldMalen);
    },
    onHost: function (info, kit) {
      if (kit.host && kit.state && kit.state.phase === "spiel" && kit.state.sim && !sim) datenFertig.then(function () { aufStand(kit.state, kit); });
    },
    onState: function (state, info, kit) { datenFertig.then(function () { aufStand(state, kit); }); }
  });
  decksLaden().then(deckFeldMalen);

  function lobbyDeck(id, deck) {
    var k = raum.kit; if (!k || !k.host || !k.state || k.state.phase !== "lobby" || !Array.isArray(deck)) return;
    deck = deck.filter(function (t) { return CFG.einheiten[t]; }).slice(0, 6);
    var s = Object.assign({}, k.state, { aeDecks: Object.assign({}, k.state.aeDecks || {}) });
    s.aeDecks[id] = deck;
    k.setState(s);
  }

  function aufStand(state, kit) {
    if (!state) return;
    if (lokal) return;
    if (state.phase === "lobby") {
      stoppe(); zeigeSpiel(false); wahlZeigen(null);
      deckFeldMalen(); meldeDeck();
      return;
    }
    if (state.phase === "wahl") { stoppe(); zeigeSpiel(false); wahlZeigen(state.wahl); return; }
    wahlZeigen(null);
    if (state.phase === "spiel" && state.sim) {
      if (kit.host) {
        if (!sim) { var s = clone(state.sim); s.ev = []; starte(s, state.skin, true); }
      } else {
        var neu = !gast || gast.seed0 !== state.sim.seed0;
        gastSnapshot(state.sim);
        if (neu || !welt || aufgebaut !== state.sim.seed0) bauen(gast, state.skin);
        zeigeSpiel(true);
        musikStart();
      }
      return;
    }
    if (state.phase === "ende") {
      if (state.ende && state.ende.stats) eigeneStatistik(state.ende.stats, kit);
    }
    stoppe(); zeigeSpiel(false);
  }

  // ---------- Bann / Draft / Deckwahl (Gastgeber führt) ----------
  var wahlTimer = null;
  function startOptionen(lobby) {
    var f = lobby.felder || {};
    return {
      aeS: 1, felder: f, spieler: teilnehmer(lobby),
      decks: Object.assign({}, (raum.kit && raum.kit.state && raum.kit.state.aeDecks) || {})
    };
  }
  function wahlBeginnen(lobby, kit) {
    var S = lobby.aeS ? clone(lobby) : startOptionen(lobby);   // "Nochmal" gibt gespeicherte Startoptionen
    var f = S.felder, gr = Math.max(4, Math.min(6, +f.deckGroesse || 5));
    if (!kit.state.aeDecks) S.decks = S.decks || {};
    var mein = kit.me.id;
    S.decks[mein] = S.decks[mein] || aktivesDeck();
    var W = { schritt: null, gebannt: {}, picks: {}, decks: {}, fertig: {}, reihe: [], zug: 0, bis: 0, gr: gr, regel: f.deckregel || "frei" };
    S.spieler.forEach(function (p) { W.picks[p.id] = []; });
    if (f.bann) W.schritt = "bann";
    else if (W.regel === "draft") W.schritt = "draft";
    else return spielStarten(S, W, kit);
    wahlSchritt(W, W.schritt, S);
    kit.setState({ phase: "wahl", wahl: W, aeStart: S });
    wahlUhr(kit);
  }
  function wahlSchritt(W, schritt, S) {
    W.schritt = schritt; W.fertig = {};
    if (schritt === "bann") W.bis = Date.now() + 20000;
    if (schritt === "deck") W.bis = Date.now() + 30000;
    if (schritt === "draft") {
      var ids = S.spieler.map(function (p) { return p.id; }), reihe = [];
      var verfuegbar = alleEinheiten().filter(function (t) { return gebanntListe(W).indexOf(t) < 0; }).length;
      W.gr = Math.max(3, Math.min(W.gr, Math.floor(verfuegbar / ids.length)));   // jede Einheit nur einmal
      for (var r = 0; r < W.gr; r++) reihe = reihe.concat(r % 2 ? ids.slice().reverse() : ids);
      W.reihe = reihe; W.zug = 0; W.bis = Date.now() + 12000;
    }
  }
  function gebanntListe(W) { return Object.keys(W.gebannt).map(function (k) { return W.gebannt[k]; }); }
  function vergeben(W) { var v = []; Object.keys(W.picks).forEach(function (k) { v = v.concat(W.picks[k]); }); return v; }
  function wahlOp(von, op) {
    var k = raum.kit, st = k.state;
    if (!st || st.phase !== "wahl") return;
    var W = clone(st.wahl), S = st.aeStart, p = S.spieler.find(function (x) { return x.id === von; });
    if (!p) return;
    if (op.t === "ae.bann" && W.schritt === "bann" && CFG.einheiten[op.typ]) { W.gebannt[von] = op.typ; W.fertig[von] = 1; }
    else if (op.t === "ae.pick" && W.schritt === "draft" && W.reihe[W.zug] === von) {
      if (vergeben(W).indexOf(op.typ) >= 0 || gebanntListe(W).indexOf(op.typ) >= 0 || !CFG.einheiten[op.typ]) return;
      W.picks[von].push(op.typ); W.zug++; W.bis = Date.now() + 12000;
    } else if (op.t === "ae.deckOk" && W.schritt === "deck" && Array.isArray(op.deck)) {
      W.decks[von] = deckPruefen(op.deck, W.gr, S.felder.deckregel, gebanntListe(W)); W.fertig[von] = 1;
    } else return;
    wahlWeiter(W, S, k);
  }
  function wahlWeiter(W, S, k) {
    var menschen = S.spieler.filter(function (p) { return !p.bot; });
    var da = {}; k.players().forEach(function (p) { da[p.id] = 1; });
    var abgelaufen = Date.now() > W.bis;
    // Bots und Abwesende / abgelaufene Zeit
    if (W.schritt === "bann") {
      S.spieler.forEach(function (p) {
        if (W.fertig[p.id]) return;
        if (p.bot || !da[p.id] || abgelaufen) {
          var stark = ["donner", "titan", "glutwurm", "bolzen", "fluch", "schlange", "glut"].filter(function (t) { return gebanntListe(W).indexOf(t) < 0; });
          W.gebannt[p.id] = stark[Math.floor(Math.random() * stark.length)] || alleEinheiten()[0]; W.fertig[p.id] = 1;
        }
      });
      if (S.spieler.every(function (p) { return W.fertig[p.id]; })) {
        if (W.regel === "draft") wahlSchritt(W, "draft", S);
        else if (W.regel === "zufall") return spielStarten(S, W, k);
        else {
          S.spieler.forEach(function (p) { W.decks[p.id] = deckPruefen(S.decks[p.id] || (p.bot ? botDeck(p) : null), W.gr, W.regel, gebanntListe(W)); if (p.bot) W.fertig[p.id] = 1; });
          wahlSchritt(W, "deck", S);
          S.spieler.forEach(function (p) { if (p.bot) W.fertig[p.id] = 1; });
        }
      }
    }
    if (W.schritt === "deck") {
      S.spieler.forEach(function (p) { if (!W.fertig[p.id] && (p.bot || !da[p.id] || abgelaufen)) W.fertig[p.id] = 1; });
      if (S.spieler.every(function (p) { return W.fertig[p.id]; })) return spielStarten(S, W, k);
    }
    if (W.schritt === "draft") {
      var schutz = 64;
      while (W.zug < W.reihe.length && schutz--) {
        var id = W.reihe[W.zug], p = S.spieler.find(function (x) { return x.id === id; });
        if (!(p.bot || !da[p.id] || Date.now() > W.bis)) break;
        var frei = alleEinheiten().filter(function (t) { return vergeben(W).indexOf(t) < 0 && gebanntListe(W).indexOf(t) < 0; });
        var pref = (p.bot ? botDeck(p) : S.decks[p.id] || []).filter(function (t) { return frei.indexOf(t) >= 0; });
        W.picks[id].push(pref[0] || frei[Math.floor(Math.random() * frei.length)]);
        W.zug++; W.bis = Date.now() + 12000;
      }
      if (W.zug >= W.reihe.length) { S.spieler.forEach(function (p) { W.decks[p.id] = W.picks[p.id].slice(); }); return spielStarten(S, W, k); }
    }
    k.setState({ phase: "wahl", wahl: W, aeStart: S });
  }
  function wahlUhr(k) {
    clearInterval(wahlTimer);
    wahlTimer = setInterval(function () {
      if (!k.host || !k.state || k.state.phase !== "wahl") { clearInterval(wahlTimer); return; }
      var W = clone(k.state.wahl), S = k.state.aeStart, vorher = JSON.stringify(W);
      wahlWeiter(W, S, k);
      void vorher;
    }, 1000);
  }
  function botDeck(p) { var L = CFG.regeln.botDecks; return L[(parseInt(String(p.id).replace(/\D/g, ""), 10) || 0) % L.length].slice(); }
  function spielStarten(S, W, kit) {
    clearInterval(wahlTimer);
    var f = S.felder, gr = W.gr, regel = f.deckregel || "frei", gebannt = gebanntListe(W), M = MODUS[f.modus] || MODUS.koop;
    var spieler = S.spieler.map(function (p) {
      var deck;
      if (W.decks[p.id]) deck = W.decks[p.id];
      else if (regel === "zufall") deck = zufallsDeck(gr, gebannt);
      else deck = deckPruefen(p.bot ? botDeck(p) : S.decks[p.id], gr, regel, gebannt);
      return Object.assign({}, p, { deck: deck });
    });
    var rr = (CFG.regeln.rasterGroessen[f.raster] || [3, 5]);
    var mod = M.sim === "koop" && spieler.length === 1 ? "solo" : M.sim;
    var st = Sim.neu(CFG, {
      seed: (Math.random() * 2147483647) | 0, tempo: f.tempo || "normal", leben: Math.max(1, Math.min(9, +f.leben || 3)),
      startMana: Math.max(0, Math.min(1000, +f.startMana || 100)), modus: mod, raster: { spalten: rr[0], zeilen: rr[1] },
      echo: f.echo !== false && mod !== "koop" && mod !== "solo", echoZiel: f.echoZiel || "naechster",
      sabotage: f.sabotage !== false && mod !== "koop" && mod !== "solo", spieler: spieler
    });
    st.seed0 = st.rng;
    sim = null;
    starte(st, f.skin || "himmel");
    kit.setState({ phase: "spiel", skin: skinId, sim: schnapp(), aeStart: S });
  }
  // Wahl-Bildschirm
  function wahlZeigen(W) {
    var el = $("wahl");
    if (!W) { el.hidden = true; return; }
    el.hidden = false;
    var k = raum.kit, S = k.state.aeStart, ich = k.me.id;
    var namen = {}; S.spieler.forEach(function (p) { namen[p.id] = p.name; });
    var gebannt = gebanntListe(W), vg = vergeben(W);
    var titel = W.schritt === "bann" ? tr("aegis.ban.title", {}, "Bann-Phase") : W.schritt === "draft" ? tr("aegis.draft.title", {}, "Draft") : tr("aegis.deckpick.title", {}, "Deck bestätigen");
    var amZug = W.schritt === "draft" ? W.reihe[W.zug] : null;
    var info = W.schritt === "bann" ? (W.fertig[ich] ? tr("aegis.ban.done", {}, "Gesperrt – warte auf die anderen …") : tr("aegis.ban.pick", {}, "Tippe eine Einheit an, die in dieser Partie niemand nutzen darf."))
      : W.schritt === "draft" ? (amZug === ich ? tr("aegis.draft.you", {}, "Du bist dran – wähle eine Einheit!") : tr("aegis.draft.wait", { name: namen[amZug] || "" }, (namen[amZug] || "") + " wählt …"))
      : (W.fertig[ich] ? tr("aegis.deckpick.done", {}, "Bestätigt – warte auf die anderen …") : tr("aegis.deckpick.info", {}, "Gebannte Einheiten wurden ersetzt. Tippe Einheiten zum Tauschen und bestätige."));
    if (W.schritt === "deck" && !wahlDeck) wahlDeck = (W.decks[ich] || aktivesDeck()).slice();
    if (W.schritt !== "deck") wahlDeck = null;
    var meins = W.schritt === "draft" ? W.picks[ich] || [] : W.schritt === "deck" ? wahlDeck : [];
    el.innerHTML = '<div class="ae-wahl-kopf"><h2>' + esc(titel) + '</h2><span class="ae-uhr" data-bis="' + W.bis + '"></span></div><p>' + esc(info) + "</p>" +
      '<div class="ae-wahl-grid">' + alleEinheiten().map(function (t) {
        var d = CFG.einheiten[t], ban = gebannt.indexOf(t) >= 0, wer = null;
        Object.keys(W.picks).forEach(function (id) { if (W.picks[id].indexOf(t) >= 0) wer = id; });
        var an = meins && meins.indexOf(t) >= 0;
        return '<button type="button" data-t="' + t + '" class="ae-db-karte' + (ban ? " gebannt" : "") + (wer ? " vergeben" : "") + (an ? " drin" : "") + '" style="--f:' + d.farbe + '"' + (ban || (wer && W.schritt === "draft") ? " disabled" : "") + ">" +
          '<span class="ae-sym">' + d.symbol + '</span><span class="ae-db-n">' + esc(lok(d.name)) + "</span><small>" + (ban ? "⛔ " : "") + (wer ? esc(namen[wer]) : esc(rolle(d.rolle)) + " · " + d.deckpunkte + "P") + "</small></button>";
      }).join("") + "</div>" +
      (W.schritt === "deck" ? '<div class="ae-wahl-fuss"><span>' + meins.map(function (t) { return CFG.einheiten[t].symbol; }).join(" ") + " · " + punkte(meins) + "P" + (S.felder.deckregel === "budget" ? " / " + budget(W.gr) : "") +
        '</span><button type="button" class="bfm-knopf primaer" data-ok' + (W.fertig[ich] ? " disabled" : "") + ">✓ " + esc(tr("aegis.confirm", {}, "Bestätigen")) + "</button></div>" : "") +
      (W.schritt === "draft" ? '<div class="ae-wahl-fuss">' + S.spieler.map(function (p) { return "<span><b>" + esc(p.name) + "</b> " + (W.picks[p.id] || []).map(function (t) { return CFG.einheiten[t].symbol; }).join("") + "</span>"; }).join("") + "</div>" : "");
    uhrTick();
  }
  var wahlDeck = null;
  function uhrTick() {
    var u = document.querySelector(".ae-uhr");
    if (u) u.textContent = Math.max(0, Math.ceil((+u.dataset.bis - Date.now()) / 1000)) + " s";
  }
  setInterval(uhrTick, 500);
  $("wahl").addEventListener("click", function (e) {
    var k = raum.kit, st = k && k.state; if (!st || st.phase !== "wahl") return;
    var W = st.wahl, b = e.target.closest("button"); if (!b) return;
    function senden(op) { if (k.host) wahlOp(k.me.id, op); else k.send(op); }
    if (b.hasAttribute("data-ok")) { senden({ t: "ae.deckOk", deck: wahlDeck }); return; }
    var t = b.dataset.t; if (!t) return;
    if (W.schritt === "bann" && !W.fertig[k.me.id]) senden({ t: "ae.bann", typ: t });
    else if (W.schritt === "draft") senden({ t: "ae.pick", typ: t });
    else if (W.schritt === "deck" && !W.fertig[k.me.id] && wahlDeck) {
      var i = wahlDeck.indexOf(t);
      if (i >= 0) { if (wahlDeck.length > 1) wahlDeck.splice(i, 1); }
      else if (wahlDeck.length < W.gr) wahlDeck.push(t);
      else { wahlDeck[wahlDeck.length - 1] = t; }
      wahlZeigen(W);
    }
  });

  // ---------- Spielstart / Schleife ----------
  var welt = null, sim = null, gast = null, skinId = "himmel", aufgebaut = null, lokal = null;
  var laeuft = false, letzte = 0, acc = 0, snapT = 0, viewT = 0, endeGeplant = false, evPuffer = [];
  function istHost() { return lokal || (raum.kit && raum.kit.host); }
  function meId() { return lokal ? "ich" : raum.kit ? raum.kit.me.id : ""; }
  function meinIdx(st) {
    st = st || sim || gast;
    if (!st) return -1;
    return st.inseln.findIndex(function (x) { return x.id === meId(); });
  }
  function cfgJetzt() { var st = sim || gast; return st ? Sim.cfgFuer(CFG, st) : CFG; }
  function bauen(st, skin) {
    skinId = CFG.skins[skin] ? skin : "himmel";
    if (!welt) {
      if (!window.THREE || !window.AegisWelt) { $("kein3d").hidden = false; return false; }
      welt = window.AegisWelt.create($("welt"), CFG);
      welt.hoerer = aufEreignis;
      welt.qualitaet(EIN.qualitaet, EIN.wackeln);
    }
    welt.aufbauen(st, Math.max(0, meinIdx(st)), CFG.skins[skinId], skinId, Sim.cfgFuer(CFG, st));
    if (aufgebaut !== st.seed0 && st.inseln.length > 1) setTimeout(function () { hinweis(tr("aegis.camHint", {}, "Pinch oder Mausrad zoomt bis in die ganze Arena. Tippe auf eine Insel, um dort zuzuschauen."), 5000); }, 2500);
    aufgebaut = st.seed0;
    deckBauen(st);
    klappBauen();
    groesse();
    return true;
  }
  function starte(st, skin, weiter) {
    sim = st; gast = null; endeGeplant = false; acc = 0; snapT = 0; evPuffer = [];
    st.seed0 = st.seed0 || st.rng;
    zeigeSpiel(true);
    if (!bauen(st, skin)) return;
    musikStart();
    if (!laeuft) { laeuft = true; letzte = performance.now(); requestAnimationFrame(schleife); }
    void weiter;
  }
  function stoppe() {
    if (lokal) return;
    sim = null; gast = null;
    musikStopp();
  }
  function schnapp() { var s = Object.assign({}, sim); s.ev = []; return s; }
  function senden() {
    var k = raum.kit;
    if (lokal || !k || !k.host || !sim) return;
    k.setState({ phase: "spiel", skin: skinId, sim: schnapp(), aeStart: k.state && k.state.aeStart });
  }
  // Schlanke Ansicht für Gäste (5× pro Sekunde)
  function ansicht() {
    var st = sim;
    return {
      t: "ae.v", k: st.tick, w: [st.welle.nr, Math.round(st.welle.rest * 10) / 10, st.welle.boss],
      i: st.inseln.map(function (x) {
        return [x.leben, Math.floor(x.mana), x.n, x.aus, x.kills, x.felder.map(function (e) { return e ? [e.u, e.t, e.r, e.st > 0 ? 1 : 0] : 0; }),
          x.stufen, x.sabCd - st.tick, x.schutz - st.tick, x.gabeW, x.gabeEW, x.vt, x.welle];
      }),
      g: st.gegner.map(function (x) {
        return [x.id, x.i, x.t, x.b, x.e, Math.round(x.s * 100), Math.round(x.hp / x.max * 1000), (x.slT > 0 ? 1 : 0) | (x.stT > 0 ? 2 : 0) | (x.un > 0 ? 4 : 0) | (Object.keys(x.gi).length ? 8 : 0)];
      }),
      ev: evPuffer.slice(-160), e: st.ende, s: st.sieger
    };
  }
  var gastZeit = 0, gastDauer = 200;
  function gastSnapshot(s) {
    var alt = gast;
    gast = clone(s); gast.ev = [];
    if (alt && alt.seed0 === s.seed0) { gast.gegner = alt.gegner; gast.inseln.forEach(function (x, i) { x.felder = alt.inseln[i] ? alt.inseln[i].felder : x.felder; }); }
  }
  function gastAnsicht(v) {
    if (!gast || !welt) return;
    var st = gast, alte = {};
    st.gegner.forEach(function (x) { alte[x.id] = x; });
    st.tick = v.k; st.welle.nr = v.w[0]; st.welle.rest = v.w[1]; st.welle.boss = v.w[2]; st.ende = v.e; st.sieger = v.s;
    v.i.forEach(function (a, i) {
      var x = st.inseln[i]; if (!x) return;
      x.leben = a[0]; x.mana = a[1]; x.n = a[2]; x.aus = a[3]; x.kills = a[4];
      x.felder = a[5].map(function (e) { return e ? { u: e[0], t: e[1], r: e[2], st: e[3] } : null; });
      x.stufen = a[6]; x.sabCd = st.tick + a[7]; x.schutz = st.tick + a[8]; x.gabeW = a[9]; x.gabeEW = a[10]; x.vt = a[11]; x.welle = a[12];
    });
    st.gegner = v.g.map(function (a) {
      var o = alte[a[0]], s2 = a[5] / 100;
      return { id: a[0], i: a[1], t: a[2], b: a[3], e: a[4], ps: o ? o.s : s2, s: s2, hp: a[6], max: 1000,
        slT: a[7] & 1, stT: a[7] & 2 ? 1 : 0, un: a[7] & 4 ? 1 : 0, gi: a[7] & 8 ? { x: 1 } : {} };
    });
    var jetzt = performance.now();
    gastDauer = Math.max(120, Math.min(600, jetzt - gastZeit)); gastZeit = jetzt;
    if (v.ev && v.ev.length) welt.ereignisse(v.ev, st);
  }
  function soloPause() {
    if (!sim) return false;
    var menschen = sim.inseln.filter(function (x) { return !x.bot; }).length;
    var alleine = lokal || (menschen === 1 && raum.kit && raum.kit.players().length <= 1);
    return !!(alleine && (window.BFMenu && BFMenu.offen() || document.hidden || tutPause()));
  }
  function schleife(t) {
    var dt = Math.min(0.5, Math.max(0, (t - letzte) / 1000)); letzte = t;
    var st = sim || gast;
    if (!st || !welt || $("spiel").hidden) { laeuft = false; return; }
    requestAnimationFrame(schleife);
    var tick = CFG.regeln.tick, pause = soloPause(), alpha = 1;
    if (sim && !pause && !sim.ende) {
      acc += dt;
      var n = 0;
      while (acc >= tick && n < 10) { Sim.schritt(sim, CFG); acc -= tick; n++; }
      if (n >= 10) acc = 0;
      snapT += dt; viewT += dt;
      if (snapT > 2) { snapT = 0; senden(); }
      alpha = acc / tick;
    }
    if (sim && sim.ev.length) {
      welt.ereignisse(sim.ev, sim);
      if (!lokal) evPuffer = evPuffer.concat(sim.ev.filter(function (e) { return e.t !== "mana" || Math.random() < 0.5; }));
      sim.ev = [];
    }
    if (sim && !lokal && viewT >= 0.2 && raum.kit && raum.kit.players().length > 1) { viewT = 0; raum.kit.send(ansicht()); evPuffer = []; }
    else if (evPuffer.length > 400) evPuffer = evPuffer.slice(-200);
    if (gast) alpha = Math.min(1, (performance.now() - gastZeit) / gastDauer);
    if (sim && sim.ende && !endeGeplant) { endeGeplant = true; setTimeout(beenden, 3800); }
    welt.frame(st, alpha, pause ? 0 : dt);
    hud(st);
    tutTick();
  }
  function ergebnis(st) {
    var liste = Sim.rangliste(st), team = st.modus === "team", koop = st.modus === "koop" || st.modus === "solo";
    var titel;
    if (koop) titel = tr("aegis.end.waveTitle", { welle: st.welle.nr }, "Welle " + st.welle.nr + " erreicht");
    else if (team) titel = st.sieger != null ? tr("aegis.end.teamWin", { team: st.sieger + 1 }, "Team " + (st.sieger + 1) + " gewinnt!") : tr("aegis.end.draw", {}, "Unentschieden");
    else { var s = liste[0]; titel = tr("aegis.end.win", { name: s.name }, s.name + " gewinnt!"); }
    var zeilen = liste.map(function (x, i) {
      var sieg = koop ? false : team ? x.team === st.sieger : i === 0;
      return { name: (team ? "[" + (x.team + 1) + "] " : "") + x.name + (x.bot ? " 🤖" : ""), wert: (koop ? "" : "#" + (i + 1) + " · ") + tr("aegis.wave", {}, "Welle") + " " + x.welle + " · " + x.kills + " ✝", sieger: sieg };
    });
    var stats = {};
    st.inseln.forEach(function (x, i) {
      stats[x.id] = { welle: x.welle, kills: x.kills, sieg: koop ? false : team ? x.team === st.sieger : liste[0] === x, modus: (koop ? st.modus : "mp") + "-" + st.tempo, seed: st.seed0 };
    });
    return { titel: titel, text: koop ? tr("aegis.end.text", { welle: st.welle.nr, kills: liste.reduce(function (s, x) { return s + x.kills; }, 0) }, "") : "", zeilen: zeilen, stats: stats };
  }
  var gezaehlt = {};
  function eigeneStatistik(stats, kit) {
    var me = stats[lokal ? "ich" : kit.me.id];
    if (!me || gezaehlt[me.seed]) return;
    gezaehlt[me.seed] = 1;
    Sp.partieEintragen(me).then(function (s) { if (s.neuerRekord) hinweis(tr("aegis.end.record", {}, "Neuer Rekord!")); });
  }
  function beenden() {
    var st = sim; if (!st) return;
    var E = ergebnis(st);
    musikStopp();
    if (lokal) {
      eigeneStatistik(E.stats);
      var war = lokal;
      BFMenu.dialog({ titel: E.titel, text: E.text, thema: "dunkel", zu: false, inhalt: '<table class="ae-stat">' + E.zeilen.map(function (z) { return "<tr><th>" + esc(z.name) + "</th><td>" + esc(z.wert) + "</td></tr>"; }).join("") + "</table>",
        knoepfe: [{ icon: "↻", text: { key: "menu.again", fallback: "Nochmal" }, primaer: true, onClick: function () { lokalEnde(); if (war === "tutorial") tutorialStart(); else schnellspiel(); } },
          { text: { key: "menu.toMenu", fallback: "Zum Hauptmenü" }, leise: true, onClick: lokalEnde }] });
      return;
    }
    var k = raum.kit; if (!k || !k.host) return;
    k.setState({ phase: "ende", ende: E, aeStart: k.state && k.state.aeStart });
  }

  // ---------- Lokal: Schnellspiel + Tutorial ----------
  var alteZurueck = null;
  function lokalStart(art, st) {
    if (raum.kit) { BFMenu.frage(tr("aegis.leaveRoom", {}, "Dafür verlässt du den Raum. Weiter?")).then(function (ok) { if (ok) { raum.verlassen(); lokalStart(art, st); } }); return; }
    lokal = art;
    alteZurueck = window.__brettBack;
    window.__brettBack = {
      atTop: function () { return false; },
      up: function () {
        if (BFMenu.offen()) { BFMenu.schliesseAlle(); return; }
        BFMenu.frage(tr("aegis.quitAsk", {}, "Partie beenden und zurück ins Menü?")).then(function (ok) { if (ok) lokalEnde(); });
      }
    };
    st.seed0 = st.rng;
    starte(st, "himmel");
  }
  function lokalEnde() {
    var war = lokal;
    lokal = null; sim = null; tut = null; $("tut").hidden = true;
    if (alteZurueck) window.__brettBack = alteZurueck;
    musikStopp(); zeigeSpiel(false);
    if (war === "tutorial") { EIN.tutorialFertig = true; Sp.speichere("einstellungen", EIN); }
  }
  function schnellspiel() {
    Promise.all([datenFertig, decksLaden()]).then(function () {
      var w = raum.menu.wahl();
      var st = Sim.neu(CFG, { seed: (Math.random() * 2147483647) | 0, tempo: "normal", modus: "solo",
        spieler: [{ id: "ich", name: w.name, figur: w.figur, deck: deckPruefen(aktivesDeck(), Math.min(6, aktivesDeck().length), "frei") }] });
      lokalStart("schnell", st);
    });
  }

  // Tutorial: angeleitete Solo-Partie, Wellen warten auf die Schritte
  var tut = null;
  var TUT = [
    { key: "aegis.tut.1", fb: "Willkommen, Kommandant! Das hier ist deine Festung. Tippe auf „Beschwören“, um eine Einheit aufs Feld zu rufen.", ziel: "#btnBeschwoeren" },
    { key: "aegis.tut.2", fb: "Beschwöre weiter, bis zwei GLEICHE Einheiten mit gleichem Rang (gleich viele Rauten) dastehen.", ziel: "#btnBeschwoeren" },
    { key: "aegis.tut.3", fb: "Ziehe jetzt eine Einheit auf ihren Zwilling. Beim Verschmelzen entsteht eine zufällige Einheit mit höherem Rang.", ziel: null },
    { key: "aegis.tut.4", fb: "Stark! Tippe unten auf eine Karte deines Decks: „Verstärken“ macht diesen Typ für die ganze Partie stärker.", ziel: "#deck" },
    { key: "aegis.tut.5", fb: "Gleich kommen Gegner über den Pfad. Halte zwei Wellen durch! Beschwöre und verschmelze weiter.", ziel: null },
    { key: "aegis.tut.6", fb: "Geschafft! Im Mehrspieler schicken besiegte Gegner Echos zu deinen Mitspielern, und mit Sabotage schickst du gezielt Monster. Dein Deck stellst du im Menü unter „Deckbau“ zusammen. Viel Erfolg!", ziel: null, ende: true }
  ];
  function tutorialStart() {
    datenFertig.then(function () {
      var w = raum.menu.wahl();
      var st = Sim.neu(CFG, { seed: 12345, tempo: "episch", modus: "solo", leben: 5,
        spieler: [{ id: "ich", name: w.name, figur: w.figur, deck: ["lanze", "glut", "herold", "frost", "brunnen"] }] });
      st.welle.rest = 9999;
      tut = { s: 0, merge: false, stufe: false };
      lokalStart("tutorial", st);
      tutZeigen();
    });
  }
  function tutPause() { return tut && TUT[tut.s] && TUT[tut.s].ende; }
  function tutZeigen() {
    var el = $("tut"), S = TUT[tut.s];
    el.hidden = false;
    el.innerHTML = '<span class="ae-tut-nr">' + (tut.s + 1) + "/" + TUT.length + "</span><p>" + esc(tr(S.key, {}, S.fb)) + "</p>" +
      '<div><button type="button" class="ae-tut-knopf" data-tut="' + (S.ende ? "fertig" : "skip") + '">' + esc(S.ende ? tr("aegis.tut.done", {}, "Zum Hauptmenü") : tr("aegis.tut.skip", {}, "Tutorial beenden")) + "</button></div>";
    document.querySelectorAll(".ae-tut-ziel").forEach(function (x) { x.classList.remove("ae-tut-ziel"); });
    if (S.ziel) { var z = document.querySelector(S.ziel); if (z) z.classList.add("ae-tut-ziel"); }
  }
  $("tut").addEventListener("click", function (e) {
    var b = e.target.closest("[data-tut]"); if (!b) return;
    lokalEnde();
  });
  function tutTick() {
    if (!tut || !sim) return;
    var ins = sim.inseln[0], vorher = tut.s;
    if (tut.s <= 1 && ins.mana < 40) ins.mana += 60;
    if (tut.s === 0 && ins.n >= 1) tut.s = 1;
    if (tut.s === 1) {
      var paar = false;
      ins.felder.forEach(function (a, x) { ins.felder.forEach(function (b, y) { if (x !== y && Sim.kannVerschmelzen(cfgJetzt(), a, b)) paar = true; }); });
      if (paar) tut.s = 2;
    }
    if (tut.s === 2) {
      if (tut.merge) tut.s = 3;
      else if (welt) { var m = {}; ins.felder.forEach(function (a, x) { ins.felder.forEach(function (b, y) { if (x !== y && Sim.kannVerschmelzen(cfgJetzt(), a, b)) m[x] = "#7dff9a"; }); }); welt.markiere(m); }
    }
    if (tut.s === 3) { if (ins.mana < 110) ins.mana = 110; if (tut.stufe) { tut.s = 4; sim.welle.rest = 4; } }
    if (tut.s === 4 && sim.welle.nr >= 3 && !sim.gegner.length) tut.s = 5;
    if (tut.s !== vorher) { if (welt) welt.markiere(null); tutZeigen(); }
  }

  // ---------- Aktionen ----------
  function zug(op) {
    if (sim && istHost()) {
      var i = meinIdx(); if (i < 0) return false;
      var ok = Sim.aktion(sim, CFG, i, op);
      if (!ok) grund(op);
      return ok;
    }
    var k = raum.kit; if (!k || !gast || meinIdx() < 0) return false;
    k.send(op);
    return true;
  }
  function grund(op) {
    var st = sim || gast, ins = st && st.inseln[meinIdx()];
    if (!ins) return;
    if (op.t === "b") {
      if (!ins.felder.some(function (e) { return !e; })) hinweis(tr("aegis.full", {}, "Kein freies Feld – verschmelze zuerst!"));
      else hinweis(tr("aegis.noMana", {}, "Nicht genug Mana"));
    } else if (op.t === "s") {
      if (Sim.stufeKosten(CFG, ins, op.typ) == null) hinweis(tr("aegis.maxLevel", {}, "Höchste Stufe erreicht"));
      else hinweis(tr("aegis.noMana", {}, "Nicht genug Mana"));
    } else if (op.t === "sab") hinweis(tr("aegis.sab.no", {}, "Sabotage gerade nicht möglich"));
    else if (op.t === "gabe" || op.t === "gabeE") hinweis(tr("aegis.gift.no", {}, "Geschenk nur einmal pro Welle"));
  }
  var hinweisT = 0;
  function hinweis(text, ms) {
    var el = $("hinweis"); el.textContent = text; el.classList.add("an");
    clearTimeout(hinweisT); hinweisT = setTimeout(function () { el.classList.remove("an"); }, ms || 1800);
  }

  // ---------- Anzeigen ----------
  var hudCache = {};
  function setze(id, html) { if (hudCache[id] !== html) { hudCache[id] = html; $(id).innerHTML = html; } }
  function hud(st) {
    var mi = meinIdx(st), fi = welt.fokus, ins = st.inseln[fi] || st.inseln[mi] || st.inseln[0];
    if (!ins) return;
    var W = st.welle;
    setze("hudWelle", W.nr ? esc(tr("aegis.wave", {}, "Welle")) + " <b>" + W.nr + "</b>" : esc(tr("aegis.ready", {}, "Bereit")));
    setze("hudZeit", W.boss ? '<span class="ae-boss-tag">☠ ' + esc(tr("aegis.boss", {}, "Boss")) + "</span>" : W.rest > 900 ? "" : fmtZeit(W.rest));
    $("spiel").classList.toggle("ae-allein", st.inseln.length === 1);
    var leben = "";
    if ((ins.lebenMax || 3) > 5) leben = "<i>♥</i> <b>" + ins.leben + "</b>/" + ins.lebenMax;
    else for (var l = 0; l < (ins.lebenMax || 3); l++) leben += l < ins.leben ? "<i>♥</i>" : "<i class=aus>♥</i>";
    setze("hudLeben", (fi !== mi ? '<span class="ae-wer">' + esc(ins.name) + "</span>" : "") + leben);
    setze("hudMana", "<b>" + Math.floor(ins.mana) + "</b>");
    var eigene = fi === mi && welt.modus === "insel" && mi >= 0, mein = st.inseln[mi];
    var C = Sim.cfgFuer(CFG, st);
    if (mein) {
      var k = Sim.kosten(C, mein), frei = mein.felder.some(function (e) { return !e; });
      setze("kostenB", String(k));
      $("btnBeschwoeren").classList.toggle("aus", mein.mana < k || !frei || !!mein.aus);
      mein.deck.forEach(function (t, j) {
        var el = deckEls[j]; if (!el) return;
        var lv = mein.stufen[t] || 1, sk = Sim.stufeKosten(C, mein, t);
        var key = lv + "|" + sk + "|" + (sk != null && mein.mana >= sk);
        if (el.dataset.k === key) return;
        el.dataset.k = key;
        el.querySelector(".ae-stufe").innerHTML = new Array(5).fill(0).map(function (_, x) { return "<i" + (x < lv ? " class=an" : "") + "></i>"; }).join("");
        el.querySelector(".ae-preis").textContent = sk == null ? "MAX" : sk + " ✦";
        el.classList.toggle("aus", !(sk != null && mein.mana >= sk));
      });
      // Sabotage / Team
      var sab = st.sabotage && !mein.aus && Sim.feinde(st, mi).length > 0;
      $("btnSabotage").hidden = !sab;
      if (sab) {
        var cd = Math.max(0, Math.ceil((mein.sabCd - st.tick) * CFG.regeln.tick));
        setze("sabCd", cd ? cd + " s" : "");
        $("btnSabotage").classList.toggle("aus", cd > 0);
      }
      var partner = st.modus === "team" && !mein.aus && st.inseln.some(function (x, j) { return j !== mi && !x.aus && x.team === mein.team; });
      $("btnTeam").hidden = !partner;
      $("spiel").classList.toggle("ae-raus", !!mein.aus);
    } else {
      $("btnSabotage").hidden = true; $("btnTeam").hidden = true;
    }
    $("spiel").classList.toggle("fremd", !eigene);
    $("btnArena").textContent = welt.modus === "arena" || fi === mi || mi < 0 ? "🌐" : "🏠";
    $("inselWahl").hidden = st.inseln.length < 2;
    if (Date.now() - spielerT > 600) { spielerT = Date.now(); spielerMalen(st); }
  }
  function fmtZeit(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  var deckEls = [];
  function deckBauen(st) {
    var box = $("deck"), ins = st.inseln[meinIdx(st)];
    box.innerHTML = "";
    if (!ins) { deckEls = []; box.hidden = true; $("btnBeschwoeren").hidden = true; return; }
    box.hidden = false; $("btnBeschwoeren").hidden = false;
    box.style.setProperty("--n", ins.deck.length);
    deckEls = ins.deck.map(function (t, j) {
      var d = CFG.einheiten[t], b = document.createElement("button");
      b.type = "button"; b.className = "ae-karte"; b.style.setProperty("--f", d.farbe);
      b.title = lok(d.name) + " – " + tr("aegis.empower", {}, "Verstärken") + " (" + (j + 1) + ")";
      b.innerHTML = '<span class="ae-sym">' + d.symbol + '</span><span class="ae-name">' + esc(lok(d.name)) + '</span><span class="ae-stufe"></span><span class="ae-preis"></span>';
      b.addEventListener("click", function () { if (zug({ t: "s", typ: t }) && tut) tut.stufe = true; });
      box.appendChild(b);
      return b;
    });
    hudCache = {};
  }
  // Spielerliste (Ausklapp-Leiste, Regel 11)
  var spielerT = 0, klapp = null;
  function klappBauen() {
    if (klapp || !window.BFKlapp) return;
    klapp = BFKlapp.leiste($("klappLeiste"), { eintraege: [
      { id: "spieler", symbol: "👥", titel: { key: "aegis.players", fallback: "Spieler" }, inhalt: $("spielerListe"), wann: "immer" }
    ] });
  }
  function spielerMalen(st) {
    var el = $("spielerListe"), mi = meinIdx(st);
    el.innerHTML = st.inseln.map(function (x, i) {
      var f = window.AegisWelt.SPIELER_FARBEN[i % 8];
      return '<div class="ae-sp' + (x.aus ? " aus" : "") + '"><i style="background:' + f + '"></i><b>' + esc(x.name) + (x.bot ? " 🤖" : "") + (x.vt ? " 📶" : "") + (i === mi ? " ★" : "") + "</b>" +
        (st.modus === "team" ? "<span>T" + (x.team + 1) + "</span>" : "") +
        "<span>" + (x.aus ? "✝" : "♥ " + x.leben) + "</span><span>✦ " + Math.floor(x.mana) + "</span><span>" + x.kills + " ✝</span>" +
        '<button type="button" data-schau="' + i + '" aria-label="Zuschauen">👁</button></div>';
    }).join("");
  }
  $("spielerListe").addEventListener("click", function (e) {
    var b = e.target.closest("[data-schau]"); if (!b || !welt) return;
    welt.kamera("insel", +b.dataset.schau);
    if (klapp) klapp.schliesse();
  });
  var bannerT = 0;
  function banner(titel, text, art) {
    var el = $("banner");
    el.className = "ae-banner " + (art || "");
    el.innerHTML = "<b>" + esc(titel) + "</b>" + (text ? "<span>" + esc(text) + "</span>" : "");
    void el.offsetWidth; el.classList.add("an");
    clearTimeout(bannerT); bannerT = setTimeout(function () { el.classList.remove("an"); }, art === "boss" ? 3200 : 1800);
  }

  // ---------- Sabotage- und Team-Fenster ----------
  function panel(html) { var p = $("panel"); p.innerHTML = html; p.hidden = false; }
  function panelZu() { $("panel").hidden = true; geschenkModus = null; }
  var sabArt = null, geschenkModus = null;
  $("btnSabotage").addEventListener("click", function () {
    var st = sim || gast, mi = meinIdx(st); if (!st || mi < 0) return;
    if (!$("panel").hidden) { panelZu(); return; }
    var A = CFG.regeln.sabotage.arten;
    sabArt = sabArt || Object.keys(A)[0];
    function malen() {
      var mein = st.inseln[mi];
      panel('<div class="ae-p-kopf"><b>🎯 ' + esc(tr("aegis.sabotage", {}, "Sabotage")) + '</b><button type="button" data-zu>✕</button></div><div class="ae-p-arten">' +
        Object.keys(A).map(function (a) {
          return '<button type="button" data-art="' + a + '" class="' + (a === sabArt ? "an" : "") + '">' + A[a].symbol + " " + esc(lok(A[a].name)) + " ×" + A[a].anzahl + "<small>" + A[a].kosten + " ✦</small></button>";
        }).join("") + '</div><p class="ae-klein">' + esc(tr("aegis.sab.target", {}, "Ziel wählen:")) + '</p><div class="ae-p-ziele">' +
        Sim.feinde(st, mi).map(function (x) {
          var geschuetzt = x.schutz > st.tick;
          return '<button type="button" data-ziel="' + x.nr + '"' + (geschuetzt || mein.mana < A[sabArt].kosten ? " disabled" : "") + ">" + esc(x.name) + " <small>♥ " + x.leben + (geschuetzt ? " 🛡" : "") + "</small></button>";
        }).join("") + "</div>");
    }
    malen();
    $("panel").onclick = function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.hasAttribute("data-zu")) return panelZu();
      if (b.dataset.art) { sabArt = b.dataset.art; malen(); return; }
      if (b.dataset.ziel != null) { zug({ t: "sab", art: sabArt, ziel: +b.dataset.ziel }); panelZu(); }
    };
  });
  $("btnTeam").addEventListener("click", function () {
    var st = sim || gast, mi = meinIdx(st); if (!st || mi < 0) return;
    if (!$("panel").hidden) { panelZu(); return; }
    var mein = st.inseln[mi], partner = st.inseln.filter(function (x, j) { return j !== mi && !x.aus && x.team === mein.team; });
    panel('<div class="ae-p-kopf"><b>🤝 ' + esc(tr("aegis.team", {}, "Team")) + '</b><button type="button" data-zu>✕</button></div>' +
      partner.map(function (x) {
        return '<div class="ae-p-partner"><span>' + esc(x.name) + " ♥ " + x.leben + "</span>" +
          '<button type="button" data-mana="' + x.nr + '"' + (mein.gabeW === st.welle.nr ? " disabled" : "") + ">✦ " + CFG.regeln.team.manaGabe + "</button>" +
          '<button type="button" data-einheit="' + x.nr + '"' + (mein.gabeEW === st.welle.nr ? " disabled" : "") + ">🎁 " + esc(tr("aegis.gift.unit", {}, "Einheit")) + "</button></div>";
      }).join("") + '<p class="ae-klein">' + esc(tr("aegis.gift.info", {}, "Einmal pro Welle: Mana schenken und eine Einheit schenken.")) + "</p>");
    $("panel").onclick = function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.hasAttribute("data-zu")) return panelZu();
      if (b.dataset.mana != null) { zug({ t: "gabe", ziel: +b.dataset.mana }); panelZu(); }
      if (b.dataset.einheit != null) { var z = +b.dataset.einheit; panelZu(); geschenkModus = z; hinweis(tr("aegis.gift.pick", {}, "Tippe die Einheit an, die du verschenken willst")); }
    };
  });

  // ---------- Ereignisse → Töne, Hinweise ----------
  var tonZeit = {};
  function ton(name, o, abstand) {
    var jetzt = performance.now();
    if (abstand && tonZeit[name] && jetzt - tonZeit[name] < abstand) return;
    tonZeit[name] = jetzt;
    if (window.BrettStudioSound) window.BrettStudioSound.play("sounds/" + name, o || {});
  }
  function aufEreignis(e, nah) {
    var mi = meinIdx(), mein = e.i === mi;
    if (e.t === "welle") {
      if (e.boss) {
        var B = CFG.gegner.bosse[e.boss];
        banner("☠ " + lok(B.name), lok(B.text), "boss");
        ton("aegis-boss-ruf"); musikBoss(true);
      } else {
        banner(tr("aegis.wave", {}, "Welle") + " " + e.nr, "", "welle");
        ton("aegis-welle");
        if (bossMusik) musikBoss(false);
      }
    } else if (e.t === "neu" && mein) ton("aegis-beschwoeren", {}, 60);
    else if (e.t === "merge" && mein) {
      if (tut) tut.merge = true;
      if (e.r >= 7) { ton("aegis-rang7"); banner(tr("aegis.rank7", {}, "Rang 7!"), tr("aegis.rank7sub", {}, "Eine Legende erhebt sich"), "rang7"); }
      else ton("aegis-verschmelzen", { rate: 0.9 + e.r * 0.06 });
    } else if (e.t === "stufe" && mein) ton("aegis-verstaerken", { rate: 0.9 + e.l * 0.06 });
    else if (e.t === "leck" && mein) { ton("aegis-leben"); $("spiel").classList.remove("treffer"); void $("spiel").offsetWidth; $("spiel").classList.add("treffer"); }
    else if (e.t === "tod" && nah) { if (e.b && !e.e) { ton("aegis-rang7", { rate: 0.8 }); musikBoss(false); } else ton("aegis-treffer", { volume: 0.35, rate: 0.9 + Math.random() * 0.3 }, 70); }
    else if (e.t === "stein" && mein) hinweis(tr("aegis.stoned", {}, "Eine Einheit wurde versteinert!"));
    else if (e.t === "fluch" && mein) hinweis(tr("aegis.cursed", {}, "Der Verschlinger senkt einen Rang!"));
    else if (e.t === "flug" && e.nach === mi && e.sab) { hinweis(tr("aegis.sab.incoming", {}, "Sabotage! Sondermonster im Anflug!")); ton("aegis-boss-ruf", { rate: 1.6, volume: 0.5 }); }
    else if (e.t === "flug" && e.von === mi && e.sab) ton("aegis-verstaerken", { rate: 0.7 });
    else if ((e.t === "gabe" || e.t === "gabeE") && e.nach === mi) { hinweis(tr("aegis.gift.got", {}, "Geschenk von deinem Team!")); ton("aegis-verstaerken", { rate: 1.3 }); }
    else if (e.t === "aus") {
      if (mein) { ton("aegis-ende"); banner(tr("aegis.out", {}, "Ausgeschieden"), tr("aegis.outSub", {}, "Du kannst weiter zuschauen: 🌐 und auf eine Insel tippen."), "boss"); }
      else { var st = sim || gast, x = st && st.inseln[e.i]; if (x) hinweis(tr("aegis.outOther", { name: x.name }, x.name + " ist ausgeschieden")); }
    }
  }

  // ---------- Musik ----------
  var musik = null, bossMusik = null, musikAn = false;
  function musikStart() {
    if (musikAn || !window.BrettStudioSound) return;
    musikAn = true;
    var s = CFG.skins[skinId] || CFG.skins.himmel;
    BrettStudioSound.load(s.musik).then(function (m) { musik = m; if (musikAn && !bossMusik) m.play({ fade: 2, loop: true, volume: 0.55 }); }).catch(function () {});
  }
  function musikBoss(an) {
    if (!window.BrettStudioSound || !musikAn) return;
    if (an && !bossMusik) {
      var s = CFG.skins[skinId] || CFG.skins.himmel;
      if (musik) musik.stop({ fade: 1.2 });
      bossMusik = { stop: function () {} };
      BrettStudioSound.load(s.bossMusik).then(function (m) { if (!bossMusik) return; bossMusik = m; if (musikAn) m.play({ fade: 0.8, loop: true, volume: 0.65 }); }).catch(function () {});
    } else if (!an && bossMusik) {
      bossMusik.stop({ fade: 2 }); bossMusik = null;
      if (musik && musikAn) musik.play({ fade: 2.5, loop: true, volume: 0.55 });
    }
  }
  function musikStopp() {
    musikAn = false;
    if (musik) musik.stop({ fade: 1.5 });
    if (bossMusik) { bossMusik.stop({ fade: 1.5 }); bossMusik = null; }
  }

  // ---------- Bildschirm ----------
  function zeigeSpiel(an) {
    $("spiel").hidden = !an;
    document.body.classList.toggle("ae-imspiel", !!an);
    if (!an) panelZu();
    if (an && !laeuft && (sim || gast) && welt) { laeuft = true; letzte = performance.now(); requestAnimationFrame(schleife); }
    if (an) requestAnimationFrame(groesse);
  }
  function groesse() {
    if (!welt || $("spiel").hidden) return;
    var H = window.innerHeight, Wd = window.innerWidth;
    var oben = $("hudOben").getBoundingClientRect(), unten = $("hudUnten").getBoundingClientRect();
    welt.groesse(Wd, H, { oben: Math.max(0, oben.bottom + 4), unten: Math.max(0, H - unten.top + 4), links: 12, rechts: 12 });
  }
  window.addEventListener("resize", function () { requestAnimationFrame(groesse); });
  if (window.ResizeObserver) new ResizeObserver(function () { groesse(); }).observe($("hudUnten"));
  window.addEventListener("brettspiele-language-change", function () {
    var st = sim || gast; if (st && welt) deckBauen(st);
    if (tut) tutZeigen();
    deckFeldMalen();
  });

  // ---------- Eingabe: Tippen, Ziehen, Kamera ----------
  // 1 Finger/Maus auf eigener Einheit: ziehen = verschmelzen, tippen = Info.
  // 1 Finger/Maus auf freier Fläche: ziehen = Ansicht drehen, tippen auf eine Insel = dorthin.
  // 2 Finger: Pinch = zoomen (bis in die ganze Arena), gemeinsam bewegen = drehen. Mausrad = zoomen.
  var cv = $("welt"), druck = null, finger = {}, pinch = null;
  function istEigeneAnsicht() { var mi = meinIdx(); return welt && mi >= 0 && welt.modus === "insel" && welt.fokus === mi; }
  function partner(f) {
    var st = sim || gast, ins = st && st.inseln[meinIdx()], a = ins && ins.felder[f], map = {}, C = cfgJetzt();
    if (!a) return map;
    ins.felder.forEach(function (b, x) { if (x !== f && Sim.kannVerschmelzen(C, a, b)) map[x] = "#7dff9a"; });
    map[f] = "#ffffff";
    return map;
  }
  function fingerListe() { return Object.keys(finger).map(function (k) { return finger[k]; }); }
  function pinchStart() {
    var f = fingerListe(); if (f.length < 2) return;
    pinch = { d: Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y), mx: (f[0].x + f[1].x) / 2, my: (f[0].y + f[1].y) / 2 };
  }
  cv.addEventListener("pointerdown", function (e) {
    if (!welt) return;
    infoWeg();
    if (e.isPrimary) { finger = {}; pinch = null; }   // neue Geste: Reste alter Finger verwerfen
    finger[e.pointerId] = { x: e.clientX, y: e.clientY };
    try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    if (fingerListe().length >= 2) {
      // zweiter Finger: laufendes Ziehen abbrechen, Pinch beginnt
      if (druck && druck.zieht && druck.einheit) { welt.ziehEnde(); welt.markiere(null); }
      druck = null; pinchStart(); return;
    }
    druck = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, f: -1, zieht: false, einheit: false, rechts: e.button === 2 };
    if (istEigeneAnsicht() && !druck.rechts) {
      var f = welt.trefferFeld(e.clientX, e.clientY), st = sim || gast, ins = st && st.inseln[meinIdx()];
      if (f >= 0 && ins && ins.felder[f]) { druck.f = f; druck.einheit = true; }
    }
  });
  cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  cv.addEventListener("pointermove", function (e) {
    if (finger[e.pointerId]) { finger[e.pointerId].x = e.clientX; finger[e.pointerId].y = e.clientY; }
    if (pinch) {
      var f = fingerListe(); if (f.length < 2) return;
      var d = Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y), mx = (f[0].x + f[1].x) / 2, my = (f[0].y + f[1].y) / 2;
      if (pinch.d > 10 && d > 10) welt.zoom(Math.log(pinch.d / d) * 0.9);
      welt.orbit(-(mx - pinch.mx) * 0.006, (my - pinch.my) * 0.004);
      pinch.d = d; pinch.mx = mx; pinch.my = my;
      return;
    }
    if (!druck || druck.id !== e.pointerId) return;
    var dx = e.clientX - druck.x0, dy = e.clientY - druck.y0;
    if (druck.einheit && geschenkModus == null && !druck.rechts) {
      if (!druck.zieht && dx * dx + dy * dy > 64) {
        druck.zieht = welt.ziehStart(druck.f);
        if (druck.zieht) welt.markiere(partner(druck.f));
      }
      if (druck.zieht) welt.ziehBewegen(e.clientX, e.clientY);
      return;
    }
    if (!druck.zieht && dx * dx + dy * dy > 64) druck.zieht = true;
    if (druck.zieht) {
      welt.orbit(-(e.clientX - druck.x) * 0.006, (e.clientY - druck.y) * 0.004);
      druck.x = e.clientX; druck.y = e.clientY;
    }
  });
  function loslassen(e, abbruch) {
    delete finger[e.pointerId];
    if (pinch) { if (fingerListe().length < 2) pinch = null; return; }
    if (!druck || druck.id !== e.pointerId) return;
    var d = druck; druck = null;
    if (geschenkModus != null) {
      if (d.f >= 0 && !abbruch && !d.zieht) zug({ t: "gabeE", f: d.f, ziel: geschenkModus });
      geschenkModus = null;
      return;
    }
    if (d.einheit && d.zieht) {
      var ziel = abbruch ? -1 : welt.trefferFeld(e.clientX, e.clientY), p = partner(d.f);
      welt.ziehEnde(); welt.markiere(null);
      if (ziel >= 0 && ziel !== d.f && p[ziel]) zug({ t: "m", von: d.f, nach: ziel });
      else if (ziel >= 0 && ziel !== d.f && !abbruch) hinweis(tr("aegis.mergeHint", {}, "Nur gleiche Einheiten mit gleichem Rang verschmelzen"));
      return;
    }
    if (d.zieht || abbruch) return;
    if (d.einheit) { info(d.f); return; }
    // Tippen auf eine (andere) Insel: dorthin
    var k = welt.trefferInsel(e.clientX, e.clientY);
    if (k >= 0 && (k !== welt.fokus || welt.modus === "arena")) { welt.kamera("insel", k); arenaKnopf(); }
  }
  cv.addEventListener("pointerup", function (e) { loslassen(e, false); });
  cv.addEventListener("pointercancel", function (e) { loslassen(e, true); });
  cv.addEventListener("lostpointercapture", function (e) { delete finger[e.pointerId]; if (fingerListe().length < 2) pinch = null; });
  cv.addEventListener("wheel", function (e) {
    if (!welt) return;
    e.preventDefault();
    welt.zoom(Math.max(-0.25, Math.min(0.25, e.deltaY * 0.0012)));
  }, { passive: false });
  function arenaKnopf() {
    if (!welt) return;
    var an = welt.modus === "arena";
    $("btnArena").classList.toggle("an", an);
    $("btnArena").setAttribute("aria-pressed", an ? "true" : "false");
  }
  function arena(an) {
    if (!welt) return;
    var mi = meinIdx();
    welt.kamera(an ? "arena" : "insel", an ? null : (mi >= 0 ? mi : welt.fokus));
    arenaKnopf();
  }
  $("btnArena").addEventListener("click", function () {
    if (!welt) return;
    var mi = meinIdx();
    if (welt.modus === "insel" && mi >= 0 && welt.fokus !== mi) arena(false);
    else arena(welt.modus !== "arena");
  });
  $("btnInselZurueck").addEventListener("click", function () { if (welt) { welt.naechste(-1); arenaKnopf(); } });
  $("btnInselVor").addEventListener("click", function () { if (welt) { welt.naechste(1); arenaKnopf(); } });
  $("btnBeschwoeren").addEventListener("click", function () { zug({ t: "b" }); });
  document.addEventListener("keydown", function (e) {
    if ($("spiel").hidden || (window.BFMenu && BFMenu.offen()) || /input|select|textarea/i.test((e.target && e.target.tagName) || "")) return;
    if (e.code === "Space") { e.preventDefault(); zug({ t: "b" }); }
    else if (/^Digit[1-6]$/.test(e.code)) { var j = +e.code.slice(5) - 1; if (deckEls[j]) deckEls[j].click(); }
    else if (e.key === "a" || e.key === "A") arena(welt && welt.modus !== "arena");
    else if (e.key === "ArrowLeft" || e.key === "q" || e.key === "Q") { if (welt) welt.naechste(-1); }
    else if (e.key === "ArrowRight" || e.key === "e" || e.key === "E") { if (welt) welt.naechste(1); }
    else if (e.key === "+" || e.key === "=") { if (welt) welt.zoom(-0.15); }
    else if (e.key === "-") { if (welt) welt.zoom(0.15); }
    else if (e.key === "h" || e.key === "H") arena(false);
  });

  // Info zu einer Einheit (Tippen)
  var infoT = 0;
  function info(f) {
    var st = sim || gast, ins = st.inseln[meinIdx()], e = ins.felder[f];
    if (!e) return;
    var d = CFG.einheiten[e.t], p = welt.bildschirm(meinIdx(), f), el = $("info");
    var dmg = d.schaden ? Math.round(Sim.schadenVon(CFG, ins, e, st)) : 0;
    el.innerHTML = '<b style="--f:' + esc(d.farbe) + '">' + d.symbol + " " + esc(lok(d.name)) + "</b>" +
      '<span class="ae-rang" style="color:' + window.AegisWelt.RANG_FARBEN[e.r - 1] + '">' + "◆".repeat(e.r) + " " + esc(tr("aegis.rank", {}, "Rang")) + " " + e.r + "</span>" +
      "<span>" + esc(rolle(d.rolle)) + (dmg ? " · " + esc(tr("aegis.stat.damage", {}, "Schaden")) + " " + dmg : "") + "</span>" +
      "<small>" + esc(tr("aegis.dragHint", {}, "Auf eine gleiche Einheit ziehen = verschmelzen")) + "</small>";
    el.style.left = Math.max(90, Math.min(window.innerWidth - 90, p.x)) + "px";
    el.style.top = Math.max(80, p.y) + "px";
    el.classList.add("an");
    welt.markiere(partner(f));
    clearTimeout(infoT); infoT = setTimeout(infoWeg, 2600);
  }
  function infoWeg() { $("info").classList.remove("an"); if (welt && !(druck && druck.zieht) && !(tut && tut.s === 2)) welt.markiere(null); }

  window.__aegis = { get sim() { return sim; }, get gast() { return gast; }, get welt() { return welt; }, zug: zug, arena: arena, get cfg() { return CFG; } };
})();
