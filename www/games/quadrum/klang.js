/* Quadrum – Töne, im Browser erzeugt (WebAudio), Klangfarbe je Skin (skins.js → klang).
 * Beachtet Stummschaltung und Effekt-Lautstärke der Seite (BrettSounds / localStorage).
 * Browser geben Ton erst nach der ersten Berührung frei — der erste Aufruf kommt aus einem Klick.
 */
(function (g) {
  'use strict';
  let ac = null, haupt = null, hall = null, farbe = { welle: 'sine', grund: 660, hall: 0.6 };

  function pegel() {
    const S = g.BrettSounds;
    try {
      if (S && S.isMuted && S.isMuted()) return 0;
      const v = S && S.getSfxVolume ? S.getSfxVolume() : 100;
      return Math.max(0, Math.min(1, v / 100));
    } catch (e) { return 1; }
  }
  function kontext() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
    const AC = g.AudioContext || g.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    haupt = ac.createGain(); haupt.gain.value = 0.32; haupt.connect(ac.destination);
    // kleiner Hall aus Rauschen-Impuls
    hall = ac.createConvolver();
    const len = ac.sampleRate * 1.6, buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    hall.buffer = buf;
    const hg = ac.createGain(); hg.gain.value = 0.35; hall.connect(hg); hg.connect(haupt);
    return ac;
  }
  // Ein Ton: f Hz, Dauer s, Start-Versatz s, Lautstärke
  function ton(f, dauer, ab, laut, welle) {
    const c = kontext(); if (!c) return;
    const p = pegel(); if (!p) return;
    const t = c.currentTime + (ab || 0);
    const o = c.createOscillator(), gn = c.createGain();
    o.type = welle || farbe.welle; o.frequency.setValueAtTime(f, t);
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(Math.max(0.0002, (laut || 0.5) * p), t + 0.012);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
    o.connect(gn); gn.connect(haupt);
    if (farbe.hall) { const s = c.createGain(); s.gain.value = farbe.hall; gn.connect(s); s.connect(hall); }
    o.start(t); o.stop(t + dauer + 0.05);
  }
  const stufe = n => farbe.grund * Math.pow(2, n / 12);

  g.QuadrumKlang = {
    skin(k) { if (k) farbe = Object.assign({ welle: 'sine', grund: 660, hall: 0.6 }, k); },
    setzen(wert) { ton(stufe([0, 2, 4, 7, 9, 12, 14, 16, 19][wert % 9]), 0.18, 0, 0.35); },
    notiz() { ton(stufe(12), 0.06, 0, 0.15, 'sine'); },
    loeschen() { ton(stufe(-5), 0.08, 0, 0.18, 'sine'); },
    falsch() { ton(stufe(-12), 0.22, 0, 0.35, 'sawtooth'); ton(stufe(-13), 0.22, 0.02, 0.25, 'sawtooth'); },
    reihe() { [0, 4, 7, 12].forEach((n, i) => ton(stufe(n), 0.35, i * 0.06, 0.3)); },
    ebene() { [0, 7, 12, 16, 19].forEach((n, i) => ton(stufe(n), 0.6, i * 0.07, 0.3)); },
    sieg() { [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((n, i) => ton(stufe(n), 0.7, i * 0.11, 0.32)); },
    ping() { ton(stufe(19), 0.25, 0, 0.4, 'sine'); ton(stufe(24), 0.3, 0.12, 0.3, 'sine'); },
    dran() { ton(stufe(7), 0.15, 0, 0.3); ton(stufe(12), 0.2, 0.1, 0.3); },
    tick() { ton(stufe(24), 0.04, 0, 0.12, 'square'); }
  };
})(window);
