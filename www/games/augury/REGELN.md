# Augury – Regelentscheidungen (Sonderfälle)

Grundlage: traditionelles, gemeinfreies Stichspiel mit Vorhersage. Umgesetzt in `logic.js`,
getestet in `tests/logic.test.mjs` (`node --test tests/logic.test.mjs`).

- **Nur Omen im Stich (ohne Nebel/Seher/Zahl):** das erste Omen gewinnt – irgendwer muss den Stich
  nehmen, und so gilt dieselbe Regel wie bei „nur Nebel“. Kommt nur mit ≤ 4 Spielern vor.
- **Nebel + Omen ohne Zahlenkarte:** der erste Nebel gewinnt (Omen „verliert“ immer vor dem Nebel).
- **Mehrere Omen in einem Stich:** jede Person darf ihr eigenes Omen nutzen; die Änderungen sind
  unabhängig voneinander und werden sofort nach dem jeweiligen Ausspielen gewählt (vor dem nächsten Zug).
- **Mehrere Omen in einer Runde (eine Person):** jedes Omen erlaubt erneut ±1 – „einmalig“ gilt je Omen.
- **Omen erzwingt eine Änderung (Nutzervorgabe 2026-10-26):** wer ein Omen spielt, MUSS die Vorhersage ändern,
  „bleiben“ wird nicht angeboten. Nur wenn keine Änderung erlaubt ist (z. B. 1 Karte, alle 0 angesagt), bleibt sie.
- **Vorhersage unter 0 / über Kartenzahl durch ein Omen:** nicht erlaubt, die Option wird nicht
  angeboten. Begründung: eine negative Vorhersage ist sinnlos.
- **Summenregel auch beim Omen (Nutzervorgabe 2026-10-26):** nach einer Omen-Änderung darf die Summe aller
  Vorhersagen nicht der Kartenzahl entsprechen (wie nach dem Ansagen). Wäre +1 deshalb verboten, darf die
  Person stattdessen +2 wählen; ebenso −2 statt −1 (jeweils nur, wenn 0 … Kartenzahl eingehalten wird).
  Der Notfall „bleiben“ ist regelkonform – die Summe ist nach dem Ansagen schon ungleich der Kartenzahl.
- **Bonus +5 (0 angesagt, 0 Stiche, ab 5 Karten):** nur, wenn ursprünglich 0 angesagt wurde UND am Ende
  0 steht. Wer per Omen auf 0 dreht, bekommt keinen Bonus (sonst wäre das Omen ein Bonus-Generator).
- **Sonderkarte als oberste Stapelkarte:** kein Trumpf (Regel 2); die Karte bleibt sichtbar neben dem Stapel.
- **Stichfarbe nach Sonderkarten:** erst die erste Zahlenkarte setzt die Farbe; bis dahin darf alles gespielt
  werden. Ein Seher vorweg gewinnt trotzdem.
- **Gleichstand am Ende:** geteilter Sieg.
- **Spieler fehlen (< 3):** werden beim Start mit KI aufgefüllt; mehr als 6 Menschen → die ersten 6 spielen.
- **Abwesende (Verbindung weg > 8 s):** der Host lässt die KI für sie spielen, bis sie zurück sind.
