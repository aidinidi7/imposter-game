import { buildWordPool, createRound, turnFor } from "../src/game.js";
import {
  createRoster, nextGame, normalizeName, playerList, ballotId, resultFor, roundSettings,
  tallyVotes, uidByNumber, validateName,
} from "../src/room.js";
import { addGains, isRightGuess, rankPlayers, readGuess, roundGains, SPOKEN_GUESS } from "../src/points.js";
import { buildInviteUrl, buildRoomUrl, parseInvite, parseRoomLink } from "../src/invite.js";
import { CATEGORIES } from "../src/words.js";
import { equal, ok, report, test } from "./harness.js";

/** Spieler a, b, c, ... in Beitrittsreihenfolge, absichtlich umgekehrt eingetragen. */
function players(count) {
  const entries = Array.from({ length: count }, (_, i) => {
    const uid = String.fromCharCode(97 + i);
    return [uid, { name: uid.toUpperCase(), joinedAt: 1000 + i, online: true }];
  });
  return Object.fromEntries(entries.reverse());
}

const [P2, P3, P4, P11] = [2, 3, 4, 11].map(players);
const R2 = createRoster(P2);
const R3 = createRoster(P3);
const LOBBY = { phase: "lobby", round: 0, attempt: 1 };
const CARD = { phase: "card", round: 1, attempt: 1, roster: R3 };
const COUNTED = { ...CARD, phase: "counted" };
const WORD = { ...CARD, phase: "word", outcome: "a" };

function roundOf(attempt) {
  const room = {
    seed: "abc123def456",
    settings: { categories: ["essen", "orte"] },
    game: { ...CARD, round: 3, attempt },
  };
  const settings = roundSettings("4827", room, 8);
  return createRound(settings, buildWordPool(CATEGORIES, settings.categories));
}

test("Name wird aufgeräumt", () => equal(normalizeName("  Max   M "), "Max M"));
test("nur Leerzeichen ist kein Name", () => ok(validateName(normalizeName("   "), [])));
test("16 Zeichen ok, 17 nicht", () => {
  equal(validateName("a".repeat(16), []), null);
  ok(validateName("a".repeat(17), []));
});
test("doppelter Name, Schreibweise egal", () => ok(validateName("lena", ["Lena"])));

test("Spielerliste in Beitrittsreihenfolge", () => equal(playerList(P3).map((p) => p.uid), ["a", "b", "c"]));
test("leerer Raum hat keine Spieler", () => equal(playerList(null), []));
test("Roster in Beitrittsreihenfolge", () => equal(createRoster(P3), {
  a: { number: 1, name: "A" }, b: { number: 2, name: "B" }, c: { number: 3, name: "C" },
}));
test("Roster ohne Ausgeschlossene hat keine Lücke", () => equal(createRoster(P4, ["b"]).c.number, 2));
test("Roster mit höchstens 10", () => equal(Object.keys(createRoster(P11)).length, 10));

test("klare Mehrheit", () => equal(tallyVotes({ a: "b", c: "b", b: "a" }).winner, "b"));
test("Gleichstand", () => equal(tallyVotes({ a: "b", b: "a" }).winner, null));
test("keine Stimmen", () => equal(tallyVotes(null), { counts: {}, winner: null }));

