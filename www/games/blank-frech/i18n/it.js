/* blank-frech translations for "it". Loaded after the shared assets/i18n/it.js
   pack and merged into the same language slot. Edit "it" strings for this game here. */
(function (g) {
  g.BFI18N_DATA = g.BFI18N_DATA || {};
  var slot = g.BFI18N_DATA["it"] || (g.BFI18N_DATA["it"] = { dict: {}, words: null });
  var add = {"blank.pageTitle":"Bianco & sfacciato – brettspiele.fun","blank.subtitle":"Party game a frasi da completare per risposte che forse era meglio tacere.","blank.room":"Stanza","blank.createRoom":"Crea stanza","blank.join":"Entra","blank.name":"Nome","blank.yourName":"Il tuo nome","blank.roomCode":"Codice stanza","blank.joinRoom":"Entra","blank.target":"Punti obiettivo (vince chi li raggiunge per primo)","blank.roundLimit":"Limite round","blank.inviteLink":"Link invito","blank.copyLink":"Copia link","blank.startGame":"Avvia","blank.players":"Giocatori","blank.menu":"Menu","blank.lobbyHelp":"L’host crea una stanza, gli ospiti entrano e il giudice sceglie la risposta più sfacciata.","blank.msg.enterRoom":"Codice stanza mancante","blank.msg.needPlayers":"Servono almeno 3 giocatori","blank.msg.cardPlayed":"Carta giocata","blank.msg.redrawUsed":"Cambio già usato","blank.msg.linkCopied":"Link copiato","blank.tabHint":"Le schede aprono solo la sezione: poi tocca il pulsante qui sotto per creare o unirti.","blank.decks":"Set di carte (selezione multipla)","blank.deckLang":"Lingua delle carte","blank.publicRoom":"Pubblica (visibile nel catalogo dei giochi)","blank.publicRooms.title":"Partite pubbliche","blank.publicRooms.empty":"Nessuna stanza pubblica al momento.","blank.voice.label":"Lettura ad alta voce","blank.voice.on":"Disattiva lettura","blank.voice.off":"Attiva lettura","blank.voice.settings":"Sintesi vocale","blank.voice.readAloud":"Leggi ad alta voce","blank.voice.select":"Voce","blank.voice.volume":"Volume","blank.voice.test":"Prova","blank.voice.auto":"Automatica","blank.close":"Chiudi"};
  // Nachträge: fehlten (nur tr()-Fallback im Spiel, sonst überall deutsch)
  add["blank.adult.ask"] = "Questi mazzi contengono contenuti spinti e umorismo nero e sono destinati agli adulti. Hai almeno 18 anni?";
  add["blank.adult.left"] = "Senza conferma non puoi continuare qui.";
  add["blank.adult.blocked"] = "Questa stanza gioca con mazzi per adulti. Conferma la tua età.";
  add["blank.confirmMenu"] = "Tornare al menu principale? Perderai la partita in corso.";
  add["blank.voice.aiNote"] = "🤖 Gli annunci vocali sono generati dall’IA.";
  // 2026-11-11: Bühnen-Look (Zeitlimit, Avatar, Stempel, Podest)
  add["blank.timer"] = "Tempo limite per round";
  add["blank.timer.off"] = "Spento";
  add["blank.avatar"] = "Il tuo avatar";
  add["blank.stamp"] = "La più sfacciata!";
  add["blank.lastWin"] = "Ultima carta vincente";
  for (var k in add) slot.dict[k] = add[k];
})(typeof window !== "undefined" ? window : globalThis);
