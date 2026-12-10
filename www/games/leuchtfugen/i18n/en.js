(function (g) {
  g.BFI18N_DATA ||= {};
  const pack = g.BFI18N_DATA["en"] ||= { dict: {} };
  Object.assign(pack.dict, {
    "lf.catalogue": "Game shelf",
    "lf.intro": "Two players sharing one screen. Send your light to five towers.",
    "lf.sun": "Sun ☀",
    "lf.moon": "Moon ☾",
    "lf.direction": "Aim your lamp",
    "lf.north": "North",
    "lf.east": "East",
    "lf.south": "South",
    "lf.west": "West",
    "lf.rules": "Rules",
    "lf.rule1": "Choose a direction, then an empty square. The beam goes straight until it hits the first tower or lamp. Alternate turns.",
    "lf.rule2": "After seven turns each, whoever lights more towers wins. A tower counts for the side that sends it more beams. If tower totals tie, compare beams that reached any tower. If those also tie, the game is a draw.",
    "lf.reset": "Play again",
    "lf.board": "Board with five towers",
    "lf.turn": "{player} to play · {remaining} moves left",
    "lf.wins": "{player} wins!",
    "lf.tie": "Draw",
    "lf.place": "Place a lamp, row {row}, column {column}",
    "lf.lamp": "{player} lamp, row {row}, column {column}, faces {direction}",
    "lf.tower": "Tower, row {row}, column {column}. Sun {sun}, Moon {moon}",
    "lf.title": "Leuchtfugen"
  });
})(window);
