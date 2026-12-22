// Einziges Modul, das Firebase kennt: anmelden, Raum anlegen, beitreten, beobachten, schreiben.
// Wer was darf, entscheiden die Sicherheitsregeln in database.rules.json.
import { firebaseConfig } from "./firebase-config.js";
import { MAX_PLAYERS } from "./game.js";
import { randomRoomCode } from "./invite.js";
import { playerList, validateName } from "./room.js";

const SDK_URL = "https://www.gstatic.com/firebasejs/13.5.1";
const TIMEOUT_MS = 10_000;
const ROOM_LIFETIME_MS = 24 * 60 * 60 * 1000; // Wie in den Sicherheitsregeln.
const MAX_CODE_ATTEMPTS = 20;

/** code: unavailable, not-found, full, name-taken, version oder denied. */
export class SyncError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.name = "SyncError";
    this.code = code;
  }
}

function toSyncError(error) {
  if (error instanceof SyncError) return error;
  const denied = /permission[_ ]denied/i.test(`${error?.code} ${error?.message}`);
  return new SyncError(denied ? "denied" : "unavailable", error);
}

/** Ohne Netz wartet Firebase endlos. Hier gibt es nach zehn Sekunden einen Fehler. */
async function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new SyncError("unavailable")), TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } catch (error) {
    throw toSyncError(error);
  } finally {
    clearTimeout(timer);
  }
}

function randomSeed() {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => alphabet[n % alphabet.length]).join("");
}

// In der Datenbank sind die Kategorien ein kurzer Text, im Rest der App eine Liste.
const packSettings = (settings) => ({ ...settings, categories: settings.categories.join(".") });

function unpackRoom(room) {
  if (!room) return null;
  const { settings } = room;
  return { ...room, settings: { ...settings, categories: settings.categories.split(".") } };
}

async function loadSdk() {
  const [app, auth, database] = await Promise.all(
    ["app", "auth", "database"].map((name) => import(`${SDK_URL}/firebase-${name}.js`)),
  );
  return { ...app, ...auth, ...database };
}

/**
 * Laedt das Firebase-SDK und meldet dieses Handy anonym an.
 * temporary: eigener Wegwerf-Nutzer nur fuer diese Seite. So koennen die Tests mehrere
 * Handys auf einer Seite simulieren.
 */
