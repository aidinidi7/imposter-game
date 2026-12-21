// Die Spielkarte: Das Wort ist nur sichtbar, solange der Finger drauf ist.
// Wird vom Offline-Spiel und von der Online-Runde genutzt.
import { createCover } from "./pixels.js";

/**
 * Setzt ein Wort und merkt sich in --chars, wie viel Platz es braucht. Daraus berechnet das CSS
 * die groesste Schrift, bei der nichts umbricht. Lange Titel zaehlen mit, damit sie nicht ausufern.
 */
export function setWord(target, word) {
  const longestPart = Math.max(...word.split(/[\s-]+/).map((part) => part.length));
  target.style.setProperty("--chars", Math.max(longestPart, Math.ceil(word.length / 2)));
  target.textContent = word;
}

/** Setzt "Hilfswort" (klein) und das Wort (gross) in ein Element, oder blendet es aus. */
export function renderHelpWord(target, helpWord, label = "Hilfswort") {
  target.hidden = !helpWord;
  if (!helpWord) return;
  target.replaceChildren(createSpan("label", label), document.createElement("strong"));
  target.lastChild.textContent = helpWord;
}

function createSpan(className, text = "") {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}

function createDiv(className, ...children) {
  const div = document.createElement("div");
  div.className = className;
  div.append(...children);
  return div;
}

/** Baut die Karte in root auf. show(role) erwartet das Ergebnis von roleFor. */
export function createCard(root) {
  const category = createSpan("card-label");
  const word = createSpan("card-word");
  const helpWord = createSpan("card-helpword");
  const back = createDiv("card-face card-back", category, word, helpWord);
  back.setAttribute("aria-live", "polite");
  const cover = createDiv("card-cover", ...createCover());
  cover.setAttribute("aria-hidden", "true");
  root.replaceChildren(back, createDiv("card-front", cover, createSpan("card-hint", "Gedrückt halten")));

  function setRevealed(revealed) {
    root.classList.toggle("is-revealed", revealed);
  }

  root.addEventListener("pointerdown", (event) => {
    if (event.button > 0) return;
    try {
      // Finger darf beim Halten leicht verrutschen, ohne dass die Karte zuklappt.
      root.setPointerCapture(event.pointerId);
    } catch {
      // Ohne Capture klappt die Karte beim Verlassen eben etwas frueher zu.
    }
    setRevealed(true);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    root.addEventListener(type, () => setRevealed(false));
  }
  root.addEventListener("contextmenu", (event) => event.preventDefault());
  root.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    setRevealed(true);
  });
  root.addEventListener("keyup", () => setRevealed(false));

  return {
    show(role) {
      // Bewusst kein eigenes Aussehen fuer den Imposter: Sitznachbarn wuerden es sofort sehen.
      setWord(word, role.isImposter ? "Imposter" : role.word);
      category.textContent = role.isImposter && role.category ? `Kategorie: ${role.category}` : role.category ?? "";
      category.hidden = !role.category;
      renderHelpWord(helpWord, role.helpWord);
      setRevealed(false);
    },
    hide: () => setRevealed(false),
  };
}
