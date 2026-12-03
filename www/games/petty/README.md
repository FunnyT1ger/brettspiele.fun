# Petty

Gemeines Partyspiel für 3–5 Spieler (10–15 min) auf brettspiele.fun. Ziel: die
Mitspieler gekonnt ärgern und **als Erster die eigene Hand leeren** – wer keine
Karten mehr hat, gewinnt. Es gibt keine Chips; „Strafe" heißt immer: Karten ziehen.
Mischt Abstimmung, „Take That" und Schnick-Schnack-Schnuck-**Brunnen**.

## Architektur

Regelwerk und Oberfläche sind strikt getrennt. Die Engine ist reines, testbares
JavaScript ohne DOM/Netz:

| Datei | Inhalt |
|---|---|
| `cards.js` | Kartendaten (`PettyCards`): Ärger-Karten, Duellsymbole, Fragen-IDs, Deck-Rezept |
| `rules.js` | Zustandsmaschine (`PettyRules`): `startState`, `reduce`, `sichtFuer`, Seeded RNG |
| `bots.js` | Bots (`PettyBots.botZug`) für Testen und leere Plätze |
| `glue.js` | Oberfläche: BFRaum, Rendering, Eingaben, Bot-Treiber, **Sound-Hooks** |
| `render3d.js` | 3D-Tisch (three.js r164 über `assets/tisch3d/`) |
| `tests/run.js` | Unit-Tests (reines Node) |

**`game.js` wird generiert** (`node tools/build.js` = cards + rules + bots + glue),
weil der Testing-Server pro Spiel nur die ursprünglichen Dateinamen ausliefert.
Nach Änderungen an den Quellen immer neu bauen.

### Mehrspieler (host-autoritativ)
Kommt komplett aus dem geteilten Paket `assets/menu/raum.js` (BFRaum): Lobby,
6-stelliger Raumcode, Einladungslink, Wiederverbinden, Host-Weitergabe. Der Host
hält den Stand und wendet Züge mit `reduce()` an; Gäste schicken nur Züge.
Verdeckte Infos liegen technisch im Broadcast, werden aber clientseitig mit
`sichtFuer()` vor dem Rendern entfernt (gleiche Grenze wie bei Texas Hold'em —
echte server-seitige Geheimhaltung ist in diesem Framework nicht möglich).

## Entwickeln & Testen

```sh
node tests/run.js      # Regel-Tests (59 Assertions) + Bot-Rauchtest
node tools/build.js    # game.js aus den Quellen bauen
brettspiele-test petty # Syntax/JSON/HTML/i18n + Browserlauf + Site-Knopf-Prüfung
```

## Balance leicht ändern
Alle Stellschrauben stehen in `cards.js`:
- `REZEPT.startHand` — Starthand (es wird NICHT aufgefüllt; leere Hand = Sieg).
- `REZEPT.opferDeckel` — max. Strafkarten, die eine Karte gegen das Opfer ziehen lässt (×2-Deckel).
- `REZEPT.opferAnte` — Strafkarten, die das Opfer beim Opferwerden zieht. **Standard 0**: ein Ante
  füllt reihum alle Hände nach und verhindert das Leeren (⌀38 statt ⌀15 Runden). > 0 nur bei Bedarf.
- `REZEPT.rundenDeckel` — Sicherung gegen Endlospartien (Standard 40): danach gewinnt, wer die
  wenigsten Karten hat.
- `REZEPT.duellProSymbol`, `aergerNormal`, `aergerSelten` — Deck-Zusammenstellung.
- Ärger-Karten: Array `AERGER` (Effekttyp + Parameter). Texte: `i18n/<lang>.js`
  (`petty.card.<id>.name/.desc`). Fragen: `petty.frage.q01…q36`.

## Ausgelegte Regel-Lücken (Entscheidungen beim Bauen)
- **Duell nur mit zwei bewaffneten Spielern.** Fehlt dem Angreifer oder Ziel eine
  (erlaubte) Duellkarte, wird kein Duell angeboten; das Ziel kann dann nur hinnehmen
  (oder Rückspiegel). Beim Stichentscheid-Duell verliert, wer keine Duellkarte hat.
- **Dauer-Gleichstand:** Haben beide nur dasselbe einzige Symbol, entscheidet nach
  5 Unentschieden ein Münzwurf.
- **Rückspiegel** lenkt den Angriff mit vertauschten Rollen auf den Angreifer; bei
  „Reichster"-Karten (Steuerprüfung) ist das grob (Zahler/Empfänger getauscht).
- **Schiedsrichter** wirkt automatisch beim nächsten Gleichstand des Besitzers.
- **Gezinkte Hand** erzwingt, dass das Ziel im nächsten Duell offen und zuerst wählt;
  danach ist „Ohne Brunnen" gesperrt.
- **Wahlfälschung** wählt die zwei zu tauschenden Spieler schon beim Ausspielen.

## Lizenz
Erbt den Site-Default (`games/LICENSE`), Namensnennung über `game.json` → `license.holder`.
