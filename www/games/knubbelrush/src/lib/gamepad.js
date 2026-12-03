// ERSATZKOPIE von assets/menu/gamepad.js — nur geladen, wenn die Bibliothek fehlt (live bis zum Site-Deploy). Bei Änderungen an der Bibliothek hierher kopieren.
/* BFGamepad — Controller-Bedienung für Menüs und Spiel (opt-in, klassisches Skript).
 *
 *   <script src="../../assets/menu/gamepad.js?v=…"></script>
 *   BFGamepad.init({
 *     menuAktiv: () => bool,        // true → Pad bedient die Menüs (Fokus wandert über Knöpfe)
 *     wurzel:    () => Element|null,// Bereich für den Fokus (Standard: oberstes BFMenu-Fenster, sonst sichtbare .bfm)
 *     zurueck:   () => bool,        // B ohne offenes Fenster (Standard: sichtbaren [data-pad-zurueck]/„◀ Zurück“ klicken)
 *     start:     () => bool,        // Start-Knopf (z.B. Pausenmenü); false/fehlt → im Menü den Hauptknopf (.primaer) drücken
 *     knopf:     (name) => void,    // jede Knopf-Flanke außerhalb der Menüs (a b x y lb rb lt rt select start ls rs hoch runter links rechts)
 *   });
 *   BFGamepad.verbunden()  → true, sobald ein Pad benutzt wurde
 *
 * Menü: Steuerkreuz/linker Stick = Fokus bewegen (räumlich), A = drücken, B = zurück bzw. Fenster schließen
 * (wie Esc), Regler/Auswahl mit links/rechts verstellen. Der Fokusrahmen erscheint nur, solange das Pad
 * benutzt wird (Maus bewegen blendet ihn aus). Bewegung im Spiel liest das Spiel selbst (getGamepads).
 */