export async function createSync({ temporary = false } = {}) {
  const connecting = (async () => {
    const sdk = await loadSdk();
    const app = temporary
      ? sdk.initializeApp(firebaseConfig, randomSeed())
      : sdk.initializeApp(firebaseConfig);
    const auth = temporary
      ? sdk.initializeAuth(app, { persistence: sdk.inMemoryPersistence })
      : sdk.getAuth(app);
    const { user } = await sdk.signInAnonymously(auth);
    return { sdk, app, user };
  })();
  const { sdk, app, user } = await withTimeout(connecting);
  const { uid } = user;
  const db = sdk.getDatabase(app);
  const now = sdk.serverTimestamp;

  const at = (...parts) => sdk.ref(db, parts.join("/"));
  const update = (changes) => withTimeout(sdk.update(sdk.ref(db), changes));
  const readRoom = async (code) => (await withTimeout(sdk.get(at("rooms", code)))).val();
  const isExpired = (room) => room.updatedAt < Date.now() - ROOM_LIFETIME_MS;

  return {
    uid,

    /** Legt einen Raum mit freiem Code an und liefert den Code. */
    async createRoom({ name, settings, wordlistVersion }) {
      for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
        const code = randomRoomCode();
        const existing = await readRoom(code);
        if (existing && !isExpired(existing)) continue;
        try {
          await update({
            [`rooms/${code}`]: {
              hostUid: uid,
              updatedAt: now(),
              seed: randomSeed(),
              wordlistVersion,
              settings: packSettings(settings),
              players: { [uid]: { name, joinedAt: now(), online: true } },
              game: { phase: "lobby", round: 0, attempt: 1 },
            },
            [`votes/${code}`]: null,
            [`locked/${code}`]: null,
          });
          return code;
        } catch (error) {
          // Jemand war beim selben Code schneller: neuer Versuch mit anderem Code.
          if (error.code !== "denied") throw error;
        }
      }
      throw new SyncError("unavailable");
    },

    /** Tritt bei oder kommt zurueck. Wer schon im Raum ist, behaelt seinen Platz in der Reihe. */
    async joinRoom(code, name, wordlistVersion) {
      const room = await readRoom(code);
      if (!room || isExpired(room)) throw new SyncError("not-found");
      if (room.wordlistVersion !== wordlistVersion) throw new SyncError("version");
      const others = playerList(room.players).filter((player) => player.uid !== uid);
      if (others.length >= MAX_PLAYERS) throw new SyncError("full");
      if (validateName(name, others.map((player) => player.name))) throw new SyncError("name-taken");
      const joinedAt = room.players?.[uid]?.joinedAt ?? now();
      await update({ [`rooms/${code}/players/${uid}`]: { name, joinedAt, online: true } });
    },

    /**
     * Meldet jeden neuen Stand des Raums (null: Raum ist geschlossen) und haelt den eigenen
     * Online-Status aktuell. Erst nach dem Beitreten aufrufen.
     */
    watchRoom(code, onRoom, onConnection) {
      const online = at("rooms", code, "players", uid, "online");
      const ignore = () => {}; // Raum zu oder Spieler entfernt: Dann gibt es keinen Status mehr.
      let connected = false;

      const stopConnection = sdk.onValue(sdk.ref(db, ".info/connected"), (snapshot) => {
        connected = snapshot.val() === true;
        onConnection(connected);
        if (!connected) return;
        // Erst das Abmelden hinterlegen, dann anmelden, falls die Verbindung dazwischen abreisst.
        sdk.onDisconnect(online).set(false).then(() => sdk.set(online, true)).catch(ignore);
      });

      const stopRoom = sdk.onValue(at("rooms", code), (snapshot) => {
        const room = unpackRoom(snapshot.val());
        // Nach einem Neuladen meldet die alte Verbindung dieses Handy manchmal verspaetet ab.
        if (connected && room?.players?.[uid]?.online === false) sdk.set(online, true).catch(ignore);
        onRoom(room);
      }, () => onRoom(null));

      return () => {
        stopConnection();
        stopRoom();
        sdk.onDisconnect(online).cancel().catch(ignore);
      };
    },

    /** Wer schon eingeloggt ist. Wen jemand gewaehlt hat, steht hier nicht. */
    watchLocked(code, ballot, onUids) {
      return sdk.onValue(at("locked", code, ballot), (snapshot) => {
        onUids(Object.keys(snapshot.val() ?? {}));
      }, () => onUids([]));
    },

    /** Erst ab Phase "counted" aufrufen, vorher lehnt Firebase das Lesen ab. */
    watchVotes(code, ballot, onVotes) {
      return sdk.onValue(at("votes", code, ballot), (snapshot) => {
        onVotes(snapshot.val());
      }, () => onVotes(null));
    },

    setGame(code, game) {
      return update({ [`rooms/${code}/game`]: game, [`rooms/${code}/updatedAt`]: now() });
    },

    setSettings(code, settings) {
      return update({
        [`rooms/${code}/settings`]: packSettings(settings),
        [`rooms/${code}/updatedAt`]: now(),
      });
    },

    castVote(code, ballot, targetUid) {
      return update({
        [`votes/${code}/${ballot}/${uid}`]: targetUid,
        [`locked/${code}/${ballot}/${uid}`]: true,
      });
    },

    /** Ein Tipp pro Runde. Firebase nimmt ihn nur vom Gewaehlten an, solange das Wort nicht gezeigt ist. */
    submitGuess(code, guess) {
      return update({ [`rooms/${code}/guess`]: guess });
    },

    removePlayer(code, playerUid) {
      return update({ [`rooms/${code}/players/${playerUid}`]: null });
    },

    leaveRoom(code) {
      return update({ [`rooms/${code}/players/${uid}`]: null });
    },

    closeRoom(code) {
      return update({ [`rooms/${code}`]: null, [`votes/${code}`]: null, [`locked/${code}`]: null });
    },

    /** Nur fuer Wegwerf-Nutzer aus den Tests: loescht den Nutzer und trennt die Verbindung. */
    async dispose() {
      if (!temporary) return;
      await sdk.deleteUser(user);
      await sdk.deleteApp(app);
    },
  };
}
