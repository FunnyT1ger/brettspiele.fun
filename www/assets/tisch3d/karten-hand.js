/* Eigene Hand als HTML-Fächer über dem Tisch (BFKartenHand) — Vorbild Durak/Hellhound.

   Die Hand liegt unten über dem 3D-Tisch (oder dem 2D-Ersatz): Karten im Fächer,
   spielbare leuchten (.ok), die gewählte hebt sich (.sel). Antippen meldet tippen(),
   Ziehen läuft über BFKartenZiehen (Geist folgt dem Zeiger, am Handy über dem
   Finger). Neue Karten fliegen vom Stapel ein (BFKartenAnim.htmlFlug), wenn das
   Spiel sagt, wo der Stapel auf dem Bildschirm ist. Was eine Karte bedeutet und
   wohin sie darf, entscheidet weiter das Spiel.

     <link rel="stylesheet" href="../../assets/tisch3d/karten-hand.css?v=…">
     <script src="../../assets/tisch3d/karten-ziehen.js?v=…"></script>
     <script src="../../assets/tisch3d/karten-anim.js?v=…"></script>   <!-- nur fürs Einfliegen -->
     <script src="../../assets/tisch3d/karten-hand.js?v=…"></script>

     const H = BFKartenHand.create({
       tisch: document.querySelector(".table-wrap"),   // Hand wird unten hineingehängt
       id: k => k.id,
       inhalt: k => "<b>" + k.wert + "</b>",           // Kartengesicht (HTML)
       klasse: k => "farbe-" + k.farbe,                 // zusätzliche Klassen
       ok: k => spielbar(k), sel: k => k.id === gewaehlt, aus: k => false,
       tippen: (id, k) => { … },                        // Antippen ohne Ziehen
       // Großansicht (opt-in): einfacher Klick/Rechtsklick zeigt die Karte groß,
       // gespielt wird per Doppelklick, Ziehen in die Mitte oder „Spielen“-Knopf.
       vergroessern: true,                              // oder { spielenLabel, schliessenLabel, spielbar:k=>…, beim:(k,el)=>… }
       spielen: (id, k) => { … },                       // Spielaktion (Fallback: tippen) — nur bei vergroessern nötig
       von: () => stapelPunkt(),                        // {x,y} → neue Karten fliegen von dort ein
       ziehen: {                                        // BFKartenZiehen-Optionen; z.karte = Karte
         darf: k => meinZug, start: z => …, bewegen: (z, p) => ({ hover, ablegbar }),
         ablegen: (z, p) => { if (H.ueberTisch(p)) spielen(z.karte); }, ende: z => …
       },
       zurueck: (z, index) => { … }                     // losgelassen über der Hand (sortieren)
     });
     H.setzen(karten);              // nach jedem Zustand neu zeichnen
     H.greifen(e, id, el, daten)    // Ziehen von außerhalb der Hand (z. B. Karte auf dem Tisch)
     H.zeigen(karte), H.lupeZu()    // Großansicht von Hand aus öffnen/schließen (auch ohne vergroessern-Klick)
     H.ueberTisch(p), H.ueberHand(p), H.einfuegeIndex(p), H.karteEl(k), H.el, H.ziehen

   Anleitung: LIESMICH.md, Abschnitt „Karten-Handling“. */
