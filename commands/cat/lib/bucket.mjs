// A global token bucket for /cat: `burst` cats at once, refilling at `perHour` cats an hour.
// Kept in the state directory (bucket.json), so it survives restarts. Reading needs no lock (the
// file is replaced atomically); `take` re-reads and writes it under bucket.lock, because inline
// runs use a cat without holding the state directory's lock.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withLock } from "./state.mjs";

const HOUR = 3_600_000;

/** Opens the bucket in `dir`. A new or unreadable bucket starts full. */
export function openBucket(dir, { perHour, burst }, now = Date.now) {
  const path = join(dir, "bucket.json");
  let tokens;
  let at;
  const load = () => {
    let saved;
    if (existsSync(path)) {
      try {
        saved = JSON.parse(readFileSync(path, "utf8"));
      } catch {
        saved = undefined; // a damaged file only forgets how full it was
      }
    }
    tokens = Number.isFinite(saved?.tokens) ? saved.tokens : burst;
    at = Number.isFinite(saved?.at) ? saved.at : now();
  };
  load();

  const refill = () => {
    const t = now();
    tokens = Math.min(burst, tokens + (Math.max(0, t - at) / HOUR) * perHour);
    at = t;
  };

  return {
    /** Whole cats available now. */
    available() {
      refill();
      return Math.floor(tokens);
    },
    /** Milliseconds until the next cat; 0 if one is available now. */
    waitMs() {
      refill();
      return tokens >= 1 ? 0 : Math.ceil(((1 - tokens) / perHour) * HOUR);
    },
    /** Uses one cat and saves the bucket (atomically: a temp file, then a rename). */
    take() {
      withLock(join(dir, "bucket.lock"), () => {
        load(); // another run may have used one since this bucket was read
        refill();
        tokens = Math.max(0, tokens - 1);
        const tmp = `${path}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify({ tokens, at }), { mode: 0o600 });
        renameSync(tmp, path);
      });
    },
  };
}

/** A rough wait for people: "~6 minutes", "~2 hours", "a minute". */
export function roughly(ms) {
  const min = Math.ceil(ms / 60_000);
  if (min <= 1) return "a minute";
  if (min < 90) return `~${min} minutes`;
  return `~${Math.round(min / 60)} hours`;
}
