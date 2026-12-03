/* brettspiele.fun — Spielansicht „wie Durak/Hellhound“ für Spiele am 3D-Tisch.

   Solange die Partie läuft, wird aus dem normalen Seitenaufbau (Kopfzeile, Karten,
   Seitenspalten) die Durak-Ansicht: schmale Kopfzeile mit Logo, Titel und Werkzeugen,
   darunter füllt der Tisch randlos die ganze Fläche. Die Spielerkärtchen und Hinweise
   liegen oben über dem Tisch, Status und Aktionsknöpfe in einer Leiste direkt darunter
   (im Farbton der Szene, so dass Tisch und Leiste eine Fläche bilden — die Hand liegt
   als 3D-Fächer unten im Bild und bleibt frei antippbar). Menü, Lobby und Ergebnis
   behalten den normalen Aufbau.

   const ansicht = BFAnsicht.create({
     kopf:      document.querySelector(".app > .top"),       // Kopfzeile (.brand/.logo/h1/.subtitle)
     buehne:    document.getElementById("gameStage"),         // sichtbar (ohne .hidden/[hidden]) = Partie läuft
     tisch:     document.querySelector("#gameStage .table-wrap"),  // Rahmen mit der 3D-Canvas
     werkzeuge: [document.getElementById("fsBtn")],           // in die Kopfzeile (die Ausklapp-Leiste
                                                              //   .klapp-host aus der Kopfzeile kommt mit)
     spieler:   document.getElementById("playersList"),       // .list mit .item/.row1/.row2 → Kärtchenreihe oben
     oben:      [document.getElementById("turnBanner")],      // weitere Hinweise oben mittig
     unten:     [document.getElementById("handPanel"),        // Leiste unter dem Tisch
                 { el: document.getElementById("actionBar"), frei: true }]   // frei = ohne Kasten
   });
   ansicht.aktiv();   // läuft gerade die Tischansicht?

   Die Elemente behalten ihre IDs und werden nur umgehängt — das Spiel zeichnet
   weiter wie bisher hinein. Was sonst noch in der Bühne steht (z. B. ein DOM-Stich),
   ist in der Tischansicht ausgeblendet: in die Ausklapp-Leiste (assets/menu/klapp.js)
   damit oder als oben/unten übergeben. Farben: --bfa-* (siehe ansicht.css).
   Regeln: assets/SPIELFLAECHE.md (Regel 11 — im Spiel nicht scrollen). */
(function (g) {
  "use strict";
  function el(tag, cls) { var e = document.createElement(tag); e.className = cls; return e; }
  function liste(v) { return (Array.isArray(v) ? v : v ? [v] : []).map(function (x) {
    return x && x.nodeType ? { el: x } : x; }).filter(function (x) { return x && x.el; }); }
  function sichtbar(e) {
    return !!e && !e.hidden && !e.classList.contains("hidden") && getComputedStyle(e).display !== "none";
  }

  g.BFAnsicht = {
    create: function (o) {
      o = o || {};
      var kopf = o.kopf, buehne = o.buehne, tisch = o.tisch;
      if (!kopf || !buehne || !tisch) return { aktiv: function () { return false; } };
      var app = kopf.parentElement;
      app.classList.add("bfa-app");
      kopf.classList.add("bfa-kopf");
      buehne.classList.add("bfa-buehne");
      tisch.classList.add("bfa-tisch-rahmen");

      // Alles zwischen Seite und Bühne wird in der Tischansicht „flach“ (keine Karte,
      // kein Rand, volle Breite); was daneben steht (Seitenspalten), verschwindet.
      for (var p = buehne; p && p !== app; p = p.parentElement) {
        if (p !== buehne) p.classList.add("bfa-pfad");
        Array.prototype.forEach.call(p.parentElement.children, function (s) {
          if (s === p || s === kopf || s.contains(buehne) || s.tagName === "SCRIPT") return;
          var pos = getComputedStyle(s).position;   // Toasts/Overlays schweben ohnehin über allem
          if (pos !== "fixed" && pos !== "absolute") s.classList.add("bfa-neben");
        });
      }

      // Kopfzeile: Werkzeuge rechts (Ausklapp-Leiste + übergebene Knöpfe)
      var wz = el("div", "bfa-werkzeuge");
      var klapp = kopf.querySelector(".klapp-host");
      kopf.insertBefore(wz, kopf.querySelector(".game-top-actions"));
      if (klapp) wz.appendChild(klapp);
      liste(o.werkzeuge).forEach(function (x) { x.el.classList.add("bfa-werkzeug"); wz.appendChild(x.el); });

      // Über dem Tisch oben: Spielerkärtchen + Hinweise
      var oben = el("div", "bfa-oben");
      tisch.appendChild(oben);
      if (o.spieler) { o.spieler.classList.add("bfa-spieler"); oben.appendChild(o.spieler); }
      liste(o.oben).forEach(function (x) { oben.appendChild(x.el); });

      // Leiste unter dem Tisch
      var unten = el("div", "bfa-unten");
      buehne.appendChild(unten);
      liste(o.unten).forEach(function (x) {
        x.el.classList.add(x.frei ? "bfa-frei" : "bfa-kasten");
        unten.appendChild(x.el);
      });
      buehne.insertBefore(tisch, buehne.firstChild);

      var an = null;
      function pruefe() {
        var jetzt = sichtbar(buehne);
        if (jetzt === an) return;
        an = jetzt;
        document.body.classList.toggle("bfa-tisch", jetzt);
        // Der Renderer hängt an einem ResizeObserver; ein Resize-Ereignis hilft Spielen ohne.
        try { g.dispatchEvent(new Event("resize")); } catch (e) {}
      }
      new MutationObserver(pruefe).observe(buehne, { attributes: true, attributeFilter: ["class", "hidden", "style"] });
      pruefe();
      return { aktiv: function () { return !!an; }, pruefe: pruefe, oben: oben, unten: unten, werkzeuge: wz };
    }
  };
})(window);
