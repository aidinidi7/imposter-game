# Online-Raum Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Host steuert Runden, Abstimmung und Auflösung, alle anderen Handys folgen automatisch.

**Architecture:** Firebase Realtime Database hält nur den gemeinsamen Stand (Spieler, Einstellungen, Runde, Phase, Stimmen). Jedes Handy berechnet Wort und Imposter weiter selbst mit `createRound`. Reine Raum-Logik liegt in `room.js`, Firebase nur in `sync.js`, `online.js` verbindet beides mit der Oberfläche.

**Tech Stack:** Vanilla JS mit ES-Modulen, Firebase JS SDK 13.5.1 von `https://www.gstatic.com/firebasejs/13.5.1/`, Python 3 für Dev-Server und Regel-Test.

**Spec:** `docs/superpowers/specs/2026-12-21-online-raum-design.md`

## Global Constraints

- Kein npm, kein Build-Schritt, Node ist nicht installiert.
- Spark-Plan, nie ein Zahlungskonto hinterlegen.
- 3 bis 10 Spieler, genau 1 Imposter. Namen 1 bis 16 Zeichen, im Raum eindeutig (Groß-/Kleinschreibung egal).
- UI-Texte deutsch, Code und Bezeichner englisch. Keine Emojis, keine Em-Dashes.
- Namen immer über `textContent` einsetzen.
- Das Firebase-SDK wird erst geladen, wenn jemand den Online-Modus wählt.
- Der Offline-Modus verhält sich unverändert.
- Claude committet und pusht nicht. Jede Aufgabe endet mit den Git-Befehlen für den Nutzer und wartet auf Feedback.
- Aufgaben 4 bis 7 ändern `index.html`, `style.css` und `ui.js`. Sie beginnen erst, wenn die Design-Session fertig und ihr Stand in `main` ist. Aufgaben 1 bis 3 fassen diese Dateien nicht an.

## Review Focus

1. Der Host tippt doppelt oder auf einen veralteten Knopf: Es wird keine Phase übersprungen (Test in Aufgabe 1).
2. Ein Teilnehmer verlässt den Raum mitten in der Runde, vielleicht der Imposter: Namen und Auflösung funktionieren weiter (Test in Aufgabe 1).
3. Eine Stimme kommt erst nach dem Auszählen an: Sie wird abgelehnt und zählt nicht in der nächsten Abstimmung (Test in Aufgabe 2).
4. Ein Nachzügler versucht in der laufenden Runde abzustimmen: abgelehnt (Test in Aufgabe 2).
5. Ein Name besteht nur aus Leerzeichen oder enthält HTML: abgelehnt beziehungsweise als normaler Text angezeigt (Tests in Aufgabe 1 und 4).

---

### Aufgabe 1: Raum-Logik

**Files:** Create `src/room.js`, `tests/index.html`, `tests/harness.js`, `tests/room.test.js`

**Interfaces:**
- Consumes: `MIN_PLAYERS`, `MAX_PLAYERS`, `createRound`, `buildWordPool` aus `src/game.js`
- Produces:
  - `MAX_NAME_LENGTH = 16`
  - `normalizeName(input): string` (NFC, Ränder weg, mehrfache Leerzeichen zu einem)
  - `validateName(name, takenNames: string[]): string | null` (deutsche Fehlermeldung oder null)
  - `playerList(players): [{ uid, name, online }]`, sortiert nach `joinedAt`, dann `uid`
  - `createRoster(players, excludedUids = []): { [uid]: { number, name } }`, höchstens 10, Nummern ab 1 ohne Lücke
  - `ballotId(game): string`, Form `"3_1"` (Runde, Versuch)
  - `tallyVotes(votes | null): { counts: { [uid]: number }, winner: string | null }`
  - `nextGame(game, action, { roster, outcome } = {}): game | null` (null heißt: in dieser Phase nicht erlaubt)
  - `roundSettings(code, room, version): { roomCode, playerCount, round, version, categories: string[] }`, `roomCode` ist `` `${code}-${room.seed}` ``
  - `uidByNumber(roster, number): string | null`
  - `resultFor(outcome, imposterUid): "caught" | "escaped" | null`

