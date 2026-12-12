// `@bot cat` (inline mode): the cats in /cat's ready cache, already made stickers, posted by
// whoever taps one ("via @bot"). See ../README.md.
//
// - The cache's pictures are stashed as stickers in teleclaude as they are fetched (`stash`, an
//   opaque id; the sidecar keeps Telegram's file id), so a query only reads state.json and
//   answers at once, without the state directory's lock.
// - A tap (an inline-chosen run) marks the sticker taken (taken.json, under its own small lock)
//   and uses one cat of the rate limit; the next refill pass takes it out of the cache.
// - Refill passes run after each inline answer, each tap and each /cat, whatever the pack's
//   state: they drop what was taken, stash what is not stashed yet, and fetch more when the
//   cache runs low. Only one runs at a time (the state directory's lock); others skip it.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openCats as defaultOpenCats } from "../index.mjs";
import { openBucket } from "./bucket.mjs";
import { loadJokes, rateLimitText } from "./handler.mjs";
import { withLock } from "./state.mjs";

/** The button under a posted cat: another `@bot cat` in the same chat. */
export const ANOTHER = { text: "🐱 Another", switchInline: "cat" };
/** How long a refill pass may stash pictures before it leaves the rest to the next one. */
const PREPARE_BUDGET_MS = 60_000;
const BUSY = /is in use by process/;
/** teleclaude without the sticker stash (before inline commands). */
const NO_STASH = /kind must be create or pack|keeps no stashed stickers/;
/** An answer naming a stashed sticker or photo teleclaude no longer has. */
const LOST = /no stashed (sticker|photo)/;

const describe = (e) => (e instanceof Error ? (e.stack ?? e.message) : String(e));
const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback; // mid-write or damaged: treated as empty this time
  }
}

function writeJson(path, value) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
  renameSync(tmp, path);
}

/** Stash ids people posted that a refill pass has not taken out of the cache yet. */
export function takenIds(stateDir) {
  const list = readJson(join(stateDir, "taken.json"), []);
  return Array.isArray(list) ? list.filter((id) => typeof id === "string") : [];
}

function markTaken(stateDir, id) {
  withLock(join(stateDir, "taken.lock"), () => {
    const list = takenIds(stateDir);
    if (!list.includes(id)) list.push(id);
    writeJson(join(stateDir, "taken.json"), list.slice(-500));
  });
}

function clearTaken(stateDir, ids) {
  if (ids.length === 0) return;
  withLock(join(stateDir, "taken.lock"), () => {
    writeJson(
      join(stateDir, "taken.json"),
      takenIds(stateDir).filter((id) => !ids.includes(id)),
    );
  });
}

/** The ready cats with a sticker, oldest first, minus those taken: read without the lock. */
export function readyStickers(stateDir) {
  const state = readJson(join(stateDir, "state.json"), {});
  const taken = new Set(takenIds(stateDir));
  return (Array.isArray(state.ready) ? state.ready : []).filter(
    (c) => typeof c?.stash === "string" && !taken.has(c.stash),
  );
}

/**
 * The `prepare` hook for the finder: stash the picture, keep its id. With `inlineAs: "photo"`
 * pictures are stashed as photos (a GIF, or a picture Telegram won't take as a photo, as a
 * sticker); otherwise as stickers. `stashAs` says which.
 */
export function stashPrepare(tc, settings = {}) {
  const add = async (cat, as) => {
    const added = await tc.stickers({ kind: "stash", op: "add", as, source: { path: resolve(cat.file) } });
    if (typeof added?.id !== "string") throw new Error("the stash returned no id");
    // What the stash made of it (a teleclaude without photos makes a sticker whatever is asked).
    return { stash: added.id, stashAs: added.format === "photo" ? "photo" : "sticker" };
  };
  return async (cat) => {
    if (settings.inlineAs !== "photo" || cat.kind === "gif") return add(cat, "sticker");
    try {
      return await add(cat, "photo");
    } catch (e) {
      if (NO_STASH.test(e?.message ?? "")) throw e;
      return add(cat, "sticker");
    }
  };
}

/** A ready cat as an inline result: its photo or sticker, with Another under it. */
export function catResult(c) {
  return c.stashAs === "photo"
    ? { type: "photo", id: c.stash, stash: c.stash, buttons: [[ANOTHER]] }
    : { type: "sticker", id: c.stash, stash: c.stash, buttons: [[ANOTHER]] };
}

/**
 * One refill pass on an open finder (the caller holds the state directory): takes posted cats out
 * of the cache, drops stashed stickers nothing refers to, stashes what is not stashed yet, and
 * fetches a batch when fewer than `inlineCount` stickers are ready (or the finder's own 10% mark).
 */
