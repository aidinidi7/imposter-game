// Alles, was das DOM anfasst. Kennt keine Spielregeln, meldet nur Eingaben per Callback.
import { createCard, renderHelpWord, setWord } from "./card.js";
import { countWords, createCategoryPicker } from "./category-picker.js";
import { MAX_PLAYERS, MIN_PLAYERS } from "./game.js";
import { slideIn } from "./motion.js";
import { createCrew } from "./pixels.js";
import { showScreen } from "./screens.js";
import { shareLink } from "./share.js";

const $ = (id) => document.getElementById(id);

/**
 * @param categories  [{ id, name, special, count }] fuer die Auswahl-Chips
 * @param defaults    { categories } Vorauswahl, wenn noch nichts gespeichert ist
 */
/** Oeffnet einen <dialog> und liefert beim Schliessen den Wert des gedrueckten Buttons ("ok", "cancel", ""). */
function openDialog(dialog) {
  return new Promise((resolve) => {
    dialog.returnValue = "";
    dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true });
    dialog.showModal();
  });
}

/** Button reagiert nach einem Tipp kurz nicht, damit ein Doppeltipp nicht zwei Runden weiterspringt. */
function onClickWithCooldown(button, handler, ms = 1000) {
  button.addEventListener("click", () => {
    button.disabled = true;
    setTimeout(() => {
      button.disabled = false;
    }, ms);
    handler();
  });
}

