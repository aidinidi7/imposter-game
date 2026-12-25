# Imposter Game

Ein schlichtes Imposter-Wortspiel für 3 bis 10 Leute am selben Tisch. Jeder nutzt sein eigenes Handy, ohne Konto und ohne Installation.

**https://aidinidi7.github.io/imposter-game/**

Auf dem iPhone in Safari öffnen, dann Teilen und "Zum Home-Bildschirm".

## So wird gespielt

1. Einer hostet einen Raum und teilt den Link. Die anderen geben nur ihren Namen ein.
2. Karte gedrückt halten: Alle sehen dasselbe Wort, nur der Imposter nicht. Gefällt es nicht, tippt der Host auf "Skip" und alle bekommen ein neues.
3. Reihum sagt jeder ein passendes Wort. Der Imposter versucht, nicht aufzufallen.
4. Abstimmen, in der App oder mündlich. Bei Gleichstand geht es mit demselben Wort weiter.
5. Der Host löst für alle auf und startet die nächste Runde.

In der Lobby kann der Host "Mit Punkten spielen" einschalten:

- 1 Punkt für jeden, der den Imposter richtig gewählt hat
- 2 Punkte für den Imposter, wenn der Falsche gewählt wird
- 1 Punkt für den erwischten Imposter, wenn er danach das Wort errät. Er tippt es auf seinem Handy ein (bei Tippfehlern entscheidet der Host), oder er sagt es laut und tippt auf "Hab's laut gesagt". Dann tippt der Host auf "Richtig" oder "Falsch".

### Ohne Internet

Das Spiel läuft auch offline, wenn die Seite vorher einmal geladen wurde. Der Einstieg ist das kleine Symbol unten rechts auf der Startseite. Alle geben denselben Raumcode, dieselbe Spieleranzahl und dieselben Kategorien ein, und jeder wählt eine eigene Nummer. Abgestimmt wird dann mündlich, und jeder tippt selbst auf "Nächste Runde".

## Lokal starten

Im Projektordner:

```bash
python serve.py
```

Dann im Browser `http://localhost:8080` öffnen. Beenden mit `Strg + C` im Terminal.

## Tests

Bei laufendem Server im Browser öffnen:

- `http://localhost:8080/tests/index.html`: Raum-Logik, ohne Internet
- `http://localhost:8080/tests/online.html`: Verbindung zu Firebase

Die Sicherheitsregeln prüft `python tools/test_rules.py` gegen das echte Firebase-Projekt.

## Online-Modus

Der gemeinsame Spielstand liegt in einer Firebase Realtime Database im kostenlosen Spark-Tarif. Gespeichert werden der eingegebene Name, eine anonyme Kennung, der Spielstand mit Punkten, die Stimmen und der Tipp des Imposters. Schließt der Host den Raum, wird er gelöscht. Sonst gilt der Code 24 Stunden nach der letzten Aktivität als frei, und ein neuer Raum mit diesem Code überschreibt den alten.

Der Schlüssel in `src/firebase-config.js` ist öffentlich und kein Geheimnis. Den Zugriff regelt `database.rules.json`. Änderungen daran müssen von Hand in der Firebase-Konsole veröffentlicht werden.
