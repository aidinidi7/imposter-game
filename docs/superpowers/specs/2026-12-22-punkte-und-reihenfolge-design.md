# Punkte, Reihenfolge und Raten in der App

Erweitert den Online-Raum (`2026-12-21-online-raum-design.md`). Der Modus ohne Internet bleibt, wie er ist.

## Ziel

Mehr Grund für "noch eine Runde", ohne dass jemand etwas benutzen muss, das er nicht mag.

## Entscheidungen

- Ein einziger Schalter "Mit Punkten spielen" beim Host in der Lobby, Standard aus. Aus heißt: alles wie bisher, geraten wird mündlich.
- Verworfen: zwei Schalter (Punkte und Raten getrennt). Mehr Einstellungen, kaum mehr Nutzen.
- Verworfen: Raten ganz ohne App. Dann fehlt der Punkt für den Imposter.

## Reihenfolge

- Immer dabei, auch ohne Punkte. Jede Runde neu gemischt, beginnt beim Startspieler.
- Jedes Handy berechnet sie selbst aus dem Seed, in Firebase steht nichts davon.
- Anzeige während der Karte: "Du bist als 3. dran, nach Lena." Wer beginnt: "Nach dir kommt Tom."

## Punkte

| Ausgang | Punkte |
|---|---|
| Imposter enttarnt | je 1 für alle, die ihn gewählt haben |
| Imposter enttarnt, errät aber das Wort | zusätzlich 1 für den Imposter |
| Der Falsche wird gewählt | 2 für den Imposter |
| Ohne klare Wahl aufgelöst | keine |

- Der Stand steht nach jeder Runde und in der Lobby. Er gilt, solange der Raum offen ist.

## Raten

- Nur mit Punkten und nur, wenn der Imposter enttarnt wurde. Er tippt das Wort auf seinem Handy ein, alle sehen den Tipp.
- Treffer erkennt die App selbst (Groß- und Kleinschreibung egal). Sonst entscheidet der Host, ob es zählt, zum Beispiel bei Tippfehlern.
- Wer nicht tippen will, sagt es laut und tippt danach auf "Hab's laut gesagt" (seit 25.12.2026). Der Host sieht das Wort und tippt auf "Richtig" oder "Falsch". In der Datenbank steht dann der feste Text "laut gesagt", die Regeln bleiben gleich.
- Wer gar nicht raten will, lässt es. Der Host zeigt dann einfach das Wort, ohne Zusatzpunkt.

## Umsetzung in Schritten

Stand 22.12.2026: Alle drei Schritte sind gebaut, die Regeln sind veröffentlicht und getestet. Offen: Test auf echten Handys.

1. Reihenfolge, ohne Änderung an den Regeln.
2. Schalter und Punktestand. Neue Felder in `database.rules.json`: Die Regeln müssen veröffentlicht sein, bevor die neue Version live geht.
3. Raten in der App.
