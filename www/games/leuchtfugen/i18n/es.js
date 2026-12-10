(function (g) {
  g.BFI18N_DATA ||= {};
  const pack = g.BFI18N_DATA["es"] ||= { dict: {} };
  Object.assign(pack.dict, {
    "lf.catalogue": "Catálogo de juegos",
    "lf.intro": "Dos personas en una pantalla. Envía luz a cinco torres.",
    "lf.sun": "Sol ☀",
    "lf.moon": "Luna ☾",
    "lf.direction": "Orientar la lámpara",
    "lf.north": "Norte",
    "lf.east": "Este",
    "lf.south": "Sur",
    "lf.west": "Oeste",
    "lf.rules": "Reglas",
    "lf.rule1": "Elige una dirección y después una casilla vacía. El rayo va en línea recta hasta la primera torre o lámpara. Alternad los turnos.",
    "lf.rule2": "Tras siete turnos cada uno, gana quien ilumine más torres. Una torre cuenta para el lado que le envíe más rayos. En caso de empate, se comparan todos los rayos que llegaron a las torres. Si siguen empatados, el resultado es empate.",
    "lf.reset": "Volver a jugar",
    "lf.board": "Tablero de cinco torres",
    "lf.turn": "Turno de {player} · quedan {remaining} jugadas",
    "lf.wins": "¡Gana {player}!",
    "lf.tie": "Empate",
    "lf.place": "Colocar lámpara, fila {row}, columna {column}",
    "lf.lamp": "Lámpara de {player}, fila {row}, columna {column}, hacia {direction}",
    "lf.tower": "Torre, fila {row}, columna {column}. Sol {sun}, Luna {moon}",
    "lf.title": "Leuchtfugen"
  });
})(window);
