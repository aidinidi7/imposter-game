// Mehrere simulierte Handys gegen das echte Firebase-Projekt. Braucht Internet und
// veroeffentlichte Regeln. Raeumt Raum und Testnutzer am Ende wieder auf.
import { ballotId, createRoster, nextGame, playerList } from "../src/room.js";
import { createSync } from "../src/sync.js";
import { equal, ok, rejects, report, test } from "./harness.js";

const VERSION = 8;
const SETTINGS = {
  categories: ["essen", "orte"], showHintToImposter: false, showHelpWordToImposter: true, withPoints: true,
};

let host, ben, tom;
let code;
const seen = {}; // Was jedes Handy gerade vom Raum sieht.
const stops = [];

/** Wartet, bis check() etwas Wahres liefert, hoechstens 8 Sekunden. */
async function until(check, what) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Zeit abgelaufen: ${what}`);
}

function watch(name, sync) {
  stops.push(sync.watchRoom(code, (room) => { seen[name] = room; }, () => {}));
}

async function hostDoes(action, payload) {
  await host.setGame(code, nextGame(seen.host.game, action, payload));
  await until(() => ["host", "ben", "tom"].every((name) => (
    JSON.stringify(seen[name].game) === JSON.stringify(seen.host.game)
  )), `alle sehen ${action}`);
}

test("drei Handys melden sich an", async () => {
  [host, ben, tom] = await Promise.all([1, 2, 3].map(() => createSync({ temporary: true })));
  equal(new Set([host.uid, ben.uid, tom.uid]).size, 3);
});

test("Raum anlegen liefert vier Ziffern", async () => {
  code = await host.createRoom({ name: "Lena", settings: SETTINGS, wordlistVersion: VERSION });
  ok(/^\d{4}$/.test(code));
  watch("host", host);
  await until(() => seen.host, "Host sieht den Raum");
  equal(seen.host.settings, SETTINGS);
  equal(seen.host.game, { attempt: 1, phase: "lobby", round: 0 });
  equal(seen.host.hostUid, host.uid);
});

test("Beitreten wird bei allen sichtbar", async () => {
  await ben.joinRoom(code, "Ben", VERSION);
  await tom.joinRoom(code, "Tom", VERSION);
  watch("ben", ben);
  watch("tom", tom);
  await until(() => playerList(seen.host.players).length === 3 && seen.ben && seen.tom, "drei Spieler");
  equal(playerList(seen.host.players).map((p) => [p.name, p.online]), [["Lena", true], ["Ben", true], ["Tom", true]]);
});

test("unbekannter Raum", () => rejects(ben.joinRoom("0000", "Ben", VERSION), "not-found"));
test("andere Wortliste", () => rejects(ben.joinRoom(code, "Ben", VERSION + 1), "version"));
test("doppelter Name", () => rejects(ben.joinRoom(code, "tom", VERSION), "name-taken"));

test("Wiederkommen behält den Platz in der Reihe", async () => {
  await ben.joinRoom(code, "Benni", VERSION);
  await until(() => seen.host.players[ben.uid].name === "Benni", "neuer Name");
  equal(playerList(seen.host.players).map((p) => p.name), ["Lena", "Benni", "Tom"]);
});

test("Einstellungen nur vom Host", async () => {
  await rejects(ben.setSettings(code, SETTINGS), "denied");
  await host.setSettings(code, { ...SETTINGS, categories: ["tiere"] });
  await until(() => seen.ben.settings.categories[0] === "tiere", "neue Kategorie");
});

test("Runde starten kommt überall an", async () => {
  await hostDoes("start", { roster: createRoster(seen.host.players) });
  equal([seen.tom.game.phase, seen.tom.game.round], ["card", 1]);
  await rejects(ben.setGame(code, nextGame(seen.ben.game, "startVoting")), "denied");
});

test("Abstimmung mit Einloggen", async () => {
  await hostDoes("startVoting");
  const ballot = ballotId(seen.host.game);
  let locked = [];
  stops.push(host.watchLocked(code, ballot, (uids) => { locked = uids; }));
  await ben.castVote(code, ballot, tom.uid);
  await tom.castVote(code, ballot, ben.uid);
  await until(() => locked.length === 2, "zwei eingeloggt");
  await rejects(ben.castVote(code, ballot, host.uid), "denied");
  await hostDoes("count");
  await rejects(host.castVote(code, ballot, ben.uid), "denied");
  let votes = null;
  stops.push(tom.watchVotes(code, ballot, (value) => { votes = value; }));
  await until(() => votes, "Stimmen lesbar");
  equal([votes[ben.uid], votes[tom.uid]], [tom.uid, ben.uid]);
});

test("nach Gleichstand startet die Abstimmung leer", async () => {
  await hostDoes("keepPlaying");
  await hostDoes("startVoting");
  let locked = null;
  stops.push(ben.watchLocked(code, ballotId(seen.ben.game), (uids) => { locked = uids; }));
  await until(() => locked, "Zähler geladen");
  equal(locked, []);
});

test("nur der Gewählte rät, und nur einmal", async () => {
  await hostDoes("count");
  await hostDoes("resolve", { outcome: tom.uid });
  await rejects(ben.submitGuess(code, { round: 1, text: "Pizza" }), "denied");
  await tom.submitGuess(code, { round: 1, text: "Pizza" });
  await until(() => seen.ben.guess?.text === "Pizza", "Tipp kommt an");
  await rejects(tom.submitGuess(code, { round: 1, text: "Pasta" }), "denied");
});

test("Punktestand kommt überall an und bleibt in der nächsten Runde", async () => {
  await hostDoes("showWord", { gains: { [ben.uid]: 1, [tom.uid]: 1 } });
  equal(seen.tom.game.scores, { [ben.uid]: 1, [tom.uid]: 1 });
  await hostDoes("start", { roster: createRoster(seen.host.players) });
  equal([seen.tom.game.round, seen.tom.game.scores[ben.uid]], [2, 1]);
});

test("verlassen und entfernen", async () => {
  await tom.leaveRoom(code);
  await until(() => !seen.host.players[tom.uid], "Tom ist weg");
  await host.removePlayer(code, ben.uid);
  await until(() => !seen.ben.players[ben.uid], "Benni ist weg");
  equal(seen.host.game.roster[ben.uid].name, "Benni");
});

test("Raum schließen sehen alle", async () => {
  await host.closeRoom(code);
  await until(() => seen.ben === null && seen.host === null, "Raum ist weg");
});

test("Testnutzer aufräumen", async () => {
  stops.forEach((stop) => stop());
  await Promise.all([host, ben, tom].map((sync) => sync.dispose()));
});

report();
