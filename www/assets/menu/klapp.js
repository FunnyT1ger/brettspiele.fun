/* brettspiele.fun — Ausklapp-Leiste für den Spielbildschirm (Regel 11 in
   assets/SPIELFLAECHE.md: im Spiel muss man nicht scrollen).

   Alles, was man nicht ständig braucht (Spielerliste, Verlauf, Regeln, Raum,
   Punkte …), wandert in eine Leiste mit kleinen Knöpfen; ein Druck klappt den
   Inhalt in einem Fenster über dem Spiel auf, ein zweiter (oder ✕, Esc, Tippen
   daneben) klappt ihn wieder zu. Nur das Fenster darf in sich scrollen.

   const klapp = BFKlapp.leiste(document.getElementById("klappLeiste"), {
     schmal: "(max-width: 1050px)",          // ab wann "schmal"-Einträge einklappen (Standard)
     eintraege: [
       { id: "spieler", symbol: "👥", titel: { key: "x.players", fallback: "Spieler" },
         inhalt: document.querySelector(".rightbar"), wann: "schmal" },   // "schmal" (Standard) | "immer"
       { id: "regeln",  symbol: "📜", titel: "Regeln", inhalt: "#rulesBox", wann: "immer" }
     ]
   });
   klapp.aktualisiere();  // nach Sprachwechsel / wenn sich Titel ändern (titel darf eine Funktion sein)
   klapp.oeffne("spieler"); klapp.schliesse();

   Der Inhalt behält seine IDs und bleibt im DOM (eingeklappt in einer
   unsichtbaren Ablage), das Spiel zeichnet also weiter wie bisher hinein.
   Ist ein "schmal"-Eintrag breit genug, steht er wieder an seinem alten Platz
   und sein Knopf verschwindet. Die Leiste selbst hat keine Position — das
   Spiel setzt das Element dorthin, wo Platz ist (z. B. in die Kopfzeile). */
