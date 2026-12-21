/** Zeigt genau einen Screen und blendet alle anderen aus. */
export function showScreen(id) {
  const target = document.getElementById(id);
  const changed = target.hidden;
  document.querySelectorAll(".screen").forEach((screen) => {
    screen.hidden = screen !== target;
  });
  if (changed) window.scrollTo(0, 0);
}
