/** Neue Rundennummer faehrt ein, damit man den Wechsel bemerkt. forward: von unten statt von oben. */
export function slideIn(target, forward = true) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  target.animate(
    [{ transform: `translateY(${forward ? "40%" : "-40%"})`, opacity: 0 }, { transform: "none", opacity: 1 }],
    { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  );
}
