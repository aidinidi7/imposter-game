// Merkt sich die Einstellungen im Browser, damit ein Neuladen das Spiel nicht beendet.
const KEY = "imposter.state.v1";

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const GUIDE_KEY = "imposter.guideSeen";

export function hasSeenGuide() {
  try {
    return localStorage.getItem(GUIDE_KEY) === "1";
  } catch {
    return true; // Ohne Speicher lieber nicht bei jedem Start nerven.
  }
}

export function markGuideSeen() {
  try {
    localStorage.setItem(GUIDE_KEY, "1");
  } catch {
    // egal
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Privater Modus o. ae.: Spiel laeuft trotzdem, nur ohne Speichern.
  }
}

const ONLINE_KEY = "imposter.online.v1";

/** Name fuer Online-Raeume und der Raum, in dem dieses Handy gerade ist (code: null = keiner). */
export function loadOnline() {
  try {
    const { name = "", code = null } = JSON.parse(localStorage.getItem(ONLINE_KEY)) ?? {};
    return { name, code };
  } catch {
    return { name: "", code: null };
  }
}

export function saveOnline({ name, code }) {
  try {
    localStorage.setItem(ONLINE_KEY, JSON.stringify({ name, code }));
  } catch {
    // Ohne Speicher muss man nach einem Neuladen eben neu beitreten.
  }
}
