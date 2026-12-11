import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { openBucket, roughly } from "../lib/bucket.mjs";
import { DEFAULTS, handleCat, loadJokes, loadSettings, rateLimitText, topicFor } from "../lib/handler.mjs";
import { NOTICE_EVERY_MS, notifyOwner } from "../lib/notify.mjs";
import { politeFetch, retryAfterMs } from "../lib/retry.mjs";

const ERRORS = loadJokes(DEFAULTS.errorJokes);
const CAPACITY = loadJokes(DEFAULTS.capacityJokes);
const RATELIMIT = loadJokes(DEFAULTS.rateLimitJokes);

// --- fakes -------------------------------------------------------------------------------

/** A fake SDK client with a fake sticker service: one pack, Telegram-like errors. */
function fakeTc({ stickers = [], exists = stickers.length > 0, limit = 120, ffmpeg = true, fail = {} } = {}) {
  const pack = { exists, stickers: [...stickers] };
  const tc = {
    invocation: { stateDir: "/unused", chat: { id: -100 }, user: { id: 7 } },
    replies: [],
    logs: [],
    calls: [],
    sent: [],
    pack,
    async reply(text) {
      tc.replies.push(text);
      return { messageId: 1 };
    },
    async log(text) {
      tc.logs.push(text);
    },
    async stickers(action) {
      tc.calls.push(action);
      if (fail[action.op]) throw new Error(fail[action.op]);
      const isGif = (s) => s.source.path.endsWith(".gif");
      switch (action.op) {
        case "info":
          if (!pack.exists) throw new Error("Telegram refused getStickerSet: Bad Request: STICKERSET_INVALID");
          return { set: { name: action.name, count: pack.stickers.length } };
        case "create":
          if (pack.exists) throw new Error("Telegram refused createNewStickerSet: sticker set name is already occupied");
          if (!ffmpeg && action.stickers.some(isGif)) throw new Error("video stickers need ffmpeg (with libvpx-vp9)");
          pack.exists = true;
          pack.stickers.push(...action.stickers.map((s) => s.source.path));
          return { set: { count: pack.stickers.length } };
        case "add":
          if (!pack.exists) throw new Error("Telegram refused addStickerToSet: STICKERSET_INVALID");
          if (!ffmpeg && isGif(action.sticker)) throw new Error("video stickers need ffmpeg (with libvpx-vp9)");
          if (pack.stickers.length >= limit) throw new Error("Telegram refused addStickerToSet: STICKERS_TOO_MUCH");
          pack.stickers.push(action.sticker.source.path);
          return { set: { count: pack.stickers.length } };
        case "send": {
          const at = action.position < 0 ? pack.stickers.length + action.position : action.position;
          tc.sent.push(pack.stickers[at]);
          return { messageId: 2 };
        }
        default:
          throw new Error(`unexpected op ${action.op}`);
      }
    },
  };
  return tc;
}

/**
 * Adds the SDK's owner channel to a fake client, standing in for the sidecar: an owner chat with
 * topics puts a `topic` message in it, a plain one sends to the chat and says so.
 */
function withOwner(tc, threaded) {
  tc.toOwner = [];
  tc.owner = {
    async send(text, options) {
      tc.toOwner.push({ text, options });
      return threaded && options?.topic ? { messages: [9], thread: 55 } : { messages: [9], note: "the owner's chat has no topics" };
    },
  };
  return tc;
}

/** A fake finder handing out the given cats in order. */
function fakeCats(list) {
  const cats = [...list];
  const finder = { opened: 0, closed: 0, options: undefined };
  finder.open = (options) => {
    finder.opened++;
    finder.options = options;
    return {
      async nextCat() {
        return cats.shift() ?? { ok: false, joke: "x", error: new Error("no cats left") };
      },
      async close() {
        finder.closed++;
      },
    };
  };
  return finder;
}

const still = (n) => ({ ok: true, id: `s${n}`, file: `/cats/s${n}.jpg`, kind: "image" });
const gif = (n) => ({ ok: true, id: `g${n}`, file: `/cats/g${n}.gif`, kind: "gif" });

