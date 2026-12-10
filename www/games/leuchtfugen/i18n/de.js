(function (g) {
  g.BFI18N_DATA ||= {};
  const pack = g.BFI18N_DATA["de"] ||= { dict: {} };
  Object.assign(pack.dict, {
    "lf.catalogue": "Zum Spieleregal",
    "lf.intro": "Zwei Personen an einem Bildschirm. Richtet euer Licht auf fünf Türme.",
    "lf.sun": "Sonne ☀",
    "lf.moon": "Mond ☾",
    "lf.direction": "Lampe ausrichten",
    "lf.north": "Nord",
    "lf.east": "Ost",
    "lf.south": "Süd",
    "lf.west": "West",
    "lf.rules": "Spielregeln",
    "lf.rule1": "Wähle zuerst die Richtung, dann ein freies Feld. Der Lichtstrahl läuft geradeaus und hält am ersten Turm oder an der ersten Lampe. Nach jedem Zug ist die andere Person dran.",
    "lf.rule2": "Nach je sieben Zügen gewinnt, wer mehr Türme beleuchtet. Ein Turm zählt für die Seite mit mehr Strahlen darauf. Bei gleich vielen Türmen entscheiden alle ankommenden Strahlen. Sind auch diese gleich, endet das Spiel unentschieden.",
    "lf.reset": "Neu spielen",
    "lf.board": "Spielfeld mit fünf Türmen",
    "lf.turn": "{player} ist am Zug · noch {remaining} Züge",
    "lf.wins": "{player} gewinnt!",
    "lf.tie": "Unentschieden",
    "lf.place": "Lampe setzen, Reihe {row}, Spalte {column}",
    "lf.lamp": "Lampe von {player}, Reihe {row}, Spalte {column}, Richtung {direction}",
    "lf.tower": "Turm, Reihe {row}, Spalte {column}. Sonne {sun}, Mond {moon}",
    "lf.title": "Leuchtfugen"
  });
})(window);
