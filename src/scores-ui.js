// Punktestand am Ende einer Online-Runde.
import { createCrew } from "./pixels.js";

/** Ab so vielen Eintraegen wird zweispaltig angezeigt, damit alles auf eine Seite passt. */
const TWO_COLUMNS_FROM = 6;

function createSpan(className, text) {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}

/** scores: [{ name, points, gain }] in Reihenfolge der Rangliste, oder null. */
export function renderScores(list, scores) {
  list.hidden = !scores;
  list.classList.toggle("is-wide", (scores?.length ?? 0) >= TWO_COLUMNS_FROM);
  list.replaceChildren(...(scores ?? []).map(({ name, points, gain }) => {
    const row = document.createElement("li");
    row.append(...createCrew(1, 0), createSpan("player-name", name));
    if (gain) row.append(createSpan("gain", `+${gain}`));
    row.append(createSpan("points", points));
    return row;
  }));
}