Erlaubte Wechsel in `nextGame`:

| action | von | nach | Änderung |
|---|---|---|---|
| `start` | `lobby`, `word` | `card` | `round + 1`, `attempt: 1`, `outcome` weg, neuer `roster`; null bei weniger als 3 Teilnehmern |
| `startVoting` | `card` | `voting` | |
| `count` | `voting` | `counted` | |
| `keepPlaying` | `counted` | `card` | `attempt + 1`, gleiche Runde, gleicher `roster` |
| `resolve` | `card`, `counted` | `imposter` | `outcome` gesetzt oder weggelassen |
| `showWord` | `imposter` | `word` | |
| `toLobby` | `word` | `lobby` | `round` bleibt |

- [x] **Schritt 1: Testseite und Tests schreiben.** `tests/index.html` lädt `room.test.js` als Modul und zeigt "N ok, M Fehler" sowie jeden Fehler mit Namen. Tests:

```js
test("Name wird aufgeräumt", () => equal(normalizeName("  Max   M "), "Max M"));
test("nur Leerzeichen ist kein Name", () => ok(validateName(normalizeName("   "), [])));
test("16 Zeichen ok, 17 nicht", () => { equal(validateName("a".repeat(16), []), null); ok(validateName("a".repeat(17), [])); });
test("doppelter Name, Schreibweise egal", () => ok(validateName("lena", ["Lena"])));
test("Roster in Beitrittsreihenfolge", () => equal(createRoster(P3), { a: { number: 1, name: "A" }, b: { number: 2, name: "B" }, c: { number: 3, name: "C" } }));
test("Roster ohne Ausgeschlossene hat keine Lücke", () => equal(createRoster(P4, ["b"]).c.number, 2));
test("Roster mit höchstens 10", () => equal(Object.keys(createRoster(P11)).length, 10));
test("klare Mehrheit", () => equal(tallyVotes({ a: "b", c: "b", b: "a" }).winner, "b"));
test("Gleichstand", () => equal(tallyVotes({ a: "b", b: "a" }).winner, null));
test("keine Stimmen", () => equal(tallyVotes(null), { counts: {}, winner: null }));
test("Start mit 2 geht nicht", () => equal(nextGame(LOBBY, "start", { roster: R2 }), null));
test("Start zählt Runde hoch", () => equal(nextGame({ ...WORD, round: 3 }, "start", { roster: R3 }).round, 4));
test("Doppeltipp überspringt nichts", () => equal(nextGame(nextGame(LOBBY, "start", { roster: R3 }), "start", { roster: R3 }), null));
test("Gleichstand behält Runde und Teilnehmer", () => {
  const g = nextGame({ ...COUNTED, round: 3, attempt: 1, roster: R3 }, "keepPlaying");
  equal([g.phase, g.round, g.attempt, g.roster], ["card", 3, 2, R3]);
});
test("nach Gleichstand gleiches Wort und gleicher Imposter", () => equal(roundOf(1), roundOf(2)));
test("Auflösen ohne Abstimmung hat kein Ergebnis", () => equal(resultFor(nextGame(CARD, "resolve").outcome, "a"), null));
test("erwischt und entkommen", () => equal([resultFor("a", "a"), resultFor("b", "a")], ["caught", "escaped"]));
test("Imposter verlässt den Raum, Name bleibt im Roster", () => equal(R3[uidByNumber(R3, 1)].name, "A"));
```

`equal` vergleicht über `JSON.stringify`. `roundOf(attempt)` ruft `createRound(roundSettings(...), pool)` für dieselbe Runde mit verschiedenem `attempt` auf.

- [x] **Schritt 2:** `http://localhost:8080/tests/` öffnen. Erwartet: Ladefehler, `room.js` fehlt.
- [x] **Schritt 3:** `src/room.js` mit den Signaturen oben schreiben. Kein DOM, kein Firebase.
- [x] **Schritt 4:** Testseite neu laden. Erwartet: "26 ok, 0 Fehler" (beim Bauen kamen 8 Tests dazu).
- [x] **Schritt 5:** Git-Befehle nennen, Feedback abwarten.

