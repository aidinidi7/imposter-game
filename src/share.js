/**
 * Teilt einen Link ueber das Teilen-Menue des Handys, sonst ueber die Zwischenablage.
 * Liefert einen Hinweistext zum Anzeigen oder null, wenn keiner noetig ist.
 */
export async function shareLink(url) {
  if (navigator.share) {
    try {
      await navigator.share({ title: "Imposter", text: "Komm in meine Imposter-Runde:", url });
      return null;
    } catch (err) {
      if (err.name === "AbortError") return null; // Nutzer hat das Menue geschlossen
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "Link kopiert. Einfach in die Gruppe einfügen.";
  } catch {
    return url;
  }
}