test("Start mit 2 geht nicht", () => equal(nextGame(LOBBY, "start", { roster: R2 }), null));
test("Start zählt Runde hoch", () => equal(nextGame({ ...WORD, round: 3 }, "start", { roster: R3 }).round, 4));
test("neue Runde beginnt ohne altes Ergebnis", () => {
  const game = nextGame({ ...WORD, attempt: 3 }, "start", { roster: R3 });
  equal([game.phase, game.attempt, "outcome" in game], ["card", 1, false]);
});
test("Doppeltipp überspringt nichts", () => {
  equal(nextGame(nextGame(LOBBY, "start", { roster: R3 }), "start", { roster: R3 }), null);
});
test("Wort überspringen: neue Runde, Punktestand bleibt", () => {
  const game = nextGame({ ...CARD, round: 3, attempt: 2, scores: { a: 2 } }, "skip", { roster: R3 });
  equal(game, { phase: "card", round: 4, attempt: 1, roster: R3, scores: { a: 2 } });
});
test("Überspringen geht nur, solange die Karte zu sehen ist", () => {
  equal([LOBBY, COUNTED, WORD].map((game) => nextGame(game, "skip", { roster: R3 })), [null, null, null]);
  equal(nextGame(CARD, "skip", { roster: R2 }), null);
});
test("ganze Runde mit Abstimmung", () => {
  let game = nextGame(LOBBY, "start", { roster: R3 });
  const phases = [game.phase];
  for (const [action, payload] of [
    ["startVoting"], ["count"], ["resolve", { outcome: "b" }], ["showWord"], ["toLobby"],
  ]) {
    game = nextGame(game, action, payload);
    phases.push(game.phase);
  }
  equal(phases, ["card", "voting", "counted", "imposter", "word", "lobby"]);
  equal([game.round, game.outcome], [1, "b"]);
});
test("unbekannte Aktion ändert nichts", () => equal(nextGame(CARD, "quatsch"), null));
test("Gleichstand behält Runde und Teilnehmer", () => {
  const g = nextGame({ ...COUNTED, round: 3, attempt: 1, roster: R3 }, "keepPlaying");
  equal([g.phase, g.round, g.attempt, g.roster], ["card", 3, 2, R3]);
});
test("neue Abstimmung nach Gleichstand bekommt eigene Stimmen", () => {
  equal([ballotId(COUNTED), ballotId(nextGame(COUNTED, "keepPlaying"))], ["1_1", "1_2"]);
});
test("nach Gleichstand gleiches Wort und gleicher Imposter", () => equal(roundOf(1), roundOf(2)));
test("Raumcode und Zufallswert ergeben den Seed", () => {
  const room = { seed: "abc123def456", settings: { categories: ["essen"] }, game: CARD };
  equal(roundSettings("4827", room, 8), {
    roomCode: "4827-abc123def456", playerCount: 3, round: 1, version: 8, categories: ["essen"],
  });
});

test("Auflösen ohne Abstimmung hat kein Ergebnis", () => {
  equal(resultFor(nextGame(CARD, "resolve").outcome, "a"), null);
});
test("erwischt und entkommen", () => equal([resultFor("a", "a"), resultFor("b", "a")], ["caught", "escaped"]));
test("Imposter verlässt den Raum, Name bleibt im Roster", () => equal(R3[uidByNumber(R3, 1)].name, "A"));
test("unbekannte Nummer", () => equal(uidByNumber(R3, 9), null));

const PAGE = { origin: "https://example.org", pathname: "/imposter-game/" };
const OFFLINE_ROOM = {
  roomCode: "4827", playerCount: 4, categories: ["essen"], showHintToImposter: true, showHelpWordToImposter: false,
};
test("Raumlink bauen und lesen", () => {
  const url = buildRoomUrl("4827", PAGE);
  equal(url, "https://example.org/imposter-game/#o=4827");
  equal(parseRoomLink(new URL(url).hash), "4827");
});
test("kaputte Raumlinks", () => equal(["#o=12", "#o=abcd", "#o=48271", "#", ""].map(parseRoomLink), [null, null, null, null, null]));
test("Online-Link und Offline-Einladung werden nicht verwechselt", () => {
  equal(parseInvite("#o=4827"), null);
  const { hash } = new URL(buildInviteUrl(OFFLINE_ROOM, PAGE));
  equal(parseRoomLink(hash), null);
  equal(parseInvite(hash), OFFLINE_ROOM);
});

test("Reihenfolge enthält alle genau einmal und beginnt beim Startspieler", () => {
  const words = buildWordPool(CATEGORIES, ["tiere"]);
  const orders = new Set();
  for (let round = 1; round <= 50; round++) {
    const settings = { roomCode: "4827-abc", playerCount: 5, round, version: 1, categories: ["tiere"] };
    const { order, starter } = createRound(settings, words);
    equal(order[0], starter);
    equal([...order].sort(), [1, 2, 3, 4, 5]);
    equal(createRound(settings, words).order, order);
    orders.add(order.join());
  }
  ok(orders.size > 20);
});