---

### Aufgabe 2: Firebase-Projekt und Sicherheitsregeln

**Files:** Create `database.rules.json`, `src/firebase-config.js`, `tools/test_rules.py`

**Interfaces:**
- Produces: `export const firebaseConfig = { apiKey, authDomain, databaseURL, projectId, appId }`; Datenform und Rechte wie in den Regeln

- [x] **Schritt 1 (Nutzer):** Firebase-Projekt im Spark-Plan anlegen, Google Analytics aus. Realtime Database in `europe-west1` im gesperrten Modus anlegen. Unter Authentication die anonyme Anmeldung einschalten. Web-App ohne Hosting registrieren und die Konfiguration in den Chat kopieren.
- [x] **Schritt 2:** `src/firebase-config.js` anlegen.
- [x] **Schritt 3: `tools/test_rules.py` schreiben.** Nur Standardbibliothek, liest `apiKey` und `databaseURL` aus `src/firebase-config.js`. Meldet über `identitytoolkit.googleapis.com/v1/accounts:signUp` fünf anonyme Testnutzer an (Host, A, B, Nachzügler N, Fremder F) und prüft über die REST-Schnittstelle in einem Raum mit freiem Code. Räumt Raum, Stimmen und Testnutzer am Ende auch bei Fehlern auf (`accounts:delete`).

| Prüfung | Erwartet |
|---|---|
| Lesen ohne Anmeldung | abgelehnt |
| Alle Räume auflisten (`/rooms`) | abgelehnt |
| Host legt Raum an, A, B und N treten bei | erlaubt |
| F übernimmt den bestehenden Raum | abgelehnt |
| A ändert Phase, Einstellungen oder den Namen von B | abgelehnt |
| A setzt Namen mit 17 Zeichen, leeren Namen, Zusatzfeld | abgelehnt |
| Host ändert Einstellungen in `lobby` | erlaubt |
| Host ändert Einstellungen in `card` | abgelehnt |
| A stimmt in `card` ab | abgelehnt |
| A stimmt in `voting` ab, Stimme und `locked` zusammen | erlaubt |
| A stimmt noch einmal ab, B nur Stimme ohne `locked`, B für sich selbst | abgelehnt |
| N (nicht im Roster) stimmt ab | abgelehnt |
| B liest Stimmen in `voting` | abgelehnt |
| B liest `locked` in `voting` | erlaubt |
| B stimmt nach dem Wechsel zu `counted` ab | abgelehnt |
| B liest Stimmen in `counted` | erlaubt |
| B schickt nach `keepPlaying` eine Stimme für den alten Versuch `1_1` | abgelehnt |
| Host entfernt N, danach setzt N nur `online: false` | Entfernen erlaubt, Rest abgelehnt |

- [x] **Schritt 4:** Gegen die gesperrte Datenbank laufen lassen: `python tools/test_rules.py`. Erwartet: "Host legt Raum an" schlägt fehl.
- [x] **Schritt 5:** `database.rules.json` mit diesem Inhalt anlegen:

```json
{
  "rules": {
    "rooms": {
      "$code": {
        ".read": "auth != null && $code.matches(/^[0-9]{4}$/)",
        ".write": "auth != null && $code.matches(/^[0-9]{4}$/) && (!data.exists() || data.child('hostUid').val() === auth.uid || data.child('updatedAt').val() < now - 86400000) && (!newData.exists() || newData.child('hostUid').val() === auth.uid)",
        ".validate": "newData.hasChildren(['hostUid', 'updatedAt', 'seed', 'wordlistVersion', 'settings', 'game'])",
        "hostUid": { ".validate": "newData.isString()" },
        "updatedAt": { ".validate": "newData.isNumber() && newData.val() <= now" },
        "seed": { ".validate": "newData.isString() && newData.val().matches(/^[a-z0-9]{8,20}$/)" },
        "wordlistVersion": { ".validate": "newData.isNumber()" },
        "settings": {
          ".validate": "newData.hasChildren(['categories', 'showHintToImposter', 'showHelpWordToImposter']) && newData.parent().child('game/phase').val() === 'lobby'",
          "categories": { ".validate": "newData.isString() && newData.val().length <= 400 && newData.val().matches(/^[a-z.]+$/) && newData.parent().parent().child('game/phase').val() === 'lobby'" },
          "showHintToImposter": { ".validate": "newData.isBoolean() && newData.parent().parent().child('game/phase').val() === 'lobby'" },
          "showHelpWordToImposter": { ".validate": "newData.isBoolean() && newData.parent().parent().child('game/phase').val() === 'lobby'" },
          "$other": { ".validate": false }
        },
        "players": {
          "$uid": {
            ".write": "auth != null && auth.uid === $uid && data.parent().parent().child('hostUid').exists()",
            ".validate": "newData.hasChildren(['name', 'joinedAt', 'online'])",
            "name": { ".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 16" },
            "joinedAt": { ".validate": "newData.isNumber() && newData.val() <= now" },
            "online": { ".validate": "newData.isBoolean() && newData.parent().hasChildren(['name', 'joinedAt'])" },
            "$other": { ".validate": false }
          }
        },
        "game": {
          ".validate": "newData.hasChildren(['phase', 'round', 'attempt'])",
          "phase": { ".validate": "newData.isString() && newData.val().matches(/^(lobby|card|voting|counted|imposter|word)$/)" },
          "round": { ".validate": "newData.isNumber() && newData.val() >= 0 && newData.val() <= 9999" },
          "attempt": { ".validate": "newData.isNumber() && newData.val() >= 1 && newData.val() <= 99" },
          "outcome": { ".validate": "newData.isString() && newData.parent().child('roster').hasChild(newData.val())" },
          "roster": {
            "$uid": {
              ".validate": "newData.hasChildren(['number', 'name'])",
              "number": { ".validate": "newData.isNumber() && newData.val() >= 1 && newData.val() <= 10" },
              "name": { ".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 16" },
              "$other": { ".validate": false }
            }
          },
          "$other": { ".validate": false }
        },
        "$other": { ".validate": false }
      }
    },
    "votes": {
      "$code": {
        ".write": "auth != null && !newData.exists() && (newData.parent().parent().child('rooms/' + $code + '/hostUid').val() === auth.uid || root.child('rooms/' + $code + '/hostUid').val() === auth.uid)",
        "$ballot": {
          ".read": "auth != null && root.child('rooms/' + $code + '/game/round').val() + '_' + root.child('rooms/' + $code + '/game/attempt').val() === $ballot && root.child('rooms/' + $code + '/game/phase').val().matches(/^(counted|imposter|word)$/)",
          "$uid": {
            ".write": "auth != null && auth.uid === $uid && !data.exists() && newData.exists() && root.child('rooms/' + $code + '/game/phase').val() === 'voting' && root.child('rooms/' + $code + '/game/round').val() + '_' + root.child('rooms/' + $code + '/game/attempt').val() === $ballot && root.child('rooms/' + $code + '/game/roster').hasChild(auth.uid)",
            ".validate": "newData.isString() && newData.val() !== $uid && root.child('rooms/' + $code + '/game/roster').hasChild(newData.val()) && newData.parent().parent().parent().parent().child('locked/' + $code + '/' + $ballot + '/' + $uid).val() === true"
          }
        }
      }
    },
    "locked": {
      "$code": {
        ".write": "auth != null && !newData.exists() && (newData.parent().parent().child('rooms/' + $code + '/hostUid').val() === auth.uid || root.child('rooms/' + $code + '/hostUid').val() === auth.uid)",
        "$ballot": {
          ".read": "auth != null",
          "$uid": {
            ".write": "auth != null && auth.uid === $uid && !data.exists() && newData.exists()",
            ".validate": "newData.val() === true && newData.parent().parent().parent().parent().child('votes/' + $code + '/' + $ballot + '/' + $uid).exists()"
          }
        }
      }
    }
  }
}
```

