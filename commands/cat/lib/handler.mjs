// The /cat command: one picture from the finder becomes a sticker in a pack, and is sent to the chat.
// Everything about the pack (name, title, owner, emoji, limits, jokes) comes from settings, so
// anyone can grow their own pack with it. See ../README.md.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { openCats as defaultOpenCats } from "../index.mjs";
import { openBucket, roughly } from "./bucket.mjs";
import { finderOptions, refill } from "./inline.mjs";
import { notifyOwner } from "./notify.mjs";

const HERE = dirname(new URL(import.meta.url).pathname);

export const DEFAULTS = {
  emoji: "🐈",
  keywords: ["cat"],
  batchSize: 20,
  failureRate: 0.1,
  gifShare: undefined, // the finder's default
  queries: undefined, // the finder's default phrases
  capacity: 120, // Telegram's limit for a regular set; used when Telegram doesn't say first
  busyWaitSeconds: 20,
  // A global limit (all chats and people together): `rateBurst` cats at once, refilling at
  // `ratePerHour`. Only cats that were sent use it up; jokes don't.
  ratePerHour: 10,
  rateBurst: 15,
  errorJokes: join(HERE, "..", "jokes", "errors.json"),
  capacityJokes: join(HERE, "..", "jokes", "capacity.json"),
  rateLimitJokes: join(HERE, "..", "jokes", "ratelimit.json"),
  // Off unless asked: tell the bot's owner about real errors (see lib/notify.mjs).
  notifyOwner: false,
  // Cat isolation: { "<group chat id>": "<topic name>", "*": "<topic for any other group>" }.
  // In a forum group, /cat answers there (a reply to the command), wherever it was typed.
  topics: {},
  // `@bot cat` (inline): ready cats are stashed as they are fetched (as photos, GIFs as stickers;
  // all as stickers with inlineAs: "sticker"), and a query shows up to `inlineCount` of them.
  // Needs teleclaude with inline commands (see README.md).
  inline: false,
  inlineCount: 6,
  inlineAs: "photo",
};

/** Keys the settings may hold, and how a value given as text (an arg or env) is read. */
const bool = (v) => {
  if (typeof v === "boolean") return v;
  if (/^(true|1|yes|on)$/i.test(String(v))) return true;
  if (/^(false|0|no|off)$/i.test(String(v))) return false;
  throw new Error(`expected true or false, got ${JSON.stringify(v)}`);
};
const list = (v) => (Array.isArray(v) ? v.map(String) : String(v).split(",").map((s) => s.trim()).filter(Boolean));
/** `topics`: an object (or its JSON, from an env or arg) of chat id or "*" to a topic name. */
const topicMap = (v) => {
  const map = typeof v === "string" ? JSON.parse(v) : v;
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    throw new Error('topics must be an object: { "<group chat id>": "<topic name>", "*": "<topic name>" }');
  }
  for (const [chat, name] of Object.entries(map)) {
    if (chat !== "*" && !/^-?\d+$/.test(chat)) throw new Error(`topics: ${JSON.stringify(chat)} is not a chat id or "*"`);
    if (typeof name !== "string" || !name.trim() || name.length > 128 || /[\r\n]/.test(name)) {
      throw new Error(`topics: the topic for ${chat} must be a name of 1 to 128 characters on one line`);
    }
  }
  return { ...map };
};
const KEYS = {
  pack: String,
  title: String,
  owner: Number,
  emoji: String,
  keywords: list,
  queries: list,
  batchSize: Number,
  failureRate: Number,
  gifShare: Number,
  capacity: Number,
  busyWaitSeconds: Number,
  ratePerHour: Number,
  rateBurst: Number,
  stateDir: String,
  errorJokes: String,
  capacityJokes: String,
  rateLimitJokes: String,
  notifyOwner: bool,
  topics: topicMap,
  inline: bool,
  inlineCount: Number,
  inlineAs: String,
};
const PATHS = ["stateDir", "errorJokes", "capacityJokes", "rateLimitJokes"];

/** The env names for each key: CAT_PACK, CAT_TITLE, CAT_FAILURE_RATE and so on. */
const envName = (key) => `CAT_${key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`;

/**
 * Reads the settings, later ones winning: defaults, a JSON file (`--config=PATH` or CAT_CONFIG),
 * CAT_* environment variables, then `--key=value` args. Paths in the file are relative to it.
 * The state directory defaults to the one the sidecar gives the command.
 */
