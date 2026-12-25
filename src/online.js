// Steuert den Online-Modus: verbindet Firebase (sync.js), Raum-Logik (room.js) und Screens.
import { createRound, MIN_PLAYERS, roleFor, turnFor } from "./game.js";
import { MAX_GUESS_LENGTH, rankPlayers, readGuess, roundGains, SPOKEN_GUESS } from "./points.js";
import { buildRoomUrl, isOnlineCode } from "./invite.js";
import {
  ballotId, createRoster, nextGame, normalizeName, playerList, resultFor, roundSettings, tallyVotes,
  uidByNumber, validateName,
} from "./room.js";
import { shareLink } from "./share.js";
import { loadOnline, saveOnline } from "./storage.js";
import { createSync } from "./sync.js";
import { keepScreenOn } from "./wakelock.js";

const ERROR_TEXTS = {
  "not-found": "Diesen Raum gibt es nicht.",
  full: "Der Raum ist voll.",
  "name-taken": "Diesen Namen gibt es hier schon.",
  version: "Neue Version verfügbar. Bitte lade die Seite neu.",
  unavailable: "Keine Verbindung. Ohne Internet geht es auf der Startseite unten rechts.",
  denied: "Das hat nicht geklappt. Bitte versuch es noch einmal.",
};
const errorText = (error) => ERROR_TEXTS[error.code] ?? ERROR_TEXTS.unavailable;

/** So lange darf die Verbindung weg sein, bevor ein Hinweis kommt. Kurze Aussetzer sind normal. */
const DISCONNECT_NOTICE_MS = 2500;

const TOO_FEW_PLAYERS = `Ihr braucht mindestens ${MIN_PLAYERS} Leute.`;
const VOTE_TOO_LATE = "Deine Stimme kam zu spät.";
const DISCONNECTED = "Verbindung weg, ich versuche es weiter.";

/** Knoepfe des Hosts pro Phase, nach dem Auszaehlen je nach Ergebnis. id ist die Aktion fuer nextGame. */
const HOST_ACTIONS = {
  card: [
    { id: "resolve", label: "Auflösen", armedLabel: "Wirklich?" },
    { id: "startVoting", label: "Abstimmen", primary: true },
  ],
  voting: [{ id: "count", label: "Auszählen", wide: true }],
  chosen: [{ id: "resolve", label: "Auflösen", primary: true, wide: true }],
  tie: [
    { id: "resolve", label: "Auflösen", armedLabel: "Wirklich?" },
    { id: "keepPlaying", label: "Weiterspielen", primary: true },
  ],
  imposter: [{ id: "showWord", label: "Wort zeigen", primary: true, wide: true }],
  // Nur mit Punkten: Der erwischte Imposter darf erst noch raten.
  guessing: [{ id: "showWord", label: "Ohne Tipp weiter", wide: true }],
  judging: [
    { id: "rejectGuess", label: "Zählt nicht" },
    { id: "acceptGuess", label: "Zählt", primary: true },
  ],
  judgingSpoken: [
    { id: "rejectGuess", label: "Falsch" },
    { id: "acceptGuess", label: "Richtig", primary: true },
  ],
  word: [
    { id: "toLobby", label: "Zur Lobby" },
    { id: "start", label: "Nächste Runde", primary: true },
  ],
};

/**
 * @param createView  baut die Screens und bekommt dafuer die Callbacks (siehe online-ui.js)
 * @param confirm     Rueckfrage, liefert true oder false
 * @param ask         Rueckfrage mit zwei Antworten, liefert "ok", "cancel" oder "" (weggetippt)
 * @param wordPool    liefert zu Kategorien die Woerter mit Hilfswoertern
 * @param onOffline   wechselt in den Modus ohne Internet
 */
