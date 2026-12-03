/* nachladen.js — neu laden, wenn Skripte der Seite nicht ankommen.
   Am iPhone (Brave) schlugen beim Laden manchmal Skripte aus /assets sofort fehl („Laden
   fehlgeschlagen“ im ?debug=1-Kasten), mal alle, mal eine Reihe am Stück — der Server liefert
   dabei 200 (auch 97 parallele Anfragen über eine HTTP/2-Verbindung geprüft), es liegt am
   Browser. Das Spiel hing dann bei „Lädt …“ oder halb aufgebaut; von Hand neu laden half.
   Spiele mit Inline-Hauptskript lassen sich nicht durch Nachladen einzelner Dateien retten
   (der Code, der sie braucht, lief schon) — darum die ganze Seite neu laden.
   Bis zu 3 Versuche mit wachsender Pause (1 s, 2,5 s, 5 s); nur in den ersten 40 s nach dem
   Aufruf. Lief eine Seite fehlerfrei durch (8 s nach „load“), beginnt der Zähler neu.
   Einbinden als ERSTES Skript im <head> (klassisch, ohne defer):
     <script src="../../assets/nachladen.js?v=…"></script>
   Beobachtet werden <script src> (auch type=module), <link rel=stylesheet|modulepreload>
   derselben Herkunft. Ohne sessionStorage passiert nichts (keine Neulade-Schleife). */
(function () {
  "use strict";
  if (window.__bfNachladen) return;
  window.__bfNachladen = true;
  var KEY = "bf.nachladen", FRIST = 40000, PAUSEN = [1000, 2500, 5000], start = Date.now(), geplant = false, fehler = false;
  function lies() { try { return JSON.parse(sessionStorage.getItem(KEY) || "null") || { n: 0 }; } catch (e) { return null; } }
  function schreib(v) { try { sessionStorage.setItem(KEY, JSON.stringify(v)); return true; } catch (e) { return false; } }
  // auch von außen aufrufbar (three-global.js: fehlgeschlagener import() feuert kein error-Ereignis)
  window.BFNachladen = function (url) {
    fehler = true;
    if (geplant || Date.now() - start > FRIST) return false;
    var st = lies();
    if (!st || st.n >= PAUSEN.length) { console.warn("[nachladen] " + url + " nicht geladen — kein weiterer Versuch"); return false; }
    var pause = PAUSEN[st.n];
    if (!schreib({ n: st.n + 1, t: Date.now() })) return false;
    geplant = true;
    console.warn("[nachladen] " + url + " nicht geladen — Versuch " + (st.n + 1) + "/" + PAUSEN.length + ", neu laden in " + pause / 1000 + " s");
    // warten: meist schlagen mehrere Dateien zugleich fehl, und sofortiges Neuladen traf
    // am iPhone wieder auf denselben Zustand
    setTimeout(function () { location.reload(); }, pause);
    return true;
  };
  window.addEventListener("error", function (e) {
    var el = e.target;
    if (!el || el === window) return;
    var url = el.tagName === "SCRIPT" ? el.src : el.tagName === "LINK" && /stylesheet|modulepreload/.test(el.rel) ? el.href : "";
    if (!url) return;
    try { if (new URL(url, location.href).origin !== location.origin) return; } catch (x) { return; }
    window.BFNachladen(url);
  }, true);
  // fehlerfrei durchgelaufen → Zähler zurück
  window.addEventListener("load", function () {
    setTimeout(function () { if (!fehler) try { sessionStorage.removeItem(KEY); } catch (e) {} }, 8000);
  });
})();
