/* BFKurzmodus — Spielseite eines Kurzmodus (verkürztes Hauptspiel als Minispiel).
 *
 * Ein Spiel bietet in game.json "kurzmodus" an (siehe assets/minispiele/LIESMICH.md). Dann
 *   - zeigt es im eigenen Menü eine Variante „Kurzspiel“ (normal spielbar, ?kurz=1 wählt sie vor),
 *   - und läuft eingebettet als Minispiel: die Bibliothek (BFMinispiele) öffnet
 *     games/<slug>/index.html?kurz=1&einbettung=1 in einem iframe.
 *
 * Auf der Spielseite (klassisches Skript, vor dem Spielcode laden):
 *   BFKurzmodus.kurz          true bei ?kurz=1
 *   BFKurzmodus.eingebettet   true bei ?einbettung=1 (im iframe eines Gastgebers)
 *   BFKurzmodus.start(fn)     fn({spieler:[{id,name,farbe,cpu}], stufe}) sobald der Gastgeber startet
 *   BFKurzmodus.ende({<id>:{score,scoreText}|score, …})   Ergebnis an den Gastgeber (genau einmal)
 * Eingebettet blendet die Datei die Site-Knöpfe (Menü, ☰, Privatsphäre) aus; das Spiel speichert dann
 * nichts (kein Fortsetzen, kein Online) und zeigt kein eigenes Menü.
 */
(function(){
  'use strict';
  if (window.BFKurzmodus) return;
  const q = new URLSearchParams(location.search);
  const eingebettet = q.get('einbettung') === '1' && window.parent !== window;
  const kurz = eingebettet || q.get('kurz') === '1';
  let startFn = null, startDaten = null, fertig = false;

  function post(m){ try{ window.parent.postMessage(Object.assign({bfKurz:true}, m), location.origin); }catch(_){} }

  if (eingebettet) {
    document.documentElement.classList.add('bf-eingebettet');
    const st = document.createElement('style'); st.id = 'bf-kurzmodus-css';
    st.textContent = 'html.bf-eingebettet .game-top-actions,html.bf-eingebettet .game-top-left,'
      + 'html.bf-eingebettet .privacy-floating-button,html.bf-eingebettet .consent-banner,'
      + 'html.bf-eingebettet .bf-vollbild-aus{display:none!important}'
      + 'html.bf-eingebettet{--bf-chrome-oben:env(safe-area-inset-top,0px);--bf-chrome-unten:env(safe-area-inset-bottom,0px)}';
    (document.head || document.documentElement).appendChild(st);
    window.addEventListener('message', e => {
      if (e.source !== window.parent || e.origin !== location.origin) return;
      const m = e.data; if (!m || !m.bfKurz || m.typ !== 'start' || startDaten) return;
      startDaten = { spieler: Array.isArray(m.spieler) ? m.spieler : [], stufe: m.stufe == null ? 0.5 : +m.stufe };
      if (startFn) startFn(startDaten);
    });
  }

  window.BFKurzmodus = {
    kurz, eingebettet,
    start(fn){ startFn = fn; if (!eingebettet) return;
      if (startDaten) fn(startDaten); else post({typ:'bereit'}); },
    ende(ergebnis){ if (!eingebettet || fertig) return; fertig = true; post({typ:'ende', ergebnis: ergebnis || {}}); }
  };
})();
