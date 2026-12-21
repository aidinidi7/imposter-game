// Auswahl der Kategorien als Chips. Wird vom Offline-Setup und von der Online-Lobby genutzt.

/**
 * @param categories  [{ id, name, special, count }]
 * @param onChange    wird nach jedem Antippen aufgerufen
 */
export function createCategoryPicker({ categories, categoryRoot, themeRoot, countEl, onChange = () => {} }) {
  let chosen = new Set();

  // Reihenfolge wie in der Kategorienliste, nicht wie angetippt.
  const selected = () => categories.filter((c) => chosen.has(c.id));

  function createChip(category) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = category.name;
    chip.setAttribute("aria-pressed", String(chosen.has(category.id)));
    chip.addEventListener("click", () => {
      if (chosen.has(category.id)) chosen.delete(category.id);
      else chosen.add(category.id);
      chip.setAttribute("aria-pressed", String(chosen.has(category.id)));
      renderCount();
      onChange();
    });
    return chip;
  }

  function renderCount() {
    countEl.textContent = `${countWords(categories, [...chosen])} Wörter`;
  }

  return {
    get: () => selected().map((c) => c.id),
    set(ids) {
      chosen = new Set(ids);
      categoryRoot.replaceChildren(...categories.filter((c) => !c.special).map(createChip));
      themeRoot.replaceChildren(...categories.filter((c) => c.special).map(createChip));
      renderCount();
    },
  };
}

export function countWords(categories, ids) {
  return categories.filter((c) => ids.includes(c.id)).reduce((sum, c) => sum + c.count, 0);
}