- [x] **Schritt 6 (Nutzer):** Inhalt in der Konsole unter Realtime Database, Regeln einfügen und veröffentlichen.
- [x] **Schritt 7:** `python tools/test_rules.py`. Erwartet: alle Prüfungen ok, Exit-Code 0. Weicht eine ab, werden die Regeln angepasst, nicht die Erwartung.
- [x] **Schritt 8:** Git-Befehle nennen, Feedback abwarten.

---

### Aufgabe 3: Verbindung zu Firebase

**Files:** Create `src/sync.js`, `tests/online.html`, `tests/sync.test.js`

**Interfaces:**
- Consumes: `firebaseConfig`, `playerList`, `validateName`, `randomRoomCode` aus `src/invite.js`
- Produces:
  - `class SyncError extends Error { code }` mit `unavailable`, `not-found`, `full`, `name-taken`, `version`, `denied` (von den Regeln abgelehnt)
  - `createSync({ temporary } = {}): Promise<sync>` lädt das SDK per `import()` und meldet anonym an, nach 10 Sekunden `unavailable`
  - `sync.uid: string`
  - `sync.createRoom({ name, settings, wordlistVersion }): Promise<string>` liefert den Code; `settings = { categories: string[], showHintToImposter, showHelpWordToImposter }`
  - `sync.joinRoom(code, name, wordlistVersion): Promise<void>`
  - `sync.watchRoom(code, onRoom(room | null), onConnection(boolean)): () => void`; `room.settings.categories` ist hier ein Array
  - `sync.watchLocked(code, ballot, onUids(string[])): () => void`
  - `sync.watchVotes(code, ballot, onVotes(votes | null)): () => void`
  - `sync.setGame(code, game)`, `sync.setSettings(code, settings)`, `sync.castVote(code, ballot, targetUid)`, `sync.removePlayer(code, uid)`, `sync.leaveRoom(code)`, `sync.closeRoom(code)`, alle `Promise<void>`

- [x] **Schritt 1:** `src/sync.js` schreiben. Festgelegt ist:
  - Kategorien liegen als `"essen.orte"` in der Datenbank. `seed` sind 12 Zeichen aus `a-z0-9` über `crypto.getRandomValues`.
  - `createRoom` schreibt Raum, `votes/{code}: null` und `locked/{code}: null` in einem `update`. Ist der Code belegt und jünger als 24 Stunden, neuer Code, höchstens 20 Versuche.
  - `joinRoom` behält bei bekannter `uid` den alten `joinedAt` und prüft Platz und Name nur ohne den eigenen Eintrag.
  - Online-Status: bei jedem `.info/connected === true` zuerst `onDisconnect(players/{uid}/online).set(false)`, dann `online: true`.
  - `setGame` und `setSettings` schreiben `updatedAt` mit. `castVote` schreibt `votes` und `locked` in einem `update`.
- [x] **Schritt 2:** `http://localhost:8080/tests/online.html` spielt mit drei simulierten Handys (`temporary: true`) eine Runde gegen Firebase. Erwartet: "14 ok, 0 Fehler". Darin unter anderem: `createRoom` liefert vier Ziffern, `watchRoom` meldet den Raum mit einem Spieler, `joinRoom("0000", ...)` wirft `not-found`, `closeRoom` meldet `null`.
- [x] **Schritt 3:** Netzwerkprotokoll prüfen: Beim normalen Öffnen der App gibt es keine Anfrage an `gstatic.com`.
- [x] **Schritt 4:** Git-Befehle nennen, Feedback abwarten.

---

### Aufgabe 4: Startseite, Beitreten, Lobby

**Files:** Create `src/online.js`, `src/online-ui.js`, `src/category-picker.js`, `src/screens.js`, `src/share.js`. Modify `index.html`, `style.css`, `src/main.js`, `src/ui.js`, `src/invite.js`, `src/storage.js`. Test `tests/room.test.js`

