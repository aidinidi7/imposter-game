// Punkte und Raten im Online-Raum. Reine Logik ohne DOM und Firebase.

export const MAX_GUESS_LENGTH = 40;

const POINTS = { rightVote: 1, rightGuess: 1, escaped: 2 };
const UMLAUTS = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/** Nur Buchstaben und Ziffern, damit Schreibweise, Umlaute und Bindestriche egal sind. */
function simplify(text) {
  return text.normalize("NFC").toLowerCase()
    .replace(/[äöüß]/g, (letter) => UMLAUTS[letter])
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/** Genauer Treffer. Bei allem anderen, auch bei Tippfehlern, entscheidet der Host. */
export function isRightGuess(guess, word) {
  return simplify(guess) === simplify(word);
}

/**
 * Punkte dieser Runde als { uid: Punkte }, nur fuer die, die welche bekommen.
 * outcome fehlt, wenn ohne klare Wahl aufgeloest wurde: Dann gibt es keine.
 */
export function roundGains({ outcome, imposterUid, votes, isGuessed }) {
  if (!outcome) return {};
  if (outcome !== imposterUid) return { [imposterUid]: POINTS.escaped };
  const gains = Object.fromEntries(Object.entries(votes ?? {})
    .filter(([, target]) => target === imposterUid)
    .map(([uid]) => [uid, POINTS.rightVote]));
  if (isGuessed) gains[imposterUid] = POINTS.rightGuess;
  return gains;
}

export function addGains(scores, gains) {
  const result = { ...scores };
  for (const [uid, points] of Object.entries(gains)) result[uid] = (result[uid] ?? 0) + points;
  return result;
}

/** Ergaenzt points und sortiert absteigend. Bei gleichen Punkten bleibt die Reihenfolge. */
export function rankPlayers(players, scores) {
  return players
    .map((player) => ({ ...player, points: scores?.[player.uid] ?? 0 }))
    .sort((a, b) => b.points - a.points);
}