export async function refill(tc, settings, cats, now = Date.now) {
  const log = (msg, e) => tc.log(`/cat inline: ${msg}${e ? `: ${describe(e)}` : ""}`).catch(() => {});
  const taken = takenIds(settings.stateDir);
  const gone = cats.forget("stash", taken);
  for (const cat of gone) {
    await tc.stickers({ kind: "stash", op: "drop", id: cat.stash }).catch((e) => log("dropping a posted sticker", e));
  }
  clearTaken(settings.stateDir, taken);
  // Stashed stickers no ready cat refers to (a crash between steps): dropped, so they don't
  // fill the command's stash.
  try {
    const listed = await tc.stickers({ kind: "stash", op: "list" });
    const stashed = new Set((listed?.stickers ?? []).map((sticker) => sticker.id));
    const known = new Set(cats.ready().map((c) => c.stash).filter(Boolean));
    for (const id of stashed) {
      if (!known.has(id)) await tc.stickers({ kind: "stash", op: "drop", id }).catch(() => {});
    }
    // Cats whose sticker teleclaude no longer has (it forgets them on some upgrades): stashed
    // again below.
    const lost = [...known].filter((id) => !stashed.has(id));
    if (lost.length > 0) {
      cats.unprepare("stash", lost);
      await log(`${lost.length} stashed cats were gone from teleclaude; stashing them again`);
    }
  } catch (e) {
    if (NO_STASH.test(e?.message ?? "")) return { stashed: 0, fetched: false, unsupported: true };
    await log("listing the stash", e);
  }
  const stashed = await cats.prepareReady(now() + PREPARE_BUDGET_MS);
  const ready = cats.ready().filter((c) => c.stash).length;
  let fetched = false;
  if (ready < settings.inlineCount || cats.stats().ready <= Math.floor(settings.batchSize * 0.1)) {
    await cats.prefetch().catch((e) => log("fetching a batch", e));
    await cats.prepareReady(now() + PREPARE_BUDGET_MS);
    fetched = true;
  }
  return { stashed, fetched, dropped: gone.length };
}

/** Opens the finder without waiting and runs a refill pass; skipped when another run holds it. */
async function refillIfFree(tc, settings, deps) {
  const openCats = deps.openCats ?? defaultOpenCats;
  let cats;
  try {
    cats = openCats(finderOptions(tc, settings));
  } catch (e) {
    if (BUSY.test(e?.message ?? "")) return { skipped: true };
    await tc.log(`/cat inline: opening the state directory: ${describe(e)}`).catch(() => {});
    return { skipped: true };
  }
  try {
    return await refill(tc, settings, cats, deps.now);
  } finally {
    await cats.close().catch((e) => tc.log(`/cat inline: closing the finder: ${describe(e)}`).catch(() => {}));
  }
}

/** The finder's options for /cat and its inline runs; with `inline` on, new cats are stashed. */
export function finderOptions(tc, settings) {
  return {
    stateDir: settings.stateDir,
    batchSize: settings.batchSize,
    gifShare: settings.gifShare,
    queries: settings.queries,
    failureRate: 0, // the handler rolls its own dice
    ...(settings.inline && { prepare: stashPrepare(tc, settings) }),
    log: (msg, err) => void tc.log(`/cat finder: ${msg}${err ? `: ${describe(err)}` : ""}`).catch(() => {}),
  };
}

/**
 * An inline query (`@bot cat`): up to `inlineCount` ready stickers, or a joke as a text result
 * (the rate limit, now and then a fake failure, or no cats ready). Then a refill pass.
 */
export async function handleInline(tc, settings, deps = {}) {
  const rng = deps.rng ?? Math.random;
  const now = deps.now ?? Date.now;
  const article = (id, title, text) => ({
    type: "article",
    id,
    title,
    description: text,
    text,
    buttons: [[ANOTHER]],
  });
  let results;
  const wait = openBucket(settings.stateDir, { perHour: settings.ratePerHour, burst: settings.rateBurst }, now).waitMs();
  if (!settings.inline) {
    results = [];
  } else if (wait > 0) {
    results = [article("ratelimit", "No cats right now", rateLimitText(pick(rng, loadJokes(settings.rateLimitJokes)), wait))];
  } else if (rng() < settings.failureRate) {
    results = [article("oops", "The cat is busy", pick(rng, loadJokes(settings.errorJokes)))];
  } else {
    const ready = readyStickers(settings.stateDir).slice(0, settings.inlineCount);
    results = ready.length > 0 ? ready.map(catResult) : [article("none", "No cats ready", "No cats ready, try /cat")];
  }
  try {
    await tc.inline.answer(results, { cacheTime: 0 });
  } catch (e) {
    // A stashed cat teleclaude no longer has: say none are ready; the refill pass below stashes again.
    if (!LOST.test(e?.message ?? "")) throw e;
    results = [article("none", "No cats ready", "No cats ready, try again in a moment")];
    await tc.inline.answer(results, { cacheTime: 0 });
  }
  if (settings.inline) return { answered: results.length, refill: await refillIfFree(tc, settings, deps) };
  return { answered: 0 };
}

/**
 * Someone posted one of the inline results. A sticker uses one cat of the rate limit and leaves
 * the cache; jokes cost nothing. Then a refill pass.
 */
export async function handleInlineChosen(tc, settings, deps = {}) {
  const now = deps.now ?? Date.now;
  const id = tc.invocation.inline?.result;
  if (!settings.inline || typeof id !== "string" || ["ratelimit", "oops", "none"].includes(id)) {
    return { outcome: "ignored" };
  }
  markTaken(settings.stateDir, id);
  try {
    openBucket(settings.stateDir, { perHour: settings.ratePerHour, burst: settings.rateBurst }, now).take();
  } catch (e) {
    await tc.log(`/cat inline: saving the rate limit: ${describe(e)}`).catch(() => {});
  }
  return { outcome: "taken", refill: await refillIfFree(tc, settings, deps) };
}