**Interfaces:**
- Consumes: alles aus Aufgabe 1 und 3
- Produces:
  - `buildRoomUrl(code, location?): string` mit `#o=4827`, `parseRoomLink(hash): string | null`
  - `loadOnline(): { name, code | null }`, `saveOnline({ name, code })`
  - `createCategoryPicker({ categories, themeRoot, categoryRoot, countEl }): { get(): string[], set(ids) }`, aus `ui.js` herausgelöst
  - `createOnlineUi(callbacks)` mit `showHome({ name, notice })`, `showJoin({ code, name, error })`, `showLobby(view)`, `setConnected(boolean)`
  - `createOnline({ ui, onOffline }): { openHome(notice?), openLink(code), resume(): Promise<boolean> }`

- [x] **Schritt 1:** Tests ergänzen: `parseRoomLink("#o=4827")` ergibt `"4827"`, `"#o=12"` und `"#r=4827&n=4"` ergeben null, `parseInvite("#o=4827")` ergibt null.
- [x] **Schritt 2:** Screens `screen-home`, `screen-join`, `screen-lobby` nach der Skizze in der Spec bauen. Knöpfe der Startseite: "Raum hosten", "Raum beitreten", "Ohne Internet spielen".
- [x] **Schritt 3:** Startreihenfolge in `main.js`: Raumlink, alter Einladungslink, gespeicherter Online-Raum, laufendes Offline-Spiel, Startseite.
- [x] **Schritt 4:** Texte: "Diesen Raum gibt es nicht.", "Der Raum ist voll.", "Diesen Namen gibt es hier schon.", "Neue Version verfügbar. Bitte lade die Seite neu.", "Keine Verbindung. Ihr könnt ohne Internet spielen.", "Der Host hat den Raum geschlossen.", "Der Host hat dich entfernt."
- [x] **Schritt 5:** Mit simulierten Handys (`createSync({ temporary: true })`) prüfen: beitreten, doppelter Name, falscher Code, entfernen, Raum schließen, neu laden. Name `<b>Max</b>` erscheint wörtlich. Der Host sieht Kategorien und Hilfen, die anderen "Warten auf Lena". Starten ist unter 3 Spielern gesperrt.
- [x] **Schritt 6:** Offline-Modus einmal komplett durchspielen. Testseite: 0 Fehler.
- [x] **Schritt 7:** Git-Befehle nennen, Feedback abwarten.

---

### Aufgabe 5: Host-Steuerung, Karte, Auflösung

**Files:** Create `src/card.js`, `src/motion.js`. Modify `src/ui.js`, `src/online.js`, `src/online-ui.js`, `index.html`, `style.css`

**Interfaces:**
- Produces:
  - `createCard(root): { show(role), hide() }`, Gedrückthalten aus `ui.js` herausgelöst, `role` wie von `roleFor`
  - `onlineUi.showRound(view)` mit `view = { phase, round, isHost, connected, isPlaying, role, starterName, votes: [{ name, count }] | null, tie, chosenName, result, imposterName, word, helpWord }`

- [x] **Schritt 1:** `card.js` herauslösen und Offline-Karte prüfen: drücken, loslassen, Finger rutscht weg, Leertaste.
- [x] **Schritt 2:** Phasen `card`, `imposter`, `word` und die Host-Knöpfe aus der Spec bauen. Jeder Knopf ruft `nextGame` auf und schreibt nur bei einem Ergebnis ungleich null. "Direkt auflösen" braucht zwei Tipps wie heute.
- [x] **Schritt 3:** Vor `start` prüfen, wer nicht verbunden ist. Rückfrage "Tom ist gerade nicht verbunden. Ohne Tom spielen?" mit "Ohne Tom" und "Mitspielen lassen". Unter 3 Teilnehmern: "Ihr braucht mindestens 3 Leute."
- [x] **Schritt 4:** Wer nicht im `roster` steht, sieht "Du bist ab der nächsten Runde dabei" und weder Karte noch Auflösung.
- [x] **Schritt 5:** `keepScreenOn(true)` während der Runde, in Lobby und Startseite aus.
- [x] **Schritt 6:** Mit drei Browser-Tabs zwei Runden spielen: genau ein Imposter, gleiches Wort bei den anderen, Auflösung überall gleichzeitig, "Zur Lobby", Kategorie ändern, weiterspielen. Danach ist der Online-Modus spielbar.
- [x] **Schritt 7:** Git-Befehle nennen, Feedback abwarten.

