"""Prueft die Sicherheitsregeln (database.rules.json) gegen das echte Firebase-Projekt.

Start:  python tools/test_rules.py

Legt kurz fuenf anonyme Testnutzer und einen Testraum an und loescht am Ende alles wieder.
Die Regeln muessen vorher in der Firebase-Konsole veroeffentlicht sein.
"""
import json
import pathlib
import random
import re
import sys
import urllib.error
import urllib.request

CONFIG = (pathlib.Path(__file__).resolve().parent.parent / "src" / "firebase-config.js").read_text("utf-8")
API_KEY = re.search(r'apiKey: "([^"]+)"', CONFIG).group(1)
DATABASE_URL = re.search(r'databaseURL: "([^"]+)"', CONFIG).group(1)
NOW = {".sv": "timestamp"}


def request(method, url, body=None):
    """Liefert (Status, Antwort). Fehlerantworten sind hier ein normales Ergebnis."""
    data = None if body is None else json.dumps(body).encode()
    headers = {"Content-Type": "application/json", "Referer": "http://localhost:8080/"}
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            return response.status, json.loads(response.read() or "null")
    except urllib.error.HTTPError as error:
        text = error.read().decode("utf-8", "replace")
        try:
            return error.code, json.loads(text)
        except json.JSONDecodeError:
            return error.code, {"error": text}


def account(action, body):
    url = f"https://identitytoolkit.googleapis.com/v1/accounts:{action}?key={API_KEY}"
    return request("POST", url, body)


class User:
    def __init__(self):
        status, body = account("signUp", {"returnSecureToken": True})
        if status != 200:
            raise SystemExit(f"Anonyme Anmeldung klappt nicht: {body.get('error')}")
        self.uid, self.token = body["localId"], body["idToken"]

    def call(self, method, path, body=None):
        return request(method, f"{DATABASE_URL}/{path}.json?auth={self.token}", body)

    def get(self, path):
        return self.call("GET", path)

    def put(self, path, value):
        # null ueber PUT loescht. json.dumps(None) waere sonst nicht von "kein Body" zu unterscheiden.
        return self.call("DELETE", path) if value is None else self.call("PUT", path, value)

    def patch(self, changes):
        """Mehrere Pfade in einem Schreibvorgang, wie update() im SDK."""
        return self.call("PATCH", "", changes)

    def delete_account(self):
        return account("delete", {"idToken": self.token})[0] == 200


class Checks:
    def __init__(self):
        self.failed = 0

    def _record(self, name, result, wanted):
        status, body = result
        denied = status in (401, 403) and "ermission denied" in str(body)
        actual = "erlaubt" if status in (200, 204) else "abgelehnt" if denied else f"Fehler {status}: {body}"
        if actual != wanted:
            self.failed += 1
        print(f"{'ok    ' if actual == wanted else 'FEHLER'} {name}: {actual}")

    def allowed(self, name, result):
        self._record(name, result, "erlaubt")

    def denied(self, name, result):
        self._record(name, result, "abgelehnt")


def player(name):
    return {"name": name, "joinedAt": NOW, "online": True}


def find_free_code(user):
    for _ in range(50):
        code = str(random.randint(1000, 9999))
        status, body = user.get(f"rooms/{code}")
        if status != 200 or body is None:  # Bei gesperrter Datenbank zeigt der erste Test den Fehler.
            return code
    raise SystemExit("Kein freier Raumcode gefunden.")


