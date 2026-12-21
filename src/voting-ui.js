// Abstimmung in der Online-Runde: Namensliste mit "Einloggen" und danach das Ergebnis.
import { setWord } from "./card.js";

/** Ab so vielen Eintraegen wird zweispaltig angezeigt, damit alles auf eine Seite passt. */
const TWO_COLUMNS_FROM = 6;

/** root enthaelt eine Liste (.vote-list) und den Knopf zum Einloggen. */
export function createVoting({ root, list, lockButton, onSelect, onLock }) {
  let buttons = [];
  lockButton.addEventListener("click", onLock);

  return {
    /** candidates: [{ uid, name }], steht fuer die ganze Abstimmung fest. */
    build(candidates) {
      buttons = candidates.map(({ uid, name }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "chip";
        button.dataset.uid = uid;
        button.textContent = name;
        button.addEventListener("click", () => onSelect(uid));
        return button;
      });
      list.classList.toggle("is-wide", candidates.length >= TWO_COLUMNS_FROM);
      list.replaceChildren(...buttons);
    },

    update({ selected, hasLocked, connected }) {
      root.classList.toggle("is-locked", hasLocked);
      for (const button of buttons) {
        button.setAttribute("aria-pressed", String(button.dataset.uid === selected));
        button.disabled = hasLocked;
      }
      lockButton.textContent = hasLocked ? "Eingeloggt" : "Einloggen";
      lockButton.disabled = hasLocked || !selected || !connected;
    },
  };
}

/** tally: { winnerName, rows: [{ name, count }] }, oder null, solange die Stimmen noch laden. */
export function renderTally({ label, word, list }, tally) {
  label.textContent = tally?.winnerName ? "Gewählt" : "";
  label.hidden = !tally?.winnerName;
  setWord(word, tally ? tally.winnerName ?? "Gleichstand" : "Zähle aus ...");

  const rows = (tally?.rows ?? []).map(({ name, count }) => {
    const row = document.createElement("li");
    const nameEl = document.createElement("span");
    nameEl.textContent = name;
    const countEl = document.createElement("strong");
    countEl.textContent = count;
    row.append(nameEl, countEl);
    return row;
  });
  if (tally && rows.length === 0) {
    const empty = document.createElement("li");
    empty.className = "is-empty";
    empty.textContent = "Niemand hat abgestimmt.";
    rows.push(empty);
  }
  list.classList.toggle("is-wide", rows.length >= TWO_COLUMNS_FROM);
  list.replaceChildren(...rows);
}