(function (g) {
  "use strict";
  function t(key, fallback) {
    var I = g.BFI18N;
    return I && I.t ? I.t(key, {}, fallback) : (fallback || key);
  }
  function txt(v) {
    if (typeof v === "function") v = v();
    if (v == null) return "";
    if (typeof v === "object") return t(v.key, v.fallback);
    return String(v);
  }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  var offen = null;          // { leiste, eintrag }
  var fenster = null, kopf = null, titelEl = null, rumpf = null, ablage = null;

  function bauFenster() {
    if (fenster) return;
    ablage = el("div", "bfk-ablage"); ablage.hidden = true;
    fenster = el("div", "bfk-fenster"); fenster.hidden = true;
    fenster.setAttribute("role", "dialog");
    kopf = el("div", "bfk-kopf");
    titelEl = el("strong", "bfk-titel");
    var zu = el("button", "bfk-zu", "✕"); zu.type = "button";
    zu.addEventListener("click", function () { schliesse(); });
    kopf.appendChild(titelEl); kopf.appendChild(zu);
    rumpf = el("div", "bfk-rumpf");
    fenster.appendChild(kopf); fenster.appendChild(rumpf);
    document.body.appendChild(ablage); document.body.appendChild(fenster);
    document.addEventListener("pointerdown", function (e) {
      if (!offen) return;
      if (fenster.contains(e.target) || (offen.eintrag.knopf && offen.eintrag.knopf.contains(e.target))) return;
      schliesse();
    }, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && offen) schliesse(); });
    window.addEventListener("resize", function () { if (offen) lege(offen.eintrag); });
  }

  function lege(e) {
    // Fenster an den Knopf hängen: unter der Leiste, wenn sie oben ist, sonst darüber.
    var r = e.knopf.getBoundingClientRect(), vh = innerHeight, vw = innerWidth;
    var cs = getComputedStyle(document.documentElement);
    var oben = parseFloat(cs.getPropertyValue("--bf-chrome-oben")) || 0;
    var unten = parseFloat(cs.getPropertyValue("--bf-chrome-unten")) || 0;
    var breite = Math.min(440, vw - 16);
    var links = Math.max(8, Math.min(r.left, vw - breite - 8));
    fenster.style.width = breite + "px";
    fenster.style.left = links + "px";
    if (r.top + r.height / 2 < vh / 2) {
      fenster.style.top = (r.bottom + 6) + "px"; fenster.style.bottom = "";
      fenster.style.maxHeight = Math.max(160, vh - r.bottom - 6 - unten - 8) + "px";
    } else {
      fenster.style.bottom = (vh - r.top + 6) + "px"; fenster.style.top = "";
      fenster.style.maxHeight = Math.max(160, r.top - 6 - oben - 8) + "px";
    }
  }

  function zurAblage(e) { if (e.inhalt && e.inhalt.parentNode !== ablage) ablage.appendChild(e.inhalt); }

  function schliesse() {
    if (!offen) return;
    var e = offen.eintrag; offen = null;
    fenster.hidden = true;
    if (e.knopf) e.knopf.setAttribute("aria-expanded", "false");
    if (e.eingeklappt) zurAblage(e);
    document.body.classList.remove("bfk-offen");
  }

  function oeffne(e) {
    if (offen && offen.eintrag === e) { schliesse(); return; }
    schliesse();
    if (!e.eingeklappt || !e.inhalt) return;
    titelEl.textContent = txt(e.titel);
    var h = e.inhalt.querySelector("h1,h2,h3");
    fenster.classList.toggle("bfk-doppelt", !!h && h.textContent.trim() === titelEl.textContent.trim());
    fenster.querySelector(".bfk-zu").setAttribute("aria-label", t("menu.close", "Schließen"));
    fenster.setAttribute("aria-label", titelEl.textContent);
    rumpf.appendChild(e.inhalt);
    fenster.hidden = false;
    rumpf.scrollTop = 0;
    lege(e);
    e.knopf.setAttribute("aria-expanded", "true");
    offen = { eintrag: e };
    document.body.classList.add("bfk-offen");
    try { g.dispatchEvent(new CustomEvent("bfk-auf", { detail: { id: e.id } })); } catch (x) {}
  }

  g.BFKlapp = {
    leiste: function (host, opt) {
      opt = opt || {};
      bauFenster();
      var mq = g.matchMedia(opt.schmal || "(max-width: 1050px)");
      var nav = el("nav", "bfk-leiste");
      nav.setAttribute("aria-label", "Ausklapp-Menüs");
      var eintraege = (opt.eintraege || []).map(function (o) {
        var e = { id: o.id, symbol: o.symbol || "", titel: o.titel, wann: o.wann || "schmal",
          inhalt: typeof o.inhalt === "string" ? document.querySelector(o.inhalt) : o.inhalt };
        if (!e.inhalt) return null;
        e.platz = document.createComment("bfk:" + e.id);
        e.inhalt.parentNode.insertBefore(e.platz, e.inhalt);
        e.knopf = el("button", "bfk-knopf"); e.knopf.type = "button";
        e.knopf.dataset.bfk = e.id;
        e.knopf.setAttribute("aria-expanded", "false");
        e.knopf.addEventListener("click", function () { oeffne(e); });
        nav.appendChild(e.knopf);
        return e;
      }).filter(Boolean);
      host.appendChild(nav);

      function beschrifte() {
        eintraege.forEach(function (e) {
          var name = txt(e.titel);
          e.knopf.innerHTML = (e.symbol ? '<span class="bfk-sym" aria-hidden="true">' + e.symbol + "</span>" : "") +
            '<span class="bfk-text">' + name.replace(/[&<>]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]; }) + "</span>";
          e.knopf.title = name;
          if (offen && offen.eintrag === e) titelEl.textContent = name;
        });
      }
      function ordne() {
        var schmal = mq.matches;
        eintraege.forEach(function (e) {
          var ein = e.wann === "immer" || schmal;
          if (ein === e.eingeklappt) return;
          if (offen && offen.eintrag === e) schliesse();
          e.eingeklappt = ein;
          e.knopf.hidden = !ein;
          if (ein) zurAblage(e);
          else e.platz.parentNode.insertBefore(e.inhalt, e.platz.nextSibling);
        });
        nav.hidden = !eintraege.some(function (e) { return e.eingeklappt; });
        host.classList.toggle("bfk-leer", nav.hidden);
      }
      eintraege.forEach(function (e) { e.eingeklappt = null; });
      beschrifte(); ordne();
      if (mq.addEventListener) mq.addEventListener("change", ordne); else mq.addListener(ordne);
      g.addEventListener("brettspiele-language-change", beschrifte);

      return {
        element: nav,
        aktualisiere: beschrifte,
        oeffne: function (id) { var e = eintraege.filter(function (x) { return x.id === id; })[0]; if (e && !(offen && offen.eintrag === e)) oeffne(e); },
        schliesse: schliesse,
        eingeklappt: function (id) { var e = eintraege.filter(function (x) { return x.id === id; })[0]; return !!(e && e.eingeklappt); }
      };
    }
  };
})(window);
