import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { openCats } from "../index.mjs";
import { openBucket } from "../lib/bucket.mjs";
import { DEFAULTS, handleCat, loadJokes } from "../lib/handler.mjs";
import { ANOTHER, finderOptions, handleInline, handleInlineChosen, readyStickers, refill, takenIds } from "../lib/inline.mjs";
import { lockDir, saveState, emptyState } from "../lib/state.mjs";

const ERRORS = loadJokes(DEFAULTS.errorJokes);

// --- fakes -------------------------------------------------------------------------------

/** A fake SDK client for inline runs: the answer, the log, and a sticker stash. */
function fakeTc({ result, stashFails = false, strict = false } = {}) {
  const tc = {
    invocation: { kind: result === undefined ? "inline" : "inline-chosen", inline: { query: "", result }, user: { id: 7 } },
    answers: [],
    logs: [],
    stash: new Map(),
    as: new Map(),
    next: 1,
    inline: {
      async answer(results, options) {
        // strict: like teleclaude, refuse a stash id it does not have.
        const lost = strict ? results.find((r) => r.stash !== undefined && !tc.stash.has(r.stash)) : undefined;
        if (lost) throw new Error(`results[0].stash: no stashed ${lost.type} ${lost.stash}`);
        tc.answers.push({ results, options });
        return { results: results.length };
      },
    },
    async log(text) {
      tc.logs.push(text);
    },
    async stickers(action) {
      if (action.kind !== "stash") throw new Error(`unexpected ${action.kind}`);
      if (stashFails) throw new Error("kind must be create or pack");
      switch (action.op) {
        case "add": {
          const id = `st${tc.next++}`;
          tc.stash.set(id, action.source.path);
          tc.as.set(id, action.as ?? "sticker");
          return { id, format: action.as === "photo" ? "photo" : "static", notes: [] };
        }
        case "drop":
          return { dropped: tc.stash.delete(action.id) };
        case "list":
          return { stickers: [...tc.stash.keys()].map((id) => ({ id, format: "static" })) };
        default:
          throw new Error(`unexpected op ${action.op}`);
      }
    },
  };
  return tc;
}

/** A fake finder over a ready list, holding the state directory's lock like the real one. */
function fakeFinder(ready, { fetchMore = [] } = {}) {
  const finder = { opened: 0, prefetched: 0, used: [] };
  finder.open = (options) => {
    const release = lockDir(options.stateDir);
    finder.opened++;
    return {
      ready: () => ready.map((c) => ({ ...c })),
      forget(field, values) {
        const gone = ready.filter((c) => values.includes(c[field]));
        for (const c of gone) ready.splice(ready.indexOf(c), 1);
        finder.used.push(...gone.map((c) => c.id));
        return gone;
      },
      unprepare(field, values) {
        const stale = ready.filter((c) => c[field] !== undefined && values.includes(c[field]));
        for (const c of stale) {
          delete c[field];
          delete c.prepared;
        }
        return stale.length;
      },
      async prepareReady() {
        let n = 0;
        for (const c of ready) {
          if (!c.prepared && options.prepare) {
            Object.assign(c, await options.prepare(c), { prepared: true });
            n++;
          }
        }
        return n;
      },
      async prefetch() {
        finder.prefetched++;
        ready.push(...fetchMore.splice(0));
      },
      stats: () => ({ ready: ready.length }),
      async close() {
        release();
      },
    };
  };
  return finder;
}

const cat = (n, stash) => ({ id: `c${n}`, file: `/cats/c${n}.jpg`, kind: "image", ...(stash && { stash, prepared: true }) });

let dir;
let settings;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cat-inline-"));
  settings = { ...DEFAULTS, pack: "my_cats", title: "My cats", stateDir: dir, failureRate: 0, inline: true };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const noDice = () => 0.5;
const writeReady = (ready) => saveState(dir, { ...emptyState(), ready });

// --- inline queries ----------------------------------------------------------------------

