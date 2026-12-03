/* Quadrum – Speicher-Schicht. Alles, was das Spiel dauerhaft ablegt, geht hier durch.
 * Stufe 1: nur im Browser (localStorage). Später kann ein Server-Speicher (Bestenliste,
 * Statistik) dieselbe Schnittstelle bekommen — das Spiel ruft nur QuadrumSpeicher.* auf.
 * Alle Aufrufe sind async, damit ein entfernter Speicher ohne Umbau passt.
 */
(function (g) {
  'use strict';
  const PRE = 'quadrum.';

  const lokal = {
    lies(k) { try { const s = localStorage.getItem(PRE + k); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
    schreib(k, v) { try { if (v == null) localStorage.removeItem(PRE + k); else localStorage.setItem(PRE + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };

  let backend = lokal;

  const S = {
    nutze(b) { backend = b || lokal; },
    // Laufende Partie (eine je Platz: "frei" oder "tag-<datum>-<form>")
    async partie(platz) { return backend.lies('partie.' + platz); },
    async partieSpeichern(platz, p) { return backend.schreib('partie.' + platz, p); },
    async partieLoeschen(platz) { return backend.schreib('partie.' + platz, null); },
    // Einstellungen (letzte Wahl) und Presets
    async einstellungen() { return backend.lies('einstellungen'); },
    async einstellungenSpeichern(e) { return backend.schreib('einstellungen', e); },
    async presets() { return backend.lies('presets') || {}; },
    async presetSpeichern(name, e) { const p = backend.lies('presets') || {}; p[name] = e; return backend.schreib('presets', p); },
    async presetLoeschen(name) { const p = backend.lies('presets') || {}; delete p[name]; return backend.schreib('presets', p); },
    // Bestzeiten je Schlüssel (Spielform+Größe+Regeln+Schwierigkeit bzw. Tagesrätsel)
    async bestzeit(key) { return (backend.lies('bestzeiten') || {})[key] || null; },
    async bestzeitMelden(key, ms) {
      const b = backend.lies('bestzeiten') || {};
      const neu = !b[key] || ms < b[key];
      if (neu) { b[key] = ms; backend.schreib('bestzeiten', b); }
      return { neu, beste: b[key] };
    },
    // Ansicht/Bedienung (Kamera-Empfindlichkeit, Animationen …)
    async ansicht() { return backend.lies('ansicht') || {}; },
    async ansichtSpeichern(a) { return backend.schreib('ansicht', a); }
  };
  g.QuadrumSpeicher = S;
})(window);
