/* Augury — Bildzuordnung der Karten. HIER tauscht man Kartenbilder aus.

   Jede Karte bekommt ein Hintergrundbild über ihren Schlüssel. null = Platzhalter
   (Farbverlauf + Symbol, wird im Browser gezeichnet). Ein Bild einfach in
   karten/bilder/ legen (webp/png/jpg, Hochformat ca. 5:7, z. B. 512×716) und hier
   eintragen, z. B.  "so13": "karten/bilder/so13.webp".
   Wert und Farbsymbol zeichnet das Spiel immer selbst darüber (Lesbarkeit) —
   die Bilder brauchen also keine Zahlen/Symbole. Quelle + Lizenz jedes Bildes in
   CREDITS.md festhalten. Prompts für den Bildgenerator: BILD-PROMPTS.md.

   Schlüssel:  so01–so13 Sonne · mo01–mo13 Mond · st01–st13 Sterne · wo01–wo13 Wolken ·
               se1–se4 Seher · ne1–ne4 Nebel · om1–om4 Omen · rueckseite */
window.AUGUR_BILDER = {
  rueckseite: null,

  so01: null, so02: null, so03: null, so04: null, so05: null, so06: null, so07: null,
  so08: null, so09: null, so10: null, so11: null, so12: null, so13: null,

  mo01: null, mo02: null, mo03: null, mo04: null, mo05: null, mo06: null, mo07: null,
  mo08: null, mo09: null, mo10: null, mo11: null, mo12: null, mo13: null,

  st01: null, st02: null, st03: null, st04: null, st05: null, st06: null, st07: null,
  st08: null, st09: null, st10: null, st11: null, st12: null, st13: null,

  wo01: null, wo02: null, wo03: null, wo04: null, wo05: null, wo06: null, wo07: null,
  wo08: null, wo09: null, wo10: null, wo11: null, wo12: null, wo13: null,

  se1: null, se2: null, se3: null, se4: null,
  ne1: null, ne2: null, ne3: null, ne4: null,
  om1: null, om2: null, om3: null, om4: null
};
