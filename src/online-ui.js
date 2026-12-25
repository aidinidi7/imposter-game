// Screens fuer den Online-Raum. Kennt weder Firebase noch Spielregeln, zeigt nur an und
// meldet Eingaben per Callback.
import { createCard, renderHelpWord, setWord } from "./card.js";
import { countWords, createCategoryPicker } from "./category-picker.js";
import { MAX_PLAYERS } from "./game.js";
import { slideIn } from "./motion.js";
import { createCrew, createOfflineIcon } from "./pixels.js";
import { showScreen } from "./screens.js";
import { renderScores } from "./scores-ui.js";
import { createVoting, renderTally } from "./voting-ui.js";

const $ = (id) => document.getElementById(id);

/** So lange sind neue Host-Knoepfe gesperrt, damit ein Doppeltipp nicht gleich den naechsten trifft. */
const ACTION_COOLDOWN_MS = 350;
const ARMED_MS = 3000;

const RESULT_LABELS = { caught: "Imposter erwischt", escaped: "Imposter gewinnt" };

export function createOnlineUi({
  categories, onHost, onJoin, onOffline, onGuide, onBack, onSubmitJoin,
  onLeave, onShare, onRemove, onSettings, onStart, onAction, onSelectVote, onLockVote, onGuess, onSpokenGuess,
}) {
  const el = {
    notice: $("home-notice"),
    joinForm: $("join-form"),
    joinTitle: $("join-title"),
    joinCodeField: $("join-code-field"),
    joinCode: $("join-code"),
    joinName: $("join-name"),
    joinError: $("join-error"),
    joinSubmit: $("join-submit"),
    leave: $("btn-leave"),
    lobbyRound: $("lobby-round"),
    lobbyCode: $("lobby-code"),
    shareInfo: $("lobby-share-info"),
    count: $("lobby-count"),
    players: $("lobby-players"),
    settings: $("lobby-settings"),
    points: $("lobby-points"),
    hint: $("lobby-hint"),
    helpWord: $("lobby-helpword"),
    status: $("lobby-status"),
    start: $("btn-start-room"),
    roundLeave: $("btn-round-leave"),
    room: $("online-room"),
    round: $("online-round"),
    starter: $("online-starter"),
    turnRow: $("online-turn-row"),
    turn: $("online-turn"),
    skip: $("btn-skip"),
    card: $("online-card"),
    waiting: $("online-waiting"),
    voting: $("online-voting"),
    tally: $("online-tally"),
    solution: $("online-solution"),
    result: $("online-result"),
    crew: $("online-crew"),
    imposter: $("online-imposter"),
    guessGroup: $("online-guess-group"),
    guessLabel: $("online-guess-label"),
    guess: $("online-guess"),
    verdict: $("online-verdict"),
    guessForm: $("guess-form"),
    guessInput: $("guess-input"),
    guessButton: $("btn-guess"),
    spokenButton: $("btn-guess-spoken"),
    scores: $("online-scores"),
    wordGroup: $("online-word-group"),
    wordLabel: $("online-word-label"),
    word: $("online-word"),
    solutionHelpWord: $("online-helpword"),
    roundStatus: $("online-status"),
    actions: $("online-actions"),
  };

  let submitLabel = "";
  const card = createCard(el.card);
  const voting = createVoting({
    root: el.voting,
    list: $("online-candidates"),
    lockButton: $("btn-lock"),
    onSelect: onSelectVote,
    onLock: onLockVote,
  });
  const tallyEl = {
    label: $("online-tally-label"),
    word: $("online-tally-word"),
    list: $("online-tally-list"),
  };
  // Was gerade auf dem Rundenscreen steht. Nur bei einem Wechsel wird er neu aufgebaut, sonst
  // klappt die Karte zu und die Animationen starten neu, sobald irgendwer kurz offline geht.
  let shownKey = null;
  let shownRound = null;

  const picker = createCategoryPicker({
    categories,
    categoryRoot: $("lobby-categories"),
    themeRoot: $("lobby-themes"),
    countEl: $("lobby-word-count"),
    onChange: reportSettings,
  });

  function reportSettings() {
    onSettings({
      categories: picker.get(),
      showHintToImposter: el.hint.checked,
      showHelpWordToImposter: el.helpWord.checked,
      withPoints: el.points.checked,
    });
  }

  $("home-crew").replaceChildren(...createCrew(5, 5));
  $("btn-host").addEventListener("click", onHost);
  $("btn-join").addEventListener("click", onJoin);
  $("btn-offline").append(createOfflineIcon());
  $("btn-offline").addEventListener("click", onOffline);
  // Der Einstieg ist nur ein Symbol. Ohne Netz ist er der einzige Weg ins Spiel, dann mit Text.
  const labelOfflineButton = () => { $("offline-label").hidden = navigator.onLine; };
  window.addEventListener("online", labelOfflineButton);
  window.addEventListener("offline", labelOfflineButton);
  labelOfflineButton();
  $("btn-home-guide").addEventListener("click", onGuide);
  $("btn-join-back").addEventListener("click", onBack);
  $("btn-share-room").addEventListener("click", onShare);
  el.leave.addEventListener("click", onLeave);
  el.roundLeave.addEventListener("click", onLeave);
  el.start.addEventListener("click", onStart);
  el.skip.addEventListener("click", () => onAction("skip"));
  el.points.addEventListener("change", reportSettings);
  el.hint.addEventListener("change", reportSettings);
  el.helpWord.addEventListener("change", reportSettings);

  el.joinForm.addEventListener("submit", (event) => {
    event.preventDefault();
    onSubmitJoin({ code: el.joinCode.value.trim(), name: el.joinName.value });
  });

  el.guessForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (el.guessInput.value.trim()) onGuess(el.guessInput.value);
    else el.guessInput.focus();
  });
  el.spokenButton.addEventListener("click", onSpokenGuess);

  function setText(target, text) {
    target.textContent = text ?? "";
    target.hidden = !text;
  }

  function createPlayerRow({ uid, name, online, isHost, isMe, points }, canRemove) {
    const row = document.createElement("li");
    row.classList.toggle("is-offline", !online);

    const label = document.createElement("span");
    label.className = "player-name";
    label.textContent = name;

    const tag = document.createElement("span");
    tag.className = "player-tag";
    tag.textContent = [isMe && "du", isHost && "Host", !online && "offline"].filter(Boolean).join(", ");

    row.append(...createCrew(1, 0), label, tag);
    if (points !== undefined) {
      const pointsEl = document.createElement("strong");
      pointsEl.className = "points";
      pointsEl.textContent = points;
      pointsEl.setAttribute("aria-label", `${points} ${points === 1 ? "Punkt" : "Punkte"}`);
      row.append(pointsEl);
    }
    if (canRemove && !isMe) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "player-remove";
      remove.textContent = "Entfernen";
      remove.setAttribute("aria-label", `${name} entfernen`);
      remove.addEventListener("click", () => onRemove({ uid, name }));
      row.append(remove);
    }
    return row;
  }

  /** armedLabel: Der Knopf braucht zwei Taps, damit niemand die Runde aus Versehen verraet. */
  function createAction({ id, label, armedLabel, primary, wide }) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = [primary ? "primary" : "ghost", wide && "wide"].filter(Boolean).join(" ");
    button.textContent = label;
    button.addEventListener("click", () => {
      if (!armedLabel || button.dataset.armed) {
        onAction(id);
        return;
      }
      button.dataset.armed = "true";
      button.textContent = armedLabel;
      setTimeout(() => {
        delete button.dataset.armed;
        button.textContent = label;
      }, ARMED_MS);
    });
    return button;
  }

  /** Mit Punktestand oder Tipp wird es eng, dann fallen die Gesichter und der grosse Name weg. */
  function renderSolution({ imposterName, isMe, result, guess, isGuessed, word }, { phase, withScores }) {
    // Der Host entscheidet ueber Tippfehler und laut Gesagtes und sieht dafuer das Wort schon vorher.
    const showsWord = phase === "word" || Boolean(guess && guess.isJudge && !guess.isRight);
    const isShort = withScores || Boolean(guess);
    el.crew.hidden = isShort && !(guess?.isSpoken && !showsWord);
    el.imposter.hidden = isShort;
    setWord(el.imposter, imposterName);
    const headline = isMe ? "Du warst der Imposter" : `${imposterName} war der Imposter`;
    setText(el.result, guess ? null : withScores ? headline : RESULT_LABELS[result] ?? "Imposter");

    el.guessGroup.hidden = !guess;
    if (guess) {
      const [mine, theirs] = guess.isSpoken ? ["Du hast", "hat"] : ["Du tippst", "tippt"];
      const verb = isMe ? mine : `${imposterName} ${theirs}`;
      el.guessLabel.textContent = `${verb} ${guess.isSpoken ? "es laut gesagt" : "auf"}`;
      el.guess.hidden = guess.isSpoken;
      setWord(el.guess, guess.text);
    }

    el.wordGroup.hidden = !showsWord;
    el.wordLabel.hidden = withScores;
    setWord(el.word, showsWord ? word : "");
    setText(el.verdict, withScores ? (isGuessed ? "Wort erraten" : RESULT_LABELS[result]) : null);
  }

  function buildRound({
    round, starterName, turn, canSkip, phase, isPlaying, role, candidates, tally, solution, isGuessing, scores,
    actions,
  }) {
    el.round.textContent = round;
    if (shownRound !== null && shownRound !== round) slideIn(el.round);
    shownRound = round;
    el.starter.textContent = starterName;
    setText(el.turn, turn);
    el.skip.hidden = !canSkip;
    el.turnRow.hidden = !turn && !canSkip;

    const isSolved = phase === "imposter" || phase === "word";
    el.waiting.hidden = isPlaying;
    el.card.hidden = !isPlaying || phase !== "card";
    el.voting.hidden = !isPlaying || phase !== "voting";
    el.tally.hidden = !isPlaying || phase !== "counted";
    el.solution.hidden = !isPlaying || !isSolved;
    if (isGuessing && el.guessForm.hidden) el.guessInput.value = "";
    el.guessForm.hidden = !isGuessing;
    renderScores(el.scores, isPlaying ? scores : null);
    if (role) card.show(role);
    else card.hide();
    if (phase === "voting") voting.build(candidates);
    if (phase === "counted") renderTally(tallyEl, tally);
    if (isPlaying && isSolved) {
      // Zwischen Imposter und Wort bleibt alles stehen, nur das Wort kommt dazu.
      if (!el.crew.childElementCount || phase === "imposter") {
        el.crew.replaceChildren(...createCrew(solution.playerCount, solution.imposterNumber));
      }
      renderSolution(solution, { phase, withScores: Boolean(scores) });
      renderHelpWord(el.solutionHelpWord, phase === "word" ? solution.helpWord : null, "Hilfswort war");
    } else {
      el.crew.replaceChildren();
    }

    const buttons = actions.map(createAction);
    el.actions.replaceChildren(...buttons);
    el.actions.dataset.cooldown = "true";
    setTimeout(() => {
      if (el.actions.firstChild !== (buttons[0] ?? null)) return;
      delete el.actions.dataset.cooldown;
      updateActions();
    }, ACTION_COOLDOWN_MS);
  }

  function updateActions() {
    const locked = el.actions.dataset.cooldown || el.actions.dataset.offline;
    for (const button of [...el.actions.children, el.skip]) button.disabled = Boolean(locked);
  }

  return {
    showHome({ notice = null } = {}) {
      shownKey = null;
      shownRound = null;
      card.hide();
      setText(el.notice, notice);
      showScreen("screen-home");
    },

    /** mode: "host", "join" (Code eintippen) oder "link" (Code steht schon fest). */
    showJoin({ mode, code = "", name = "" }) {
      el.joinTitle.textContent = { host: "Raum hosten", join: "Raum beitreten", link: `Raum ${code}` }[mode];
      submitLabel = mode === "host" ? "Raum erstellen" : "Beitreten";
      el.joinCodeField.hidden = mode !== "join";
      el.joinCode.value = code;
      el.joinName.value = name;
      this.setJoinBusy(false);
      setText(el.joinError, null);
      showScreen("screen-join");
      (mode === "join" ? el.joinCode : el.joinName).focus();
    },

    setJoinBusy(busy) {
      el.joinSubmit.disabled = busy;
      el.joinSubmit.textContent = busy ? "Verbinde ..." : submitLabel;
    },

    showJoinError(message) {
      setText(el.joinError, message);
    },

    /**
     * settings bestimmt der Host an diesem Bildschirm. Seine Auswahl wird deshalb nur beim
     * Betreten der Lobby gesetzt (resetSettings), sonst wuerde sie beim Tippen zurueckspringen.
     */
    showLobby({ code, round, players, isHost, hostName, settings, canStart, status, resetSettings }) {
      el.leave.textContent = isHost ? "Raum schließen" : "Verlassen";
      el.lobbyRound.textContent = round > 0 ? `${round} ${round === 1 ? "Runde" : "Runden"} gespielt` : "";
      el.lobbyCode.textContent = code;
      el.count.textContent = `${players.length} von ${MAX_PLAYERS}`;
      el.players.replaceChildren(...players.map((player) => createPlayerRow(player, isHost)));

      el.settings.hidden = !isHost;
      if (isHost && resetSettings) {
        picker.set(settings.categories);
        el.points.checked = Boolean(settings.withPoints);
        el.hint.checked = settings.showHintToImposter;
        el.helpWord.checked = settings.showHelpWordToImposter;
      }
      if (resetSettings) setText(el.shareInfo, null);

      const count = settings.categories.length;
      setText(el.status, status ?? (isHost ? null : `Warten auf ${hostName}\n${count} `
        + `${count === 1 ? "Kategorie" : "Kategorien"}, ${countWords(categories, settings.categories)} Wörter`));
      el.start.hidden = !isHost;
      el.start.disabled = !canStart;
      shownKey = null;
      showScreen("screen-lobby");
    },

    /**
     * role ist null, wenn man in dieser Phase keine Karte sieht. key aendert sich genau dann,
     * wenn der Screen neu aufgebaut werden soll. vote ist nur waehrend der Abstimmung gesetzt.
     */
    showRound(round) {
      el.roundLeave.textContent = round.isHost ? "Raum schließen" : "Verlassen";
      const { playerCount, waiting } = round;
      el.room.textContent = waiting
        ? `Raum ${round.code}\n${playerCount} Spieler, ${waiting} ${waiting === 1 ? "wartet" : "warten"}`
        : `Raum ${round.code}, ${playerCount} Spieler`;
      setText(el.roundStatus, round.status);
      if (round.key !== shownKey) buildRound(round);
      shownKey = round.key;
      if (round.vote) voting.update({ ...round.vote, connected: round.connected });
      el.guessButton.disabled = !round.connected;
      el.spokenButton.disabled = !round.connected;
      if (round.connected) delete el.actions.dataset.offline;
      else el.actions.dataset.offline = "true";
      updateActions();
      showScreen("screen-round");
    },

    showShareInfo(text) {
      setText(el.shareInfo, text);
    },
  };
}
