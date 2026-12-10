(function (g) {
  g.BFI18N_DATA ||= {};
  const pack = g.BFI18N_DATA["zh"] ||= { dict: {} };
  Object.assign(pack.dict, {
    "lf.catalogue": "游戏目录",
    "lf.intro": "两人共用一个屏幕，将灯光射向五座塔。",
    "lf.sun": "太阳 ☀",
    "lf.moon": "月亮 ☾",
    "lf.direction": "选择灯的朝向",
    "lf.north": "北",
    "lf.east": "东",
    "lf.south": "南",
    "lf.west": "西",
    "lf.rules": "规则",
    "lf.rule1": "先选朝向，再选一格空地。光束直线前进，在第一座塔或第一盏灯处停下。双方轮流落子。",
    "lf.rule2": "双方各走七步后，照亮更多塔的一方获胜。送到某座塔的光束更多的一方占据该塔。塔数相同则比较成功抵达所有塔的光束数，两者均相同则平局。",
    "lf.reset": "再玩一次",
    "lf.board": "有五座塔的棋盘",
    "lf.turn": "轮到{player}，剩余{remaining}步",
    "lf.wins": "{player}获胜！",
    "lf.tie": "平局",
    "lf.place": "在第{row}行第{column}列放灯",
    "lf.lamp": "{player}的灯，第{row}行第{column}列，朝{direction}",
    "lf.tower": "塔，第{row}行第{column}列，太阳{sun}束，月亮{moon}束",
    "lf.title": "Leuchtfugen"
  });
})(window);
