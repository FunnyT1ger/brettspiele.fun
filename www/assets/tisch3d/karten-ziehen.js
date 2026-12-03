/* Karten aus einer HTML-Hand ziehen und ablegen (BFKartenZiehen) — Maus und Finger.

   Aus Durak und Hellhound zusammengeführt: Druck auf eine Handkarte, ab ein paar
   Pixeln Bewegung beginnt das Ziehen; eine Kopie („Geist“) folgt dem Zeiger, am
   Handy schwebt sie über dem Finger (gezielt wird mit der Karte, nicht mit dem
   Finger). Das Spiel sagt nur, was erlaubt ist, was gerade getroffen wird und was
   beim Loslassen passiert. Zum Treffen von 3D-Zielen: BFKarten → K.treffer(…).

     <script src="../../assets/tisch3d/karten-ziehen.js?v=…"></script>

     const Z = BFKartenZiehen.create({
       hand: document.getElementById("hand"),          // Container der Handkarten
       darf:   (el, e) => meinZug,                      // Druck auf eine Karte: Ziehen erlauben?
       start:  z => { z.ziele = erlaubteZiele(z.id); return z.ziele.length > 0; },
       gestartet: z => { … },                           // Geist steht, Klassen gesetzt
       bewegen: (z, p) => ({ hover: zielUnter(p.x, p.y, z.ziele), ablegbar: … }),
       wechsel: z => { … },                             // z.hover hat sich geändert
       ablegen: (z, p) => { if (z.hover >= 0) spielen(z.id, z.hover); },
       ende:   z => { … }                               // nach Ablegen und Abbruch
     });
     // im Klick-Handler der Hand:  if (Z.klickSperre()) return;
     // nach jedem Neuzeichnen der Hand:  Z.nachRender();
     // Fächer-Optik der Hand: style='" + BFKartenZiehen.faecher(k, n).stil + "'  (→ --rot, --lift)

   Ohne HTML-Hand (oder zusätzlich, z. B. Karte per Strahl am 3D-Tisch getroffen):
     Z.greifen(e, id, el, daten) // aus einem eigenen pointerdown; el darf fehlen, daten → in z
     geist: z => element|null   // eigener Geist; null = Kopie von z.el (ohne el: leeres <div>)
     tippen: z => { … }         // losgelassen ohne Ziehen (bei hand-Karten: lieber Klick-Handler)
   `hand` ist dann optional.

   z = { id (data-card), el, touch, w, h, hover (-1 = nichts), x0, y0 } + was das Spiel ablegt.
   CSS im Spiel: .hcard.ghost (position:fixed; left:0; top:0; pointer-events:none; z-index < 80),
   .ghost.can-drop, .hcard.dragging, body.is-dragging. */
