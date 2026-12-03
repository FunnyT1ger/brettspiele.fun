# Beitrags- und Lizenzbedingungen für Spiele — brettspiele.fun

Fassung vom 15. September 2026 (Kennung 2026-09-15)

Diese Bedingungen **ergänzen die Nutzungsbedingungen**
(<https://brettspiele.fun/nutzungsbedingungen/>). Sie regeln, was mit Spielen
geschieht, die im Code-Editor (`/code/`) angelegt und veröffentlicht werden:
Lizenzwahl, Namensnennung, Aufnahme in das öffentliche Quellcode-Repository,
Archivieren und Löschen. Alles andere — Anbieter, Konten, unzulässige
Nutzung, Meldungen, Haftung, Freistellung, Schlussbestimmungen — steht in den
Nutzungsbedingungen und gilt unverändert. Wo diese Bedingungen etwas
ausdrücklich abweichend regeln, gehen sie für Spiele aus dem Code-Editor vor.

---

## 1. Geltungsbereich

„Spiel" meint alles, was zu einem im Code-Editor angelegten Spielordner
gehört: Programmcode, Texte, Grafiken, Klänge, Kartendaten, Übersetzungen und
Konfiguration (einschließlich `game.json`).

Spiele aus dem **Spiele-Studio** sind nicht betroffen; für sie gilt allein
Abschnitt 4 der Nutzungsbedingungen. Sie werden nicht in das
Quellcode-Repository aufgenommen.

## 2. Rechte-Zusicherung und Fremdmaterial

Es gilt die Rechte-Zusicherung aus Abschnitt 4.2 der Nutzungsbedingungen. Sie
wird vor **jeder** Veröffentlichung („Deploy") ausdrücklich bestätigt;
Zeitpunkt und Fassung werden am Spiel festgehalten.

Zusätzlich sicherst du zu, dass mitgeliefertes **Fremdmaterial**
(Bibliotheken, Schriften, Grafiken, Klänge) unter einer Lizenz steht, die zu
der von dir gewählten Lizenz passt, und dass es im `license`-Block der
`game.json` unter `thirdParty` mit Name, Lizenz und Quelle angegeben ist. Unter
der Lizenz der Seite (Abschnitt 3.1) ist Material mit Einschränkungen wie
„nur nicht-kommerziell" oder „keine Bearbeitung" deshalb nicht zulässig.

## 3. Lizenzwahl

Beim Anlegen eines Spiels entscheidest du, unter welcher Lizenz es steht. Die
Wahl wird im `license`-Block der `game.json` gespeichert.

### 3.1 Dieselbe Lizenz wie die Seite

Wählst du **„Dieselbe Lizenz wie die Seite"** (`"inherit": true`,
`"contribute": true`), gilt:

- Du stellst den **Programmcode** deines Spiels unter die
  **GNU Affero General Public License, Version 3 oder später
  (AGPL-3.0-or-later)** und die **Inhalte** unter
  **Creative Commons Namensnennung – Weitergabe unter gleichen Bedingungen 4.0
  International (CC BY-SA 4.0)** — dieselben Lizenzen wie brettspiele.fun
  selbst. Diese Lizenzen gelten gegenüber **jedermann**, nicht nur gegenüber
  dem Anbieter.
- Der Anbieter darf dein Spiel in das **öffentliche Quellcode-Repository von
  brettspiele.fun** aufnehmen (derzeit
  <https://github.com/FunnyT1ger/brettspiele.fun>), es dort speichern,
  veröffentlichen und im Rahmen dieser Lizenzen weitergeben.
- **Dein Name wird veröffentlicht.** Genannt wird der Name, den du bei der
  Lizenzwahl als Namensnennung angegeben hast, zusammen mit dem Jahr, dem
  Titel des Spiels und dem Anzeigenamen deines Kontos — in der Datei
  `CONTRIBUTORS.md` des Repositorys, in der `game.json` des Spiels und im
  Lizenz-Hinweis, der im Spiel selbst angezeigt wird. Ohne Namensnennung ist
  diese Option nicht möglich.
- **Nur Spiele unter dieser Option werden in das Repository aufgenommen.**
- Die Lizenzen sind für bereits verbreitete Kopien **nicht widerruflich**.
  Wer eine Kopie unter AGPL-3.0 bzw. CC BY-SA 4.0 erhalten hat, darf sie
  weiter nach diesen Lizenzen nutzen — auch wenn du das Spiel später änderst,
  anders lizenzierst oder löschst.

Diese Option ist eine **freiwillige** Lizenzierung. Sie erweitert die
eng gefassten Nutzungsrechte aus Abschnitt 4.3 der Nutzungsbedingungen; die
dort genannten Ausschlüsse (etwa „keine Weitergabe an Dritte") gelten für so
lizenzierte Spiele im Umfang der gewählten Lizenzen nicht.

### 3.2 Eigene Lizenz

Wählst du **„Eigene Lizenz"** (`"inherit": false`), gilt:

- Das Spiel steht ausschließlich unter der von dir gewählten Lizenz; für
  deren Wirksamkeit und für die Rechte am Spiel bist du selbst verantwortlich.
- Das Spiel wird **nicht** in das Quellcode-Repository aufgenommen, und dein
  Name wird dort nicht veröffentlicht.
- Dem Anbieter räumst du nur die Nutzungsrechte aus Abschnitt 4.3 der
  Nutzungsbedingungen ein — Speicherung, technische Bearbeitung und
  öffentliche Zugänglichmachung auf brettspiele.fun.

### 3.3 Spiele ohne Lizenzangabe

Spiele, deren `game.json` keinen `license`-Block trägt (etwa Spiele aus der
Zeit vor dieser Fassung), werden wie Abschnitt 3.2 behandelt: Sie bleiben auf
brettspiele.fun, werden aber **nicht** in das Repository aufgenommen, bis ihr
Ersteller ausdrücklich die Lizenz der Seite wählt.

### 3.4 Spätere Änderung der Wahl

Du kannst die Lizenz später ändern — im Code-Editor über „⚖ Lizenz" an der
Spielkachel. Jede Wahl und jede Änderung wird mit Zeitpunkt und Konto
protokolliert und ist unter „Mein Konto" einsehbar. Einen Wechsel zur Lizenz
der Seite kann nur vornehmen, wer der aktuellen Fassung dieser Bedingungen
zugestimmt hat; ändern dürfen die Lizenz nur der Besitzer des Spiels und die
Administration. Ein Wechsel **zur** Lizenz der Seite wirkt
ab dem nächsten Export des Repositorys. Ein Wechsel **weg** von ihr wirkt nur
für künftige Exporte: Das Spiel wird dann nicht mehr aufgenommen; bereits
veröffentlichte Fassungen bleiben in der Versionsgeschichte des Repositorys
und unter den erteilten Lizenzen nutzbar (Abschnitt 3.1).

## 4. Namensnennung

Gib als Namensnennung nur einen Namen an, den du öffentlich zeigen darfst und
möchtest — gerne auch ein Pseudonym oder den Namen eines Studios. Die
Veröffentlichung nach Abschnitt 3.1 ist Teil der von dir gewählten Lizenz;
wie dabei mit personenbezogenen Daten umgegangen wird, steht in der
Datenschutzerklärung (<https://brettspiele.fun/datenschutz/>).

## 5. Archivieren und Löschen

- **Archivieren** nimmt ein Spiel von brettspiele.fun offline und aus dem
  Katalog. Der Code bleibt in der Testumgebung erhalten, der zuletzt
  veröffentlichte Stand wird außerhalb der ausgelieferten Seite aufbewahrt.
  Ein archiviertes Spiel lässt sich jederzeit wieder reaktivieren.
- **Löschen** entfernt den **kompletten Eintrag**: die Spieldateien in der
  Testumgebung, auf der ausgelieferten Seite und im Archiv sowie den Eintrag in
  der Projektliste mit Besitz, Freigaben und festgehaltener Rechte-Zusicherung.
  Der Name des Spiels ist danach wieder frei.
- Archivieren und Löschen dürfen der Besitzer des Spiels und die
  Administration; wem ein Spiel nur freigegeben wurde, darf es bearbeiten und
  veröffentlichen, aber nicht archivieren oder löschen.
- Mit dem Löschen erlischt das Nutzungsrecht aus Abschnitt 4.3 der
  Nutzungsbedingungen, mit den dort in 4.5 genannten Ausnahmen
  (Sicherungskopien bis zu ihrer turnusmäßigen Überschreibung, Aufbewahrung zur
  Dokumentation einer Beschwerde oder aus gesetzlichen Gründen). **Nicht**
  rückgängig machen lässt sich eine bereits erfolgte Veröffentlichung im
  Quellcode-Repository unter Abschnitt 3.1.
- Der Anbieter darf Spiele archivieren oder entfernen, die gegen diese
  Bedingungen oder die Nutzungsbedingungen verstoßen (Abschnitt 7 der
  Nutzungsbedingungen).

## 6. Keine Pflicht zur Veröffentlichung

Ein Anspruch darauf, dass ein Spiel auf brettspiele.fun oder im Repository
veröffentlicht wird oder bleibt, besteht nicht. Die Aufnahme in das
Repository ist keine Prüfung und keine Zusicherung, dass ein Spiel rechtmäßig
ist.

## 7. Änderungen

Für Änderungen dieser Bedingungen gilt Abschnitt 11 der Nutzungsbedingungen:
Eine neue Fassung wird dir beim nächsten Aufruf zur Zustimmung vorgelegt und
gilt erst mit deiner ausdrücklichen Zustimmung. Solange du nicht zugestimmt
hast, gilt die bisherige Fassung weiter; neue Spiele anlegen oder
veröffentlichen und zur Lizenz der Seite wechseln kannst du dann nicht. Eine
einmal nach Abschnitt 3.1 erteilte Lizenz bleibt von späteren Änderungen
unberührt.
