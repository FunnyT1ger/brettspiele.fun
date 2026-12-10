(function (g) {
  g.BFI18N_DATA ||= {};
  const pack = g.BFI18N_DATA["fr"] ||= { dict: {} };
  Object.assign(pack.dict, {
    "lf.catalogue": "Catalogue des jeux",
    "lf.intro": "Deux personnes sur un écran. Dirigez votre lumière vers cinq tours.",
    "lf.sun": "Soleil ☀",
    "lf.moon": "Lune ☾",
    "lf.direction": "Orienter la lampe",
    "lf.north": "Nord",
    "lf.east": "Est",
    "lf.south": "Sud",
    "lf.west": "Ouest",
    "lf.rules": "Règles",
    "lf.rule1": "Choisissez une direction, puis une case libre. Le rayon va tout droit jusqu’à la première tour ou lampe. Jouez à tour de rôle.",
    "lf.rule2": "Après sept coups chacun, le camp qui éclaire le plus de tours gagne. Une tour compte pour le camp qui lui envoie le plus de rayons. En cas d’égalité, comparez le nombre total de rayons arrivés aux tours, puis déclarez un match nul si besoin.",
    "lf.reset": "Rejouer",
    "lf.board": "Plateau à cinq tours",
    "lf.turn": "À {player} de jouer · {remaining} coups restants",
    "lf.wins": "{player} gagne !",
    "lf.tie": "Match nul",
    "lf.place": "Poser une lampe, ligne {row}, colonne {column}",
    "lf.lamp": "Lampe de {player}, ligne {row}, colonne {column}, vers {direction}",
    "lf.tower": "Tour, ligne {row}, colonne {column}. Soleil {sun}, Lune {moon}",
    "lf.title": "Leuchtfugen"
  });
})(window);
