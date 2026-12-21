// Winziger Testrahmen fuer den Browser, weil Node nicht installiert ist.
const tests = [];

/** run darf auch async sein. Die Tests laufen nacheinander, sobald report() aufgerufen wird. */
export function test(name, run) {
  tests.push({ name, run });
}

/** JSON mit sortierten Feldern, weil Firebase Objekte alphabetisch zurueckgibt. */
function toComparable(value) {
  return JSON.stringify(value, (_, v) => (
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)))
      : v
  ));
}

export function equal(actual, expected) {
  const [a, b] = [toComparable(actual), toComparable(expected)];
  if (a !== b) throw new Error(`erwartet ${b}, bekommen ${a}`);
}

export function ok(value) {
  if (!value) throw new Error(`erwartet einen Wert, bekommen ${JSON.stringify(value)}`);
}

/** Erwartet, dass ein Promise mit diesem Fehlercode scheitert. */
export async function rejects(promise, code) {
  let result;
  try {
    result = await promise;
  } catch (error) {
    equal(error.code, code);
    return;
  }
  throw new Error(`erwartet Fehler "${code}", bekommen ${JSON.stringify(result)}`);
}

/** Fuehrt alle Tests aus und zeigt die Ergebnisse. Am Ende der Testdatei aufrufen. */
export async function report() {
  const summary = document.getElementById("summary");
  const list = document.getElementById("results");
  summary.textContent = "Tests laufen ...";
  let failed = 0;
  for (const { name, run } of tests) {
    const item = document.createElement("li");
    try {
      await run();
      item.textContent = name;
    } catch (error) {
      failed += 1;
      item.className = "failed";
      item.textContent = `${name}: ${error.message}`;
    }
    list.append(item);
  }
  summary.textContent = `${tests.length - failed} ok, ${failed} Fehler`;
}
