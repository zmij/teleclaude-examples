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

/** The `prepare` hook for the finder: stash the picture as a sticker, keep its id. */
export function stashPrepare(tc) {
  return async (cat) => {
    const added = await tc.stickers({ kind: "stash", op: "add", source: { path: resolve(cat.file) } });
    if (typeof added?.id !== "string") throw new Error("the stash returned no id");
    return { stash: added.id };
  };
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
    const known = new Set(cats.ready().map((c) => c.stash).filter(Boolean));
    for (const sticker of listed?.stickers ?? []) {
      if (!known.has(sticker.id)) await tc.stickers({ kind: "stash", op: "drop", id: sticker.id }).catch(() => {});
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
    ...(settings.inline && { prepare: stashPrepare(tc) }),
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
    results =
      ready.length > 0
        ? ready.map((c) => ({ type: "sticker", id: c.stash, stash: c.stash, buttons: [[ANOTHER]] }))
        : [article("none", "No cats ready", "No cats ready, try /cat")];
  }
  await tc.inline.answer(results, { cacheTime: 0 });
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
