/* blank-frech translations for "en". Loaded after the shared assets/i18n/en.js
   pack and merged into the same language slot. Edit "en" strings for this game here. */
(function (g) {
  g.BFI18N_DATA = g.BFI18N_DATA || {};
  var slot = g.BFI18N_DATA["en"] || (g.BFI18N_DATA["en"] = { dict: {}, words: null });
  var add = {"blank.pageTitle":"Blank & Cheeky – brettspiele.fun","blank.subtitle":"A fill-in-the-blank party game for answers that maybe should have stayed unsaid.","blank.room":"Room","blank.createRoom":"Create room","blank.join":"Join","blank.name":"Name","blank.yourName":"Your name","blank.roomCode":"Room code","blank.joinRoom":"Join room","blank.target":"Target points (first to reach them wins)","blank.tabHint":"The tabs only open the section — then tap the “Create room” / “Join room” button below.","blank.decks":"Card sets (multi-select)","blank.roundLimit":"Round limit","blank.inviteLink":"Invite link","blank.copyLink":"Copy link","blank.startGame":"Start game","blank.players":"Players","blank.menu":"Menu","blank.lobbyHelp":"Host creates a room, guests join, the judge picks the cheekiest answer.","blank.msg.enterRoom":"Room code missing","blank.msg.needPlayers":"At least 3 players, otherwise it gets too sad","blank.msg.cardPlayed":"Card played","blank.msg.redrawUsed":"Redraw already used","blank.msg.linkCopied":"Link copied","blank.publicRoom":"Public (listed in the game browser)","blank.publicRooms.title":"Public games","blank.publicRooms.empty":"No public rooms right now.","blank.deckLang":"Card language","blank.voice.label":"Narration","blank.voice.on":"Turn narration off","blank.voice.off":"Turn narration on","blank.voice.settings":"Text-to-speech","blank.voice.readAloud":"Read aloud","blank.voice.select":"Voice","blank.voice.volume":"Volume","blank.voice.test":"Test","blank.voice.auto":"Automatic","blank.close":"Close"};
  // Nachträge: fehlten (nur tr()-Fallback im Spiel, sonst überall deutsch)
  add["blank.adult.ask"] = "These card sets contain risqué content and dark humour and are intended for adults. Are you at least 18 years old?";
  add["blank.adult.left"] = "Without confirmation you can't continue here.";
  add["blank.adult.blocked"] = "This room plays with adult card sets. Please confirm your age.";
  add["blank.confirmMenu"] = "Back to the main menu? You'll lose the current game.";
  add["blank.voice.aiNote"] = "🤖 The voice announcements are AI-generated.";
  // 2026-11-11: Bühnen-Look (Zeitlimit, Avatar, Stempel, Podest)
  add["blank.timer"] = "Time limit per round";
  add["blank.timer.off"] = "Off";
  add["blank.avatar"] = "Your avatar";
  add["blank.stamp"] = "Cheekiest answer!";
  add["blank.lastWin"] = "Last winning card";
  for (var k in add) slot.dict[k] = add[k];
})(typeof window !== "undefined" ? window : globalThis);