test("erwischt: ein Punkt für jede richtige Stimme", () => {
  const votes = { a: "b", c: "b", b: "a", d: "a" };
  equal(roundGains({ outcome: "b", imposterUid: "b", votes, isGuessed: false }), { a: 1, c: 1 });
  equal(roundGains({ outcome: "b", imposterUid: "b", votes, isGuessed: true }), { a: 1, b: 1, c: 1 });
});
test("Falscher gewählt: zwei Punkte für den Imposter, Raten zählt nicht", () => {
  equal(roundGains({ outcome: "a", imposterUid: "b", votes: { c: "b", b: "a" }, isGuessed: true }), { b: 2 });
});
test("ohne klare Wahl keine Punkte", () => {
  equal(roundGains({ outcome: undefined, imposterUid: "b", votes: { a: "b" }, isGuessed: true }), {});
});
test("Punkte werden addiert, das Original bleibt", () => {
  const before = { a: 2 };
  equal(addGains(before, { a: 1, b: 2 }), { a: 3, b: 2 });
  equal(addGains(undefined, { a: 1 }), { a: 1 });
  equal(before, { a: 2 });
});
test("Rangliste nach Punkten, sonst Beitrittsreihenfolge", () => {
  const list = [{ uid: "a" }, { uid: "b" }, { uid: "c" }];
  equal(rankPlayers(list, { c: 1 }).map((p) => [p.uid, p.points]), [["c", 1], ["a", 0], ["b", 0]]);
  equal(rankPlayers(list, undefined).map((p) => p.uid), ["a", "b", "c"]);
});
test("Tipp: Schreibweise egal, Tippfehler nicht", () => {
  for (const [guess, word] of [
    ["schildkröte ", "Schildkröte"], ["Schildkroete", "Schildkröte"], ["coca cola", "Coca-Cola"],
    ["beyonce", "Beyoncé"], ["Ben&Jerrys", "Ben & Jerry's"], ["apache207", "Apache 207"],
  ]) equal([guess, isRightGuess(guess, word)], [guess, true]);
  for (const guess of ["Schildkrötte", "Schild", "", "..."]) equal([guess, isRightGuess(guess, "Schildkröte")], [guess, false]);
});
test("Laut gesagter Tipp: immer der Host entscheidet, er zählt nie von selbst", () => {
  equal(readGuess(SPOKEN_GUESS, "Taco"), { text: SPOKEN_GUESS, isRight: false, isSpoken: true });
  equal(readGuess("taco", "Taco"), { text: "taco", isRight: true, isSpoken: false });
  equal(readGuess("Tako", "Taco"), { text: "Tako", isRight: false, isSpoken: false });
  const words = CATEGORIES.flatMap(({ words }) => words);
  equal(words.filter((word) => isRightGuess(SPOKEN_GUESS, word)), []);
});
test("Punktestand bleibt über Runden, Punkte der Runde nicht", () => {
  const solved = { ...WORD, phase: "imposter" };
  const shown = nextGame(solved, "showWord", { gains: { a: 1 } });
  equal([shown.phase, shown.gains, shown.scores], ["word", { a: 1 }, { a: 1 }]);
  const lobby = nextGame(shown, "toLobby");
  const next = nextGame(lobby, "start", { roster: R3 });
  equal([next.scores, "gains" in next], [{ a: 1 }, false]);
  equal("scores" in nextGame(solved, "showWord"), false);
});

test("turnFor nennt den eigenen Platz und die Nachbarn", () => {
  equal(turnFor([3, 1, 2], 3), { position: 1, previous: null, next: 1 });
  equal(turnFor([3, 1, 2], 1), { position: 2, previous: 3, next: 2 });
  equal(turnFor([3, 1, 2], 2), { position: 3, previous: 1, next: null });
});

report();
