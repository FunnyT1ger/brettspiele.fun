/* blank-frech translations for "es". Loaded after the shared assets/i18n/es.js
   pack and merged into the same language slot. Edit "es" strings for this game here. */
(function (g) {
  g.BFI18N_DATA = g.BFI18N_DATA || {};
  var slot = g.BFI18N_DATA["es"] || (g.BFI18N_DATA["es"] = { dict: {}, words: null });
  var add = {"blank.pageTitle":"Blanco y descarado – brettspiele.fun","blank.subtitle":"Juego de frases para respuestas que quizá era mejor callar.","blank.room":"Sala","blank.createRoom":"Crear sala","blank.join":"Unirse","blank.name":"Nombre","blank.yourName":"Tu nombre","blank.roomCode":"Código","blank.joinRoom":"Unirse","blank.target":"Puntos objetivo (gana quien los alcance primero)","blank.roundLimit":"Límite de rondas","blank.inviteLink":"Enlace de invitación","blank.copyLink":"Copiar enlace","blank.startGame":"Iniciar","blank.players":"Jugadores","blank.menu":"Menú","blank.lobbyHelp":"El anfitrión crea una sala, los invitados entran y el juez elige la respuesta más descarada.","blank.msg.enterRoom":"Falta el código","blank.msg.needPlayers":"Al menos 3 jugadores, si no es demasiado triste","blank.msg.cardPlayed":"Carta jugada","blank.msg.redrawUsed":"Cambio ya usado","blank.msg.linkCopied":"Enlace copiado","blank.tabHint":"Las pestañas solo abren la sección: después pulsa el botón de abajo para crear o unirte.","blank.decks":"Mazos de cartas (selección múltiple)","blank.deckLang":"Idioma de las cartas","blank.publicRoom":"Pública (aparece en el navegador de juegos)","blank.publicRooms.title":"Partidas públicas","blank.publicRooms.empty":"No hay salas públicas ahora mismo.","blank.voice.label":"Narración","blank.voice.on":"Desactivar narración","blank.voice.off":"Activar narración","blank.voice.settings":"Síntesis de voz","blank.voice.readAloud":"Leer en voz alta","blank.voice.select":"Voz","blank.voice.volume":"Volumen","blank.voice.test":"Probar","blank.voice.auto":"Automática","blank.close":"Cerrar"};
  // Nachträge: fehlten (nur tr()-Fallback im Spiel, sonst überall deutsch)
  add["blank.adult.ask"] = "Estos mazos contienen contenido picante y humor negro y están destinados a adultos. ¿Tienes al menos 18 años?";
  add["blank.adult.left"] = "Sin confirmación no puedes continuar aquí.";
  add["blank.adult.blocked"] = "Esta sala juega con mazos para adultos. Por favor, confirma tu edad.";
  add["blank.confirmMenu"] = "¿Volver al menú principal? Perderás la partida actual.";
  add["blank.voice.aiNote"] = "🤖 Las locuciones están generadas por IA.";
  // 2026-11-11: Bühnen-Look (Zeitlimit, Avatar, Stempel, Podest)
  add["blank.timer"] = "Límite de tiempo por ronda";
  add["blank.timer.off"] = "Sin límite";
  add["blank.avatar"] = "Tu avatar";
  add["blank.stamp"] = "¡La más descarada!";
  add["blank.lastWin"] = "Última carta ganadora";
  for (var k in add) slot.dict[k] = add[k];
})(typeof window !== "undefined" ? window : globalThis);
