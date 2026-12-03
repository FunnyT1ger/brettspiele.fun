/* blank-frech translations for "ru". Loaded after the shared assets/i18n/ru.js
   pack and merged into the same language slot. Edit "ru" strings for this game here. */
(function (g) {
  g.BFI18N_DATA = g.BFI18N_DATA || {};
  var slot = g.BFI18N_DATA["ru"] || (g.BFI18N_DATA["ru"] = { dict: {}, words: null });
  var add = {"blank.pageTitle":"Пробел и дерзость – brettspiele.fun","blank.subtitle":"Игра с пропусками для ответов, которые, возможно, лучше было не произносить.","blank.room":"Комната","blank.createRoom":"Создать комнату","blank.join":"Войти","blank.name":"Имя","blank.yourName":"Ваше имя","blank.roomCode":"Код комнаты","blank.joinRoom":"Войти","blank.target":"Целевые очки (побеждает первым набравший)","blank.roundLimit":"Лимит раундов","blank.inviteLink":"Ссылка","blank.copyLink":"Копировать","blank.startGame":"Начать","blank.players":"Игроки","blank.menu":"Меню","blank.lobbyHelp":"Ведущий создаёт комнату, гости входят, судья выбирает самый дерзкий ответ.","blank.msg.enterRoom":"Нужен код комнаты","blank.msg.needPlayers":"Нужно хотя бы 3 игрока","blank.msg.cardPlayed":"Карта сыграна","blank.msg.redrawUsed":"Обмен уже использован","blank.msg.linkCopied":"Ссылка скопирована","blank.tabHint":"Вкладки лишь открывают раздел — затем нажмите кнопку ниже, чтобы создать или присоединиться.","blank.decks":"Наборы карт (множественный выбор)","blank.deckLang":"Язык карт","blank.publicRoom":"Публичная (видна в каталоге игр)","blank.publicRooms.title":"Публичные игры","blank.publicRooms.empty":"Сейчас нет публичных комнат.","blank.voice.label":"Озвучивание","blank.voice.on":"Выключить озвучивание","blank.voice.off":"Включить озвучивание","blank.voice.settings":"Озвучивание","blank.voice.readAloud":"Читать вслух","blank.voice.select":"Голос","blank.voice.volume":"Громкость","blank.voice.test":"Проверить","blank.voice.auto":"Автоматически","blank.close":"Закрыть"};
  // Nachträge: fehlten (nur tr()-Fallback im Spiel, sonst überall deutsch)
  add["blank.adult.ask"] = "Эти наборы карт содержат пикантный контент и чёрный юмор и предназначены для взрослых. Тебе есть 18 лет?";
  add["blank.adult.left"] = "Без подтверждения продолжить нельзя.";
  add["blank.adult.blocked"] = "В этой комнате играют наборами для взрослых. Пожалуйста, подтверди свой возраст.";
  add["blank.confirmMenu"] = "Вернуться в главное меню? Текущая партия для тебя будет потеряна.";
  add["blank.voice.aiNote"] = "🤖 Голосовые объявления созданы ИИ.";
  // 2026-11-11: Bühnen-Look (Zeitlimit, Avatar, Stempel, Podest)
  add["blank.timer"] = "Лимит времени на раунд";
  add["blank.timer.off"] = "Выкл.";
  add["blank.avatar"] = "Твой аватар";
  add["blank.stamp"] = "Самый дерзкий ответ!";
  add["blank.lastWin"] = "Последняя победная карта";
  for (var k in add) slot.dict[k] = add[k];
})(typeof window !== "undefined" ? window : globalThis);
