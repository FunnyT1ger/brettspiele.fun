/* blank-frech translations for "fr". Loaded after the shared assets/i18n/fr.js
   pack and merged into the same language slot. Edit "fr" strings for this game here. */
(function (g) {
  g.BFI18N_DATA = g.BFI18N_DATA || {};
  var slot = g.BFI18N_DATA["fr"] || (g.BFI18N_DATA["fr"] = { dict: {}, words: null });
  var add = {"blank.pageTitle":"Blanc & Insolent – brettspiele.fun","blank.subtitle":"Jeu de phrases à trous pour des réponses qu’il valait peut-être mieux taire.","blank.room":"Salle","blank.createRoom":"Créer une salle","blank.join":"Rejoindre","blank.name":"Nom","blank.yourName":"Votre nom","blank.roomCode":"Code de salle","blank.joinRoom":"Rejoindre la salle","blank.target":"Points cible (le premier à les atteindre gagne)","blank.roundLimit":"Limite de manches","blank.inviteLink":"Lien d’invitation","blank.copyLink":"Copier le lien","blank.startGame":"Démarrer","blank.players":"Joueurs","blank.menu":"Menu","blank.lobbyHelp":"L’hôte crée une salle, les invités rejoignent, le juge choisit la réponse la plus insolente.","blank.msg.enterRoom":"Code de salle manquant","blank.msg.needPlayers":"Au moins 3 joueurs, sinon c’est trop triste","blank.msg.cardPlayed":"Carte jouée","blank.msg.redrawUsed":"Échange déjà utilisé","blank.msg.linkCopied":"Lien copié","blank.tabHint":"Les onglets n'ouvrent que la section — cliquez ensuite sur le bouton ci-dessous pour créer ou rejoindre.","blank.decks":"Jeux de cartes (sélection multiple)","blank.deckLang":"Langue des cartes","blank.publicRoom":"Publique (visible dans le navigateur de jeux)","blank.publicRooms.title":"Parties publiques","blank.publicRooms.empty":"Aucune salle publique pour le moment.","blank.voice.label":"Lecture à voix haute","blank.voice.on":"Couper la lecture","blank.voice.off":"Activer la lecture","blank.voice.settings":"Synthèse vocale","blank.voice.readAloud":"Lecture à voix haute","blank.voice.select":"Voix","blank.voice.volume":"Volume","blank.voice.test":"Tester","blank.voice.auto":"Automatique","blank.close":"Fermer"};
  // Nachträge: fehlten (nur tr()-Fallback im Spiel, sonst überall deutsch)
  add["blank.adult.ask"] = "Ces jeux de cartes contiennent des contenus osés et de l'humour noir et sont destinés aux adultes. As-tu au moins 18 ans ?";
  add["blank.adult.left"] = "Sans confirmation, impossible de continuer ici.";
  add["blank.adult.blocked"] = "Ce salon joue avec des jeux de cartes pour adultes. Merci de confirmer ton âge.";
  add["blank.confirmMenu"] = "Retour au menu principal ? La partie en cours sera perdue pour toi.";
  add["blank.voice.aiNote"] = "🤖 Les annonces vocales sont générées par IA.";
  // 2026-11-11: Bühnen-Look (Zeitlimit, Avatar, Stempel, Podest)
  add["blank.timer"] = "Temps limite par manche";
  add["blank.timer.off"] = "Désactivé";
  add["blank.avatar"] = "Ton avatar";
  add["blank.stamp"] = "La plus culottée !";
  add["blank.lastWin"] = "Dernière carte gagnante";
  for (var k in add) slot.dict[k] = add[k];
})(typeof window !== "undefined" ? window : globalThis);
