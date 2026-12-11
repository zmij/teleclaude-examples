// The jokes /cat answers with: on purpose now and then, and in place of every real error.
// Real errors are still returned and logged in full for the owner; only the person sees a joke.
// The list lives in jokes/errors.json, which the /cat handler shares (and lets you replace).

import { readFileSync } from "node:fs";

export const FAILURES = JSON.parse(readFileSync(new URL("../jokes/errors.json", import.meta.url), "utf8"));

/** Picks a joke with `rng` (a function returning [0, 1)). */
export function pickFailure(rng = Math.random, list = FAILURES) {
  return list[Math.floor(rng() * list.length) % list.length];
}
