// Licence normalisation: every result is checked here, whatever the source's query filter said.

/** The licences /cat accepts (see sources.json for why). */
// Only licences that need no attribution, for now. CC BY may come back later (see README).
export const ACCEPTED = new Set(["cc0", "pdm"]);

/**
 * Normalises a licence code from a source to one of cc0 | pdm | by | by-sa | ... or null.
 * Openverse gives codes like "by", "cc0", "pdm", "by-sa"; Wikimedia gives "cc0", "pd",
 * "cc-by-4.0", "cc-by-sa-4.0", "public domain", "attribution" and so on.
 */
export function normaliseLicence(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  if (s === "") return null;
  if (s === "cc0" || s.startsWith("cc0-") || s === "cc-zero") return "cc0";
  if (s === "pdm" || s === "pd" || s.startsWith("pd-") || s === "public domain") return "pdm";
  const m = /^(?:cc-)?(by(?:-(?:sa|nc|nd))*)(?:-[\d.]+.*)?$/.exec(s);
  if (m) return m[1];
  return null;
}

/** True when a normalised licence code is one /cat may use. */
export function isAccepted(code) {
  return code !== null && ACCEPTED.has(code);
}
