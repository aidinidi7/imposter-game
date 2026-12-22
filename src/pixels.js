// Pixelgrafik fuer das Handheld-Design: Abdeckung der Karte, kleine Gesichter und Offline-Symbol.
// Reine Deko, kennt weder Spielregeln noch Zustand.

const COVER_COLUMNS = 11;
const COVER_ROWS = 13;

// Fragezeichen auf der Abdeckung, "#" = heller Pixel.
const QUESTION_MARK = [
  "...........",
  "...........",
  "...#####...",
  "..##...##..",
  "..##...##..",
  ".......##..",
  ".....###...",
  "....##.....",
  "....##.....",
  "...........",
  "....##.....",
];

const FACE = [
  ".######.",
  "########",
  "##.##.##",
  "##.##.##",
  "########",
  "#.####.#",
  "##....##",
  ".######.",
];

const MASKED_FACE = [
  ".######.",
  "########",
  "#..##..#",
  "#.####.#",
  "########",
  "########",
  "##....##",
  ".######.",
];

// Empfangsbalken mit einem x: kein Netz.
const NO_SIGNAL = [
  "#.#.....##",
  ".#......##",
  "#.#..##.##",
  ".....##.##",
  ".....##.##",
  "..##.##.##",
  "..##.##.##",
  "..##.##.##",
];

/**
 * Pixel, die das Wort verdecken. Jeder bekommt ueber --delay einen eigenen Zeitpunkt,
 * damit sich das Bild beim Aufdecken verstreut aufloest. Die Reihenfolge ist fest.
 */
export function createCover() {
  const total = COVER_COLUMNS * COVER_ROWS;
  return Array.from({ length: total }, (_, i) => {
    const pixel = document.createElement("i");
    const row = QUESTION_MARK[Math.floor(i / COVER_COLUMNS)];
    if (row?.[i % COVER_COLUMNS] === "#") pixel.className = "is-lit";
    // 67 ist teilerfremd zu 143, so kommt jeder Zeitpunkt genau einmal vor.
    pixel.style.setProperty("--delay", `${((i * 67) % total) * 2}ms`);
    return pixel;
  });
}

function createBitmap(bitmap) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${bitmap[0].length} ${bitmap.length}`);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", bitmap.flatMap((row, y) => (
    [...row].map((cell, x) => (cell === "#" ? `M${x} ${y}h1v1h-1z` : ""))
  )).join(""));
  svg.append(path);
  return svg;
}

/** Eine Reihe Gesichter, eins davon mit Maske (maskedNumber zaehlt ab 1). */
export function createCrew(count, maskedNumber) {
  return Array.from({ length: count }, (_, i) => {
    const masked = i + 1 === maskedNumber;
    const face = createBitmap(masked ? MASKED_FACE : FACE);
    if (masked) face.classList.add("is-masked");
    return face;
  });
}

export function createOfflineIcon() {
  const icon = createBitmap(NO_SIGNAL);
  icon.setAttribute("aria-hidden", "true");
  return icon;
}
