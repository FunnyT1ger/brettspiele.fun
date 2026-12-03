/* blank-frech translations for "ja". Loaded after the shared assets/i18n/ja.js
   pack and merged into the same language slot. Edit "ja" strings for this game here. */
(function (g) {
  g.BFI18N_DATA = g.BFI18N_DATA || {};
  var slot = g.BFI18N_DATA["ja"] || (g.BFI18N_DATA["ja"] = { dict: {}, words: null });
  var add = {"blank.pageTitle":"空欄と毒舌 – brettspiele.fun","blank.subtitle":"言わない方がよかったかもしれない答えの空欄補完パーティーゲーム。","blank.room":"ルーム","blank.createRoom":"ルーム作成","blank.join":"参加","blank.name":"名前","blank.yourName":"あなたの名前","blank.roomCode":"ルームコード","blank.joinRoom":"ルームに参加","blank.target":"目標点（先に到達した人が勝ち）","blank.roundLimit":"ラウンド上限","blank.inviteLink":"招待リンク","blank.copyLink":"リンクをコピー","blank.startGame":"ゲーム開始","blank.players":"プレイヤー","blank.menu":"メニュー","blank.lobbyHelp":"ホストがルームを作り、参加者が入り、判定役が一番辛口な答えを選びます。","blank.msg.enterRoom":"ルームコードが必要です","blank.msg.needPlayers":"最低3人必要です","blank.msg.cardPlayed":"カードを出しました","blank.msg.redrawUsed":"交換は使用済みです","blank.msg.linkCopied":"リンクをコピーしました","blank.tabHint":"タブはセクションを開くだけです。作成／参加するには下のボタンを押してください。","blank.decks":"カードセット（複数選択可）","blank.deckLang":"カードの言語","blank.publicRoom":"公開（ゲーム一覧に表示）","blank.publicRooms.title":"公開ゲーム","blank.publicRooms.empty":"現在、公開ルームはありません。","blank.voice.label":"読み上げ","blank.voice.on":"読み上げをオフ","blank.voice.off":"読み上げをオン","blank.voice.settings":"読み上げ","blank.voice.readAloud":"読み上げる","blank.voice.select":"音声","blank.voice.volume":"音量","blank.voice.test":"テスト","blank.voice.auto":"自動","blank.close":"閉じる"};
  // Nachträge: fehlten (nur tr()-Fallback im Spiel, sonst überall deutsch)
  add["blank.adult.ask"] = "これらのカードセットは際どい内容やブラックユーモアを含み、大人向けです。あなたは18歳以上ですか？";
  add["blank.adult.left"] = "確認しないと、ここから先には進めません。";
  add["blank.adult.blocked"] = "このルームは大人向けカードセットでプレイします。年齢を確認してください。";
  add["blank.confirmMenu"] = "メインメニューに戻りますか？進行中のゲームは失われます。";
  add["blank.voice.aiNote"] = "🤖 音声アナウンスはAIで生成されています。";
  // 2026-11-11: Bühnen-Look (Zeitlimit, Avatar, Stempel, Podest)
  add["blank.timer"] = "1ラウンドの制限時間";
  add["blank.timer.off"] = "なし";
  add["blank.avatar"] = "あなたのアバター";
  add["blank.stamp"] = "一番きわどい答え！";
  add["blank.lastWin"] = "最後の勝利カード";
  for (var k in add) slot.dict[k] = add[k];
})(typeof window !== "undefined" ? window : globalThis);
