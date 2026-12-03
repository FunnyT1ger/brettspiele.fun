/* Quadrum – Rätsel im Hintergrund erzeugen (große Würfel brauchen ein paar Sekunden). */
/* global QuadrumKern */
importScripts('kern/kern.js?v=20261112a');
self.onmessage = function (e) {
  const { id, spec, seed, stufe } = e.data;
  try {
    const r = QuadrumKern.erzeugen(spec, seed, stufe);
    self.postMessage({ id, ok: true, raetsel: Object.assign({}, r, { start: Array.from(r.start), loesung: Array.from(r.loesung) }) });
  } catch (err) {
    self.postMessage({ id, ok: false, fehler: String(err && err.message || err) });
  }
};
