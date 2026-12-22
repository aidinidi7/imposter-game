// Reine Logik fuer den Online-Raum. Kein DOM, kein Firebase, dadurch ohne Netz testbar.
import { MAX_PLAYERS, MIN_PLAYERS } from "./game.js";
import { addGains } from "./points.js";

export const MAX_NAME_LENGTH = 16;

/** Einheitliche Form, damit "Max " und "Max" derselbe Name sind. */
export function normalizeName(input) {
  return String(input ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
}

/** Prueft einen bereits normalisierten Namen. Fehlermeldung oder null. */
export function validateName(name, takenNames) {
  if (!name) return "Bitte gib deinen Namen ein.";
  if (name.length > MAX_NAME_LENGTH) return `Der Name darf höchstens ${MAX_NAME_LENGTH} Zeichen haben.`;
  const wanted = name.toLowerCase();
  if (takenNames.some((taken) => taken.toLowerCase() === wanted)) {
    return "Diesen Namen gibt es hier schon.";
  }
  return null;
}

/** Spieler im Raum in Beitrittsreihenfolge. */
export function playerList(players) {
  return Object.entries(players ?? {})
    .sort(([uidA, a], [uidB, b]) => a.joinedAt - b.joinedAt || (uidA < uidB ? -1 : 1))
    .map(([uid, { name, online }]) => ({ uid, name, online }));
}

/**
 * Teilnehmer einer Runde mit ihrer unsichtbaren Spielernummer. Steht ab Rundenbeginn
 * fest, damit sich der Imposter nicht aendert, wenn jemand kommt oder geht.
 */
export function createRoster(players, excludedUids = []) {
  const participants = playerList(players)
    .filter(({ uid }) => !excludedUids.includes(uid))
    .slice(0, MAX_PLAYERS);
  return Object.fromEntries(participants.map(({ uid, name }, i) => [uid, { number: i + 1, name }]));
}

/** Kennung einer Abstimmung: Nach einem Gleichstand gibt es in derselben Runde eine neue. */
export function ballotId({ round, attempt }) {
  return `${round}_${attempt}`;
}

/** Zaehlt aus. winner ist null bei Gleichstand oder wenn niemand abgestimmt hat. */
export function tallyVotes(votes) {
  const counts = {};
  for (const target of Object.values(votes ?? {})) counts[target] = (counts[target] ?? 0) + 1;
  const most = Math.max(0, ...Object.values(counts));
  const leaders = Object.keys(counts).filter((uid) => counts[uid] === most);
  return { counts, winner: leaders.length === 1 ? leaders[0] : null };
}

function newRound(game, { roster }) {
  if (Object.keys(roster ?? {}).length < MIN_PLAYERS) return null;
  // Der Punktestand gilt fuer den ganzen Raum, alles andere faengt neu an.
  const scores = game.scores ? { scores: game.scores } : {};
  return { phase: "card", round: game.round + 1, attempt: 1, roster, ...scores };
}

const TRANSITIONS = {
  start: { from: ["lobby", "word"], apply: newRound },
  // Wort gefaellt nicht oder kennt keiner. Eigene Aktion, damit ein Doppeltipp auf "start" nichts ueberspringt.
  skip: { from: ["card"], apply: newRound },
  startVoting: { from: ["card"], apply: (game) => ({ ...game, phase: "voting" }) },
  count: { from: ["voting"], apply: (game) => ({ ...game, phase: "counted" }) },
  keepPlaying: {
    from: ["counted"],
    apply: (game) => ({ ...game, phase: "card", attempt: game.attempt + 1 }),
  },
  resolve: {
    from: ["card", "counted"],
    apply: (game, { outcome }) => ({ ...game, phase: "imposter", ...(outcome ? { outcome } : {}) }),
  },
  // gains fehlt, wenn ohne Punkte gespielt wird.
  showWord: {
    from: ["imposter"],
    apply: (game, { gains }) => ({
      ...game, phase: "word", ...(gains ? { gains, scores: addGains(game.scores, gains) } : {}),
    }),
  },
  toLobby: { from: ["word"], apply: (game) => ({ ...game, phase: "lobby" }) },
};

/**
 * Naechster Spielstand nach einer Aktion des Hosts, oder null, wenn die Aktion in dieser
 * Phase nicht geht. So ueberspringt ein Doppeltipp keine Phase.
 */
export function nextGame(game, action, payload = {}) {
  const transition = TRANSITIONS[action];
  if (!transition?.from.includes(game.phase)) return null;
  return transition.apply(game, payload);
}

/**
 * Werte fuer createRound und buildWordPool. Der Zufallswert des Raums sorgt dafuer, dass ein
 * zufaellig wiederverwendeter Raumcode nicht dieselben Woerter bringt.
 */
export function roundSettings(code, room, version) {
  return {
    roomCode: `${code}-${room.seed}`,
    playerCount: Object.keys(room.game.roster).length,
    round: room.game.round,
    version,
    categories: room.settings.categories,
  };
}

export function uidByNumber(roster, number) {
  return Object.keys(roster).find((uid) => roster[uid].number === number) ?? null;
}

/** Ergebnis der Abstimmung, oder null, wenn ohne eindeutige Wahl aufgeloest wurde. */
export function resultFor(outcome, imposterUid) {
  if (!outcome) return null;
  return outcome === imposterUid ? "caught" : "escaped";
}
