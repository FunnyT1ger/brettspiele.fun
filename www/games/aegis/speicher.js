/* Aegis — Speicher-Schicht.

   Stufe 1 (jetzt): alles im Browser (localStorage). Stufe 2: gleiche Schnittstelle
   gegen den Server (z. B. /api/aegis/…), dann nur AegisSpeicher.backend tauschen.
   Alle Methoden geben Promises zurück, damit sich ein Server-Backend ohne
   Umbau einsetzen lässt.

     AegisSpeicher.lade(schluessel, standard)        → Promise<Wert>
     AegisSpeicher.speichere(schluessel, wert)       → Promise
     AegisSpeicher.partieEintragen({ modus, welle, kills, sieg }) → Promise<Statistik>
     AegisSpeicher.statistik()                       → Promise<{ partien, siege, besteWelle, kills }>
     AegisSpeicher.bestenliste(modus)                → Promise<[{ name, welle }]> (lokal: nur die eigenen) */
(function (g) {
  "use strict";
  var PRE = "aegis.";

  var lokal = {
    lade: function (k, std) {
      try { var v = localStorage.getItem(PRE + k); return Promise.resolve(v == null ? std : JSON.parse(v)); }
      catch (e) { return Promise.resolve(std); }
    },
    speichere: function (k, v) {
      try { localStorage.setItem(PRE + k, JSON.stringify(v)); } catch (e) {}
      return Promise.resolve();
    }
  };

  var S = {
    backend: lokal,
    lade: function (k, std) { return S.backend.lade(k, std); },
    speichere: function (k, v) { return S.backend.speichere(k, v); },
    statistik: function () { return S.lade("statistik", { partien: 0, siege: 0, besteWelle: {}, kills: 0 }); },
    partieEintragen: function (p) {
      return S.statistik().then(function (st) {
        st.partien++; if (p.sieg) st.siege++;
        st.kills += p.kills || 0;
        var m = p.modus || "solo";
        st.besteWelle = st.besteWelle || {};
        st.neuerRekord = (p.welle || 0) > (st.besteWelle[m] || 0);
        if (st.neuerRekord) st.besteWelle[m] = p.welle;
        return S.speichere("statistik", st).then(function () { return st; });
      });
    },
    bestenliste: function (modus) {
      return S.statistik().then(function (st) { return [{ name: "", welle: (st.besteWelle || {})[modus || "solo"] || 0 }]; });
    }
  };
  g.AegisSpeicher = S;
})(window);