describe("handleInline", () => {
  test("shows up to inlineCount stashed cats, oldest first, minus taken ones, each with Another", async () => {
    const ready = [cat(1, "a"), cat(2), cat(3, "b"), cat(4, "c"), cat(5, "d")];
    writeReady(ready);
    writeFileSync(join(dir, "taken.json"), JSON.stringify(["b"]));
    const tc = fakeTc();
    const finder = fakeFinder(ready.map((c) => ({ ...c })));
    await handleInline(tc, { ...settings, inlineCount: 2 }, { openCats: finder.open, rng: noDice });
    assert.equal(tc.answers.length, 1);
    assert.deepEqual(tc.answers[0], {
      results: [
        { type: "sticker", id: "a", stash: "a", buttons: [[ANOTHER]] },
        { type: "sticker", id: "c", stash: "c", buttons: [[ANOTHER]] },
      ],
      options: { cacheTime: 0 },
    });
    assert.equal(finder.opened, 1, "a refill pass ran after the answer");
  });

  test("with nothing ready says so, and the refill pass stashes and fetches more", async () => {
    const tc = fakeTc();
    const finder = fakeFinder([cat(1)], { fetchMore: [cat(2), cat(3)] });
    const r = await handleInline(tc, settings, { openCats: finder.open, rng: noDice });
    assert.equal(tc.answers[0].results[0].text, "No cats ready, try /cat");
    assert.deepEqual(tc.answers[0].results[0].buttons, [[ANOTHER]]);
    assert.equal(finder.prefetched, 1);
    assert.equal(tc.stash.size, 3, "the old cat and the new ones are stashed");
    assert.equal(r.refill.fetched, true);
  });

  test("answers a rate-limit joke when the bucket is empty, and a fake failure now and then", async () => {
    writeReady([cat(1, "a")]);
    const bucket = openBucket(dir, { perHour: 10, burst: 1 });
    bucket.take();
    const limited = fakeTc();
    await handleInline(limited, { ...settings, rateBurst: 1 }, { openCats: fakeFinder([]).open, rng: noDice });
    assert.equal(limited.answers[0].results[0].id, "ratelimit");
    assert.match(limited.answers[0].results[0].text, /minute|hour/);

    rmSync(join(dir, "bucket.json"));
    const unlucky = fakeTc();
    await handleInline(unlucky, { ...settings, failureRate: 1 }, { openCats: fakeFinder([]).open, rng: () => 0 });
    assert.equal(unlucky.answers[0].results[0].id, "oops");
    assert.ok(ERRORS.includes(unlucky.answers[0].results[0].text));
  });

  test("answers at once and skips the refill while another run holds the cache", async () => {
    writeReady([cat(1, "a")]);
    const release = lockDir(dir);
    try {
      const tc = fakeTc();
      const r = await handleInline(tc, settings, { rng: noDice });
      assert.equal(tc.answers[0].results[0].stash, "a");
      assert.deepEqual(r.refill, { skipped: true });
    } finally {
      release();
    }
  });

  test("answers nothing with inline off", async () => {
    writeReady([cat(1, "a")]);
    const tc = fakeTc();
    await handleInline(tc, { ...settings, inline: false }, { rng: noDice });
    assert.deepEqual(tc.answers[0].results, []);
  });

  test("stashes pictures as photos and GIFs as stickers, and answers with each as stashed", async () => {
    const gif = { id: "g1", file: "/cats/g1.gif", kind: "gif" };
    const ready = [cat(1), gif];
    const tc = fakeTc();
    const finder = fakeFinder(ready);
    const photos = finder.open(finderOptions(tc, settings));
    await refill(tc, settings, photos);
    await photos.close();
    assert.deepEqual([...tc.as.values()], ["photo", "sticker"]);
    assert.deepEqual(
      ready.map((c) => c.stashAs),
      ["photo", "sticker"],
    );
    writeReady(ready);
    const answering = fakeTc();
    await handleInline(answering, settings, { openCats: fakeFinder([]).open, rng: noDice });
    assert.deepEqual(
      answering.answers[0].results.map((r) => [r.type, r.stash]),
      ready.map((c) => [c.stashAs, c.stash]),
    );

    const stickers = fakeTc();
    const again = [cat(2)];
    const asStickers = { ...settings, inlineAs: "sticker" };
    const opened = fakeFinder(again).open(finderOptions(stickers, asStickers));
    await refill(stickers, asStickers, opened);
    await opened.close();
    assert.deepEqual([...stickers.as.values()], ["sticker"]);
    assert.equal(again[0].stashAs, "sticker");
  });

  test("a cat teleclaude lost: answers that none are ready, and the refill pass stashes it again", async () => {
    const ready = [cat(1, "gone")];
    writeReady(ready);
    const tc = fakeTc({ strict: true });
    const finder = fakeFinder(ready.map((c) => ({ ...c })));
    const r = await handleInline(tc, settings, { openCats: finder.open, rng: noDice });
    assert.equal(tc.answers.length, 1);
    assert.equal(tc.answers[0].results[0].id, "none");
    assert.equal(r.refill.stashed, 1, "stashed again");
    assert.equal(tc.stash.size, 1);
    assert.ok(tc.logs.some((line) => /gone from teleclaude/.test(line)));
  });
});

// --- posted results ----------------------------------------------------------------------

