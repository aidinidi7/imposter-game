# Online-Raum mit Firebase: Design

Stand: 21.12.2026. Status: vom Nutzer freigegeben, mit geänderter Gleichstand-Regel.

## Worum es geht

Heute tippt jeder auf seinem Handy selbst auf "Nächste Runde". Verklickt sich einer, sind die Handys nicht mehr synchron. Künftig steuert eine Person (der Host) das Spiel, und alle anderen Handys folgen automatisch.

**Ziele**

- Der Host schaltet Runden, Abstimmung und Auflösung für alle.
- Spieler geben nur ihren Namen ein. Die Nummer vergibt die App im Hintergrund.
- Freiwillige Abstimmung auf dem Handy mit "Einloggen".
- Alle sehen die Auflösung gleichzeitig.
- Keine Kosten, kein eigener Server, keine Wartung.

**Nicht dabei**

- Punktestand, Timer, mehrere Imposter
- Zufallswörter, KI-Wörter, eigene Wörter
- Rausgewählte Spieler, mit deren Ausscheiden die Runde weitergeht
- Eingabefeld für den Rateversuch des Imposters (das geht mündlich)
- Übergabe der Host-Rolle in einem laufenden Raum (jeder kann aber einen neuen Raum hosten)

**Darf nicht passieren**

- Es entstehen Kosten.
- Der bisherige Modus ohne Internet geht kaputt.
- Beitreten dauert länger als Link öffnen, Namen eintippen, losspielen.

## Entscheidungen

Vom Nutzer entschieden:

- Firebase im Gratis-Plan (Spark), nie ein Zahlungskonto hinterlegen.
- Namen statt sichtbarer Nummern.
- Gemeinsame Auflösung.
- Abstimmung mit Einloggen. Nach einer eindeutigen Abstimmung ist die Runde vorbei. Wird der Falsche gewählt, gewinnt der Imposter.
- Bei Gleichstand geht die Runde weiter.
- Raten des Imposters ist kein Muss.
- Die Wortliste bleibt, wie sie ist.

## Ansätze

1. **Gemeinsamer Stand, jedes Handy rechnet selbst (gewählt).** Firebase speichert nur Spieler, Einstellungen, Runde und Phase. Wort und Imposter berechnet jedes Handy wie bisher. Die Spiellogik bleibt fast unverändert. Nachteil: Wer sich technisch auskennt, könnte schummeln. Das ist heute genauso.
2. **Das Host-Handy lost aus und schickt jedem seine Rolle.** Schützt besser gegen Schummeln, braucht aber eine zweite Spiellogik neben dem Offline-Modus. Zu viel Aufwand für eine Runde unter Freunden.
3. **Ein Server-Programm (Cloud Functions) lost aus.** Am sichersten, braucht aber den kostenpflichtigen Blaze-Plan. Scheidet deshalb aus.

Der Nutzer hat den Ansatz nicht einzeln ausgewählt: Die technische Umsetzung liegt laut CLAUDE.md bei Claude, Ansatz 1 ist Claudes Wahl.

## Ablauf

### Startseite

Drei Wege: **Raum hosten**, **Raum beitreten** (Code eingeben), **Ohne Internet spielen** (der bisherige Ablauf). Ein Einladungslink führt direkt zur Namenseingabe.

### Lobby

```
Raum 4827              [ Link teilen ]
Lena (Host)
Ben
Alex (du)
Host sieht: Kategorien, Imposter-Hilfen, [ Starten ]
Andere sehen: "Warten auf Lena"
```

- Der Raumcode wird zufällig vergeben. Ist er gerade belegt, nimmt die App einen anderen.
- Namen haben 1 bis 16 Zeichen und kommen im Raum nur einmal vor. Das Handy merkt sich den Namen.
- Starten geht ab 3 Spielern, höchstens 10 können mitspielen. Der elfte bekommt "Der Raum ist voll".
- Der Host kann Spieler entfernen.
- Kategorien und Hilfen lassen sich nur in der Lobby ändern, sonst würde sich mitten in der Runde das Wort ändern. Nach einer Runde kommt der Host über "Zur Lobby" dorthin zurück, die Rundennummer zählt weiter.

