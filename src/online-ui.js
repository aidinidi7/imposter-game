// Screens fuer den Online-Raum. Kennt weder Firebase noch Spielregeln, zeigt nur an und
// meldet Eingaben per Callback.
import { countWords, createCategoryPicker } from "./category-picker.js";
import { MAX_PLAYERS } from "./game.js";
import { createCrew } from "./pixels.js";
import { showScreen } from "./screens.js";

const $ = (id) => document.getElementById(id);

export function createOnlineUi({
  categories, onHost, onJoin, onOffline, onGuide, onBack, onSubmitJoin,
  onLeave, onShare, onRemove, onSettings, onStart,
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
    hint: $("lobby-hint"),
    helpWord: $("lobby-helpword"),
    status: $("lobby-status"),
    start: $("btn-start-room"),
  };

  let submitLabel = "";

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
    });
  }

  $("home-crew").replaceChildren(...createCrew(5, 5));
  $("btn-host").addEventListener("click", onHost);
  $("btn-join").addEventListener("click", onJoin);
  $("btn-offline").addEventListener("click", onOffline);
  $("btn-home-guide").addEventListener("click", onGuide);
  $("btn-join-back").addEventListener("click", onBack);
  $("btn-share-room").addEventListener("click", onShare);
  el.leave.addEventListener("click", onLeave);
  el.start.addEventListener("click", onStart);
  el.hint.addEventListener("change", reportSettings);
  el.helpWord.addEventListener("change", reportSettings);

  el.joinForm.addEventListener("submit", (event) => {
    event.preventDefault();
    onSubmitJoin({ code: el.joinCode.value.trim(), name: el.joinName.value });
  });

  function setText(target, text) {
    target.textContent = text ?? "";
    target.hidden = !text;
  }

  function createPlayerRow({ uid, name, online, isHost, isMe }, canRemove) {
    const row = document.createElement("li");
    row.classList.toggle("is-offline", !online);

    const label = document.createElement("span");
    label.className = "player-name";
    label.textContent = name;

    const tag = document.createElement("span");
    tag.className = "player-tag";
    tag.textContent = [isMe && "du", isHost && "Host", !online && "offline"].filter(Boolean).join(", ");

    row.append(...createCrew(1, 0), label, tag);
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

  return {
    showHome({ notice = null } = {}) {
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
        el.hint.checked = settings.showHintToImposter;
        el.helpWord.checked = settings.showHelpWordToImposter;
      }
      if (resetSettings) setText(el.shareInfo, null);

      const count = settings.categories.length;
      setText(el.status, status ?? (isHost ? null : `Warten auf ${hostName}\n${count} `
        + `${count === 1 ? "Kategorie" : "Kategorien"}, ${countWords(categories, settings.categories)} Wörter`));
      el.start.hidden = !isHost;
      el.start.disabled = !canStart;
      showScreen("screen-lobby");
    },

    showShareInfo(text) {
      setText(el.shareInfo, text);
    },
  };
}