describe("handleInlineChosen", () => {
  test("a posted cat uses one of the rate limit and leaves the cache; jokes cost nothing", async () => {
    const ready = [cat(1, "a"), cat(2, "b")];
    writeReady(ready);
    const tc = fakeTc({ result: "a" });
    tc.stash.set("a", "/cats/c1.jpg");
    tc.stash.set("b", "/cats/c2.jpg");
    const finder = fakeFinder(ready.map((c) => ({ ...c })));
    // Hold the cache, so the posted cat stays marked taken until the next pass.
    const release = lockDir(dir);
    let r;
    try {
      r = await handleInlineChosen(tc, settings, { openCats: (o) => finder.open(o) });
    } catch (e) {
      release();
      throw e;
    }
    release();
    assert.equal(r.outcome, "taken");
    assert.deepEqual(takenIds(dir), ["a"]);
    assert.deepEqual(
      readyStickers(dir).map((c) => c.stash),
      ["b"],
      "the next query no longer shows it",
    );
    assert.equal(openBucket(dir, { perHour: 10, burst: 15 }).available(), 14);

    // The next pass takes it out of the cache and drops its sticker.
    await refill(tc, settings, finder.open({ ...settings, stateDir: dir }));
    assert.deepEqual(finder.used, ["c1"]);
    assert.deepEqual(takenIds(dir), []);
    assert.deepEqual([...tc.stash.keys()], ["b"]);

    const joke = fakeTc({ result: "none" });
    assert.equal((await handleInlineChosen(joke, settings)).outcome, "ignored");
    assert.equal(openBucket(dir, { perHour: 10, burst: 15 }).available(), 14);
  });

  test("a refill pass drops stashed stickers no cached cat refers to", async () => {
    const tc = fakeTc();
    tc.stash.set("orphan", "/x.jpg");
    const finder = fakeFinder([cat(1, "a"), cat(2, "b"), cat(3, "c"), cat(4, "d"), cat(5, "e"), cat(6, "f"), cat(7, "g")]);
    for (const id of "abcdefg") tc.stash.set(id, "/x.jpg");
    const r = await refill(tc, settings, finder.open({ stateDir: dir }));
    assert.equal(tc.stash.has("orphan"), false);
    assert.equal(r.fetched, false, "enough are ready");
  });

  test("on a teleclaude without the stash, a refill pass stops quietly", async () => {
    const tc = fakeTc({ stashFails: true });
    const r = await refill(tc, settings, fakeFinder([cat(1)]).open({ stateDir: dir }));
    assert.equal(r.unsupported, true);
  });
});

// --- the real finder ---------------------------------------------------------------------

describe("the finder with prepare", () => {
  const JPEG = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`jpeg-${n}`.padEnd(16))]);
  const source = {
    id: "fake",
    async search({ kind, page }) {
      if (kind !== "image" || page > 1) return { items: [], more: false };
      return {
        items: [1, 2, 3].map((i) => ({ source: "fake", id: `fake:${i}`, url: `https://img.test/${i}.jpg`, kind, licence: "cc0" })),
        more: false,
      };
    },
  };
  const fetch = async (url) => new Response(JPEG(new URL(url).pathname), { headers: { "content-type": "image/jpeg" } });

  test("prepares each picture as it is fetched, later ones that failed, and forgets posted ones", async () => {
    let failOnce = true;
    const prepared = [];
    const cats = openCats({
      stateDir: dir,
      batchSize: 3,
      gifShare: 0,
      queries: ["cat"],
      sources: [source],
      fetch,
      failureRate: 0,
      log: () => {},
      prepare: async (c) => {
        if (failOnce) {
          failOnce = false;
          throw new Error("Telegram is down");
        }
        prepared.push(c.id);
        return { stash: `st-${c.id}` };
      },
    });
    try {
      await cats.prefetch();
      assert.equal(cats.ready().filter((c) => c.stash).length, 2);
      assert.equal(await cats.prepareReady(), 1);
      assert.equal(cats.ready().filter((c) => c.stash).length, 3);
      const gone = cats.forget("stash", ["st-fake:2"]);
      assert.deepEqual(gone.map((c) => c.id), ["fake:2"]);
      assert.equal(cats.ready().length, 2);
      const taken = await cats.nextCat();
      assert.match(taken.stash, /^st-fake:/, "a cat /cat takes carries its sticker, to drop it");
    } finally {
      await cats.close();
    }
    const saved = JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));
    assert.ok(saved.used["fake:2"]);
  });
});

// --- /cat keeps the inline cache filled --------------------------------------------------

describe("handleCat with inline on", () => {
  test("refills the inline cache even when the pack is full, and drops the sticker of a cat it takes", async () => {
    const ready = [cat(1, "a"), cat(2)];
    const finder = fakeFinder(ready, { fetchMore: [cat(3)] });
    const base = finder.open;
    finder.open = (options) => {
      const cats = base(options);
      return { ...cats, nextCat: async () => ({ ok: true, ...ready.shift() }) };
    };
    const tc = fakeTc();
    tc.stash.set("a", "/cats/c1.jpg");
    const packCalls = [];
    const stashOps = tc.stickers;
    tc.stickers = async (action) => {
      if (action.kind === "stash") return stashOps(action);
      packCalls.push(action.op);
      if (action.op === "info") return { set: { count: 120 } };
      return { messageId: 2 };
    };
    tc.reply = async () => ({ messageId: 1 });
    const r = await handleCat(tc, settings, { openCats: finder.open, rng: noDice });
    assert.equal(r.outcome, "rotated");
    assert.equal(finder.prefetched, 1, "the cache keeps filling while the pack is full");
    assert.ok(tc.stash.size >= 2, "the waiting cats got stickers");
  });
});
