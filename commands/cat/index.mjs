// /cat's picture supply: searches the whitelisted sources for funny cats in batches, keeps a
// local cache, never hands out the same picture twice, and fetches the next batch in the
// background once 90% of a batch is used. Deterministic code: no model is involved.
//
//   const cats = openCats({ stateDir });
//   const cat = await cats.nextCat();
//   if (cat.ok) { /* cat.file, cat.kind, cat.licence, ... */ } else { /* say cat.joke */ }
//   await cats.close(); // waits for a background batch, then releases the state directory
//
// With `prepare` (an async function of a ready cat, returning fields to keep with it), each picture
// is prepared as it lands in the cache: /cat uses it to stash a sticker for inline answers, so a
// query only reads what is ready. `prepareReady` prepares the ones still waiting (older caches).
//
// The person only ever sees a joke instead of an error; the error itself is in `cat.error`
// and goes to `log`, for the owner.

import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { download } from "./lib/download.mjs";
import { pickFailure } from "./lib/failures.mjs";
import { defaultSources } from "./lib/sources.mjs";
import { politeFetch } from "./lib/retry.mjs";
import { loadState, lockDir, saveState } from "./lib/state.mjs";

export { FAILURES, pickFailure } from "./lib/failures.mjs";
export { defaultSources, openverse, wikimedia } from "./lib/sources.mjs";

const DEFAULTS = {
  batchSize: 20,
  failureRate: 0.1,
  gifShare: 0.3,
  // Searched on every source, in turn. More phrases find more, GIFs above all.
  queries: [
    "funny cat",
    "funny kitten",
    "silly cat",
    "cute cat",
    "cute kitten",
    "cat gif",
    "animated cat",
    "cat animation",
    "kitten playing",
    "cat jumping",
    "sleepy cat",
    "cat yawning",
    "cat in box",
  ],
  maxImageBytes: 5 * 1024 * 1024,
  maxGifBytes: 8 * 1024 * 1024,
  keepRecent: 5,
  userAgent: "teleclaude-examples-cat/0.1 (+https://github.com/zmij/teleclaude-examples)",
};

/**
 * Opens the cat supply on a state directory (created if missing; keep it outside the repository).
 * Options: stateDir (required), batchSize (N), failureRate (0..1), gifShare (0..1), queries,
 * sources (default: the whitelist), fetch, rng, log, maxImageBytes, maxGifBytes, keepRecent,
 * userAgent, retry (politeFetch's options: delays, maxWaitMs, sleep), prepare (see above).
 */