def run(checks, code, host, a, b, late, stranger):
    room = f"rooms/{code}"
    settings = {"categories": "essen.orte", "showHintToImposter": False, "showHelpWordToImposter": True}
    with_points = {**settings, "withPoints": True}
    roster = {u.uid: {"number": i, "name": n} for i, (u, n) in enumerate([(host, "Host"), (a, "A"), (b, "B")], 1)}

    def new_room(owner):
        return {
            f"{room}": {
                "hostUid": owner.uid, "updatedAt": NOW, "seed": "abc123def456", "wordlistVersion": 8,
                "settings": settings, "players": {owner.uid: player("Host")},
                "game": {"phase": "lobby", "round": 0, "attempt": 1},
            },
            f"votes/{code}": None,
            f"locked/{code}": None,
        }

    def set_game(phase, attempt=1, **extra):
        game = {"phase": phase, "round": 1, "attempt": attempt, "roster": roster, **extra}
        return host.patch({f"{room}/game": game, f"{room}/updatedAt": NOW})

    def vote(user, target, ballot="1_1"):
        return user.patch({
            f"votes/{code}/{ballot}/{user.uid}": target.uid,
            f"locked/{code}/{ballot}/{user.uid}": True,
        })

    def guess(user, text="Pizza", round_number=1):
        return user.put(f"{room}/guess", {"round": round_number, "text": text})

    checks.denied("Beitreten, bevor es den Raum gibt", a.put(f"{room}/players/{a.uid}", player("A")))
    checks.allowed("Host legt Raum an", host.patch(new_room(host)))
    checks.denied("Lesen ohne Anmeldung", request("GET", f"{DATABASE_URL}/{room}.json"))
    checks.denied("Alle Raeume auflisten", a.get("rooms"))
    checks.allowed("Raum mit Code lesen", a.get(room))
    checks.denied("Fremder uebernimmt den Raum", stranger.patch(new_room(stranger)))
    checks.denied("Fremder macht sich zum Host", stranger.put(f"{room}/hostUid", stranger.uid))
    checks.denied("Fremder loescht den Raum", stranger.put(room, None))

    for user, name in [(a, "A"), (b, "B"), (late, "N")]:
        checks.allowed(f"{name} tritt bei", user.put(f"{room}/players/{user.uid}", player(name)))
    checks.denied("Name mit 17 Zeichen", a.put(f"{room}/players/{a.uid}/name", "x" * 17))
    checks.denied("Leerer Name", a.put(f"{room}/players/{a.uid}/name", ""))
    checks.denied("Zusatzfeld beim Spieler", a.put(f"{room}/players/{a.uid}/admin", True))
    checks.denied("A aendert den Namen von B", a.put(f"{room}/players/{b.uid}/name", "Doof"))
    checks.denied("A entfernt B", a.put(f"{room}/players/{b.uid}", None))
    checks.denied("A aendert die Phase", a.put(f"{room}/game/phase", "card"))
    checks.denied("A aendert Einstellungen", a.put(f"{room}/settings", settings))
    checks.allowed("Host aendert Einstellungen in der Lobby", host.put(f"{room}/settings", settings))
    checks.denied("Punkte-Schalter ist kein Ja oder Nein", host.put(f"{room}/settings", {**settings, "withPoints": 1}))
    checks.allowed("Host schaltet Punkte ein", host.put(f"{room}/settings", with_points))
    checks.denied("A gibt sich selbst Punkte", a.put(f"{room}/game/scores", {a.uid: 5}))
    checks.denied("Host schreibt unbekanntes Feld", host.put(f"{room}/extra", "x"))
    checks.denied("Host setzt unbekannte Phase", host.put(f"{room}/game/phase", "quatsch"))

    checks.allowed("Host startet die Runde", set_game("card"))
    checks.denied("Host aendert Einstellungen in der Runde", host.put(f"{room}/settings", settings))
    checks.denied("Host aendert nur die Kategorien in der Runde", host.put(f"{room}/settings/categories", "tiere"))
    checks.denied("Abstimmen vor der Abstimmung", vote(a, b))

    checks.allowed("Host startet die Abstimmung", set_game("voting"))
    checks.allowed("A stimmt ab", vote(a, b))
    checks.denied("A stimmt noch einmal ab", vote(a, host))
    checks.denied("A zieht die Stimme zurueck", a.put(f"votes/{code}/1_1/{a.uid}", None))
    checks.denied("B stimmt ohne Einloggen ab", b.put(f"votes/{code}/1_1/{b.uid}", a.uid))
    checks.denied("B loggt ohne Stimme ein", b.put(f"locked/{code}/1_1/{b.uid}", True))
    checks.denied("B stimmt fuer sich selbst", vote(b, b))
    checks.denied("B stimmt fuer jemanden ausserhalb der Runde", vote(b, late))
    checks.denied("Nachzuegler stimmt ab", vote(late, a))
    checks.denied("Stimmen vor dem Auszaehlen lesen", b.get(f"votes/{code}/1_1"))
    checks.denied("Auch der Host sieht sie nicht vorher", host.get(f"votes/{code}/1_1"))
    checks.denied("Raten waehrend der Abstimmung", guess(a))
    checks.allowed("Zaehler der Eingeloggten lesen", b.get(f"locked/{code}/1_1"))

    checks.allowed("Host zaehlt aus", set_game("counted"))
    checks.denied("B stimmt zu spaet ab", vote(b, a))
    checks.allowed("Stimmen nach dem Auszaehlen lesen", b.get(f"votes/{code}/1_1"))

    checks.allowed("Gleichstand, weiterspielen", set_game("card", attempt=2))
    checks.allowed("Zweite Abstimmung", set_game("voting", attempt=2))
    checks.denied("Alte Stimme kommt verspaetet an", vote(b, a, "1_1"))
    checks.allowed("B stimmt in der zweiten Abstimmung ab", vote(b, a, "1_2"))
    checks.allowed("Host zaehlt wieder aus", set_game("counted", attempt=2))
    checks.denied("Aufloesen mit unbekannter Person", set_game("imposter", attempt=2, outcome="niemand"))
    checks.allowed("Host loest auf", set_game("imposter", attempt=2, outcome=a.uid))

    checks.denied("Jemand anderes raet", guess(b))
    checks.denied("Leerer Tipp", guess(a, ""))
    checks.denied("Tipp mit 41 Zeichen", guess(a, "x" * 41))
    checks.denied("Tipp fuer eine andere Runde", guess(a, round_number=2))
    checks.allowed("Der Gewaehlte raet", guess(a))
    checks.denied("Zweiter Tipp in derselben Runde", guess(a, "Pasta"))
    checks.denied("Punkte fuer jemanden ausserhalb der Runde",
                  set_game("word", attempt=2, outcome=a.uid, gains={late.uid: 1}))
    checks.denied("Drei Punkte in einer Runde", set_game("word", attempt=2, outcome=a.uid, gains={a.uid: 3}))
    checks.allowed("Host zeigt Wort und Punkte",
                   set_game("word", attempt=2, outcome=a.uid, gains={a.uid: 1, b.uid: 1}, scores={a.uid: 1, b.uid: 4}))
    checks.denied("Raten, wenn das Wort schon da ist", guess(a, "Pizza"))

    checks.allowed("Host entfernt den Nachzuegler", host.put(f"{room}/players/{late.uid}", None))
    checks.denied("Entfernter meldet sich als offline", late.put(f"{room}/players/{late.uid}/online", False))
    checks.allowed("A verlaesst den Raum", a.put(f"{room}/players/{a.uid}", None))


def main():
    users = []
    checks = Checks()
    code = None
    try:
        users.extend(User() for _ in range(5))
        host = users[0]
        code = find_free_code(host)
        run(checks, code, *users)
    finally:
        if code:
            result = users[0].patch({f"rooms/{code}": None, f"votes/{code}": None, f"locked/{code}": None})
            checks.allowed("Host schliesst den Raum", result)
        deleted = sum(user.delete_account() for user in users)
        print(f"Aufgeraeumt: {deleted} von {len(users)} Testnutzern geloescht")
    print("Alles ok" if not checks.failed else f"{checks.failed} Pruefungen fehlgeschlagen")
    return 1 if checks.failed else 0


if __name__ == "__main__":
    sys.exit(main())