(function () {
  "use strict";
  if (window.BFKartenZiehen) return;

  function create(o) {
    o = Object.assign({
      karte: "[data-card]", schwelle: 8, fingerVersatz: 0.75,
      drehung: -4, skala: 1.08, sperre: 400, attribut: "card"
    }, o || {});
    var hand = o.hand;
    var z = null, gesperrtBis = 0;
    var api = {};

    function zielpunkt(x, y) { return z.touch ? { x: x, y: y - z.h * o.fingerVersatz } : { x: x, y: y }; }
    function handKarte(id) {
      if (!hand) return null;
      var els = hand.querySelectorAll(o.karte);
      for (var i = 0; i < els.length; i++) if (els[i].dataset[o.attribut] === id) return els[i];
      return null;
    }

    function starten() {
      if (o.start && o.start(z) === false) return false;
      z.started = true;
      if (z.el && !z.el.isConnected) z.el = handKarte(z.id) || z.el;
      var g = o.geist ? o.geist(z) : null;           // null = wie ohne geist: Kopie von z.el
      if (g || !z.el) {
        g = g || document.createElement("div");
        g.classList.add("ghost");
        document.body.appendChild(g);
        var rg = g.getBoundingClientRect();
        z.w = rg.width || 70; z.h = rg.height || 98;
      } else {
        var r = z.el.getBoundingClientRect();
        z.w = r.width || 70; z.h = r.height || 98;
        g = z.el.cloneNode(true);
        g.classList.add("ghost");
        g.classList.remove("sel");
        g.removeAttribute("data-" + o.attribut);
        g.style.width = z.w + "px";
        g.style.height = z.h + "px";
        g.style.setProperty("--cw", z.w + "px");
        document.body.appendChild(g);
      }
      z.geist = g;
      if (z.el) z.el.classList.add("dragging");
      document.body.classList.add("is-dragging");
      if (o.gestartet) o.gestartet(z);
      return true;
    }
    function bewegen(x, y) {
      var p = zielpunkt(x, y);
      z.geist.style.transform = "translate(" + (p.x - z.w / 2) + "px," + (p.y - z.h / 2) + "px) rotate(" + o.drehung + "deg) scale(" + o.skala + ")";
      var r = (o.bewegen && o.bewegen(z, p)) || {};
      var hover = r.hover != null ? r.hover : -1;
      if (hover !== z.hover) {
        if (hover !== -1 && hover !== null) { try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) {} }
        z.hover = hover;
        if (o.wechsel) o.wechsel(z);
      }
      z.geist.classList.toggle("can-drop", r.ablegbar != null ? !!r.ablegbar : (hover !== -1 && hover !== null));
    }
    function aufraeumen(d) {
      if (d.geist) d.geist.remove();
      if (d.el) d.el.classList.remove("dragging");
      var e = handKarte(d.id); if (e) e.classList.remove("dragging");
      document.body.classList.remove("is-dragging");
    }

    function greifen(e, id, el, daten) {
      z = Object.assign({}, daten, { id: id, el: el || null, x0: e.clientX, y0: e.clientY, pid: e.pointerId,
            touch: e.pointerType !== "mouse", started: false, hover: -1 });
    }
    if (hand) hand.addEventListener("pointerdown", function (e) {
      var el = e.target.closest(o.karte);
      if (!el || !hand.contains(el) || e.button > 0) return;
      if (o.darf && !o.darf(el, e)) return;
      greifen(e, el.dataset[o.attribut], el);
    });
    // Ziehen von außen beginnen (eigener pointerdown, z. B. 3D-Treffer); Schwelle gilt wie bei der Hand.
    api.greifen = function (e, id, el, daten) { if (e.button > 0) return; greifen(e, id, el, daten); };
    window.addEventListener("pointermove", function (e) {
      if (!z || e.pointerId !== z.pid) return;
      if (!z.started) {
        if (Math.hypot(e.clientX - z.x0, e.clientY - z.y0) < o.schwelle) return;
        if (!starten()) { z = null; return; }
      }
      e.preventDefault();
      bewegen(e.clientX, e.clientY);
    }, { passive: false });
    window.addEventListener("pointerup", function (e) {
      if (!z || e.pointerId !== z.pid) return;
      var d = z; z = null;
      if (!d.started) { if (o.tippen) o.tippen(d); return; }
      aufraeumen(d);
      gesperrtBis = Date.now() + o.sperre;          // der Klick nach dem Loslassen zählt nicht
      if (o.ablegen) o.ablegen(d, d.touch ? { x: e.clientX, y: e.clientY - d.h * o.fingerVersatz } : { x: e.clientX, y: e.clientY });
      if (o.ende) o.ende(d);
    });
    window.addEventListener("pointercancel", function (e) {
      if (!z || e.pointerId !== z.pid) return;
      var d = z;
      if (d.started) aufraeumen(d);
      z = null;
      if (d.started) { if (o.abbrechen) o.abbrechen(d); if (o.ende) o.ende(d); }
    });

    // Laufendes Ziehen (erst nach der Schwelle) oder null.
    Object.defineProperty(api, "aktiv", { get: function () { return z && z.started ? z : null; } });
    // true direkt nach einem Ablegen (Klick ignorieren); zählt nur einmal.
    api.klickSperre = function () {
      if (Date.now() < gesperrtBis) { gesperrtBis = 0; return true; }
      return false;
    };
    // Nach dem Neuzeichnen der Hand: gezogene Karte wiederfinden und abgedunkelt lassen.
    api.nachRender = function () {
      if (!z || !z.started) return;
      var el = handKarte(z.id);
      if (el) { el.classList.add("dragging"); z.el = el; }
    };
    api.zielpunkt = function (x, y) { return z ? zielpunkt(x, y) : { x: x, y: y }; };
    // Nächstes DOM-Ziel zu einem Punkt: Abstand zum Rechteck, nur Kandidaten aus `nur`.
    api.naechstesElement = naechstesElement;
    return api;
  }

  // els: Liste von Elementen; wert(el) → Kennung; nur: erlaubte Kennungen (oder null);
  // radius in Pixeln. → Kennung oder -1.
  function naechstesElement(x, y, els, wert, nur, radius) {
    var best = -1, bestD = radius || 0;
    Array.prototype.forEach.call(els, function (el) {
      var id = wert(el);
      if (nur && nur.indexOf(id) < 0) return;
      var r = el.getBoundingClientRect();
      var dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
      var d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = id; }
    });
    return best;
  }

  // Fächer der HTML-Hand: Drehung (Grad) und Absenkung (px) der k-ten von n Karten,
  // als CSS-Variablen --rot/--lift gedacht (Durak: grad 6, gesamt 40, bogen 1.4).
  function faecher(k, n, o) {
    o = o || {};
    var mid = (n - 1) / 2, d = k - mid;
    var rot = n > 1 ? d * Math.min(o.grad || 6, (o.gesamt || 40) / n) : 0;
    var lift = d * d * (n > 1 ? (o.bogen != null ? o.bogen : 1.4) : 0);
    return { rot: rot, lift: lift, stil: "--rot:" + rot.toFixed(1) + "deg;--lift:" + lift.toFixed(1) + "px" };
  }

  window.BFKartenZiehen = { create: create, naechstesElement: naechstesElement, faecher: faecher };
})();