export function createUi({
  categories, defaults, onStart, onInvite, onRandomCode, onNext, onPrev, onSetRound, onSettings,
  onHome,
}) {
  // Ohne Touch-Listener zeigt iOS den gedrueckten Zustand (:active) der Tasten nicht an.
  document.addEventListener("touchstart", () => {}, { passive: true });

  // Tipp auf den abgedunkelten Hintergrund schliesst jeden Dialog.
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  const el = {
    form: $("setup-form"),
    brandCrew: $("brand-crew"),
    summary: $("room-summary"),
    summaryCode: $("summary-code"),
    summaryDetails: $("summary-details"),
    roomSettings: $("room-settings"),
    roomCode: $("room-code"),
    playerCount: $("player-count"),
    picker: $("player-picker"),
    hint: $("imposter-hint"),
    helpWord: $("imposter-helpword"),
    error: $("setup-error"),
    info: $("setup-info"),
    metaRoom: $("meta-room"),
    metaPlayer: $("meta-player"),
    round: $("round-number"),
    starter: $("round-starter"),
    check: $("round-check"),
    solution: $("solution"),
    solutionWord: $("solution-word"),
    solutionImposter: $("solution-imposter"),
    solutionCrew: $("solution-crew"),
    resolve: $("btn-resolve"),
    card: $("card"),
    solutionHelpWord: $("solution-helpword"),
  };

  // Zwischenstand des Setup-Formulars, bevor "Spiel starten" gedrueckt wird.
  const draft = { playerCount: 4, playerNumber: null };
  let lastRound = null;

  // ---------- Setup ----------

  const picker = createCategoryPicker({
    categories,
    categoryRoot: $("category-picker"),
    themeRoot: $("theme-picker"),
    countEl: $("word-count"),
  });

  function renderPlayerPicker() {
    el.playerCount.textContent = draft.playerCount;
    const buttons = Array.from({ length: draft.playerCount }, (_, i) => {
      const n = i + 1;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = n;
      button.setAttribute("role", "radio");
      button.setAttribute("aria-checked", String(n === draft.playerNumber));
      button.addEventListener("click", () => {
        draft.playerNumber = n;
        renderPlayerPicker();
      });
      return button;
    });
    el.picker.replaceChildren(...buttons);
    el.brandCrew.replaceChildren(...createCrew(draft.playerCount, draft.playerCount));
  }

  function renderSummary() {
    const chosen = picker.get();
    const parts = [
      `${draft.playerCount} Spieler`,
      `${chosen.length} ${chosen.length === 1 ? "Kategorie" : "Kategorien"}`,
      `${countWords(categories, chosen)} Wörter`,
    ];
    if (el.hint.checked) parts.push("Kategorie sichtbar");
    if (el.helpWord.checked) parts.push("mit Hilfswort");
    el.summaryCode.textContent = el.roomCode.value;
    el.summaryDetails.textContent = parts.join(", ");
  }

  function setCompact(compact) {
    el.summary.hidden = !compact;
    el.roomSettings.hidden = compact;
    if (compact) renderSummary();
  }

  function readForm() {
    return {
      roomCode: el.roomCode.value,
      playerCount: draft.playerCount,
      playerNumber: draft.playerNumber,
      categories: picker.get(),
      showHintToImposter: el.hint.checked,
      showHelpWordToImposter: el.helpWord.checked,
    };
  }

  el.form.querySelectorAll("[data-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const next = draft.playerCount + Number(button.dataset.step);
      draft.playerCount = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, next));
      if (draft.playerNumber > draft.playerCount) draft.playerNumber = null;
      renderPlayerPicker();
    });
  });

  el.form.addEventListener("submit", (event) => {
    event.preventDefault();
    onStart(readForm());
  });

  $("btn-edit-room").addEventListener("click", () => setCompact(false));
  $("btn-invite").addEventListener("click", () => onInvite(readForm()));
  $("btn-random").addEventListener("click", () => {
    el.roomCode.value = onRandomCode();
    el.error.hidden = true;
  });

  const card = createCard(el.card);

  // ---------- Aufloesen: zwei Taps, damit niemand die Runde aus Versehen verraet ----------

  let disarmTimer = null;

  function disarmResolve() {
    clearTimeout(disarmTimer);
    delete el.resolve.dataset.armed;
    el.resolve.textContent = el.solution.hidden ? "Auflösen" : "Karte zeigen";
  }

  function setResolved(resolved) {
    el.solution.hidden = !resolved;
    el.card.hidden = resolved;
    card.hide();
    disarmResolve();
  }

  el.resolve.addEventListener("click", () => {
    if (!el.solution.hidden) {
      setResolved(false);
    } else if (el.resolve.dataset.armed) {
      setResolved(true);
    } else {
      el.resolve.dataset.armed = "true";
      el.resolve.textContent = "Wirklich auflösen?";
      disarmTimer = setTimeout(disarmResolve, 3000);
    }
  });

  // ---------- Runde direkt einstellen ----------

  const roundDialog = $("round-dialog");
  const roundInput = $("round-input");

  $("btn-round").addEventListener("click", async () => {
    roundInput.value = lastRound ?? 1;
    const result = openDialog(roundDialog);
    roundInput.select();
    if ((await result) !== "ok") return;
    const round = Number.parseInt(roundInput.value, 10);
    if (Number.isInteger(round) && round >= 1) onSetRound(round);
  });

  onClickWithCooldown($("btn-next"), onNext);
  onClickWithCooldown($("btn-prev"), onPrev);
  $("btn-settings").addEventListener("click", onSettings);
  $("btn-home").addEventListener("click", onHome);

  // ---------- Anleitung und Rueckfragen ----------

  const guideDialog = $("guide-dialog");
  const confirmDialog = $("confirm-dialog");

  $("btn-guide").addEventListener("click", () => openDialog(guideDialog));

  // ---------- Allgemein ----------

  function animateRound(round) {
    if (lastRound !== null && lastRound !== round) slideIn(el.round, round > lastRound);
    lastRound = round;
  }

  // ---------- Oeffentliche Schnittstelle ----------

  return {
    /** compact: Raum-Einstellungen eingeklappt, nur Zusammenfassung und Spielernummer. */
    showSetup(state, { compact = false } = {}) {
      el.roomCode.value = state?.roomCode ?? "";
      el.hint.checked = state?.showHintToImposter ?? false;
      el.helpWord.checked = state?.showHelpWordToImposter ?? false;
      draft.playerCount = state?.playerCount ?? 4;
      draft.playerNumber = state?.playerNumber ?? null;
      el.error.hidden = true;
      el.info.hidden = true;
      renderPlayerPicker();
      picker.set(state?.categories ?? defaults.categories);
      setCompact(compact && Boolean(state?.roomCode));
      lastRound = null;
      showScreen("screen-setup");
    },

    async shareInvite(url) {
      el.error.hidden = true;
      el.info.hidden = true;
      const hint = await shareLink(url);
      if (!hint) return;
      el.info.textContent = hint;
      el.info.hidden = false;
    },

    showGame({ roomCode, playerCount, playerNumber, round, role, starter, check, solution }) {
      el.metaRoom.textContent = `Raum ${roomCode}, ${playerCount} Spieler`;
      el.metaPlayer.textContent = playerNumber;
      el.round.textContent = round;
      el.starter.textContent = starter === playerNumber ? "Du" : `Spieler ${starter}`;
      el.check.textContent = check;

      setWord(el.solutionWord, solution.word);
      el.solutionCrew.replaceChildren(...createCrew(playerCount, solution.imposter));
      el.solutionImposter.textContent = solution.imposter === playerNumber
        ? "Du"
        : `Spieler ${solution.imposter}`;
      renderHelpWord(el.solutionHelpWord, solution.helpWord, "Hilfswort war");

      card.show(role);
      setResolved(false);
      showScreen("screen-game");
      animateRound(round);
    },

    /** Kurzanleitung anzeigen. Promise wird erfuellt, sobald sie geschlossen ist. */
    showGuide() {
      return openDialog(guideDialog);
    },

    /** Rueckfrage mit zwei Antworten. Liefert "ok", "cancel" oder "", wenn man sie nur wegtippt. */
    ask({ title, text, confirmLabel, cancelLabel = "Abbrechen" }) {
      $("confirm-title").textContent = title;
      $("confirm-text").textContent = text;
      $("confirm-ok").textContent = confirmLabel;
      $("confirm-cancel").textContent = cancelLabel;
      return openDialog(confirmDialog);
    },

    /** Rueckfrage mit Abbrechen / Bestaetigen. Liefert true bei Bestaetigung. */
    async confirm(question) {
      return (await this.ask(question)) === "ok";
    },

    showError(message) {
      el.info.hidden = true;
      el.error.textContent = message;
      el.error.hidden = false;
    },
  };
}