### Phasen einer Runde

| Phase | Alle sehen | Host-Knöpfe |
|---|---|---|
| `lobby` | Spielerliste | Starten |
| `card` | Karte zum Gedrückthalten, Runde, wer anfängt | Abstimmung starten, Direkt auflösen |
| `voting` | Namensliste, Einloggen, "2 von 4 eingeloggt" | Auszählen |
| `counted` | Stimmen und wer gewählt ist, oder "Gleichstand" | Auflösen, bei Gleichstand Weiterspielen oder Trotzdem auflösen |
| `imposter` | Imposter, nach einer Abstimmung auch das Ergebnis | Wort zeigen |
| `word` | zusätzlich Wort und gegebenenfalls Hilfswort | Nächste Runde, Zur Lobby |

Zwischen `imposter` und `word` kann der Imposter mündlich raten.

### Abstimmung

- Man wählt einen Mitspieler, nicht sich selbst. Bis zum Einloggen kann man sich umentscheiden, danach nicht mehr.
- Vor der Auflösung ist nur sichtbar, wie viele eingeloggt sind.
- Sind noch nicht alle eingeloggt, kann der Host nach einer Rückfrage trotzdem auszählen.
- Wer allein die meisten Stimmen hat, ist gewählt. Dann löst der Host auf.
- Bei Gleichstand (auch wenn niemand abgestimmt hat) geht es mit demselben Wort und demselben Imposter zurück zur Karte. Ihr redet weiter und stimmt neu ab, so oft wie nötig. Der Host kann stattdessen auch auflösen, dann gibt es kein Ergebnis.
- Ist der Imposter gewählt, steht da "Imposter erwischt", sonst "Imposter gewinnt". Ohne Abstimmung wird kein Ergebnis angezeigt.

### Kommen, gehen, Verbindung weg

- Die Teilnehmer einer Runde stehen ab Rundenbeginn fest. Wer später kommt, sieht "Du bist ab der nächsten Runde dabei".
- Ein gesperrtes Handy trennt kurz die Verbindung. Der Spieler bleibt deshalb in der Liste und wird nur ausgegraut.
- Ist vor einer neuen Runde jemand nicht verbunden, fragt die App den Host, ob ohne diese Person gespielt wird. Bleiben weniger als 3 übrig, startet die Runde nicht.
- Neuladen oder erneutes Öffnen führt zurück in den Raum, auch beim Host.
- Ist die Verbindung weg, erscheint ein Hinweis. Die Karte der laufenden Runde bleibt nutzbar.
- Schließt der Host den Raum, landen alle mit einem Hinweis auf der Startseite.
- Fällt Firebase ganz aus, verweist die App auf "Ohne Internet spielen".

## Technik

### Daten

```
rooms/{code}
  hostUid, updatedAt, seed, wordlistVersion
  settings: { categories, showHintToImposter, showHelpWordToImposter }
  players/{uid}: { name, joinedAt, online }
  game: { phase, round, attempt, outcome, roster: { uid: { number, name } } }
votes/{code}/{runde}_{versuch}/{uid}: gewählte uid
locked/{code}/{runde}_{versuch}/{uid}: true
```

- `votes` und `locked` liegen außerhalb von `rooms`. Leserechte vererben sich in Firebase nach unten und lassen sich dort nicht mehr einschränken, die Stimmen wären sonst schon vorher lesbar.
- `votes` und `locked` werden zusammen in einem Schreibvorgang gesetzt.
- `attempt` zählt die Abstimmungen einer Runde. Nach einem Gleichstand steigt er um 1, so startet die nächste Abstimmung leer. `outcome` ist die `uid` der gewählten Person oder leer.
- `seed` ist ein Zufallswert pro Raum und geht zusammen mit dem Code als `roomCode` in die bestehende Funktion `createRound`. So bringt ein zufällig wiederverwendeter Code nicht dieselben Wörter.
- `roster` wird beim Rundenstart in Beitrittsreihenfolge festgeschrieben. `number` ist die unsichtbare Spielernummer. Der Schlüssel ist die `uid`, damit die Regeln prüfen können, ob jemand mitspielt.
- Weicht `wordlistVersion` vom eigenen Stand ab, fordert die App zum Neuladen auf. Der Prüfcode entfällt online.
- Ein Raum gilt 24 Stunden nach der letzten Aktivität als frei. Beim Neuanlegen werden alte Stimmen dieses Codes gelöscht.

