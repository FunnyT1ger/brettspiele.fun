/* blank-frech translations for "zh". Loaded after the shared assets/i18n/zh.js
   pack and merged into the same language slot. Edit "zh" strings for this game here. */
(function (g) {
  g.BFI18N_DATA = g.BFI18N_DATA || {};
  var slot = g.BFI18N_DATA["zh"] || (g.BFI18N_DATA["zh"] = { dict: {}, words: null });
  var add = {"blank.pageTitle":"空白与毒舌 – brettspiele.fun","blank.subtitle":"填空派对游戏，答案也许最好别说出口。","blank.room":"房间","blank.createRoom":"创建房间","blank.join":"加入","blank.name":"名称","blank.yourName":"你的名字","blank.roomCode":"房间码","blank.joinRoom":"加入房间","blank.target":"目标分（率先达到者获胜）","blank.roundLimit":"轮数上限","blank.inviteLink":"邀请链接","blank.copyLink":"复制链接","blank.startGame":"开始游戏","blank.players":"玩家","blank.menu":"菜单","blank.lobbyHelp":"房主创建房间，玩家加入，裁判选择最毒舌的答案。","blank.msg.enterRoom":"缺少房间码","blank.msg.needPlayers":"至少需要 3 名玩家","blank.msg.cardPlayed":"已出牌","blank.msg.redrawUsed":"换牌已使用","blank.msg.linkCopied":"链接已复制","blank.tabHint":"这些标签只是打开对应区域——之后仍需点击下方按钮才能创建或加入。","blank.decks":"卡组（可多选）","blank.deckLang":"卡牌语言","blank.publicRoom":"公开（在游戏列表中显示）","blank.publicRooms.title":"公开游戏","blank.publicRooms.empty":"暂时没有公开房间。","blank.voice.label":"朗读","blank.voice.on":"关闭朗读","blank.voice.off":"开启朗读","blank.voice.settings":"语音朗读","blank.voice.readAloud":"朗读","blank.voice.select":"语音","blank.voice.volume":"音量","blank.voice.test":"测试","blank.voice.auto":"自动","blank.close":"关闭"};
  // Nachträge: fehlten (nur tr()-Fallback im Spiel, sonst überall deutsch)
  add["blank.adult.ask"] = "这些卡组包含露骨内容和黑色幽默，仅供成年人使用。你年满 18 岁了吗？";
  add["blank.adult.left"] = "未确认年龄就无法继续。";
  add["blank.adult.blocked"] = "此房间使用成人卡组。请确认你的年龄。";
  add["blank.confirmMenu"] = "返回主菜单？你将失去当前的对局。";
  add["blank.voice.aiNote"] = "🤖 语音播报由 AI 生成。";
  // 2026-11-11: Bühnen-Look (Zeitlimit, Avatar, Stempel, Podest)
  add["blank.timer"] = "每轮时间限制";
  add["blank.timer.off"] = "关闭";
  add["blank.avatar"] = "你的头像";
  add["blank.stamp"] = "最毒舌答案！";
  add["blank.lastWin"] = "最后一张获胜卡";
  for (var k in add) slot.dict[k] = add[k];
})(typeof window !== "undefined" ? window : globalThis);