export function createOnline({
  createView, confirm, ask, defaultSettings, wordPool, wordlistVersion, onOffline,
}) {
  let syncPromise = null;
  // Der Raum, in dem dieses Handy gerade ist: { sync, code, room, settings, connected, stop, ... }
  let session = null;
  let joinMode = "join";
  // Zaehlt Wechsel zwischen den Screens. Eine Verbindung, die erst fertig wird, wenn man
  // schon woanders ist, darf einen nicht zurueckholen.
  let step = 0;

  const view = createView({
    onHost: () => openJoin("host"),
    onJoin: () => openJoin("join"),
    async onOffline() {
      const confirmed = await confirm({
        title: "Ohne Internet spielen",
        text: "Für unterwegs ohne Netz: Alle geben denselben Code ein, jeder wählt eine eigene Nummer. "
          + "Abgestimmt wird mündlich.",
        confirmLabel: "Weiter",
      });
      if (!confirmed) return;
      step += 1;
      onOffline();
    },
    onBack: () => openHome(),
    onSubmitJoin: submitJoin,
    onLeave: leave,
    onShare: async () => view.showShareInfo(await shareLink(buildRoomUrl(session.code))),
    onRemove: removePlayer,
    onSettings: changeSettings,
    onStart: () => startRound("start"),
    onAction: handleAction,
    onSelectVote: selectVote,
    onLockVote: lockVote,
    onGuess: submitGuess,
    onSpokenGuess: () => submitGuess(SPOKEN_GUESS),
  });

  /** Firebase wird erst hier geladen, also nur, wenn jemand wirklich online spielt. */
  function connect() {
    syncPromise ??= createSync().catch((error) => {
      syncPromise = null;
      throw error;
    });
    return syncPromise;
  }

  function openHome(notice) {
    step += 1;
    view.showHome({ notice });
  }

  function openJoin(mode, code) {
    step += 1;
    joinMode = mode;
    view.showJoin({ mode, code, name: loadOnline().name });
  }

  async function submitJoin({ code, name: rawName }) {
    const name = normalizeName(rawName);
    const problem = joinMode !== "host" && !isOnlineCode(code)
      ? "Der Raumcode hat vier Ziffern."
      : validateName(name, []);
    view.showJoinError(problem);
    if (problem) return;

    const mine = ++step;
    view.setJoinBusy(true);
    try {
      const sync = await connect();
      const joined = joinMode === "host"
        ? await sync.createRoom({ name, settings: defaultSettings, wordlistVersion })
        : code;
      if (joinMode !== "host") await sync.joinRoom(code, name, wordlistVersion);
      if (mine !== step) {
        abandon(sync, joined);
        return;
      }
      const previous = loadOnline().code;
      if (previous && previous !== joined) sync.leaveRoom(previous).catch(() => {});
      enter(sync, joined, name);
    } catch (error) {
      if (mine === step) view.showJoinError(errorText(error));
    } finally {
      if (mine === step) view.setJoinBusy(false);
    }
  }

  /** Man ist schon wieder zurueckgegangen, bevor der Raum fertig war. */
  function abandon(sync, code) {
    const leaving = joinMode === "host" ? sync.closeRoom(code) : sync.leaveRoom(code);
    leaving.catch(() => {});
  }

  function enter(sync, code, name) {
    session?.stop();
    saveOnline({ name, code });
    const current = {
      sync, code, room: null, settings: null, connected: true, problem: null, screen: null, stop: null,
      // Abstimmung: eigene Auswahl (nur auf diesem Handy), wer eingeloggt ist, Stimmen nach dem Auszaehlen.
      ballotKey: null, stopBallot: null, choice: null, lockedUids: [], votes: null, tally: null,
      // castBallot: fuer welche Abstimmung dieses Handy eine Stimme abgeschickt hat.
      castBallot: null, voteTooLate: false,
    };
    session = current;
    let noticeTimer = null;
    const stopWatching = sync.watchRoom(code, (room) => {
      if (session === current) handleRoom(room);
    }, (connected) => {
      clearTimeout(noticeTimer);
      const apply = () => {
        current.connected = connected;
        if (session === current && current.room) render();
      };
      if (connected) apply();
      else noticeTimer = setTimeout(apply, DISCONNECT_NOTICE_MS);
    });
    current.stop = () => {
      clearTimeout(noticeTimer);
      current.stopBallot?.();
      stopWatching();
    };
  }

  function exit(notice) {
    session?.stop();
    session = null;
    keepScreenOn(false);
    saveOnline({ ...loadOnline(), code: null });
    openHome(notice);
  }

  function handleRoom(room) {
    const { sync } = session;
    if (!room) {
      exit("Der Host hat den Raum geschlossen.");
    } else if (!room.players?.[sync.uid]) {
      exit("Der Host hat dich entfernt.");
    } else {
      session.room = room;
      session.problem = null;
      followBallot();
      render();
    }
  }

  /** Verfolgt waehrend der Abstimmung, wer eingeloggt ist, und nach dem Auszaehlen die Stimmen. */
  function followBallot() {
    const current = session;
    const { sync, code, room: { game, settings } } = current;
    const ballot = ballotId(game);
    // Fuer die Punkte braucht der Host die Stimmen auch noch, wenn der Imposter schon feststeht.
    const needsVotes = game.phase === "counted" || (game.phase === "imposter" && settings.withPoints);
    const key = game.phase === "voting" ? `voting:${ballot}` : needsVotes ? `votes:${ballot}` : null;
    if (key === current.ballotKey) return;

    current.stopBallot?.();
    Object.assign(current, {
      ballotKey: key, stopBallot: null, lockedUids: [], votes: null, tally: null, voteTooLate: false,
    });
    const receive = (changes) => {
      if (session !== current || current.ballotKey !== key) return;
      Object.assign(current, changes);
      render();
    };
    if (game.phase === "voting") {
      current.choice = null;
      current.stopBallot = sync.watchLocked(code, ballot, (lockedUids) => receive({ lockedUids }));
    } else if (key) {
      current.stopBallot = sync.watchVotes(code, ballot, (votes) => receive({
        votes,
        tally: tallyVotes(votes),
        voteTooLate: current.castBallot === ballot && !votes?.[sync.uid],
      }));
    }
  }

  function selectVote(uid) {
    session.choice = uid;
    render();
  }

  function lockVote() {
    const current = session;
    const { sync, code, choice, room: { game } } = current;
    if (game.phase !== "voting" || !choice) return;
    current.problem = null;
    current.castBallot = ballotId(game);
    sync.castVote(code, current.castBallot, choice).catch((error) => {
      // Wurde inzwischen ausgezaehlt, zeigt das Ergebnis, dass die Stimme zu spaet kam.
      if (session !== current || current.room.game.phase !== "voting") return;
      current.problem = errorText(error);
      render();
    });
  }

  function submitGuess(input) {
    const current = session;
    const { sync, code, room: { game } } = current;
    const text = normalizeName(input).slice(0, MAX_GUESS_LENGTH);
    if (game.phase !== "imposter" || !text) return;
    current.problem = null;
    sync.submitGuess(code, { round: game.round, text }).catch((error) => {
      if (session !== current || current.room.game.phase !== "imposter") return;
      current.problem = errorText(error);
      render();
    });
  }

  /** Alles, was sich aus dem Raum fuer die laufende Runde ergibt. Auf jedem Handy gleich. */
  function solveRound() {
    const { code, room } = session;
    const { game, guess, settings } = room;
    const round = createRound(roundSettings(code, room, wordlistVersion), wordPool(settings.categories));
    const imposterUid = uidByNumber(game.roster, round.imposter);
    const result = resultFor(game.outcome, imposterUid);
    const canGuess = Boolean(settings.withPoints) && result === "caught";
    const text = canGuess && guess?.round === game.round ? guess.text : null;
    return {
      round, imposterUid, result, canGuess,
      guess: text && readGuess(text, round.word),
    };
  }

  /** Welche Knoepfe der Host gerade bekommt, siehe HOST_ACTIONS. */
  function actionKey({ result, canGuess, guess }) {
    const { room: { game, settings }, tally } = session;
    if (game.phase === "counted") return tally && (tally.winner ? "chosen" : "tie");
    if (game.phase !== "imposter" || !settings.withPoints || !result) return game.phase;
    if (!tally) return null; // Ohne die Stimmen gaebe es falsche Punkte.
    if (!canGuess) return "imposter";
    if (!guess) return "guessing";
    if (guess.isSpoken) return "judgingSpoken";
    return guess.isRight ? "imposter" : "judging";
  }

  /** Teilnehmer dieser Runde, die schon eingeloggt sind. */
  function lockedCount({ room, lockedUids }) {
    return lockedUids.filter((uid) => room.game.roster[uid]).length;
  }

  function render() {
    const inLobby = session.room.game.phase === "lobby";
    const entered = session.screen !== (inLobby ? "lobby" : "round");
    session.screen = inLobby ? "lobby" : "round";
    keepScreenOn(!inLobby);
    if (inLobby) renderLobby(entered);
    else renderRound();
  }

  function renderLobby(entered) {
    if (entered) session.settings = session.room.settings;
    const { sync, code, room, connected } = session;
    const isHost = room.hostUid === sync.uid;
    const settings = isHost ? session.settings : room.settings;
    const joined = playerList(room.players).map((player) => ({
      ...player,
      isHost: player.uid === room.hostUid,
      isMe: player.uid === sync.uid,
    }));
    const players = settings.withPoints ? rankPlayers(joined, room.game.scores) : joined;
    const blocker = lobbyBlocker({ isHost, connected, players, settings });
    view.showLobby({
      code,
      round: room.game.round,
      players,
      isHost,
      hostName: room.players[room.hostUid]?.name ?? "den Host",
      settings,
      canStart: !blocker,
      status: blocker ?? session.problem,
      resetSettings: entered,
    });
  }

  function renderRound() {
    const { sync, code, room, connected, tally, choice, lockedUids } = session;
    const { game, settings } = room;
    const isHost = room.hostUid === sync.uid;
    const me = game.roster[sync.uid];
    const nameOf = (uid) => (uid === sync.uid ? "Du" : game.roster[uid].name);
    const byNumber = Object.keys(game.roster).sort((a, b) => game.roster[a].number - game.roster[b].number);

    const solved = solveRound();
    const { round, imposterUid, result, canGuess, guess } = solved;
    const showsPoints = Boolean(settings.withPoints) && game.phase === "word";
    const gains = game.gains ?? {};
    const waiting = playerList(room.players).filter(({ uid, online }) => online && !game.roster[uid]).length;
    const hostName = room.players[room.hostUid]?.name ?? "den Host";

    view.showRound({
      key: [code, game.round, game.attempt, game.phase, Boolean(me), Boolean(tally), Boolean(guess)].join("_"),
      code,
      round: game.round,
      phase: game.phase,
      isHost,
      connected,
      isPlaying: Boolean(me),
      starterName: nameOf(uidByNumber(game.roster, round.starter)),
      turn: me && game.phase === "card" ? turnText(round.order, me.number, game.roster) : null,
      playerCount: byNumber.length,
      waiting,
      role: me && game.phase === "card" ? roleFor(round, me.number, settings) : null,
      candidates: byNumber.filter((uid) => uid !== sync.uid).map((uid) => ({ uid, name: game.roster[uid].name })),
      vote: me && game.phase === "voting"
        ? { selected: choice, hasLocked: lockedUids.includes(sync.uid) }
        : null,
      tally: tally && {
        winnerName: tally.winner && nameOf(tally.winner),
        rows: byNumber
          .filter((uid) => tally.counts[uid])
          .sort((a, b) => tally.counts[b] - tally.counts[a])
          .map((uid) => ({ name: nameOf(uid), count: tally.counts[uid] })),
      },
      solution: {
        playerCount: byNumber.length,
        imposterNumber: round.imposter,
        imposterName: nameOf(imposterUid),
        isMe: imposterUid === sync.uid,
        result,
        guess: guess && game.phase === "imposter" ? { ...guess, isJudge: isHost } : null,
        isGuessed: canGuess && Boolean(gains[imposterUid]),
        word: round.word,
        // In der Aufloesung nur zeigen, wenn Hilfswoerter in dieser Runde an waren.
        helpWord: settings.showHelpWordToImposter ? round.helpWord : null,
      },
      isGuessing: canGuess && !guess && game.phase === "imposter" && imposterUid === sync.uid,
      scores: showsPoints
        ? rankPlayers(byNumber.map((uid) => ({ uid, name: nameOf(uid), gain: gains[uid] ?? 0 })), game.scores)
        : null,
      canSkip: isHost && game.phase === "card",
      actions: isHost ? HOST_ACTIONS[actionKey(solved)] ?? [] : [],
      status: !connected ? DISCONNECTED : session.problem ?? roundStatus({ isHost, hostName, ...solved }),
    });
  }

  function turnText(order, myNumber, roster) {
    const { position, previous, next } = turnFor(order, myNumber);
    const nameOf = (number) => roster[uidByNumber(roster, number)].name;
    return previous === null
      ? `Nach dir kommt ${nameOf(next)}.`
      : `Du bist als ${position}. dran, nach ${nameOf(previous)}.`;
  }

  function roundStatus({ isHost, hostName, imposterUid, result, canGuess, guess }) {
    const { phase, attempt, roster, outcome } = session.room.game;
    if (phase === "counted" && session.voteTooLate) return VOTE_TOO_LATE;
    if (phase === "voting") return `${lockedCount(session)} von ${Object.keys(roster).length} eingeloggt`;
    if (phase === "imposter" && canGuess) {
      if (guess?.isRight) return "Treffer!";
      if (guess) return isHost ? (guess.isSpoken ? "War das richtig?" : "Zählt der Tipp?") : `${hostName} entscheidet, ob das zählt.`;
      return imposterUid === session.sync.uid ? null : `${roster[imposterUid].name} darf jetzt raten.`;
    }
    if (phase === "imposter") {
      // Bei einer falschen Wahl ist die Runde vorbei, dann gibt es nichts mehr zu raten.
      if (result !== "escaped") return "Der Imposter darf jetzt noch das Wort raten.";
      return outcome === session.sync.uid ? "Ihr habt dich gewählt." : `Ihr habt ${roster[outcome].name} gewählt.`;
    }
    if (phase === "card" && attempt > 1) return "Gleichstand, redet weiter.";
    if (isHost) return null;
    return phase === "card" ? `Danach startet ${hostName} die Abstimmung.` : `Warten auf ${hostName}`;
  }

  function handleAction(id) {
    if (id === "start" || id === "skip") startRound(id);
    else if (id === "count") countVotes();
    else if (id === "resolve") act("resolve", { outcome: session.tally?.winner });
    else if (id === "showWord") showWord();
    else if (id === "acceptGuess") showWord(true);
    else if (id === "rejectGuess") showWord(false);
    else act(id);
  }

  /** counts: Entscheidung des Hosts. Ohne sie zaehlt nur ein genauer Treffer. */
  function showWord(counts) {
    const { room: { game, settings }, votes } = session;
    if (!settings.withPoints) {
      act("showWord");
      return;
    }
    const { imposterUid, guess } = solveRound();
    const isGuessed = Boolean(guess) && (counts ?? guess.isRight);
    act("showWord", { gains: roundGains({ outcome: game.outcome, imposterUid, votes, isGuessed }) });
  }

  async function countVotes() {
    const current = session;
    const missing = Object.keys(current.room.game.roster).length - lockedCount(current);
    if (missing > 0) {
      const confirmed = await confirm({
        title: "Trotzdem auszählen?",
        text: missing === 1 ? "Es fehlt noch 1 Stimme." : `Es fehlen noch ${missing} Stimmen.`,
        confirmLabel: "Auszählen",
      });
      if (!confirmed || session !== current) return;
    }
    act("count");
  }

  /** Aktion des Hosts. Passt sie nicht mehr zur Phase, passiert nichts. */
  function act(action, payload) {
    const { sync, code, room } = session;
    const game = nextGame(room.game, action, payload);
    if (!game) return false;
    const current = session;
    current.problem = null;
    sync.setGame(code, game).catch((error) => {
      current.problem = errorText(error);
      if (session === current) render();
    });
    return true;
  }

  /** action: "start" nach Lobby oder Aufloesung, "skip" fuer ein anderes Wort mitten in der Runde. */
  async function startRound(action) {
    const current = session;
    const missing = playerList(current.room.players).filter(({ uid, online }) => !online && uid !== current.sync.uid);
    let excluded = [];
    if (missing.length > 0) {
      const names = new Intl.ListFormat("de").format(missing.map(({ name }) => name));
      const single = missing.length === 1;
      const answer = await ask({
        title: single ? `Ohne ${names} spielen?` : "Ohne sie spielen?",
        text: `${names} ${single ? "ist" : "sind"} gerade nicht verbunden.`,
        confirmLabel: single ? "Ohne spielen" : "Ohne sie",
        cancelLabel: "Mitspielen lassen",
      });
      if (!answer || session !== current) return;
      if (answer === "ok") excluded = missing.map(({ uid }) => uid);
    }
    const roster = createRoster(current.room.players, excluded);
    if (Object.keys(roster).length < MIN_PLAYERS) {
      current.problem = TOO_FEW_PLAYERS;
      render();
      return;
    }
    act(action, { roster });
  }

  function lobbyBlocker({ isHost, connected, players, settings }) {
    if (!connected) return DISCONNECTED;
    if (!isHost) return null;
    if (settings.categories.length === 0) return "Wähle mindestens eine Kategorie.";
    if (players.length < MIN_PLAYERS) return TOO_FEW_PLAYERS;
    return null;
  }

  function changeSettings(settings) {
    const { sync, code } = session;
    session.settings = settings;
    session.problem = null;
    render();
    // Ohne Kategorie gibt es nichts zu speichern, Starten ist dann ohnehin gesperrt.
    if (settings.categories.length > 0) sync.setSettings(code, settings).catch(() => {});
  }

  async function removePlayer({ uid, name }) {
    const { sync, code } = session;
    const confirmed = await confirm({
      title: `${name} entfernen?`,
      text: "Mit dem Raumcode kann man wieder beitreten.",
      confirmLabel: "Entfernen",
    });
    if (confirmed) sync.removePlayer(code, uid).catch(() => {});
  }

  async function leave() {
    const { sync, code, room } = session;
    const isHost = room.hostUid === sync.uid;
    const inRound = room.game.phase !== "lobby";
    if (isHost || inRound) {
      const confirmed = await confirm(isHost
        ? { title: "Raum schließen?", text: "Dann ist der Raum für alle zu.", confirmLabel: "Schließen" }
        : { title: "Raum verlassen?", text: "Die Runde läuft noch.", confirmLabel: "Verlassen" });
      if (!confirmed || session?.code !== code) return;
    }
    exit();
    const leaving = isHost ? sync.closeRoom(code) : sync.leaveRoom(code);
    leaving.catch(() => {});
  }

  /** Zurueck in den Raum, in dem dieses Handy zuletzt war. Liefert false, wenn es keinen gibt. */
  function resume() {
    const { name, code } = loadOnline();
    if (!code || !name) return false;
    openHome(`Verbinde mit Raum ${code} ...`);
    const mine = step;
    connect()
      .then(async (sync) => {
        await sync.joinRoom(code, name, wordlistVersion);
        if (mine === step) enter(sync, code, name);
      })
      .catch((error) => {
        if (mine !== step) return;
        // Ohne Netz den Raum merken, ein Neuladen fuehrt dann wieder hinein.
        if (error.code === "not-found") saveOnline({ name, code: null });
        openHome(errorText(error));
      });
    return true;
  }

  /** Einladungslink geoeffnet: Wer schon in diesem Raum ist, kommt ohne Namenseingabe zurueck. */
  function openLink(code) {
    if (loadOnline().code === code && resume()) return;
    openJoin("link", code);
  }

  return { openHome, openLink, resume };
}
