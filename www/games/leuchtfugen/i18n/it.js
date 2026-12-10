(function (g) {
  g.BFI18N_DATA ||= {};
  const pack = g.BFI18N_DATA["it"] ||= { dict: {} };
  Object.assign(pack.dict, {
    "lf.catalogue": "Catalogo dei giochi",
    "lf.intro": "Due persone sullo stesso schermo. Dirigete la luce verso cinque torri.",
    "lf.sun": "Sole ☀",
    "lf.moon": "Luna ☾",
    "lf.direction": "Orienta la lampada",
    "lf.north": "Nord",
    "lf.east": "Est",
    "lf.south": "Sud",
    "lf.west": "Ovest",
    "lf.rules": "Regole",
    "lf.rule1": "Scegli una direzione e poi una casella libera. Il raggio procede diritto fino alla prima torre o lampada. Alternatevi a ogni turno.",
    "lf.rule2": "Dopo sette mosse a testa, vince chi illumina più torri. Ogni torre vale per chi le invia più raggi. In caso di parità contano tutti i raggi arrivati alle torri. Se sono uguali, la partita finisce in parità.",
    "lf.reset": "Gioca ancora",
    "lf.board": "Tabellone con cinque torri",
    "lf.turn": "Tocca a {player} · restano {remaining} mosse",
    "lf.wins": "Vince {player}!",
    "lf.tie": "Parità",
    "lf.place": "Posa una lampada, riga {row}, colonna {column}",
    "lf.lamp": "Lampada di {player}, riga {row}, colonna {column}, verso {direction}",
    "lf.tower": "Torre, riga {row}, colonna {column}. Sole {sun}, Luna {moon}",
    "lf.title": "Leuchtfugen"
  });
})(window);