export function loadSettings({ argv = [], env = {}, invocation } = {}) {
  const args = {};
  for (const a of argv) {
    const m = /^--([A-Za-z][A-Za-z0-9-]*)=(.*)$/s.exec(a);
    if (!m) throw new Error(`unexpected argument ${JSON.stringify(a)}: use --key=value`);
    args[m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = m[2];
  }
  const s = { ...DEFAULTS };
  const configPath = args.config ?? env.CAT_CONFIG;
  if (configPath) {
    const file = resolve(configPath);
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${file}: not a JSON object`);
    // `"rate": { "perHour": 10, "burst": 15 }` in the file stands for ratePerHour and rateBurst.
    const { rate, ...flat } = parsed;
    if (rate !== undefined) {
      if (!rate || typeof rate !== "object") throw new Error(`${file}: rate must be { "perHour": n, "burst": n }`);
      for (const [k, v] of Object.entries(rate)) {
        if (k === "perHour") flat.ratePerHour = v;
        else if (k === "burst") flat.rateBurst = v;
        else throw new Error(`${file}: unknown rate setting ${JSON.stringify(k)}`);
      }
    }
    for (const [k, v] of Object.entries(flat)) {
      if (!(k in KEYS)) throw new Error(`${file}: unknown setting ${JSON.stringify(k)}`);
      s[k] = KEYS[k](v);
      if (PATHS.includes(k) && !isAbsolute(s[k])) {
        s[k] = resolve(dirname(file), s[k]);
      }
    }
  }
  for (const k of Object.keys(KEYS)) {
    const v = env[envName(k)];
    if (v !== undefined && v !== "") s[k] = KEYS[k](v);
  }
  for (const [k, v] of Object.entries(args)) {
    if (k === "config") continue;
    if (!(k in KEYS)) throw new Error(`unknown setting --${k}`);
    s[k] = KEYS[k](v);
  }
  s.stateDir ??= invocation?.stateDir ?? env.TELECLAUDE_STATE_DIR;
  check(s);
  return s;
}

function check(s) {
  if (!s.pack || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(s.pack) || /__/.test(s.pack)) {
    throw new Error("pack must be a sticker set name: letters, digits and single underscores, starting with a letter");
  }
  if (!s.title) throw new Error("title is required (the pack's title, used when it is created)");
  if (s.owner !== undefined && !(Number.isSafeInteger(s.owner) && s.owner > 0)) throw new Error("owner must be a user id");
  if (!(s.failureRate >= 0 && s.failureRate <= 1)) throw new Error("failureRate must be between 0 and 1");
  if (!(Number.isInteger(s.capacity) && s.capacity >= 1)) throw new Error("capacity must be a positive whole number");
  if (!(s.ratePerHour > 0)) throw new Error("ratePerHour must be more than 0");
  if (!(Number.isInteger(s.rateBurst) && s.rateBurst >= 1)) throw new Error("rateBurst must be a positive whole number");
  if (!(s.busyWaitSeconds >= 0)) throw new Error("busyWaitSeconds must be 0 or more");
  if (!(Number.isInteger(s.inlineCount) && s.inlineCount >= 1 && s.inlineCount <= 50)) {
    throw new Error("inlineCount must be a whole number from 1 to 50");
  }
  if (!["photo", "sticker"].includes(s.inlineAs)) throw new Error("inlineAs must be photo or sticker");
  if (!s.stateDir || !isAbsolute(s.stateDir)) throw new Error("stateDir must be an absolute path");
}

/** Reads a joke list: a JSON array of non-empty strings. */
export function loadJokes(path) {
  const list = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(list) || list.length === 0 || !list.every((j) => typeof j === "string" && j.trim())) {
    throw new Error(`${path}: expected a JSON array of jokes`);
  }
  return list;
}

const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];
const describe = (e) => (e instanceof Error ? (e.stack ?? e.message) : String(e));
const said = (e, re) => re.test(e instanceof Error ? e.message : String(e));

const NO_SET = /STICKERSET_INVALID|not found|doesn't exist|does not exist/i;
const TAKEN = /already occupied|STICKERSET_NAME_OCCUPIED/i;
const FULL = /STICKERS_TOO_MUCH|too many stickers/i;
const NO_FFMPEG = /ffmpeg/i;
const BUSY = /is in use by process/;

/** A rate-limit joke with the wait: in place of `{eta}`, or added after it. */
export function rateLimitText(joke, waitMs) {
  const eta = roughly(waitMs);
  return joke.includes("{eta}") ? joke.replaceAll("{eta}", eta) : `${joke} Next cat in ${eta}.`;
}

/**
 * The topic /cat answers in for this run, if any: the group's own entry in `topics`, else "*".
 * Only groups: a private chat keeps its cats where they are.
 */
export function topicFor(settings, invocation) {
  const chat = invocation?.chat;
  if (!chat || (chat.type !== "group" && chat.type !== "supergroup")) return undefined;
  const topics = settings.topics ?? {};
  return topics[String(chat.id)] ?? topics["*"];
}

const NO_TOPIC_REPLY = /not for messages to a topic|topic/i;

/**
 * Where /cat talks: the run's own place (tc.reply and a plain sticker send), or with a topic,
 * that topic, answering the command's message there. Older teleclaude can't send there: the
 * joke then goes back to the plain reply, and the sticker lands where the command was typed.
 * When the cat landed in the topic but couldn't be a reply to the command, the person gets a
 * small pointer where they asked, so they know where to look.
 */
function voice(tc, settings) {
  const topic = topicFor(settings, tc.invocation);
  if (topic === undefined) {
    return {
      topic,
      say: (text) => tc.reply(text),
      sticker: (pack, position) => tc.stickers({ kind: "pack", op: "send", name: pack, position }),
    };
  }
  const point = async (sent) => {
    if (sent?.thread !== undefined && /without the reply/.test(sent?.note ?? "")) {
      await tc.reply(`🐈 → ${topic}`).catch(() => {});
    }
    return sent;
  };
  return {
    topic,
    async say(text) {
      try {
        return await point(await tc.send(text, { topic, reply: true }));
      } catch (e) {
        if (!NO_TOPIC_REPLY.test(e instanceof Error ? e.message : String(e))) throw e;
        return tc.reply(text);
      }
    },
    async sticker(pack, position) {
      return point(await tc.stickers({ kind: "pack", op: "send", name: pack, position, topic, reply: true }));
    },
  };
}

/** The handler's own small state (the rotation position), next to the finder's. */
function packState(dir) {
  const path = join(dir, "pack.json");
  let state = { rotation: 0 };
  if (existsSync(path)) {
    try {
      state = { ...state, ...JSON.parse(readFileSync(path, "utf8")) };
    } catch {
      // A damaged file only loses the rotation position.
    }
  }
  return {
    state,
    save() {
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
      renameSync(tmp, path);
    },
  };
}

/**
 * Runs one /cat. `tc` is the command SDK's client; `deps` lets tests swap the finder, the clock
 * and the dice. Never throws: the person gets a joke, the owner gets the full error in the log.
 */
export async function handleCat(tc, settings, deps = {}) {
  const openCats = deps.openCats ?? defaultOpenCats;
  const rng = deps.rng ?? Math.random;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;

  let errorJokes = [deps.fallbackJoke ?? "The cat is out of office. Please try again later."];
  const out = voice(tc, settings);
  const fail = async (what, error) => {
    await tc.log(`/cat: ${what}: ${describe(error)}`).catch((e) => console.error(`/cat: log failed: ${describe(e)}`));
    if (settings.notifyOwner) {
      await notifyOwner(tc, settings.stateDir, what, error, now()).catch((e) =>
        tc.log(`/cat: telling the owner failed: ${describe(e)}`).catch(() => {}),
      );
    }
    await out.say(pick(rng, errorJokes)).catch((e) => console.error(`/cat: reply failed: ${describe(e)}`));
    return { outcome: "error", what };
  };

  // "choosing a sticker…" under the chat's title while we look. teleclaude ends it when we send
  // anything (a joke included) or exit. Older sidecars have no chatAction: then there's no status.
  if (typeof tc.chatAction === "function") {
    await tc.chatAction("choose_sticker").catch((e) => tc.log(`/cat: chat action: ${describe(e)}`).catch(() => {}));
  }

  try {
    errorJokes = loadJokes(settings.errorJokes);
  } catch (e) {
    return fail("reading the error jokes", e);
  }

  // Now and then, on purpose.
  if (rng() < settings.failureRate) {
    await out.say(pick(rng, errorJokes));
    return { outcome: "fake-failure" };
  }

  // One run at a time per state directory: wait a little, then give up with a joke.
  let cats;
  const deadline = now() + settings.busyWaitSeconds * 1000;
  for (;;) {
    try {
      cats = openCats(finderOptions(tc, settings));
      break;
    } catch (e) {
      if (!said(e, BUSY)) return fail("opening the state directory", e);
      if (now() >= deadline) {
        await out.say(pick(rng, errorJokes));
        return { outcome: "busy" };
      }
      await sleep(500);
    }
  }

  try {
    // The global rate limit, read under the state directory's lock.
    let bucket;
    try {
      bucket = openBucket(settings.stateDir, { perHour: settings.ratePerHour, burst: settings.rateBurst }, now);
    } catch (e) {
      return await fail("reading the rate limit", e);
    }
    const wait = bucket.waitMs();
    if (wait > 0) {
      let jokes;
      try {
        jokes = loadJokes(settings.rateLimitJokes);
      } catch (e) {
        return await fail("reading the rate-limit jokes", e);
      }
      await out.say(rateLimitText(pick(rng, jokes), wait));
      return { outcome: "rate-limited", waitMs: wait };
    }
    const result = await addOrRotate(tc, out, settings, cats, rng, fail);
    if (["added", "created", "rotated"].includes(result.outcome)) {
      try {
        bucket.take();
      } catch (e) {
        await tc.log(`/cat: saving the rate limit: ${describe(e)}`).catch(() => {});
      }
    }
    // Keep the inline cache filled whatever happened to the pack (a full pack rotates, and
    // takes no new cat).
    if (settings.inline) {
      await refill(tc, settings, cats, now).catch((e) => tc.log(`/cat: inline refill: ${describe(e)}`).catch(() => {}));
    }
    return result;
  } finally {
    await cats.close().catch((e) => tc.log(`/cat: closing the finder: ${describe(e)}`).catch(() => {}));
  }
}

async function addOrRotate(tc, out, settings, cats, rng, fail) {
  const pack = settings.pack;
  const own = packState(settings.stateDir);

  // How full is the pack? Telegram's count is the truth; the capacity is the fallback cap.
  let count = 0;
  let exists = true;
  try {
    const info = await tc.stickers({ kind: "pack", op: "info", name: pack });
    count = info?.set?.count ?? 0;
  } catch (e) {
    if (!said(e, NO_SET)) return fail("reading the pack", e);
    exists = false;
  }
  if (exists && count >= settings.capacity) return rotate(tc, out, settings, own, count, rng, fail);

  // Take cats until one goes in. A GIF needs ffmpeg in the sidecar; without it, try a still.
  let noVideo = false;
  let created = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    const cat = await cats.nextCat();
    if (!cat.ok) return fail("finding a cat", cat.error ?? new Error("the finder had no cat"));
    if (cat.stash) {
      // It goes to the pack now, so it leaves the inline cache's stash.
      await tc.stickers({ kind: "stash", op: "drop", id: cat.stash }).catch(() => {});
    }
    if (cat.kind === "gif" && noVideo) continue;
    const sticker = { source: { path: resolve(cat.file) }, emoji: settings.emoji, keywords: settings.keywords };
    try {
      if (exists) {
        await tc.stickers({ kind: "pack", op: "add", name: pack, sticker });
      } else {
        await tc.stickers({
          kind: "pack",
          op: "create",
          name: pack,
          title: settings.title,
          stickers: [sticker],
          ...(settings.owner !== undefined && { userId: settings.owner }),
        });
        exists = true;
        created = true;
      }
    } catch (e) {
      if (cat.kind === "gif" && said(e, NO_FFMPEG)) {
        noVideo = true;
        await tc.log(`/cat: skipping GIFs: ${describe(e)}`).catch(() => {});
        continue;
      }
      if (!exists && said(e, TAKEN)) {
        // Made by an earlier run (or by hand) since we looked: add to it instead.
        exists = true;
        try {
          await tc.stickers({ kind: "pack", op: "add", name: pack, sticker });
        } catch (e2) {
          if (said(e2, FULL)) return rotate(tc, out, settings, own, await countOf(tc, pack), rng, fail);
          return fail("adding the sticker", e2);
        }
      } else if (said(e, FULL)) {
        return rotate(tc, out, settings, own, await countOf(tc, pack), rng, fail);
      } else {
        return fail(exists ? "adding the sticker" : "creating the pack", e);
      }
    }
    try {
      await out.sticker(pack, -1);
    } catch (e) {
      return fail("sending the sticker", e);
    }
    return { outcome: created ? "created" : "added", cat: cat.id };
  }
  return fail("finding a cat", new Error("five cats in a row could not become stickers"));
}

async function countOf(tc, pack) {
  try {
    const info = await tc.stickers({ kind: "pack", op: "info", name: pack });
    return info?.set?.count ?? 0;
  } catch {
    return 0;
  }
}

/** The pack is full: send one of its stickers, in turn, with a joke about having too many cats. */
async function rotate(tc, out, settings, own, count, rng, fail) {
  if (!(count > 0)) return fail("rotating", new Error("the pack is full but has no stickers to show"));
  let jokes;
  try {
    jokes = loadJokes(settings.capacityJokes);
  } catch (e) {
    return fail("reading the capacity jokes", e);
  }
  const position = own.state.rotation % count;
  try {
    await out.say(pick(rng, jokes));
    await out.sticker(settings.pack, position);
  } catch (e) {
    return fail("sending a sticker from the full pack", e);
  }
  own.state.rotation = (position + 1) % count;
  own.save();
  return { outcome: "rotated", position };
}