### Module

| Datei | Aufgabe |
|---|---|
| `src/room.js` | Reine Logik: Teilnehmer festlegen, Namen prüfen, Stimmen auszählen, erlaubte Phasenwechsel |
| `src/sync.js` | Einziges Modul, das Firebase kennt: anmelden, Raum anlegen, beitreten, beobachten, schreiben |
| `src/firebase-config.js` | Öffentliche Projekt-Konfiguration |
| `src/online.js` | Verbindet Raum-Logik, Sync und Oberfläche |
| `src/online-ui.js` | Startseite, Beitreten, Lobby, Abstimmung, Auflösung |
| `src/card.js` | Karte zum Gedrückthalten, aus `ui.js` herausgelöst und von beiden Modi genutzt |
| `database.rules.json` | Sicherheitsregeln, werden von Hand in die Konsole kopiert |

Angepasst werden außerdem `index.html`, `style.css`, `main.js`, `invite.js`, `storage.js`, `sw.js` (neue Dateien), die Kurzanleitung, README und CLAUDE.md.

Das Firebase-SDK kommt mit fester Version als ES-Modul von Googles CDN und wird erst geladen, wenn jemand den Online-Modus wählt. Kein npm, kein Build-Schritt.

### Sicherheit

- Jedes Handy meldet sich anonym an. Ohne Anmeldung ist kein Zugriff möglich.
- Räume lassen sich nur mit bekanntem Code lesen, nicht auflisten.
- Einstellungen, Runde und Phase schreibt nur der Host, Einstellungen nur in der Phase `lobby`. Den eigenen Spielereintrag schreibt nur man selbst, der Host darf ihn entfernen.
- Abstimmen dürfen nur Teilnehmer der Runde, nur einmal und nur in der Phase `voting`. Stimmen sind erst ab `counted` lesbar.
- Die Regeln prüfen Aufbau, Typen und Längen. Alles andere wird abgelehnt.
- Namen werden nur als Text eingesetzt, nie als HTML.
- Der Firebase-Schlüssel ist öffentlich und wird auf die eigene Webadresse und localhost beschränkt.
- Restrisiko: Vierstellige Codes sind erratbar, ein Fremder könnte in der Lobby auftauchen. Der Host kann ihn entfernen. Missbrauch könnte das Gratis-Kontingent aufbrauchen. Dann fällt der Online-Modus aus, eine Rechnung entsteht nicht.

## Test

- `room.js` bekommt Tests auf einer kleinen Testseite im Browser, da Node nicht installiert ist: Gleichstand, keine Stimmen, doppelte Namen, Nachzügler, 3 und 10 Spieler.
- Ein kompletter Durchlauf mit mindestens drei getrennten Browser-Profilen, mit und ohne Abstimmung.
- Gezielte Fehlversuche gegen die Regeln: als Nicht-Host weiterschalten, doppelt abstimmen, Stimmen zu früh lesen.
- Verbindung trennen, neu laden, Host neu laden, Raum schließen.
- Der Offline-Modus läuft weiter wie vorher, auch ohne Netz.
- Zum Schluss ein Probespiel auf echten Handys.

## Reihenfolge

Nach jedem Schritt gibt es Feedback vom Nutzer.

1. Firebase-Projekt einrichten (Nutzer, mit Anleitung), Regeln einspielen
2. Beitreten und Lobby
3. Host-Steuerung mit Karte und gemeinsamer Auflösung
4. Abstimmung
5. Verbindungsabbrüche, Anleitung, Doku, Probespiel

Ab Schritt 3 ist der Online-Modus spielbar.
