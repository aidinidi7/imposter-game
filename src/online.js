// Steuert den Online-Modus: verbindet Firebase (sync.js), Raum-Logik (room.js) und Screens.
import { createRound, MIN_PLAYERS, roleFor } from "./game.js";
import { buildRoomUrl, isOnlineCode } from "./invite.js";
import {
  createRoster, nextGame, normalizeName, playerList, roundSettings, uidByNumber, validateName,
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
  unavailable: "Keine Verbindung. Ihr könnt ohne Internet spielen.",
  denied: "Das hat nicht geklappt. Bitte versuch es noch einmal.",
};
const errorText = (error) => ERROR_TEXTS[error.code] ?? ERROR_TEXTS.unavailable;

/** So lange darf die Verbindung weg sein, bevor ein Hinweis kommt. Kurze Aussetzer sind normal. */
const DISCONNECT_NOTICE_MS = 2500;

const TOO_FEW_PLAYERS = `Ihr braucht mindestens ${MIN_PLAYERS} Leute.`;
const DISCONNECTED = "Verbindung weg, ich versuche es weiter.";

/** Knoepfe des Hosts pro Phase. id ist die Aktion fuer nextGame. */
const HOST_ACTIONS = {
  card: [{ id: "resolve", label: "Auflösen", armedLabel: "Wirklich auflösen?", wide: true }],
  imposter: [{ id: "showWord", label: "Wort zeigen", primary: true, wide: true }],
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
    onOffline() {
      step += 1;
      onOffline();
    },
    onBack: () => openHome(),
    onSubmitJoin: submitJoin,
    onLeave: leave,
    onShare: async () => view.showShareInfo(await shareLink(buildRoomUrl(session.code))),
    onRemove: removePlayer,
    onSettings: changeSettings,
    onStart: startRound,
    onAction: (id) => (id === "start" ? startRound() : act(id)),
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
      render();
    }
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
    const players = playerList(room.players).map((player) => ({
      ...player,
      isHost: player.uid === room.hostUid,
      isMe: player.uid === sync.uid,
    }));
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
    const { sync, code, room, connected } = session;
    const { game, settings } = room;
    const isHost = room.hostUid === sync.uid;
    const me = game.roster[sync.uid];
    const nameOf = (number) => (
      number === me?.number ? "Du" : game.roster[uidByNumber(game.roster, number)].name
    );

    const values = roundSettings(code, room, wordlistVersion);
    const round = createRound(values, wordPool(settings.categories));
    const waiting = playerList(room.players).filter(({ uid, online }) => online && !game.roster[uid]).length;
    const hostName = room.players[room.hostUid]?.name ?? "den Host";

    view.showRound({
      key: [code, game.round, game.attempt, game.phase, Boolean(me)].join("_"),
      code,
      round: game.round,
      phase: game.phase,
      isHost,
      connected,
      isPlaying: Boolean(me),
      starterName: nameOf(round.starter),
      playerCount: values.playerCount,
      waiting,
      role: me && game.phase === "card" ? roleFor(round, me.number, settings) : null,
      solution: {
        playerCount: values.playerCount,
        imposterNumber: round.imposter,
        imposterName: nameOf(round.imposter),
        word: round.word,
        // In der Aufloesung nur zeigen, wenn Hilfswoerter in dieser Runde an waren.
        helpWord: settings.showHelpWordToImposter ? round.helpWord : null,
      },
      actions: isHost ? HOST_ACTIONS[game.phase] ?? [] : [],
      status: !connected ? DISCONNECTED : session.problem ?? roundStatus(game.phase, isHost, hostName),
    });
  }

  function roundStatus(phase, isHost, hostName) {
    if (phase === "imposter") return "Der Imposter darf jetzt noch das Wort raten.";
    if (isHost) return null;
    return phase === "word" ? `Warten auf ${hostName}` : `${hostName} löst auf, wenn ihr fertig seid.`;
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

  async function startRound() {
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
    act("start", { roster });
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