let dir;
let settings;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cat-handler-"));
  settings = { ...DEFAULTS, pack: "my_cats", title: "My cats", stateDir: dir, failureRate: 0 };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const noDice = () => 0.5; // never below failureRate 0; picks the middle joke

// --- the handler -------------------------------------------------------------------------

describe("handleCat", () => {
  test("adds a cat to an existing pack and sends it", async () => {
    const tc = fakeTc({ stickers: ["/old.webp"] });
    const finder = fakeCats([still(1)]);
    const r = await handleCat(tc, settings, { openCats: finder.open, rng: noDice });
    assert.equal(r.outcome, "added");
    assert.deepEqual(tc.pack.stickers, ["/old.webp", "/cats/s1.jpg"]);
    assert.deepEqual(tc.sent, ["/cats/s1.jpg"]);
    const add = tc.calls.find((c) => c.op === "add");
    assert.deepEqual(add.sticker, { source: { path: "/cats/s1.jpg" }, emoji: "🐈", keywords: ["cat"] });
    assert.deepEqual(tc.replies, []);
    assert.equal(finder.closed, 1);
    assert.equal(finder.options.failureRate, 0, "the handler rolls its own dice");
  });

  test("creates the pack on first use, with the configured title and owner", async () => {
    const tc = fakeTc();
    const r = await handleCat(tc, { ...settings, owner: 12345 }, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.equal(r.outcome, "created");
    const create = tc.calls.find((c) => c.op === "create");
    assert.equal(create.title, "My cats");
    assert.equal(create.userId, 12345);
    assert.deepEqual(tc.sent, ["/cats/s1.jpg"]);
  });

  test("a pack made since we looked is added to instead", async () => {
    const tc = fakeTc();
    const realStickers = tc.stickers;
    let first = true;
    tc.stickers = async (a) => {
      // info says missing, then someone else creates it before our create
      if (a.op === "create" && first) {
        first = false;
        tc.pack.exists = true;
        tc.pack.stickers.push("/theirs.webp");
      }
      return realStickers(a);
    };
    const r = await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.equal(r.outcome, "added");
    assert.deepEqual(tc.pack.stickers, ["/theirs.webp", "/cats/s1.jpg"]);
  });

  test("shows choosing a sticker first, where the SDK can", async () => {
    const tc = fakeTc({ stickers: ["/old.webp"] });
    const order = [];
    tc.chatAction = async (action) => order.push(`action ${action}`);
    const stickers = tc.stickers;
    tc.stickers = async (a) => (order.push(a.op), stickers(a));
    const r = await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.equal(r.outcome, "added");
    assert.deepEqual(order, ["action choose_sticker", "info", "add", "send"]);
  });

  test("a failing chat action is only logged; an SDK without it is fine", async () => {
    const tc = fakeTc({ stickers: ["/old.webp"] });
    tc.chatAction = async () => {
      throw new Error("this sidecar cannot show chat actions");
    };
    const r = await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.equal(r.outcome, "added");
    assert.ok(tc.logs.some((l) => l.includes("chat action")));
    const plain = fakeTc({ stickers: ["/old.webp"] });
    assert.equal((await handleCat(plain, settings, { openCats: fakeCats([still(2)]).open, rng: noDice })).outcome, "added");
  });

  test("owner notices are off by default: a real error is only logged", async () => {
    assert.equal(DEFAULTS.notifyOwner, false);
    const tc = withOwner(fakeTc({ stickers: ["/a"], fail: { add: "STICKER_PNG_DIMENSIONS" } }), true);
    const r = await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.equal(r.outcome, "error");
    assert.deepEqual(tc.toOwner, []);
  });

  test("with notifyOwner, a threaded owner chat gets the error in an Errors topic, once a while", async () => {
    let clock = 1_000_000;
    const on = { ...settings, notifyOwner: true };
    const run = async (tc) => handleCat(tc, on, { openCats: fakeCats([still(1)]).open, rng: noDice, now: () => clock });
    const failing = () => withOwner(fakeTc({ stickers: ["/a"], fail: { add: "Bad Request: STICKER_PNG_DIMENSIONS\n    at stack" } }), true);
    const tc = failing();
    await run(tc);
    assert.equal(tc.toOwner.length, 1);
    assert.deepEqual(tc.toOwner[0].options, { topic: "Errors" });
    assert.equal(tc.toOwner[0].text, "/cat failed: adding the sticker\nuser 7 in chat -100\nBad Request: STICKER_PNG_DIMENSIONS");
    assert.equal(tc.replies.length, 1, "the person still gets a joke");

    const again = failing();
    clock += 60_000;
    await run(again);
    assert.deepEqual(again.toOwner, [], "the same error is not told twice in a row");
    const later = failing();
    clock += NOTICE_EVERY_MS;
    await run(later);
    assert.equal(later.toOwner.length, 1);
  });

  test("with notifyOwner, a plain owner chat gets the error as a message, and fake failures never", async () => {
    const on = { ...settings, notifyOwner: true };
    const tc = withOwner(fakeTc({ stickers: ["/a"], fail: { info: "x".repeat(500) } }), false);
    await handleCat(tc, on, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.deepEqual(tc.toOwner[0].options, { topic: "Errors" }, "the same call: teleclaude picks the place");
    assert.ok(tc.toOwner[0].text.endsWith(`${"x".repeat(300)}…`));

    const joking = withOwner(fakeTc({ stickers: ["/a"] }), false);
    const r = await handleCat(joking, { ...on, failureRate: 0.2 }, { openCats: fakeCats([still(1)]).open, rng: () => 0.1 });
    assert.equal(r.outcome, "fake-failure");
    assert.deepEqual(joking.toOwner, []);

    const old = fakeTc({ stickers: ["/a"], fail: { add: "boom" } }); // a teleclaude without owner calls
    assert.equal((await handleCat(old, on, { openCats: fakeCats([still(1)]).open, rng: noDice })).outcome, "error");
  });

  test("notifyOwner says where the notice went: the Errors topic, the plain chat, or nowhere", async () => {
    const err = new Error("Bad Request: STICKER_PNG_DIMENSIONS");
    assert.equal(await notifyOwner(withOwner(fakeTc(), true), dir, "adding", err, 1), "topic");
    assert.equal(await notifyOwner(withOwner(fakeTc(), false), dir, "reading", err, 1), "chat");
    assert.equal(await notifyOwner(withOwner(fakeTc(), false), dir, "reading", err, 2), "throttled");
    assert.equal(await notifyOwner(fakeTc(), dir, "other", err, 1), "unsupported");
  });

  test("notifyOwner reads as a boolean from args and env", () => {
    const base = ["--pack=p", "--title=T"];
    const inv = { invocation: { stateDir: "/s" } };
    assert.equal(loadSettings({ argv: base, ...inv }).notifyOwner, false);
    assert.equal(loadSettings({ argv: [...base, "--notify-owner=true"], ...inv }).notifyOwner, true);
    assert.equal(loadSettings({ argv: base, env: { CAT_NOTIFY_OWNER: "1" }, ...inv }).notifyOwner, true);
    assert.equal(loadSettings({ argv: [...base, "--notify-owner=off"], env: { CAT_NOTIFY_OWNER: "1" }, ...inv }).notifyOwner, false);
    assert.throws(() => loadSettings({ argv: [...base, "--notify-owner=maybe"], ...inv }), /true or false/);
  });

  test("fails on purpose now and then, with a joke and nothing changed", async () => {
    const tc = fakeTc({ stickers: ["/a"] });
    const finder = fakeCats([still(1)]);
    const r = await handleCat(tc, { ...settings, failureRate: 0.2 }, { openCats: finder.open, rng: () => 0.1 });
    assert.equal(r.outcome, "fake-failure");
    assert.equal(tc.replies.length, 1);
    assert.ok(ERRORS.includes(tc.replies[0]));
    assert.equal(finder.opened, 0);
    assert.deepEqual(tc.calls, []);
    assert.deepEqual(tc.logs, []);
  });

  test("a real error is a joke for the person and the full error for the owner", async () => {
    const tc = fakeTc({ stickers: ["/a"], fail: { add: "Telegram refused addStickerToSet: Bad Request: STICKER_PNG_DIMENSIONS" } });
    const r = await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.equal(r.outcome, "error");
    assert.equal(tc.replies.length, 1);
    assert.ok(ERRORS.includes(tc.replies[0]));
    assert.ok(!tc.replies[0].includes("STICKER_PNG"));
    assert.equal(tc.logs.length, 1);
    assert.match(tc.logs[0], /adding the sticker: .*STICKER_PNG_DIMENSIONS/);
  });

  test("a finder failure is masked and logged", async () => {
    const tc = fakeTc({ stickers: ["/a"] });
    const finder = fakeCats([{ ok: false, joke: "theirs", error: new Error("openverse answered 500") }]);
    const r = await handleCat(tc, settings, { openCats: finder.open, rng: noDice });
    assert.equal(r.outcome, "error");
    assert.ok(ERRORS.includes(tc.replies[0]));
    assert.match(tc.logs[0], /finding a cat: .*openverse answered 500/);
  });

  test("a full pack (by count) sends its stickers in turn with a capacity joke", async () => {
    const tc = fakeTc({ stickers: ["/a", "/b", "/c"] });
    const s = { ...settings, capacity: 3 };
    const sent = [];
    for (let i = 0; i < 4; i++) {
      const finder = fakeCats([still(i)]);
      const r = await handleCat(tc, s, { openCats: finder.open, rng: noDice });
      assert.equal(r.outcome, "rotated");
      sent.push(tc.sent.at(-1));
    }
    assert.deepEqual(sent, ["/a", "/b", "/c", "/a"]);
    assert.equal(tc.replies.length, 4);
    assert.ok(tc.replies.every((j) => CAPACITY.includes(j)));
    assert.equal(tc.pack.stickers.length, 3, "nothing was added");
    assert.equal(JSON.parse(readFileSync(join(dir, "pack.json"), "utf8")).rotation, 1);
  });

  test("Telegram's 'too many' is believed before the configured cap", async () => {
    const tc = fakeTc({ stickers: ["/a", "/b"], limit: 2 });
    const r = await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.equal(r.outcome, "rotated");
    assert.deepEqual(tc.sent, ["/a"]);
    assert.ok(CAPACITY.includes(tc.replies[0]));
  });

  test("without ffmpeg a GIF is skipped for the next still", async () => {
    const tc = fakeTc({ stickers: ["/a"], ffmpeg: false });
    const r = await handleCat(tc, settings, { openCats: fakeCats([gif(1), gif(2), still(3)]).open, rng: noDice });
    assert.equal(r.outcome, "added");
    assert.deepEqual(tc.sent, ["/cats/s3.jpg"]);
    assert.equal(tc.calls.filter((c) => c.op === "add").length, 2, "the second GIF was not tried");
    assert.ok(tc.logs.some((l) => /skipping GIFs: .*ffmpeg/.test(l)));
    assert.deepEqual(tc.replies, []);
  });

  test("with ffmpeg a GIF goes in like any cat", async () => {
    const tc = fakeTc({ stickers: ["/a"] });
    const r = await handleCat(tc, settings, { openCats: fakeCats([gif(1)]).open, rng: noDice });
    assert.equal(r.outcome, "added");
    assert.deepEqual(tc.sent, ["/cats/g1.gif"]);
  });

  test("waits while another run holds the state directory, then gives up with a joke", async () => {
    const tc = fakeTc({ stickers: ["/a"] });
    let t = 0;
    const busy = () => {
      throw new Error(`state directory ${dir} is in use by process 42`);
    };
    const r = await handleCat(
      tc,
      { ...settings, busyWaitSeconds: 2 },
      { openCats: busy, rng: noDice, now: () => t, sleep: async (ms) => void (t += ms) },
    );
    assert.equal(r.outcome, "busy");
    assert.equal(t, 2000);
    assert.ok(ERRORS.includes(tc.replies[0]));
  });

  test("goes ahead once the other run is done", async () => {
    const tc = fakeTc({ stickers: ["/a"] });
    const finder = fakeCats([still(1)]);
    let tries = 0;
    const open = (o) => {
      if (tries++ < 2) throw new Error(`state directory ${dir} is in use by process 42`);
      return finder.open(o);
    };
    const r = await handleCat(tc, settings, { openCats: open, rng: noDice, sleep: async () => {} });
    assert.equal(r.outcome, "added");
  });
});

// --- the global rate limit --------------------------------------------------------------

describe("the global rate limit", () => {
  const MIN = 60_000;

  test("a burst of 15, then a joke with a rough wait, then a cat again after the refill", async () => {
    const tc = fakeTc({ stickers: ["/a"] });
    let t = 1_000_000;
    const deps = (cats) => ({ openCats: fakeCats(cats).open, rng: noDice, now: () => t });
    for (let i = 0; i < 15; i++) {
      const r = await handleCat(tc, settings, deps([still(i)]));
      assert.equal(r.outcome, "added", `cat ${i}`);
    }
    const limited = await handleCat(tc, settings, deps([still(99)]));
    assert.equal(limited.outcome, "rate-limited");
    assert.equal(limited.waitMs, 6 * MIN, "10 an hour: one every 6 minutes");
    assert.equal(tc.pack.stickers.length, 16, "nothing added while limited");
    const joke = tc.replies.at(-1);
    assert.ok(RATELIMIT.some((j) => joke.startsWith(j.split("{eta}")[0])));
    assert.match(joke, /~6 minutes/);

    t += 3 * MIN;
    assert.equal((await handleCat(tc, settings, deps([still(100)]))).outcome, "rate-limited");
    assert.match(tc.replies.at(-1), /~3 minutes/);
    t += 3 * MIN;
    assert.equal((await handleCat(tc, settings, deps([still(101)]))).outcome, "added");
    assert.equal((await handleCat(tc, settings, deps([still(102)]))).outcome, "rate-limited");
  });

  test("jokes don't use the bucket up; rotation sends do", async () => {
    const tc = fakeTc({ stickers: ["/a", "/b"] });
    const t = 5_000;
    const s = { ...settings, rateBurst: 2, capacity: 2 };
    const fake = await handleCat(tc, { ...s, failureRate: 1 }, { openCats: fakeCats([]).open, rng: noDice, now: () => t });
    assert.equal(fake.outcome, "fake-failure");
    for (let i = 0; i < 2; i++) {
      assert.equal((await handleCat(tc, s, { openCats: fakeCats([]).open, rng: noDice, now: () => t })).outcome, "rotated");
    }
    assert.equal((await handleCat(tc, s, { openCats: fakeCats([]).open, rng: noDice, now: () => t })).outcome, "rate-limited");
  });

  test("errors don't use the bucket up", async () => {
    const tc = fakeTc({ stickers: ["/a"], fail: { add: "Telegram refused addStickerToSet: boom" } });
    const s = { ...settings, rateBurst: 1 };
    assert.equal((await handleCat(tc, s, { openCats: fakeCats([still(1)]).open, rng: noDice })).outcome, "error");
    assert.equal(openBucket(dir, { perHour: 10, burst: 1 }).available(), 1);
  });

  test("the bucket is kept in the state directory across runs and restarts", () => {
    let t = 0;
    const b1 = openBucket(dir, { perHour: 10, burst: 15 }, () => t);
    assert.equal(b1.available(), 15);
    for (let i = 0; i < 15; i++) b1.take();
    const b2 = openBucket(dir, { perHour: 10, burst: 15 }, () => t);
    assert.equal(b2.available(), 0);
    assert.equal(b2.waitMs(), 6 * MIN);
    t += 60 * MIN;
    assert.equal(openBucket(dir, { perHour: 10, burst: 15 }, () => t).available(), 10);
    t += 600 * MIN;
    assert.equal(openBucket(dir, { perHour: 10, burst: 15 }, () => t).available(), 15, "never above the burst");
    writeFileSync(join(dir, "bucket.json"), "{not json");
    assert.equal(openBucket(dir, { perHour: 10, burst: 15 }, () => t).available(), 15);
  });

  test("the wait reads roughly, in the joke or after it", () => {
    assert.equal(roughly(30_000), "a minute");
    assert.equal(roughly(6 * MIN), "~6 minutes");
    assert.equal(roughly(180 * MIN), "~3 hours");
    assert.equal(rateLimitText("Retry-After: {eta}.", 6 * MIN), "Retry-After: ~6 minutes.");
    assert.equal(rateLimitText("The cats need a nap.", 6 * MIN), "The cats need a nap. Next cat in ~6 minutes.");
    for (const j of RATELIMIT) assert.ok(j.length <= 150, j);
    assert.ok(RATELIMIT.length >= 20);
  });

  test("settings: rate as an object in the file, flat keys elsewhere", () => {
    const file = join(dir, "cat.json");
    writeFileSync(file, JSON.stringify({ pack: "p", title: "T", rate: { perHour: 4, burst: 3 } }));
    const s = loadSettings({ argv: [`--config=${file}`], invocation: { stateDir: "/s" } });
    assert.equal(s.ratePerHour, 4);
    assert.equal(s.rateBurst, 3);
    const s2 = loadSettings({ argv: [`--config=${file}`, "--rate-burst=7"], env: { CAT_RATE_PER_HOUR: "20" }, invocation: { stateDir: "/s" } });
    assert.equal(s2.ratePerHour, 20);
    assert.equal(s2.rateBurst, 7);
    writeFileSync(file, JSON.stringify({ pack: "p", title: "T", rate: { perDay: 4 } }));
    assert.throws(() => loadSettings({ argv: [`--config=${file}`], invocation: { stateDir: "/s" } }), /unknown rate setting/);
    assert.throws(() => loadSettings({ argv: ["--pack=p", "--title=T", "--rate-per-hour=0"], invocation: { stateDir: "/s" } }), /ratePerHour/);
  });
});

// --- settings ----------------------------------------------------------------------------

describe("loadSettings", () => {
  test("file, then env, then args; paths relative to the file", () => {
    const file = join(dir, "cat.json");
    writeFileSync(
      file,
      JSON.stringify({ pack: "file_cats", title: "File", owner: 1, failureRate: 0.3, capacityJokes: "mine.json", queries: ["a cat"] }),
    );
    const s = loadSettings({
      argv: [`--config=${file}`, "--failure-rate=0.05"],
      env: { CAT_TITLE: "Env title", CAT_KEYWORDS: "cat, kitty" },
      invocation: { stateDir: "/state/cat" },
    });
    assert.equal(s.pack, "file_cats");
    assert.equal(s.title, "Env title");
    assert.equal(s.owner, 1);
    assert.equal(s.failureRate, 0.05);
    assert.deepEqual(s.keywords, ["cat", "kitty"]);
    assert.deepEqual(s.queries, ["a cat"]);
    assert.equal(s.capacityJokes, join(dir, "mine.json"));
    assert.equal(s.errorJokes, DEFAULTS.errorJokes);
    assert.equal(s.stateDir, "/state/cat");
    assert.equal(s.capacity, 120);
  });

  test("refuses what it doesn't know or can't use", () => {
    const base = { invocation: { stateDir: "/s" } };
    assert.throws(() => loadSettings({ ...base, argv: ["--title=T"] }), /pack/);
    assert.throws(() => loadSettings({ ...base, argv: ["--pack=a", "--title=T", "--colour=red"] }), /unknown setting/);
    assert.throws(() => loadSettings({ ...base, argv: ["--pack=bad name", "--title=T"] }), /pack/);
    assert.throws(() => loadSettings({ ...base, argv: ["--pack=a", "--title=T", "--failure-rate=2"] }), /failureRate/);
    assert.throws(() => loadSettings({ argv: ["--pack=a", "--title=T", "--state-dir=rel"] }), /absolute/);
    assert.throws(() => loadSettings({ ...base, argv: ["positional"] }), /--key=value/);
  });
});

describe("joke lists", () => {
  test("the shipped lists are short enough and keep the originals", () => {
    assert.ok(ERRORS.length >= 20 && CAPACITY.length >= 20);
    for (const j of [...ERRORS, ...CAPACITY]) assert.ok(j.length <= 200, j);
    assert.ok(ERRORS.includes("This is an NSFW cat"));
    assert.ok(ERRORS.includes("We found a cat, but we don't show it to you because of possible cat rights infringement"));
  });
});

// --- polite fetching ---------------------------------------------------------------------

describe("politeFetch", () => {
  const answers = (...statuses) => {
    const calls = [];
    const f = async (url) => {
      calls.push(url);
      const [status, retryAfter] = statuses.shift() ?? [200];
      return new Response("x", { status, headers: retryAfter ? { "retry-after": retryAfter } : {} });
    };
    f.calls = calls;
    return f;
  };

  test("retries 429 with the server's Retry-After, capped", async () => {
    const waits = [];
    const f = answers([429, "3"], [429, "999"], [200]);
    const res = await politeFetch(f, { sleep: async (ms) => void waits.push(ms), maxWaitMs: 10_000 })("https://upload.test/a");
    assert.equal(res.status, 200);
    assert.deepEqual(waits, [3000, 10_000]);
  });

  test("backs off without Retry-After and gives up after the last delay", async () => {
    const waits = [];
    const f = answers([503], [429], [429]);
    const res = await politeFetch(f, { delays: [1, 2], sleep: async (ms) => void waits.push(ms) })("https://x.test/");
    assert.equal(res.status, 429);
    assert.deepEqual(waits, [1, 2]);
    assert.equal(f.calls.length, 3);
  });

  test("other answers pass straight through", async () => {
    const f = answers([404]);
    const res = await politeFetch(f, { sleep: async () => assert.fail("no wait") })("https://x.test/");
    assert.equal(res.status, 404);
  });

  test("reads Retry-After as seconds or a date", () => {
    assert.equal(retryAfterMs("5"), 5000);
    assert.equal(retryAfterMs("Thu, 01 Jan 1970 00:00:10 GMT", 4000), 6000);
    assert.equal(retryAfterMs("soon"), undefined);
  });
});

// --- cat isolation: answering in a topic -------------------------------------------------

/**
 * A fake client in a forum group that knows topics: `send` with a topic lands there (thread 90),
 * sticker sends with a topic too. `oldSdk` stands in for a teleclaude without topic replies.
 */
function forumTc(options = {}, { oldSdk = false, refuseReply = false, type = "supergroup" } = {}) {
  const tc = fakeTc(options);
  tc.invocation = { ...tc.invocation, chat: { id: -100123, type }, thread: 3, message: 55 };
  tc.topicSends = [];
  tc.send = async (text, opts) => {
    if (oldSdk && opts?.topic && opts?.reply) throw new Error("reply is not for messages to a topic");
    tc.topicSends.push({ text, ...opts });
    return { messages: [10], thread: 90, ...(refuseReply && { note: "sent without the reply: Telegram refused a reply across topics" }) };
  };
  const stickers = tc.stickers;
  tc.stickers = async (action) => {
    const got = await stickers(action);
    if (action.op !== "send" || !action.topic || oldSdk) return got;
    return { ...got, thread: 90, ...(refuseReply && { note: "sent without the reply: Telegram refused a reply across topics" }) };
  };
  return tc;
}

describe("cat isolation", () => {
  test("topicFor: the group's own entry, else *, and never in private chats", () => {
    const s = { topics: { "-100123": "🐈 Playground", "*": "Cats" } };
    assert.equal(topicFor(s, { chat: { id: -100123, type: "supergroup" } }), "🐈 Playground");
    assert.equal(topicFor(s, { chat: { id: -100999, type: "supergroup" } }), "Cats");
    assert.equal(topicFor(s, { chat: { id: 7, type: "private" } }), undefined);
    assert.equal(topicFor({ topics: {} }, { chat: { id: -100123, type: "group" } }), undefined);
  });

  test("reads topics from the file, an env or an arg, and checks them", () => {
    const file = join(dir, "cat.json");
    writeFileSync(file, JSON.stringify({ pack: "p_cats", title: "P", topics: { "-100123": "🐈 Playground" } }));
    const inv = { stateDir: dir };
    assert.deepEqual(loadSettings({ argv: [`--config=${file}`], invocation: inv }).topics, { "-100123": "🐈 Playground" });
    assert.deepEqual(
      loadSettings({ argv: [`--config=${file}`], env: { CAT_TOPICS: '{"*":"Cats"}' }, invocation: inv }).topics,
      { "*": "Cats" },
    );
    assert.deepEqual(loadSettings({ argv: [`--config=${file}`, '--topics={"-1":"X"}'], invocation: inv }).topics, { "-1": "X" });
    assert.throws(() => loadSettings({ argv: [`--config=${file}`, '--topics={"general":"X"}'], invocation: inv }), /not a chat id/);
    assert.throws(() => loadSettings({ argv: [`--config=${file}`, '--topics={"-1":"two\\nlines"}'], invocation: inv }), /one line/);
  });

  test("sends the cat to the group's topic, as a reply to the command, and nothing where it was typed", async () => {
    const tc = forumTc({ stickers: ["/old.webp"] });
    settings.topics = { "-100123": "🐈 Playground" };
    const r = await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.equal(r.outcome, "added");
    const send = tc.calls.find((c) => c.op === "send");
    assert.deepEqual(send, { kind: "pack", op: "send", name: "my_cats", position: -1, topic: "🐈 Playground", reply: true });
    assert.deepEqual(tc.replies, []);
  });

  test("jokes go to the topic too", async () => {
    const tc = forumTc();
    settings.topics = { "*": "🐈 Playground" };
    settings.failureRate = 1;
    const r = await handleCat(tc, settings, { openCats: fakeCats([]).open, rng: noDice });
    assert.equal(r.outcome, "fake-failure");
    assert.equal(tc.topicSends.length, 1);
    assert.equal(tc.topicSends[0].topic, "🐈 Playground");
    assert.equal(tc.topicSends[0].reply, true);
    assert.ok(ERRORS.includes(tc.topicSends[0].text));
    assert.deepEqual(tc.replies, []);
  });

  test("leaves a small pointer where it was typed when the reply could not cross topics", async () => {
    const tc = forumTc({ stickers: ["/old.webp"] }, { refuseReply: true });
    settings.topics = { "-100123": "🐈 Playground" };
    await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    assert.deepEqual(tc.replies, ["🐈 → 🐈 Playground"]);
  });

  test("on a teleclaude without topic replies, jokes go back to plain replies", async () => {
    const tc = forumTc({}, { oldSdk: true });
    settings.topics = { "*": "🐈 Playground" };
    settings.failureRate = 1;
    await handleCat(tc, settings, { openCats: fakeCats([]).open, rng: noDice });
    assert.equal(tc.topicSends.length, 0);
    assert.equal(tc.replies.length, 1);
  });

  test("a private chat keeps its cats where they are", async () => {
    const tc = forumTc({ stickers: ["/old.webp"] }, { type: "private" });
    settings.topics = { "*": "🐈 Playground" };
    await handleCat(tc, settings, { openCats: fakeCats([still(1)]).open, rng: noDice });
    const send = tc.calls.find((c) => c.op === "send");
    assert.equal(send.topic, undefined);
  });
});
