/* Hellhound — Kartenmechanik (sprachneutral).
 *
 * Texte (Namen, Beschreibungen) stehen getrennt je Sprache in cards/<lang>.js
 * unter derselben id. Jede Karte gibt es genau EINMAL (Nutzerwunsch: wie im
 * Original 210 verschiedene Spielkarten, 3 Phasen × 70, plus 10 Hunde).
 * Prüfen mit: node tools/check-cards.js
 *
 * Werte-Felder: glut (Temperament), biss (Zerstörung), stur (Sturkopf),
 * rudel (Bindung). + = höllisch, − = brav. Eine Dressur überdeckt nur die
 * Felder, die sie nennt; Phasenwert = Summe der sichtbaren Felder, höchster
 * Gesamtwert gewinnt.
 *
 * Typen: "dressur" (v: Werte), "trick" (fx: Effekt), "knurren" (fx: Abwehr).
 * Abwehr-Ziele (on): "any" | "trick" | "dressur" | "knurren" | "dressurMine"
 * (Dressur auf den eigenen Hund) | "foreign" (Karte trifft fremden Hund) |
 * "mine" (Karte trifft den eigenen Hund).
 */
(function (root) {
  "use strict";

  var hounds = [
    { id: "h01", color: "#ff5a1f" }, // Lava-Dackel
    { id: "h02", color: "#3b2f4a" }, // Schatten-Dobermann
    { id: "h03", color: "#d9c43a" }, // Schwefel-Mops
    { id: "h04", color: "#b0302a" }, // Zerberus-Pudel
    { id: "h05", color: "#ff9a3c" }, // Glut-Husky
    { id: "h06", color: "#8d8a86" }, // Aschen-Windhund
    { id: "h07", color: "#6b5b55" }, // Rauch-Bernhardiner
    { id: "h08", color: "#ffd166" }, // Funken-Terrier
    { id: "h09", color: "#e8e1d4" }, // Knochen-Bulldogge
    { id: "h10", color: "#5fd3c4" }  // Irrlicht-Spitz
  ];

  var cards = [
    // ===== Phase 1: Welpe — Dressur (42) =====
    // höllisch
    { id: "w01", phase: 1, type: "dressur", v: { glut: 3 } },
    { id: "w02", phase: 1, type: "dressur", v: { biss: 3, stur: 1 } },
    { id: "w03", phase: 1, type: "dressur", v: { biss: 2, rudel: 1 } },
    { id: "w04", phase: 1, type: "dressur", v: { glut: 1, rudel: 2 } },
    { id: "w05", phase: 1, type: "dressur", v: { biss: 2 } },
    { id: "w06", phase: 1, type: "dressur", v: { stur: 3 } },
    { id: "w07", phase: 1, type: "dressur", v: { glut: 2, stur: 1 } },
    { id: "w08", phase: 1, type: "dressur", v: { rudel: 3 } },
    { id: "w09", phase: 1, type: "dressur", v: { glut: 1, biss: 1 } },
    { id: "w10", phase: 1, type: "dressur", v: { stur: 2 } },
    { id: "w11", phase: 1, type: "dressur", v: { stur: 2, rudel: 1 } },
    { id: "w12", phase: 1, type: "dressur", v: { glut: 2 } },
    { id: "w13", phase: 1, type: "dressur", v: { biss: 1, rudel: 2 } },
    { id: "w14", phase: 1, type: "dressur", v: { biss: 1 } },
    { id: "w15", phase: 1, type: "dressur", v: { glut: 1, rudel: 1 } },
    { id: "w16", phase: 1, type: "dressur", v: { biss: 2, stur: 2 } },
    // brav
    { id: "w17", phase: 1, type: "dressur", v: { stur: -2, rudel: -1 } },
    { id: "w18", phase: 1, type: "dressur", v: { glut: -2 } },
    { id: "w19", phase: 1, type: "dressur", v: { biss: -1, rudel: -2 } },
    { id: "w20", phase: 1, type: "dressur", v: { glut: -1, biss: -1 } },
    { id: "w21", phase: 1, type: "dressur", v: { stur: -3 } },
    { id: "w22", phase: 1, type: "dressur", v: { rudel: -3 } },
    { id: "w23", phase: 1, type: "dressur", v: { biss: -2 } },
    { id: "w24", phase: 1, type: "dressur", v: { glut: -3 } },
    { id: "w25", phase: 1, type: "dressur", v: { stur: -1 } },
    { id: "w26", phase: 1, type: "dressur", v: { glut: -1, rudel: -2 } },
    { id: "w27", phase: 1, type: "dressur", v: { biss: -3 } },
    { id: "w28", phase: 1, type: "dressur", v: { glut: -1, stur: -1 } },
    { id: "w29", phase: 1, type: "dressur", v: { biss: -2, rudel: -1 } },
    { id: "w30", phase: 1, type: "dressur", v: { glut: -2, stur: -2 } },
    { id: "w31", phase: 1, type: "dressur", v: { biss: -1, stur: -1 } },
    { id: "w32", phase: 1, type: "dressur", v: { rudel: -1 } },
    // gemischt
    { id: "w33", phase: 1, type: "dressur", v: { biss: 2, stur: -1 } },
    { id: "w34", phase: 1, type: "dressur", v: { glut: 2, stur: -2 } },
    { id: "w35", phase: 1, type: "dressur", v: { biss: 2, rudel: -2 } },
    { id: "w36", phase: 1, type: "dressur", v: { glut: 3, rudel: -2 } },
    { id: "w37", phase: 1, type: "dressur", v: { biss: -1, rudel: 2 } },
    { id: "w38", phase: 1, type: "dressur", v: { glut: 1, stur: -1 } },
    { id: "w39", phase: 1, type: "dressur", v: { glut: -2, rudel: 1 } },
    { id: "w40", phase: 1, type: "dressur", v: { stur: -2, rudel: 2 } },
    { id: "w41", phase: 1, type: "dressur", v: { biss: 3, stur: -2 } },
    { id: "w42", phase: 1, type: "dressur", v: { glut: 0, biss: 0 } },

    // ===== Phase 1: Welpe — Trick (16) =====
    { id: "w43", phase: 1, type: "trick", fx: { k: "draw2keep1" } },
    { id: "w44", phase: 1, type: "trick", fx: { k: "removeTop" } },
    { id: "w45", phase: 1, type: "trick", fx: { k: "swapRandom" } },
    { id: "w46", phase: 1, type: "trick", fx: { k: "passLeft" } },
    { id: "w47", phase: 1, type: "trick", fx: { k: "extraDressur" } },
    { id: "w48", phase: 1, type: "trick", fx: { k: "newRoundCard" } },
    { id: "w49", phase: 1, type: "trick", fx: { k: "peekTake" } },
    { id: "w50", phase: 1, type: "trick", fx: { k: "protect" } },
    { id: "w51", phase: 1, type: "trick", fx: { k: "swapTops" } },
    { id: "w52", phase: 1, type: "trick", fx: { k: "othersDiscard" } },
    { id: "w53", phase: 1, type: "trick", fx: { k: "flipField" } },
    { id: "w54", phase: 1, type: "trick", fx: { k: "skipNext" } },
    { id: "w55", phase: 1, type: "trick", fx: { k: "reverse" } },
    { id: "w56", phase: 1, type: "trick", fx: { k: "moveOwnTop" } },
    { id: "w57", phase: 1, type: "trick", fx: { k: "fromDiscard" } },
    { id: "w58", phase: 1, type: "trick", fx: { k: "demandCard" } },

    // ===== Phase 1: Welpe — Knurren (12) =====
    { id: "w59", phase: 1, type: "knurren", fx: { k: "cancel", on: "any" } },
    { id: "w60", phase: 1, type: "knurren", fx: { k: "cancelDiscard", on: "any" } },
    { id: "w61", phase: 1, type: "knurren", fx: { k: "cancelDraw", on: "any" } },
    { id: "w62", phase: 1, type: "knurren", fx: { k: "cancelSteal", on: "any" } },
    { id: "w63", phase: 1, type: "knurren", fx: { k: "cancelSteal", on: "dressur" } },
    { id: "w64", phase: 1, type: "knurren", fx: { k: "redirect", on: "dressur" } },
    { id: "w65", phase: 1, type: "knurren", fx: { k: "invert", on: "dressur" } },
    { id: "w66", phase: 1, type: "knurren", fx: { k: "cancelReplay", on: "dressur" } },
    { id: "w67", phase: 1, type: "knurren", fx: { k: "cancelDraw", on: "dressur" } },
    { id: "w68", phase: 1, type: "knurren", fx: { k: "cancel", on: "foreign" } },
    { id: "w69", phase: 1, type: "knurren", fx: { k: "halve", on: "dressur" } },
    { id: "w70", phase: 1, type: "knurren", fx: { k: "cancelSkip", on: "any" } },

    // ===== Phase 2: Junghund — Dressur (42), Trick (16), Knurren (12) =====
    { id: "j01", phase: 2, type: "dressur", v: { glut: 3, biss: 2 } },
    { id: "j02", phase: 2, type: "dressur", v: { stur: 3, rudel: 2 } },
    { id: "j03", phase: 2, type: "dressur", v: { biss: 3, rudel: 2 } },
    { id: "j04", phase: 2, type: "dressur", v: { glut: 2, stur: 2 } },
    { id: "j05", phase: 2, type: "dressur", v: { glut: 2, biss: 2, stur: 1 } },
    { id: "j06", phase: 2, type: "dressur", v: { biss: 2, stur: 3 } },
    { id: "j07", phase: 2, type: "dressur", v: { glut: 1, biss: 1, rudel: 3 } },
    { id: "j08", phase: 2, type: "dressur", v: { glut: 3, stur: 1, rudel: 1 } },
    { id: "j09", phase: 2, type: "dressur", v: { biss: 2, rudel: 2 } },
    { id: "j10", phase: 2, type: "dressur", v: { glut: 1, stur: 3 } },
    { id: "j11", phase: 2, type: "dressur", v: { glut: 1, biss: 3, rudel: 1 } },
    { id: "j12", phase: 2, type: "dressur", v: { stur: 2, rudel: 3 } },
    { id: "j13", phase: 2, type: "dressur", v: { glut: 3, stur: 2 } },
    { id: "j14", phase: 2, type: "dressur", v: { biss: 2, stur: 2, rudel: 1 } },
    { id: "j15", phase: 2, type: "dressur", v: { glut: 2, rudel: 3 } },
    { id: "j16", phase: 2, type: "dressur", v: { glut: 2, biss: 3 } },
    { id: "j17", phase: 2, type: "dressur", v: { stur: -3, rudel: -2 } },
    { id: "j18", phase: 2, type: "dressur", v: { glut: -3, biss: -2 } },
    { id: "j19", phase: 2, type: "dressur", v: { biss: -3, rudel: -2 } },
    { id: "j20", phase: 2, type: "dressur", v: { glut: -2, stur: -3 } },
    { id: "j21", phase: 2, type: "dressur", v: { glut: -2, biss: -2, rudel: -1 } },
    { id: "j22", phase: 2, type: "dressur", v: { stur: -2, rudel: -3 } },
    { id: "j23", phase: 2, type: "dressur", v: { glut: -3, rudel: -1 } },
    { id: "j24", phase: 2, type: "dressur", v: { biss: -3, stur: -1 } },
    { id: "j25", phase: 2, type: "dressur", v: { glut: -2, biss: -1, stur: -2 } },
    { id: "j26", phase: 2, type: "dressur", v: { biss: -2, stur: -3 } },
    { id: "j27", phase: 2, type: "dressur", v: { glut: -1, rudel: -3 } },
    { id: "j28", phase: 2, type: "dressur", v: { biss: -2, stur: -2 } },
    { id: "j29", phase: 2, type: "dressur", v: { glut: -3, stur: -2 } },
    { id: "j30", phase: 2, type: "dressur", v: { glut: -1, biss: -3, rudel: -1 } },
    { id: "j31", phase: 2, type: "dressur", v: { glut: -1, stur: -3, rudel: -1 } },
    { id: "j32", phase: 2, type: "dressur", v: { biss: -1, stur: -1, rudel: -2 } },
    { id: "j33", phase: 2, type: "dressur", v: { glut: 3, stur: -3 } },
    { id: "j34", phase: 2, type: "dressur", v: { biss: 3, stur: -3 } },
    { id: "j35", phase: 2, type: "dressur", v: { biss: -2, rudel: 3 } },
    { id: "j36", phase: 2, type: "dressur", v: { glut: -3, biss: 3 } },
    { id: "j37", phase: 2, type: "dressur", v: { glut: -2, stur: 3 } },
    { id: "j38", phase: 2, type: "dressur", v: { stur: 2, rudel: -3 } },
    { id: "j39", phase: 2, type: "dressur", v: { glut: 2, biss: -2, stur: -1 } },
    { id: "j40", phase: 2, type: "dressur", v: { glut: -2, biss: 2, rudel: 2 } },
    { id: "j41", phase: 2, type: "dressur", v: { stur: -3, rudel: 3 } },
    { id: "j42", phase: 2, type: "dressur", v: { glut: 0, stur: 0, rudel: 0 } },
    { id: "j43", phase: 2, type: "trick", fx: { k: "draw3discard1" } },
    { id: "j44", phase: 2, type: "trick", fx: { k: "removeTop", n: 2 } },
    { id: "j45", phase: 2, type: "trick", fx: { k: "stealRandom" } },
    { id: "j46", phase: 2, type: "trick", fx: { k: "passRight", n: 2 } },
    { id: "j47", phase: 2, type: "trick", fx: { k: "extraDressur", n: 2 } },
    { id: "j48", phase: 2, type: "trick", fx: { k: "takeRoundCard" } },
    { id: "j49", phase: 2, type: "trick", fx: { k: "peekSwap", n: 2 } },
    { id: "j50", phase: 2, type: "trick", fx: { k: "unstoppable" } },
    { id: "j51", phase: 2, type: "trick", fx: { k: "moveAnyTop" } },
    { id: "j52", phase: 2, type: "trick", fx: { k: "othersDiscardChoice" } },
    { id: "j53", phase: 2, type: "trick", fx: { k: "flipField", n: 2 } },
    { id: "j54", phase: 2, type: "trick", fx: { k: "skipChosen" } },
    { id: "j55", phase: 2, type: "trick", fx: { k: "extraTurn" } },
    { id: "j56", phase: 2, type: "trick", fx: { k: "moveOwnAny" } },
    { id: "j57", phase: 2, type: "trick", fx: { k: "fromDiscardChoice" } },
    { id: "j58", phase: 2, type: "trick", fx: { k: "begAll" } },
    { id: "j59", phase: 2, type: "knurren", fx: { k: "cancelDiscard", n: 2, on: "any" } },
    { id: "j60", phase: 2, type: "knurren", fx: { k: "cancelDraw", on: "any" } },
    { id: "j61", phase: 2, type: "knurren", fx: { k: "cancelSteal", on: "any" } },
    { id: "j62", phase: 2, type: "knurren", fx: { k: "redirect", on: "trick" } },
    { id: "j63", phase: 2, type: "knurren", fx: { k: "reflect", on: "dressurMine" } },
    { id: "j64", phase: 2, type: "knurren", fx: { k: "double", on: "dressur" } },
    { id: "j65", phase: 2, type: "knurren", fx: { k: "cancelProtect", on: "dressur" } },
    { id: "j66", phase: 2, type: "knurren", fx: { k: "cancelSwapHands", on: "any" } },
    { id: "j67", phase: 2, type: "knurren", fx: { k: "cancelDiscard", on: "any" } },
    { id: "j68", phase: 2, type: "knurren", fx: { k: "cancelDraw", n: 2, on: "mine" } },
    { id: "j69", phase: 2, type: "knurren", fx: { k: "cancelSkip", on: "any" } },
    { id: "j70", phase: 2, type: "knurren", fx: { k: "copy", on: "trick" } },

    // ===== Phase 3: Höllenhund — Dressur (42), Trick (16), Knurren (12) =====
    { id: "x01", phase: 3, type: "dressur", v: { glut: 4, biss: 3 } },
    { id: "x02", phase: 3, type: "dressur", v: { biss: 4, stur: 3 } },
    { id: "x03", phase: 3, type: "dressur", v: { stur: 4, rudel: 3 } },
    { id: "x04", phase: 3, type: "dressur", v: { glut: 3, biss: 3, stur: 2 } },
    { id: "x05", phase: 3, type: "dressur", v: { glut: 3, rudel: 4 } },
    { id: "x06", phase: 3, type: "dressur", v: { glut: 1, biss: 3, rudel: 3 } },
    { id: "x07", phase: 3, type: "dressur", v: { glut: 4, stur: 2 } },
    { id: "x08", phase: 3, type: "dressur", v: { biss: 4, rudel: 2 } },
    { id: "x09", phase: 3, type: "dressur", v: { glut: 2, biss: 2, stur: 3 } },
    { id: "x10", phase: 3, type: "dressur", v: { glut: 1, stur: 1, rudel: 4 } },
    { id: "x11", phase: 3, type: "dressur", v: { biss: 3, stur: 4 } },
    { id: "x12", phase: 3, type: "dressur", v: { glut: 3, biss: 4, rudel: 1 } },
    { id: "x13", phase: 3, type: "dressur", v: { glut: 2, stur: 3, rudel: 3 } },
    { id: "x14", phase: 3, type: "dressur", v: { biss: 2, stur: 2, rudel: 4 } },
    { id: "x15", phase: 3, type: "dressur", v: { glut: 4, biss: 2, stur: 2 } },
    { id: "x16", phase: 3, type: "dressur", v: { glut: 3, biss: 3, stur: 3, rudel: 3 } },
    { id: "x17", phase: 3, type: "dressur", v: { glut: -4, biss: -3 } },
    { id: "x18", phase: 3, type: "dressur", v: { stur: -4, rudel: -3 } },
    { id: "x19", phase: 3, type: "dressur", v: { biss: -4, rudel: -2 } },
    { id: "x20", phase: 3, type: "dressur", v: { glut: -3, stur: -4 } },
    { id: "x21", phase: 3, type: "dressur", v: { glut: -3, biss: -3, rudel: -2 } },
    { id: "x22", phase: 3, type: "dressur", v: { glut: -1, biss: -3, stur: -3 } },
    { id: "x23", phase: 3, type: "dressur", v: { glut: -2, rudel: -4 } },
    { id: "x24", phase: 3, type: "dressur", v: { stur: -3, rudel: -4 } },
    { id: "x25", phase: 3, type: "dressur", v: { glut: -4, biss: -1, rudel: -2 } },
    { id: "x26", phase: 3, type: "dressur", v: { glut: -2, biss: -4, stur: -2 } },
    { id: "x27", phase: 3, type: "dressur", v: { glut: -2, biss: -2, stur: -2, rudel: -2 } },
    { id: "x28", phase: 3, type: "dressur", v: { glut: -1, biss: -1, stur: -4 } },
    { id: "x29", phase: 3, type: "dressur", v: { biss: -3, rudel: -3 } },
    { id: "x30", phase: 3, type: "dressur", v: { glut: -4, stur: -1 } },
    { id: "x31", phase: 3, type: "dressur", v: { biss: -3, stur: -1, rudel: -3 } },
    { id: "x32", phase: 3, type: "dressur", v: { glut: -3, stur: -2, rudel: -3 } },
    { id: "x33", phase: 3, type: "dressur", v: { glut: 4, stur: -4 } },
    { id: "x34", phase: 3, type: "dressur", v: { biss: 4, rudel: -4 } },
    { id: "x35", phase: 3, type: "dressur", v: { biss: -4, stur: 4 } },
    { id: "x36", phase: 3, type: "dressur", v: { glut: -4, rudel: 4 } },
    { id: "x37", phase: 3, type: "dressur", v: { glut: 3, biss: -3, rudel: 2 } },
    { id: "x38", phase: 3, type: "dressur", v: { biss: 2, stur: 3, rudel: -3 } },
    { id: "x39", phase: 3, type: "dressur", v: { glut: -3, biss: 4, stur: -2 } },
    { id: "x40", phase: 3, type: "dressur", v: { glut: 2, stur: -4, rudel: 3 } },
    { id: "x41", phase: 3, type: "dressur", v: { biss: -2, stur: 4, rudel: -2 } },
    { id: "x42", phase: 3, type: "dressur", v: { glut: 0, biss: 0, stur: 0, rudel: 0 } },
    { id: "x43", phase: 3, type: "trick", fx: { k: "removeTop", n: 3 } },
    { id: "x44", phase: 3, type: "trick", fx: { k: "removeTopAll" } },
    { id: "x45", phase: 3, type: "trick", fx: { k: "stealRandom", n: 2 } },
    { id: "x46", phase: 3, type: "trick", fx: { k: "passLeft", n: 2 } },
    { id: "x47", phase: 3, type: "trick", fx: { k: "extraDressurOwn" } },
    { id: "x48", phase: 3, type: "trick", fx: { k: "swapHounds" } },
    { id: "x49", phase: 3, type: "trick", fx: { k: "peekAll" } },
    { id: "x50", phase: 3, type: "trick", fx: { k: "protectRound" } },
    { id: "x51", phase: 3, type: "trick", fx: { k: "stealTop" } },
    { id: "x52", phase: 3, type: "trick", fx: { k: "othersDiscard", n: 2 } },
    { id: "x53", phase: 3, type: "trick", fx: { k: "flipHound" } },
    { id: "x54", phase: 3, type: "trick", fx: { k: "noTricks" } },
    { id: "x55", phase: 3, type: "trick", fx: { k: "forcePlay" } },
    { id: "x56", phase: 3, type: "trick", fx: { k: "moveAnyTop", n: 2 } },
    { id: "x57", phase: 3, type: "trick", fx: { k: "fromDiscardChoice", n: 2 } },
    { id: "x58", phase: 3, type: "trick", fx: { k: "handReset" } },
    { id: "x59", phase: 3, type: "knurren", fx: { k: "cancelDiscard", n: 3, on: "any" } },
    { id: "x60", phase: 3, type: "knurren", fx: { k: "cancelSteal", on: "dressur" } },
    { id: "x61", phase: 3, type: "knurren", fx: { k: "reflect", on: "trick" } },
    { id: "x62", phase: 3, type: "knurren", fx: { k: "double", on: "dressurMine" } },
    { id: "x63", phase: 3, type: "knurren", fx: { k: "invert", on: "dressur" } },
    { id: "x64", phase: 3, type: "knurren", fx: { k: "cancelCounter", on: "any" } },
    { id: "x65", phase: 3, type: "knurren", fx: { k: "cancelFinal", on: "any" } },
    { id: "x66", phase: 3, type: "knurren", fx: { k: "redirect", on: "any" } },
    { id: "x67", phase: 3, type: "knurren", fx: { k: "cancelDraw", n: 2, on: "knurren" } },
    { id: "x68", phase: 3, type: "knurren", fx: { k: "cancelSkip", on: "any" } },
    { id: "x69", phase: 3, type: "knurren", fx: { k: "cancelRob", n: 2, on: "any" } },
    { id: "x70", phase: 3, type: "knurren", fx: { k: "cancelProtectTurn", on: "mine" } }
  ];

  var FIELDS = ["glut", "biss", "stur", "rudel"];
  var api = { FIELDS: FIELDS, hounds: hounds, cards: cards, byId: {} };
  cards.forEach(function (c) { api.byId[c.id] = c; });
  root.HH_CARDS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
