(function (g) {
  g.BFI18N_DATA ||= {};
  const pack = g.BFI18N_DATA["ja"] ||= { dict: {} };
  Object.assign(pack.dict, {
    "lf.catalogue": "ゲーム一覧",
    "lf.intro": "1つの画面を2人で使い、5つの塔に光を送ろう。",
    "lf.sun": "太陽 ☀",
    "lf.moon": "月 ☾",
    "lf.direction": "ランプの向き",
    "lf.north": "北",
    "lf.east": "東",
    "lf.south": "南",
    "lf.west": "西",
    "lf.rules": "ルール",
    "lf.rule1": "向きを選んでから、空いているマスを選びます。光は直進し、最初に当たった塔かランプで止まります。交互に手番を進めます。",
    "lf.rule2": "両者が7手ずつ置いたら、照らした塔が多い側の勝ち。各塔は、より多くの光が届いた側の得点になります。塔の数が同じときは塔に届いた光の総数を比べ、それも同じなら引き分けです。",
    "lf.reset": "もう一度遊ぶ",
    "lf.board": "5つの塔がある盤面",
    "lf.turn": "{player}の手番 · 残り{remaining}手",
    "lf.wins": "{player}の勝ち！",
    "lf.tie": "引き分け",
    "lf.place": "ランプを置く、{row}行{column}列",
    "lf.lamp": "{player}のランプ、{row}行{column}列、向きは{direction}",
    "lf.tower": "塔、{row}行{column}列、太陽{sun}本、月{moon}本",
    "lf.title": "Leuchtfugen"
  });
})(window);