(function () {
  "use strict";
  if (window.BFKartenHand) return;

  function create(o) {
    o = Object.assign({ faecher: { grad: 6, gesamt: 40, bogen: 1.4 }, flugAbstand: 140 }, o || {});
    var idVon = o.id || function (k) { return k.id; };
    var el = o.el || document.createElement("div");
    el.classList.add("bf-hand");
    if (!o.el) (o.tisch || document.body).appendChild(el);
    if (o.breite) el.style.setProperty("--cw", o.breite);
    var liste = [], vorher = null, fliegend = {};
    var api = { el: el };

    function karteVon(id) {
      for (var i = 0; i < liste.length; i++) if (String(idVon(liste[i])) === id) return liste[i];
      return o.karteZu ? o.karteZu(id) : null;
    }
    function kartenEls() { return el.querySelectorAll(".bf-hk[data-card]"); }
    function kEl(id) {
      var els = kartenEls();
      for (var i = 0; i < els.length; i++) if (els[i].dataset.card === id) return els[i];
      return null;
    }
    function bauen(k, i, n) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "bf-hk" + (o.klasse ? " " + (o.klasse(k) || "") : "") +
        (o.ok && o.ok(k) ? " ok" : "") + (o.sel && o.sel(k) ? " sel" : "") + (o.aus && o.aus(k) ? " aus" : "");
      b.dataset.card = String(idVon(k));
      if (n != null) {
        // Bogen wie Durak (bis ~6 Karten); bei vollen Händen gleich tief statt quadratisch
        // weiter, sonst rutschen die äußeren Karten unter den Tischrand.
        var mitte = (n - 1) / 2, f = Object.assign({}, o.faecher);
        f.bogen = (f.bogen != null ? f.bogen : 1.4) * Math.min(1, 6.25 / Math.max(1, mitte * mitte));
        b.setAttribute("style", BFKartenZiehen.faecher(i, n, f).stil);
      }
      b.innerHTML = o.inhalt ? o.inhalt(k) : "";
      if (o.titel) b.setAttribute("aria-label", o.titel(k));
      return b;
    }

    // ----- Ziehen (BFKartenZiehen) -----
    var zo = o.ziehen || {};
    var Z = BFKartenZiehen.create(Object.assign({}, zo, {
      hand: el,
      darf: function (karteEl, e) {
        var k = karteVon(karteEl.dataset.card);
        return !!k && (!zo.darf || zo.darf(k, e));
      },
      start: function (z) {
        z.karte = z.karte || karteVon(z.id);
        if (!z.karte) return false;
        return zo.start ? zo.start(z) : true;
      },
      // Karte von außerhalb der Hand (greifen ohne Handkarte): sieht aus wie eine Handkarte.
      geist: function (z) {
        if (zo.geist) return zo.geist(z);
        if (z.el && el.contains(z.el)) return null;
        var g = bauen(z.karte);
        g.classList.remove("sel", "ok", "aus");
        g.style.setProperty("--cw", (kartenEls()[0] ? kartenEls()[0].offsetWidth : 70) + "px");
        g.style.width = "var(--cw)"; g.style.height = "calc(var(--cw) * 1.4)";
        return g;
      },
      bewegen: function (z, p) {
        if (o.zurueck) markiereLuecke(api.ueberHand(p) ? api.einfuegeIndex(p, z.id) : -1, z.id);
        return zo.bewegen ? zo.bewegen(z, p) : { hover: -1, ablegbar: api.ueberTisch(p) };
      },
      ablegen: function (z, p) {
        markiereLuecke(-1);
        if (o.zurueck && api.ueberHand(p)) return o.zurueck(z, api.einfuegeIndex(p, z.id));
        if (zo.ablegen) zo.ablegen(z, p);
      },
      abbrechen: function (z) { markiereLuecke(-1); if (zo.abbrechen) zo.abbrechen(z); }
    }));
    api.ziehen = Z;
    api.greifen = function (e, id, quelle, daten) {
      var k = karteVon(String(id));
      if (!k || (zo.darf && !zo.darf(k, e))) return;
      Z.greifen(e, String(id), quelle || null, Object.assign({ karte: k }, daten));
    };
    Object.defineProperty(api, "aktiv", { get: function () { return Z.aktiv; } });

    // Spielen = die eigentliche Spielaktion. Ohne eigenes spielen() nimmt die
    // Großansicht/der Doppelklick das vorhandene tippen() (so wie bisher).
    function spielAktion(id, k, e) {
      if (o.spielen) o.spielen(id, k, e);
      else if (o.tippen) o.tippen(id, k, e);
    }

    // ----- Großansicht (opt-in über o.vergroessern) -----
    // An: einfacher Klick (oder Rechtsklick) zeigt die Karte groß; gespielt wird
    // per Doppelklick, per Ziehen in die Mitte oder per „Spielen“-Knopf im Overlay.
    // Aus (Standard): einfacher Klick ruft wie bisher tippen().
    var lupe = null, klickTimer = null;
    function lupeZu() {
      if (!lupe) return;
      lupe.classList.add("bf-lupe-aus");
      var w = lupe; lupe = null;
      document.removeEventListener("keydown", aufEsc, true);
      setTimeout(function () { if (w.parentNode) w.parentNode.removeChild(w); }, 140);
    }
    function aufEsc(e) { if (e.key === "Escape" || e.key === "Esc") { e.stopPropagation(); lupeZu(); } }
    function zeigen(k, e) {
      if (!k) return;
      lupeZu();
      var vo = (o.vergroessern === true ? {} : o.vergroessern) || {};
      lupe = document.createElement("div");
      lupe.className = "bf-hk-lupe";
      var innen = document.createElement("div");
      innen.className = "bf-hk-lupe-innen";
      var gross = bauen(k);
      gross.className = "bf-hk bf-hk-gross" + (o.klasse ? " " + (o.klasse(k) || "") : "");
      gross.removeAttribute("style");
      gross.removeAttribute("aria-label");
      gross.tabIndex = -1;
      gross.addEventListener("click", function (ev) { ev.stopPropagation(); });
      innen.appendChild(gross);
      var leiste = document.createElement("div");
      leiste.className = "bf-hk-lupe-knoepfe";
      var spielbar = vo.spielbar ? vo.spielbar(k) : (o.ok ? o.ok(k) : false);
      if (spielbar && (o.spielen || o.tippen)) {
        var sp = document.createElement("button");
        sp.type = "button";
        sp.className = "bf-hk-lupe-spielen";
        sp.textContent = vo.spielenLabel || "Spielen";
        sp.addEventListener("click", function (ev) {
          ev.stopPropagation();
          var id = String(idVon(k));
          lupeZu();
          spielAktion(id, k, ev);
        });
        leiste.appendChild(sp);
      }
      var zu = document.createElement("button");
      zu.type = "button";
      zu.className = "bf-hk-lupe-zu";
      zu.textContent = vo.schliessenLabel || "Schließen";
      zu.addEventListener("click", function (ev) { ev.stopPropagation(); lupeZu(); });
      leiste.appendChild(zu);
      innen.appendChild(leiste);
      lupe.appendChild(innen);
      lupe.addEventListener("click", function (ev) { if (ev.target === lupe) lupeZu(); });
      (o.lupeZiel || document.body).appendChild(lupe);
      document.addEventListener("keydown", aufEsc, true);
      if (vo.beim) vo.beim(k, gross);
    }
    api.zeigen = zeigen;
    api.lupeZu = lupeZu;

    // Antippen (der Klick direkt nach dem Ablegen zählt nicht).
    el.addEventListener("click", function (e) {
      var b = e.target.closest(".bf-hk[data-card]");
      if (!b || !el.contains(b) || Z.klickSperre()) return;
      var k = karteVon(b.dataset.card);
      if (!k) return;
      if (o.vergroessern) {
        // Kurz warten, damit ein Doppelklick spielen kann statt zu vergrößern.
        if (klickTimer) { clearTimeout(klickTimer); klickTimer = null; }
        klickTimer = setTimeout(function () { klickTimer = null; zeigen(k, e); }, 220);
      } else if (o.tippen) {
        o.tippen(b.dataset.card, k, e);
      }
    });
    el.addEventListener("dblclick", function (e) {
      if (!o.vergroessern) return;
      var b = e.target.closest(".bf-hk[data-card]");
      if (!b || !el.contains(b) || Z.klickSperre()) return;
      if (klickTimer) { clearTimeout(klickTimer); klickTimer = null; }
      var k = karteVon(b.dataset.card);
      if (k) spielAktion(b.dataset.card, k, e);
    });
    el.addEventListener("contextmenu", function (e) {
      if (!o.vergroessern) return;
      var b = e.target.closest(".bf-hk[data-card]");
      if (!b || !el.contains(b)) return;
      e.preventDefault();
      if (klickTimer) { clearTimeout(klickTimer); klickTimer = null; }
      var k = karteVon(b.dataset.card);
      if (k) zeigen(k, e);
    });

    // ----- Zeichnen -----
    api.setzen = function (karten) {
      liste = (karten || []).slice();
      var n = liste.length;
      el.textContent = "";
      liste.forEach(function (k, i) { el.appendChild(bauen(k, i, n)); });
      el.style.setProperty("--n", n);
      el.hidden = !n;
      Z.nachRender();
      var ids = liste.map(function (k) { return String(idVon(k)); });
      if (vorher && o.von) {
        var neu = ids.filter(function (id) { return vorher.indexOf(id) < 0 && !fliegend[id]; });
        if (neu.length) { var von = o.von(); if (von) neu.forEach(function (id, k) { einfliegen(id, von, k * o.flugAbstand); }); }
      }
      vorher = ids;
      Object.keys(fliegend).forEach(function (id) { var e = kEl(id); if (e) e.classList.add("incoming"); });
    };
    // Nächstes setzen() ohne Einfliegen (z. B. nach dem Wiederverbinden).
    api.ohneFlug = function () { vorher = null; };
    api.karteEl = function (k) { return bauen(k); };
    api.karten = function () { return liste.slice(); };

    function einfliegen(id, von, verz) {
      var e = kEl(id);
      if (!e || !e.animate || !window.BFKartenAnim) return;
      e.classList.add("incoming");
      fliegend[id] = true;
      BFKartenAnim.htmlFlug(e, von, {
        verzoegerung: verz, klasse: "bf-hk-flug", ohneKlassen: ["sel", "ok", "aus", "incoming"],
        start: o.flugStart
      }).then(function () {
        delete fliegend[id];
        var cur = kEl(id);
        if (cur) { cur.classList.remove("incoming"); cur.classList.add("landed"); setTimeout(function () { cur.classList.remove("landed"); }, 400); }
      });
    }

    // ----- Orte -----
    function handRechteck() {
      var els = kartenEls(), r = null;
      for (var i = 0; i < els.length; i++) {
        var b = els[i].getBoundingClientRect();
        if (!b.width) continue;
        r = r ? { left: Math.min(r.left, b.left), right: Math.max(r.right, b.right), top: Math.min(r.top, b.top), bottom: Math.max(r.bottom, b.bottom) }
              : { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      }
      return r;
    }
    // Punkt liegt auf der Hand (etwas Rand, damit Zurücklegen leicht geht).
    api.ueberHand = function (p) {
      var r = handRechteck();
      return !!r && p.x > r.left - 24 && p.x < r.right + 24 && p.y > r.top - 16 && p.y < r.bottom + 16;
    };
    // Punkt liegt über dem Tisch: im Tisch-Element und oberhalb der Hand.
    api.ueberTisch = function (p) {
      var t = (o.tisch || el.parentElement).getBoundingClientRect();
      var r = handRechteck(), unten = r ? r.top - 4 : t.bottom;
      return p.x > t.left && p.x < t.right && p.y > t.top && p.y < unten;
    };
    // Stelle in der Hand, an die eine Karte bei p käme (ohne die gezogene Karte gezählt).
    api.einfuegeIndex = function (p, ohneId) {
      var els = Array.prototype.filter.call(kartenEls(), function (e) { return e.dataset.card !== ohneId; });
      for (var i = 0; i < els.length; i++) {
        var b = els[i].getBoundingClientRect();
        if (p.x < b.left + b.width / 2) return i;
      }
      return els.length;
    };
    function markiereLuecke(index, ohneId) {
      var els = Array.prototype.filter.call(kartenEls(), function (e) { return e.dataset.card !== ohneId; });
      Array.prototype.forEach.call(kartenEls(), function (e) { e.classList.remove("platz-links"); });
      if (index > 0 && els[index - 1]) els[index - 1].classList.add("platz-links");
    }
    return api;
  }

  // Bildschirmmitte eines Elements (z. B. Stapel im 2D-Ersatz) als Startpunkt fürs Einfliegen.
  function mitte(e) {
    if (!e) return null;
    var r = e.getBoundingClientRect();
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }

  window.BFKartenHand = { create: create, mitte: mitte };
})();
