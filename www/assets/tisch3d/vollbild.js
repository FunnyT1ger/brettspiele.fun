/* BFVollbild — gemeinsamer Vollbild-Schalter für die 3D-Tische (Vorbild: Durak).
   Echtes Vollbild über die Fullscreen-API auf <html> (damit Toasts, Dialoge und
   Overlays unter <body> mit drin sind); wo die API fehlt (iPhone-Safari) oder
   abgelehnt wird, nur die Klasse — dann füllt der Tisch wenigstens das Fenster.
   In beiden Fällen trägt <body> die Klasse "fullscreen"; was dabei verschwindet
   (Kopfzeile, Site-Knöpfe, Seitenleisten), legt das Spiel in seinem CSS fest.

   BFVollbild.init({
     knoepfe: [el, …],      // schalten um (z. B. ⛶ in der Kopfzeile und ✕ im Bild)
     wechsel: function (an) {}   // optional, nach jedem Wechsel
   });
   BFVollbild.an() → true/false,  BFVollbild.aus() beendet das Vollbild.

   Für ALLE Spiele (Regel 13 in assets/SPIELFLAECHE.md): game-chrome.js lädt diese
   Datei auf jeder Spielseite nach. Hat das Spiel bis DOMContentLoaded keinen
   eigenen Knopf per init() angemeldet, legt die Bibliothek selbst einen an —
   ⛶ in der Site-Leiste (.game-top-actions, am Handy neben ☰, nicht eingeklappt)
   und im Vollbild ✕ oben rechts. Ein späteres init({knoepfe}) ersetzt ihn.
   Abschalten (nur wenn Vollbild im Spiel keinen Sinn hat): <body data-bf-vollbild="aus">.
   Im Vollbild sind die Site-Knöpfe weg und --bf-chrome-oben/-unten schrumpfen auf
   die Safe-Area — Spiele, die mit diesen Variablen rechnen, wachsen von selbst.
   Styles: assets/game-chrome.css (.bf-vollbild-knopf, .bf-vollbild-aus). */
(function () {
  "use strict";
  if (window.BFVollbild) return;   // per <script> UND von game-chrome.js geladen
  var root = document.documentElement;
  var req = root.requestFullscreen || root.webkitRequestFullscreen;
  var exit = document.exitFullscreen || document.webkitExitFullscreen;
  var knoepfe = [], beiWechsel = [];

  function echt() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function an() { return document.body.classList.contains("fullscreen"); }
  function setzen(on) {
    if (on === an()) return;
    document.body.classList.toggle("fullscreen", on);
    knoepfe.forEach(function (k) { k.setAttribute("aria-pressed", on ? "true" : "false"); });
    window.dispatchEvent(new Event("resize"));   // Canvas neu vermessen
    beiWechsel.forEach(function (f) { try { f(on); } catch (e) { console.error(e); } });
  }
  function umschalten() {
    var on = !an();
    if (req && on) {
      try { var p = req.call(root); if (p && p.catch) p.catch(function () { setzen(true); }); }
      catch (e) { setzen(true); }
    } else if (req && echt()) exit.call(document);
    else setzen(on);
  }
  function aus() { if (echt()) exit.call(document); else setzen(false); }

  function onChange() { setzen(echt()); }
  document.addEventListener("fullscreenchange", onChange);
  document.addEventListener("webkitfullscreenchange", onChange);
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !echt() && an()) setzen(false);
  });

  // ===== eigener Knopf, wenn das Spiel keinen hat =====
  var auto = null;   // { knopf, aus }
  function tr(key, fb) {
    try { return (window.BFI18N && window.BFI18N.t(key, {}, fb)) || fb; } catch (e) { return fb; }
  }
  function beschrifte() {
    if (!auto) return;
    var t = an() ? tr("game.fullscreenExit", "Vollbild beenden") : tr("game.fullscreen", "Vollbild");
    auto.knopf.title = t; auto.knopf.setAttribute("aria-label", t);
    var x = tr("game.fullscreenExit", "Vollbild beenden");
    auto.aus.title = x; auto.aus.setAttribute("aria-label", x);
  }
  function knopf(cls, text) {
    var b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = text;
    b.setAttribute("aria-pressed", an() ? "true" : "false");
    b.addEventListener("click", umschalten);
    knoepfe.push(b);
    return b;
  }
  function autoKnopf() {
    if (auto || knoepfe.length) return;
    if (document.body.getAttribute("data-bf-vollbild") === "aus") return;
    var leiste = document.querySelector(".game-top-actions");
    if (!leiste) return;
    auto = { knopf: knopf("bf-vollbild-knopf", "⛶"), aus: knopf("bf-vollbild-aus", "✕") };
    leiste.appendChild(auto.knopf);
    document.body.appendChild(auto.aus);
    document.body.classList.add("bf-vollbild-auto");
    beschrifte();
    platziere();
    // Spiele schalten die Leiste meist per Klasse an <body> (in-game) oder Inline-Style um
    new MutationObserver(platziereBald).observe(document.body, { attributes: true, attributeFilter: ["class", "style", "data-phase"] });
    new MutationObserver(platziereBald).observe(leiste, { attributes: true, attributeFilter: ["class", "style", "hidden"] });
  }
  function autoWeg() {
    if (!auto) return;
    [auto.knopf, auto.aus].forEach(function (b) {
      b.remove();
      var i = knoepfe.indexOf(b); if (i >= 0) knoepfe.splice(i, 1);
    });
    document.body.classList.remove("bf-vollbild-auto");
    auto = null;
  }
  // Blendet das Spiel die Site-Leiste aus (Kronenlande, Gruftgesindel im Spiel), wandert ⛶
  // neben „← Menü“ (.game-top-left) — auch das ist Site-Zone, also bleibt Regel 1 erfüllt.
  function platziere() {
    if (!auto || an()) return;
    var leiste = document.querySelector(".game-top-actions");
    var links = document.querySelector(".game-top-left");
    var weg = !leiste || getComputedStyle(leiste).display === "none";
    var ziel = weg && links ? links : leiste;
    if (ziel && auto.knopf.parentElement !== ziel) ziel.appendChild(auto.knopf);
  }
  var platzGeplant = false;
  function platziereBald() {
    if (platzGeplant) return; platzGeplant = true;
    requestAnimationFrame(function () { platzGeplant = false; platziere(); });
  }
  window.addEventListener("resize", platziereBald);
  beiWechsel.push(beschrifte);
  window.addEventListener("brettspiele-language-change", beschrifte);
  // setTimeout: Spiel-Skripte am Ende von <body> (auch type=module) sind dann durch
  // und hätten init() schon gerufen.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(autoKnopf, 0); });
  else setTimeout(autoKnopf, 0);

  window.BFVollbild = {
    init: function (opt) {
      opt = opt || {};
      if ((opt.knoepfe || []).some(Boolean)) autoWeg();
      (opt.knoepfe || []).forEach(function (k) {
        if (!k) return;
        knoepfe.push(k);
        k.classList.add("bf-vollbild-eigen");   // ansicht.css zeigt ihn auch außerhalb der Partie
        k.setAttribute("aria-pressed", an() ? "true" : "false");
        k.addEventListener("click", umschalten);
      });
      if (typeof opt.wechsel === "function") beiWechsel.push(opt.wechsel);
    },
    an: an,
    aus: aus,
    umschalten: umschalten
  };
})();