(function () {
  "use strict";
  if (window.BFGamepad) return;
  var NAMEN = ["a", "b", "x", "y", "lb", "rb", "lt", "rt", "select", "start", "ls", "rs", "hoch", "runter", "links", "rechts"];
  var o = {}, vorher = {}, benutzt = false, letzteWurzel = null, letzteAnsicht = null, autoFokus = false, wiederT = 0, wiederRichtung = null, letzteKennung = null, laeuft = false;
  var FOKUSIERBAR = 'button, a[href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"]), [role=button]';

  function stil() {
    if (document.getElementById("bf-pad-stil")) return;
    var s = document.createElement("style"); s.id = "bf-pad-stil";
    s.textContent = "html.bf-pad-an .bf-pad-fokus{outline:4px solid #ffcf3f!important;outline-offset:3px!important;box-shadow:0 0 0 7px rgba(30,20,60,.55)!important;z-index:1}";
    document.head.appendChild(s);
  }
  function sichtbar(el) {
    if (!el || el.disabled || el.closest("[hidden],[inert]")) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && +cs.opacity > 0.05 && cs.pointerEvents !== "none";
  }
  function fenster() {
    var f = document.querySelectorAll(".bfm-fenster");
    for (var i = f.length - 1; i >= 0; i--) if (f[i].isConnected && f[i].getBoundingClientRect().width) return f[i];
    return null;
  }
  function wurzel() {
    var f = fenster(); if (f) return f;
    var w = o.wurzel && o.wurzel(); if (w) return w;
    var b = document.querySelectorAll(".bfm");
    for (var i = 0; i < b.length; i++) if (b[i].getBoundingClientRect().width) return b[i];
    return document.body;
  }
  function kandidaten(w) {
    return Array.prototype.filter.call(w.querySelectorAll(FOKUSIERBAR), sichtbar);
  }
  function kennung(el) { return el.getAttribute("data-bfm") || el.id || (el.textContent || "").trim().slice(0, 40); }
  function aktuell(w, liste) {
    var a = document.querySelector(".bf-pad-fokus");
    if (a && liste.indexOf(a) >= 0) return a;
    if (a) a.classList.remove("bf-pad-fokus");
    if (letzteKennung) for (var i = 0; i < liste.length; i++) if (kennung(liste[i]) === letzteKennung) return setze(liste[i]);
    var d = document.activeElement;
    if (d && liste.indexOf(d) >= 0) return setze(d);
    return null;
  }
  function erstes(w, liste) {
    return w.querySelector(".primaer:not([disabled])") && sichtbar(w.querySelector(".primaer:not([disabled])")) ? w.querySelector(".primaer:not([disabled])") : liste[0];
  }
  function setze(el) {
    var a = document.querySelectorAll(".bf-pad-fokus");
    for (var i = 0; i < a.length; i++) if (a[i] !== el) a[i].classList.remove("bf-pad-fokus");
    if (!el) return null;
    el.classList.add("bf-pad-fokus"); letzteKennung = kennung(el);
    try { el.focus({ preventScroll: true }); } catch (e) {}
    try { el.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) {}
    return el;
  }
  function mitte(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r }; }
  // räumlich: nächster Kandidat in Richtung (dx,dy), seitliche Abweichung zählt doppelt
  function bewege(dx, dy) {
    var w = wurzel(), liste = kandidaten(w);
    if (!liste.length) return;
    var a = aktuell(w, liste);
    if (!a) { setze(erstes(w, liste)); return; }
    // Regler/Auswahl: links/rechts verstellt den Wert
    if (dx && verstelle(a, dx)) return;
    var p = mitte(a), best = null, bs = 1e9;
    liste.forEach(function (el) {
      if (el === a) return;
      var q = mitte(el), vx = q.x - p.x, vy = q.y - p.y;
      var vor = dx ? vx * dx : vy * dy, quer = dx ? Math.abs(vy) : Math.abs(vx);
      if (vor <= 4) return;
      var s = vor + quer * 2;
      if (s < bs) { bs = s; best = el; }
    });
    if (best) setze(best);
  }
  function verstelle(el, dx) {
    if (el.tagName === "INPUT" && el.type === "range") {
      var st = +el.step || 1, v = Math.min(+el.max, Math.max(+el.min, +el.value + st * dx));
      el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    if (el.tagName === "SELECT") {
      var i = Math.min(el.options.length - 1, Math.max(0, el.selectedIndex + dx));
      if (i !== el.selectedIndex) { el.selectedIndex = i; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }
      return true;
    }
    return false;
  }
  function druecke() {
    var w = wurzel(), liste = kandidaten(w), a = aktuell(w, liste);
    if (!a) { setze(erstes(w, liste)); return; }
    if (a.tagName === "INPUT" && /^(text|search|number|email|password)$/.test(a.type)) { a.focus(); return; }
    if (a.tagName === "SELECT" || (a.tagName === "INPUT" && a.type === "range")) return;
    a.click();
  }
  function zurueck() {
    var f = fenster();
    if (f) { f.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })); return; }
    if (o.zurueck && o.zurueck()) return;
    var w = wurzel(), k = w.querySelector("[data-pad-zurueck], [data-bfm=start]");
    if (k && sichtbar(k)) k.click();
  }

  // ---- Pads lesen und vereinheitlichen -------------------------------------------------
  // Nicht jedes Pad meldet sich als mapping "standard" (Firefox/Linux, manche Bluetooth-Pads, Safari):
  // dann liegen Start/Select auf 7/6, die Trigger und das Steuerkreuz auf Achsen. Ruhelagen von Achsen
  // (Trigger ruhen bei -1, Geisterachsen) werden beim ersten Lesen gemerkt und abgezogen.
  var ruhe = {};   // Pad-Index → Ruhewerte der Achsen
  function knopfDa(b) { return !!(b && (b.pressed || b.value > 0.5)); }
  function liesPad(gp) {
    var k = {}, ax = gp.axes || [], bt = gp.buttons || [], i;
    var r = ruhe[gp.index];
    if (!r || r.id !== gp.id) {
      r = ruhe[gp.index] = { id: gp.id, a: [] };
      for (i = 0; i < ax.length; i++) r.a[i] = Math.abs(ax[i]) > 0.5 ? ax[i] : 0;   // was beim Start voll ausschlägt = Ruhelage
    }
    // Achse mit Ruhelage ±1 (Trigger) → 0…1; sonst Rohwert
    var A = function (i) { var v = ax[i] || 0, z = r.a[i]; return z ? Math.max(0, (v - z) / (-2 * z)) : v; };
    var std = gp.mapping === "standard" || bt.length >= 16;
    if (std) {
      for (i = 0; i < NAMEN.length; i++) if (knopfDa(bt[i])) k[NAMEN[i]] = true;
      return { k: k, lx: ax[0] || 0, ly: ax[1] || 0, rx: ax[2] || 0, ry: ax[3] || 0 };
    }
    // Nicht-Standard (Xbox-Art): 0 A 1 B 2 X 3 Y 4 LB 5 RB 6 Select 7 Start 8 Home 9 LS 10 RS
    var NS = ["a", "b", "x", "y", "lb", "rb", "select", "start", null, "ls", "rs"];
    for (i = 0; i < NS.length; i++) if (NS[i] && knopfDa(bt[i])) k[NS[i]] = true;
    var rx = 0, ry = 0;
    if (ax.length >= 6) {   // Achsen: 0/1 links, 2 LT, 3/4 rechts, 5 RT, 6/7 Steuerkreuz
      rx = A(3); ry = A(4);
      if (A(2) > 0.5) k.lt = true;
      if (A(5) > 0.5) k.rt = true;
      if (ax.length >= 8) { if (A(6) < -0.5) k.links = true; if (A(6) > 0.5) k.rechts = true; if (A(7) < -0.5) k.hoch = true; if (A(7) > 0.5) k.runter = true; }
    } else { rx = A(2); ry = A(3); }
    // Steuerkreuz als Knöpfe 12–15 (manche Pads trotz Nicht-Standard)
    if (knopfDa(bt[12])) k.hoch = true; if (knopfDa(bt[13])) k.runter = true; if (knopfDa(bt[14])) k.links = true; if (knopfDa(bt[15])) k.rechts = true;
    return { k: k, lx: A(0), ly: A(1), rx: rx, ry: ry };
  }
  // Alle echten Pads zusammenführen (Geistergeräte ohne Knöpfe überspringen). Achsen: größter Ausschlag gewinnt.
  function lesen() {
    var pads = navigator.getGamepads ? navigator.getGamepads() : [], out = { k: {}, lx: 0, ly: 0, rx: 0, ry: 0, da: false, id: "", standard: false };
    for (var p = 0; p < pads.length; p++) {
      var gp = pads[p]; if (!gp || !gp.connected || !gp.buttons || gp.buttons.length < 4) continue;
      var s = liesPad(gp);
      if (!out.da) { out.id = gp.id; out.standard = gp.mapping === "standard"; }
      out.da = true;
      for (var n in s.k) out.k[n] = true;
      ["lx", "ly", "rx", "ry"].forEach(function (a) { if (Math.abs(s[a]) > Math.abs(out[a])) out[a] = s[a]; });
    }
    return out;
  }

  function tick() {
    requestAnimationFrame(tick);
    var L = lesen(), jetzt = L.k, achse = { x: L.lx, y: L.ly }, da = L.da;
    if (!da) { vorher = {}; return; }
    var flanken = NAMEN.filter(function (n) { return jetzt[n] && !vorher[n]; });
    vorher = jetzt;
    if (flanken.length || Math.abs(achse.x) > 0.5 || Math.abs(achse.y) > 0.5) {
      if (!benutzt) { benutzt = true; document.dispatchEvent(new CustomEvent("bf-gamepad")); }
      document.documentElement.classList.add("bf-pad-an");
    }
    var menu = o.menuAktiv ? !!o.menuAktiv() : !!fenster();
    if (fenster()) menu = true;
    if (!menu) {
      wiederRichtung = null;
      flanken.forEach(function (n) { if (n === "start" && o.start) o.start(); else if (o.knopf) o.knopf(n); });
      return;
    }
    // neuer Bildschirm/neues Fenster → gleich sinnvoll fokussieren (Hauptknopf bzw. was das Fenster fokussiert hat)
    var w = wurzel();
    var ansicht = w.getAttribute("data-ansicht") || "";
    if (w !== letzteWurzel || ansicht !== letzteAnsicht || !document.querySelector(".bf-pad-fokus")) {
      if (ansicht !== letzteAnsicht) { var alt = document.querySelector(".bf-pad-fokus"); if (alt) alt.classList.remove("bf-pad-fokus"); letzteKennung = null; }
      letzteWurzel = w; letzteAnsicht = ansicht;
      if (benutzt) { var l = kandidaten(w); if (l.length && !aktuell(w, l)) { setze(l.indexOf(document.activeElement) >= 0 ? document.activeElement : erstes(w, l)); autoFokus = true; } }
    } else if (autoFokus && benutzt) {
      // Hauptknopf erscheint erst später (z.B. „Spiel starten“ nach dem Verbinden) → solange noch nicht selbst bewegt, dorthin
      var hk = w.querySelector(".primaer:not([disabled])");
      if (hk && !hk.classList.contains("bf-pad-fokus") && sichtbar(hk)) setze(hk);
    }
    // Richtung: Steuerkreuz oder Stick, mit Tastenwiederholung
    var r = jetzt.hoch || achse.y < -0.6 ? "hoch" : jetzt.runter || achse.y > 0.6 ? "runter" : jetzt.links || achse.x < -0.6 ? "links" : jetzt.rechts || achse.x > 0.6 ? "rechts" : null;
    var t = performance.now();
    if (r && (r !== wiederRichtung || t > wiederT)) {
      wiederT = t + (r !== wiederRichtung ? 380 : 140); wiederRichtung = r;
      autoFokus = false;
      bewege(r === "links" ? -1 : r === "rechts" ? 1 : 0, r === "hoch" ? -1 : r === "runter" ? 1 : 0);
    } else if (!r) wiederRichtung = null;
    flanken.forEach(function (n) {
      if (n === "a") druecke();
      else if (n === "b") zurueck();
      else if (n === "start" && !(o.start && o.start())) {   // Start im Menü = Hauptknopf (z.B. „Spiel starten“)
        var w2 = wurzel(), h = w2.querySelector(".primaer:not([disabled])");
        if (h && sichtbar(h)) { setze(h); h.click(); } else druecke();
      }
    });
  }

  window.BFGamepad = {
    init: function (opts) {
      o = opts || {}; stil();
      addEventListener("mousemove", function (e) { if (e.movementX || e.movementY) document.documentElement.classList.remove("bf-pad-an"); });
      addEventListener("gamepadconnected", function (e) { delete ruhe[e.gamepad.index]; document.dispatchEvent(new CustomEvent("bf-gamepad-da", { detail: { id: e.gamepad.id, standard: e.gamepad.mapping === "standard" } })); });
      if (!laeuft) { laeuft = true; requestAnimationFrame(tick); }
      return this;
    },
    verbunden: function () { return benutzt; },
    // Vereinheitlichter Pad-Stand fürs Spiel: {k:{a,b,x,y,lb,rb,lt,rt,select,start,ls,rs,hoch,runter,links,rechts}, lx,ly,rx,ry, da, id, standard}
    lesen: lesen,
    fokus: function (el) { return setze(el); }
  };
})();
