/* blank-frech translations for "de". Loaded after the shared assets/i18n/de.js
   pack and merged into the same language slot. Edit "de" strings for this game here. */
(function (g) {
  g.BFI18N_DATA = g.BFI18N_DATA || {};
  var slot = g.BFI18N_DATA["de"] || (g.BFI18N_DATA["de"] = { dict: {}, words: null });
  var add = {"blank.pageTitle":"Blank & Frech – brettspiele.fun","blank.subtitle":"Lückentext-Partyspiel für Antworten, die vielleicht besser ungesagt geblieben wären.","blank.room":"Raum","blank.createRoom":"Raum erstellen","blank.join":"Beitreten","blank.name":"Name","blank.yourName":"Dein Name","blank.roomCode":"Raumcode","blank.joinRoom":"Raum beitreten","blank.target":"Siegpunkte (erster mit so vielen Punkten gewinnt)","blank.tabHint":"Die Reiter öffnen nur den Bereich – danach unten noch auf den Button „Raum erstellen“ bzw. „Raum beitreten“ tippen.","blank.decks":"Kartensets (Mehrfachauswahl)","blank.roundLimit":"Rundenlimit","blank.inviteLink":"Einladungslink","blank.copyLink":"Link kopieren","blank.startGame":"Spiel starten","blank.players":"Spieler","blank.menu":"Menü","blank.lobbyHelp":"Host erstellt Raum, Gäste treten bei, der Judge wählt die frechste Antwort.","blank.msg.enterRoom":"Raumcode fehlt","blank.msg.needPlayers":"Mindestens 3 Spieler wären weniger traurig","blank.msg.cardPlayed":"Karte gelegt","blank.msg.redrawUsed":"Handtausch bereits verbraten","blank.msg.linkCopied":"Link kopiert","blank.publicRoom":"Öffentlich sichtbar (im Spiele-Browser gelistet)","blank.publicRooms.title":"Öffentliche Spiele","blank.publicRooms.empty":"Aktuell keine öffentlichen Räume.","blank.deckLang":"Kartensprache","blank.voice.label":"Vorlesen","blank.voice.on":"Vorlesen aus","blank.voice.off":"Vorlesen an","blank.voice.settings":"Sprachausgabe","blank.voice.readAloud":"Vorlesen","blank.voice.select":"Stimme","blank.voice.volume":"Lautstärke","blank.voice.test":"Testen","blank.voice.auto":"Automatisch","blank.close":"Schließen"};
  // Nachträge: fehlten (nur tr()-Fallback im Spiel, sonst überall deutsch)
  add["blank.adult.ask"] = "Diese Kartensets enthalten anzügliche Inhalte und schwarzen Humor und sind für Erwachsene bestimmt. Bist du mindestens 18 Jahre alt?";
  add["blank.adult.left"] = "Ohne Bestätigung geht es hier nicht weiter.";
  add["blank.adult.blocked"] = "Dieser Raum spielt mit Kartensets für Erwachsene. Bitte bestätige dein Alter.";
  add["blank.confirmMenu"] = "Zurück ins Hauptmenü? Die laufende Partie geht für dich verloren.";
  add["blank.voice.aiNote"] = "🤖 Die Sprachansagen sind KI-generiert.";
  // 2026-11-11: Bühnen-Look (Zeitlimit, Avatar, Stempel, Podest)
  add["blank.timer"] = "Zeitlimit pro Runde";
  add["blank.timer.off"] = "Aus";
  add["blank.avatar"] = "Dein Avatar";
  add["blank.stamp"] = "Frechste Antwort!";
  add["blank.lastWin"] = "Letzte Siegerkarte";
  for (var k in add) slot.dict[k] = add[k];
})(typeof window !== "undefined" ? window : globalThis);