---

### Aufgabe 6: Abstimmung

**Files:** Create `src/voting-ui.js`. Modify `src/online.js`, `src/online-ui.js`, `index.html`, `style.css`

**Interfaces:**
- Produces: `showRound` bekommt `candidates`, `vote: { selected, hasLocked }` und `tally: { winnerName, rows }`; Anzeige in `src/voting-ui.js`

- [x] **Schritt 1:** Phase `voting`: Mitspieler ohne sich selbst, Auswahl änderbar bis "Einloggen", danach gesperrt. Zähler "2 von 4 eingeloggt". Die eigene Auswahl bleibt bis zum Einloggen nur auf dem Handy.
- [x] **Schritt 2:** "Auszählen" fragt nach, wenn Stimmen fehlen: "Es fehlen noch 2 Stimmen. Trotzdem auszählen?"
- [x] **Schritt 3:** Phase `counted`: `watchVotes` erst jetzt starten (vorher lehnt Firebase das Lesen ab) und beim Wechsel zurück zu `card` beenden. Klare Mehrheit zeigt "Gewählt: Ben" und den Host-Knopf "Auflösen" mit `outcome`. Gleichstand zeigt "Gleichstand" mit "Weiterspielen" und "Trotzdem auflösen" ohne `outcome`.
- [x] **Schritt 4:** Phase `imposter` zeigt nach einer eindeutigen Wahl "Imposter erwischt" oder "Imposter gewinnt". Fehlt die eigene Stimme im Ergebnis, erscheint "Deine Stimme kam zu spät."
- [x] **Schritt 5:** Mit drei Browser-Tabs prüfen: erwischt, entkommen, Gleichstand mit Weiterspielen (gleiches Wort, leere Abstimmung), Gleichstand mit Auflösen, unvollständig auszählen, während der Abstimmung neu laden, ohne Abstimmung auflösen.
- [x] **Schritt 6:** Git-Befehle nennen, Feedback abwarten.

---

### Aufgabe 7: Verbindungsabbrüche, Anleitung, Probespiel

**Files:** Modify `src/online-ui.js`, `src/online.js`, `sw.js`, `index.html`, `README.md`, `CLAUDE.md`

- [x] **Schritt 1:** Bei getrennter Verbindung Hinweis "Verbindung weg, ich versuche es weiter" zeigen und Host-Knöpfe und Einloggen sperren. Die Karte bleibt nutzbar.
- [ ] **Schritt 2:** Prüfen: Verbindung eines Spielers und des Hosts trennen und wiederherstellen, Host neu laden, Browser schließen und öffnen.
- [x] **Schritt 3:** Prüfen, dass alle Dateien aus `src/` in `FILES` in `sw.js` stehen (jede Aufgabe trägt ihre neuen Dateien selbst ein). `tests/` und das SDK nicht. Ohne Netz neu laden: Der Offline-Modus startet.
- [x] **Schritt 4:** Kurzanleitung, README und CLAUDE.md anpassen: Online-Modus, neue Module, Regeln von Hand in die Konsole kopieren, "kein Backend" und "Voting mündlich" berichtigen.
- [x] **Schritt 5 (Nutzer):** In der Google Cloud Console den Browser-Schlüssel auf `https://aidinidi7.github.io/*` und `http://localhost:8080/*` beschränken. Danach Online-Modus an beiden Adressen prüfen. (Live-Seite im Browser geprüft; `localhost` nur über `test_rules.py`, die Testseite steht noch aus.)
- [ ] **Schritt 6:** `python tools/test_rules.py` und die Testseite ein letztes Mal laufen lassen. Schickt das Skript keinen passenden `Referer`, sperrt die Beschränkung es aus: Header `Referer: http://localhost:8080/` setzen.
- [ ] **Schritt 7:** Git-Befehle nennen. Nach dem Push Probespiel auf echten Handys, je ein iPhone und ein Android, einmal WLAN und einmal Mobilfunk.
