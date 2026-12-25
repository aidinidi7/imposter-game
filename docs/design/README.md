# Design-Entwürfe

Stand: 21.12.2026. In der App ist **Handheld in der Farbkombi Mitternacht**.
Ersatz, falls das nicht gefällt: **Spielkarton in Petrol**.

| Datei | Inhalt |
|---|---|
| `entwuerfe.html` | Alle sechs Richtungen: Spielkarton, Zettelchen, Bierdeckel, Handheld, Geschwärzt, Milchglas |
| `farbkombis.html` | Handheld in acht Farben und Spielkarton in vier Farben, zum Umschalten |
| `punkte.html` | Entwurf für Punkte und Raten im Online-Raum (inzwischen umgesetzt), nutzt die echte `style.css` (über `serve.py` öffnen) |
| `ueberspringen.html` | Vier Plätze für den Knopf zum Überspringen im Online-Raum (eingebaut ist C), nutzt die echte `style.css` (über `serve.py` öffnen) |
| `laut-raten.html` | Entwurf für laut gesagte Tipps im Online-Raum (inzwischen umgesetzt), nutzt die echte `style.css` (über `serve.py` öffnen) |
| `eingabefeld.html` | Drei Varianten für das Eingabefeld beim Raten (eingebaut ist A ohne "1 Punkt"), nutzt die echte `style.css` (über `serve.py` öffnen) |
| `farben.css` | Die acht Handheld-Farben, fertig zum Kopieren in `style.css` |

`entwuerfe.html` und `farbkombis.html` einfach per Doppelklick im Browser öffnen. Sie laden ihre Schriften von Google Fonts, brauchen also Internet. Die Karte lässt sich in jedem Entwurf gedrückt halten.

## Andere Handheld-Farbe

Geht in einer Minute: Anleitung steht oben in `farben.css`.

## Spielkarton statt Handheld

Das ist ein Entwurf und noch nicht in die App eingebaut. Aufbau, Figuren und Bewegung stehen in `farbkombis.html` (alles mit `.a` im CSS). Die Schrift Gabarito liegt schon in `fonts/`.

| Kombi | Tisch | Tasten | Karte | Hauptknopf | Papier | Schrift |
|---|---|---|---|---|---|---|
| Petrol | `#0f3d3e` | `#1a5150` | `#e2452e` | `#f7bb36` | `#f8f0dc` | `#142526` |
| Pflaume | `#4a1f3d` | `#663455` | `#ee7f45` | `#93d6ba` | `#fcefe4` | `#2a1023` |
| Kaugummi | `#22347a` | `#354a9b` | `#ee6a95` | `#ffd451` | `#fbf4ea` | `#141d47` |
| Ziegel | `#7b2b24` | `#984338` | `#1c6d74` | `#f7c556` | `#fdf1da` | `#33110d` |

## Entscheidungen

- Pixelschrift (Jersey 15) nur auf der Karte und in der Auflösung, sonst überall Gabarito.
- Die Karte sieht für den Imposter genauso aus wie für alle anderen. Eine eigene Farbe könnten Sitznachbarn aus dem Augenwinkel erkennen.
- Gestaltungshinweise zu Bewegung und Rückmeldung stammen aus dem Skill `apple-design` von github.com/emilkowalski/skills.
- Gabarito und Jersey 15 kommen von Google Fonts und stehen unter der SIL Open Font License.