export function openCats(options) {
  const given = Object.fromEntries(Object.entries(options ?? {}).filter(([, v]) => v !== undefined));
  const o = { ...DEFAULTS, ...given };
  if (!o.stateDir) throw new Error("openCats needs a stateDir");
  if (!(o.batchSize >= 1)) throw new Error("batchSize must be at least 1");
  if (!Array.isArray(o.queries) || o.queries.length === 0 || !o.queries.every((q) => typeof q === "string" && q.trim())) {
    throw new Error("queries must be a non-empty list of search phrases");
  }
  const rng = o.rng ?? Math.random;
  const log = o.log ?? ((msg, err) => console.error(`cat: ${msg}`, err ?? ""));
  // 429 and 503 answers are retried after a pause (Wikimedia rate-limits downloads).
  const fetchImpl = politeFetch(o.fetch ?? fetch, { ...o.retry, log: (msg) => log(msg) });
  const sources =
    o.sources ?? defaultSources({ fetch: fetchImpl, userAgent: o.userAgent, token: process.env.OPENVERSE_TOKEN });

  const release = lockDir(o.stateDir);
  let state;
  try {
    state = loadState(o.stateDir);
  } catch (e) {
    release();
    throw e;
  }
  const save = () => saveState(o.stateDir, state);
  let filling = null; // the running batch, if any
  let queue = Promise.resolve(); // serialises nextCat calls
  let closed = false;

  /** The search plan: every source × kind × query, the GIF share decided per batch. */
  function plan(kind) {
    const out = [];
    for (const q of o.queries) for (const s of sources) out.push({ source: s, kind, query: q });
    return out;
  }

  function known(c) {
    return state.used[c.id] || state.rejected[c.id] || state.ready.some((r) => r.id === c.id);
  }

  /** Fetches up to `want` new pictures of `kind` into the ready list. Returns how many were added. */
  async function fillKind(kind, want) {
    let added = 0;
    const entries = plan(kind);
    while (added < want) {
      let progressed = false;
      for (const e of entries) {
        if (added >= want) break;
        const key = `${e.source.id}:${kind}:${e.query}`;
        const cur = (state.cursors[key] ??= { page: 1, done: false });
        if (cur.done) continue;
        let res;
        try {
          res = await e.source.search({ query: e.query, kind, page: cur.page, limit: o.batchSize });
        } catch (err) {
          log(`search ${key} page ${cur.page} failed`, err);
          continue; // try the other sources; this cursor is retried next batch
        }
        progressed = true;
        cur.page += 1;
        if (!res.more || res.items.length === 0) cur.done = true;
        for (const c of res.items) {
          if (added >= want) break;
          if (known(c)) continue;
          try {
            const d = await download(c.url, {
              fetch: fetchImpl,
              maxBytes: kind === "gif" ? o.maxGifBytes : o.maxImageBytes,
              userAgent: o.userAgent,
            });
            if (d.kind !== kind) throw new Error(`asked for ${kind}, got ${d.mime}`);
            if (state.hashes[d.sha256]) {
              state.rejected[c.id] = `same picture as ${state.hashes[d.sha256]}`;
              continue;
            }
            const file = join(o.stateDir, "files", `${d.sha256}.${d.ext}`);
            writeFileSync(file, d.bytes, { mode: 0o600 });
            state.hashes[d.sha256] = c.id;
            const entry = { ...c, file, mime: d.mime, sha256: d.sha256 };
            state.ready.push(entry);
            added += 1;
            await prepareOne(entry);
          } catch (err) {
            state.rejected[c.id] = String(err?.message ?? err);
            log(`skipped ${c.id}: ${err?.message ?? err}`);
          }
        }
        save();
      }
      if (!progressed) break; // every cursor is done or failing
    }
    return added;
  }

  /** One batch of N: the GIF share first, the rest stills; either kind tops up the other. */
  async function fillBatch() {
    const gifs = Math.round(o.batchSize * o.gifShare);
    let added = await fillKind("gif", gifs);
    added += await fillKind("image", o.batchSize - added);
    if (added < o.batchSize) added += await fillKind("gif", o.batchSize - added);
    save();
    if (added === 0 && state.ready.length === 0) throw new Error("no new cats found in any source");
    return added;
  }

  function startFill() {
    if (!filling) {
      filling = fillBatch().finally(() => {
        filling = null;
      });
      filling.catch((err) => log("batch failed", err));
    }
    return filling;
  }

  /** Prepares one ready cat (see `prepare`); a failure is logged and tried again later, 3 times at most. */
  async function prepareOne(entry) {
    if (!o.prepare || entry.prepared || (entry.prepareFailures ?? 0) >= 3) return false;
    try {
      const fields = await o.prepare(entry);
      Object.assign(entry, fields ?? {}, { prepared: true });
      delete entry.prepareFailures;
      return true;
    } catch (err) {
      entry.prepareFailures = (entry.prepareFailures ?? 0) + 1;
      log(`preparing ${entry.id} failed`, err);
      return false;
    } finally {
      save();
    }
  }

  function forgetOldFiles() {
    while (state.recent.length > o.keepRecent) {
      const old = state.recent.shift();
      rmSync(old, { force: true });
    }
  }

  async function take() {
    if (closed) throw new Error("the cat supply is closed");
    if (rng() < o.failureRate) return { ok: false, joke: pickFailure(rng) };
    if (state.ready.length === 0) await startFill();
    // Pick at random within the batch, so stills and GIFs mix.
    const i = Math.floor(rng() * state.ready.length) % state.ready.length;
    const [cat] = state.ready.splice(i, 1);
    state.used[cat.id] = new Date().toISOString();
    state.recent.push(cat.file);
    forgetOldFiles();
    save();
    // 0.9·N used from the batch (0.1·N or less left): fetch the next one in the background.
    if (state.ready.length <= Math.floor(o.batchSize * 0.1)) void startFill().catch(() => {});
    const { file, kind, mime, licence, licenceUrl, author, source, landing, title, attribution, id, sha256, stash } = cat;
    return { ok: true, id, file, kind, mime, sha256, licence, licenceUrl, author, source, landing, title, attribution, stash };
  }

  return {
    /** The next cat, or a joke. Never throws: errors come back as { ok: false, joke, error }. */
    nextCat() {
      const run = queue.then(take).catch((error) => {
        log("nextCat failed", error);
        return { ok: false, joke: pickFailure(rng), error };
      });
      queue = run.then(() => {});
      return run;
    },
    /** Starts a batch now (if none is running) and waits for it. */
    prefetch: () => startFill(),
    /** The ready cats (copies), oldest first. */
    ready: () => state.ready.map((c) => ({ ...c })),
    /**
     * Takes the ready cats whose `field` is one of `values` out of the cache, as used (an inline
     * sticker someone posted). Returns them.
     */
    forget(field, values) {
      const wanted = new Set(values);
      const gone = state.ready.filter((c) => c[field] !== undefined && wanted.has(c[field]));
      if (gone.length === 0) return [];
      state.ready = state.ready.filter((c) => !gone.includes(c));
      for (const c of gone) {
        state.used[c.id] = new Date().toISOString();
        state.recent.push(c.file);
      }
      forgetOldFiles();
      save();
      return gone;
    },
    /**
     * Marks the ready cats whose `field` is one of `values` as not prepared, without that field
     * (a stashed sticker teleclaude no longer has), so `prepareReady` prepares them again. Returns how many.
     */
    unprepare(field, values) {
      const wanted = new Set(values);
      const stale = state.ready.filter((c) => c[field] !== undefined && wanted.has(c[field]));
      for (const c of stale) {
        delete c[field];
        delete c.prepared;
        delete c.prepareFailures;
      }
      if (stale.length > 0) save();
      return stale.length;
    },
    /** Prepares ready cats that are not yet (see `prepare`), until `deadline` (ms since epoch). Returns how many. */
    async prepareReady(deadline = Number.POSITIVE_INFINITY) {
      let done = 0;
      for (const entry of [...state.ready]) {
        if (Date.now() >= deadline) break;
        if (state.ready.includes(entry) && (await prepareOne(entry))) done += 1;
      }
      return done;
    },
    /** Counts, for the owner. */
    stats() {
      return {
        ready: state.ready.length,
        readyGifs: state.ready.filter((c) => c.kind === "gif").length,
        used: Object.keys(state.used).length,
        rejected: Object.keys(state.rejected).length,
        filling: Boolean(filling),
        exhausted: Object.entries(state.cursors)
          .filter(([, c]) => c.done)
          .map(([k]) => k),
      };
    },
    /** Waits for a running batch (failures are logged, not thrown), then releases the directory. */
    async close() {
      if (closed) return;
      await queue;
      if (filling) await filling.catch(() => {});
      closed = true;
      save();
      release();
    },
  };
}
