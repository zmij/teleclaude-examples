# /cat

**Cats, on demand.** Type `/cat` in a chat with your bot, and a freshly found cat arrives as a
sticker. Each one is also added to your sticker pack, so the collection grows one cat at a time.

/cat is a [teleclaude](https://github.com/zmij/teleclaude) code command
([zmij/teleclaude#166](https://github.com/zmij/teleclaude/issues/166)). The person who deploys it
chooses the pack, its owner and the jokes; nothing here belongs to a particular pack.

- [What you get](#what-you-get)
- [The Cat plan](#the-cat-plan)
- [Your sticker pack](#your-sticker-pack)
- [Where the cats come from](#where-the-cats-come-from)
- [Known quirks](#known-quirks)
- [Service status](#service-status)
- [Privacy](#privacy)
- [Deploying it](#deploying-it) and [the finder](#the-finder), for the people who run it

## What you get

- **One new cat per `/cat`:** a still or, where the bot's machine can make them, an animated
  sticker. Every cat is new: none is ever handed out twice.
- **A pack that remembers:** each cat joins your sticker pack, which you can add to Telegram and use
  anywhere.
- **Funny cats, as a rule:** the search asks for funny, cute, silly, sleepy and jumping cats. See
  [Known quirks](#known-quirks) for the exceptions.
- **A cat in the making:** while it searches, the chat shows the bot *choosing a sticker*.
- **Cats anywhere:** type `@your_bot cat` in any chat and pick one of the ready cats; it goes out
  "via @your_bot" (with `inline` on, see [Inline cats](#inline-cats)).
- **No model involved:** the cats are found, checked and sent by plain code. No AI picks them,
  draws them or describes them.

## Cat isolation

Cats are contagious. One `/cat` in a work topic and nobody discusses the release any more. For
groups with topics, /cat offers **cat isolation**: the deployer names a topic, say
"🐈 Playground", and every cat of that group goes there, wherever `/cat` was typed.

- The cat (and any joke that comes with it) appears in the isolation topic as a **reply to your
  `/cat`**, so you can see whose cat it is. Telegram shows the quote, and tapping it takes you
  back to where you asked.
- Nothing is posted in the topic where you typed `/cat`. Work topics stay cat-free.
- The isolation topic is made the first time, if the bot may manage the group's topics. If it
  can't, or the group has no topics, the cat stays where you asked for it.
- If Telegram ever refuses the reply across topics, the cat still goes to isolation, and a small
  `🐈 → Playground` is left where you asked so you know where to look.
- Private chats are never isolated. A cat in a DM is a private matter.

Cats in isolation are fine. They have each other.

## Inline cats

`@your_bot cat`, typed in any chat, shows up to six cats that are ready right now: pictures as
photos, GIFs as (video) stickers (`"inlineAs": "sticker"` makes them all stickers). Tap one and it's posted there, by you, "via @your_bot", with a **🐱 Another** button
that starts the next `@your_bot cat`. A posted cat leaves the cache (nobody gets it twice) and
counts against the same rate limit as `/cat`; just looking costs nothing. These cats don't join
the pack, so they keep coming when the pack is full.

When the limit is used up, the panel shows a rate-limit joke instead; when no cat is ready, "No
cats ready, try /cat".

## The Cat plan

Everyone who can use the command shares one plan.

| | Cat plan |
|---|---|
| Cats at once | 15 |
| Refill | 10 cats an hour (one every 6 minutes) |
| Shared by | the whole command: every chat and every person |
| Jokes | unlimited, free of charge |
| Price | none |

When the plan runs out, /cat says so (with a joke) and tells you roughly when the next cat is due.
Only cats that were sent count: a joke never uses up a cat.

**Cat Max**, with five times more cats, is mentioned by /cat from time to time. It does not exist.
Neither does any upgrade path, sales team or waiting list for it. The deployer can change the
plan's two numbers; see [Deploying it](#deploying-it).

## Your sticker pack

- The first `/cat` creates the pack, with the title the deployer chose; each later one adds to it.
- Telegram lets a pack hold 120 stickers. When yours is full, /cat does not stop: it sends the pack's
  own stickers, one after another, each with a few words on the subject of having too many cats.
  The place in that rotation is kept, so the reruns go round in order.
- Removing stickers from a full pack (with any sticker tool) makes room, and new cats start
  arriving again.

## Where the cats come from

Only pictures under **CC0** or the **Public Domain Mark** are used. Both allow anything, need no
credit and let a picture become a sticker in a public pack without fine print.

The cats are searched for only on a short whitelist: [Openverse](https://openverse.org) and
[Wikimedia Commons](https://commons.wikimedia.org). Never a general web search. Every result's
licence is checked twice: by the source's own filter, then again by /cat. Other sources were
considered and turned down, each for a reason written down in [the whitelist](#the-whitelist)
below. Among them are Unsplash, Pixabay, Pexels, GIPHY, Tenor and TheCatAPI.

## Known quirks

- **Not every cat is funny.** The sources are honest archives, not comedy clubs. Some cats are
  merely cats.
- **Not every cat is a cat.** Search is search. A lion, a cat-shaped object or a drawing of a cat
  may slip through. There is no per-picture approval.
- **Old pictures.** The public domain is full of history; some cats are older than your
  grandparents.
- **Animated cats need ffmpeg** on the bot's machine. Without it, /cat quietly picks a still
  instead.
- **The first cat of a batch can be slow:** now and then /cat fetches a fresh batch of pictures
  before it answers.

## Service status

/cat fails now and then on purpose, and says so with a joke: a cat in a meeting, a catvocate's
lawsuit, a DNS server that cannot resolve the cat. Real failures look exactly the same to the person
who typed `/cat`. Examples are a source being down, Telegram refusing a sticker, or the disk filling
up.

The difference is on the other side: every real failure is written in full to the command's log for
the bot's owner. Nothing is swallowed. If the jokes get suspiciously frequent, the owner has the
details. Optionally (`notifyOwner`, off by default), the owner also gets a short notice in their
chat with the bot.

Two `/cat`s at the same moment queue up: the second waits its turn (up to 20 seconds by default),
and gives up with a joke if the first takes longer.

## Privacy

/cat keeps no data about people. It stores, in its own state directory on the bot's machine:
- **About pictures:** which ones were used or rejected (their ids at the source, and SHA-256
  hashes of their bytes), where each search got to, and the next batch, with each picture's
  source, author and title.
- **About the plan:** how many cats are left, and when that was worked out (`bucket.json`).
- **About the pack:** the place in the rotation (`pack.json`).
- **Picture files:** the files of the current batch and of the last few cats sent.

It keeps no user ids, names, usernames, chat ids or messages. The plan is shared, so it has no need
to know who asked. The stickers themselves live in Telegram, under the pack's owner. The
bot also stores the chat's messages, the `/cat` itself included, under teleclaude's retention
settings; that store belongs to teleclaude, not to /cat.

---

## Deploying it

This part is for whoever runs the bot. Installing and maintaining the dependencies is up to
you; teleclaude does not manage them.

### Declaring it

In your bot's config (see [docs/commands.md](https://github.com/zmij/teleclaude/blob/master/docs/commands.md)):

```yaml
commands:
  cat:
    description: A cat sticker, freshly found
    handler:
      type: code
      dir: ~/teleclaude-examples/commands/cat   # this folder
      run: main.mjs
      args: [--config=/home/me/settings/cat.json]
    access: access          # or owner, or a list of user ids
    limits:
      rate: 10/min
      timeout: 2m           # a run may wait for the next batch of pictures
    inline: true            # optional: also @your_bot cat (needs "inline": true in the settings)
inline:
  feedback: 1               # so a posted cat leaves the cache
```

Inline cats need a teleclaude with code commands answering inline (docs/inline.md there), inline
mode on (`/inline on`), and `"inline": true` in the settings below.

And the settings file (keep it in your own settings, not here):

```json
{
  "pack": "my_cats",
  "title": "My cats",
  "owner": 123456789,
  "emoji": "🐈",
  "keywords": ["cat", "funny"],
  "rate": { "perHour": 10, "burst": 15 }
}
```

Settings are read in this order, later ones winning: the defaults, the JSON file (`--config=PATH`
in `args`, or `CAT_CONFIG`), `CAT_*` environment variables (`CAT_PACK`, `CAT_FAILURE_RATE`, ...),
then `--key=value` args (`--failure-rate=0.05`). Paths in the file are relative to the file.

| Setting | Default | |
|---|---|---|
| `pack` | (required) | The set name, **without** the `_by_<bot>` suffix: teleclaude adds it. |
| `title` | (required) | The pack's title, used when the first `/cat` creates it. |
| `owner` | the bot's owner | The Telegram user id the pack is created for (Telegram needs one). |
| `emoji`, `keywords` | 🐈, `["cat"]` | Given to each new sticker. |
| `failureRate` | 0.1 | The share of calls that answer with a joke on purpose and change nothing. |
| `capacity` | 120 | The fallback cap: the pack counts as full at this size, or when Telegram says it is. |
| `batchSize`, `gifShare`, `queries` | the finder's | Passed to the finder (see below). |
| `errorJokes`, `capacityJokes`, `rateLimitJokes` | [`jokes/`](jokes/) | Your own joke lists: JSON arrays of strings. |
| `rate` (`ratePerHour`, `rateBurst`) | 10 an hour, 15 at once | The global limit; see below. In the file as `"rate": { "perHour": 10, "burst": 15 }`; as args `--rate-per-hour=10 --rate-burst=15`. |
| `busyWaitSeconds` | 20 | How long a `/cat` waits for another one to finish before giving up with a joke. |
| `stateDir` | the command's state directory | Where the pictures and the rotation position are kept. Absolute. |
| `topics` | none | Optional: cat isolation. `{ "<group chat id>": "<topic name>", "*": "<topic name>" }`: in a group with topics, /cat answers in that topic, as a reply to the command, wherever it was typed. `"*"` covers every other group; private chats are never isolated. As an env or arg, the same object as JSON (`CAT_TOPICS`, `--topics=...`). Needs a teleclaude whose SDK sends stickers to a topic with `reply`; on older ones, the cats stay where they were asked for. |
| `inline` | `false` | Optional. Inline cats: every picture is put in teleclaude's stash as it is fetched, so `@your_bot cat` can show it at once. Needs the command's `inline:` and teleclaude's inline feedback (see above). |
| `inlineCount` | 6 | How many cats `@your_bot cat` shows (1 to 50). |
| `inlineAs` | `photo` | How inline cats are shown: `photo` (pictures as photos, GIFs as stickers; needs a teleclaude with stashed photos, older ones make stickers anyway) or `sticker` (all as stickers). |
| `notifyOwner` | `false` | Optional. Also tell the bot's owner about real errors (never the on-purpose jokes): the command, who ran it where, and the error's first line, at most once per error per 30 minutes. It is one SDK call, `tc.owner.send(notice, { topic: "Errors" })`: teleclaude puts it in an **Errors** topic (made on first use) when the owner's chat has topics, and straight into the chat when it doesn't. Needs a teleclaude whose SDK has `tc.owner`. |

### What a run does

0. It shows *choosing a sticker* in the chat (on teleclaude versions whose SDK has `chatAction`);
   the status ends with whatever the run sends.
1. Now and then (`failureRate`), it answers with a joke from `errorJokes` and stops.
2. **Rate limit:** if the global bucket is empty, it answers with a joke from `rateLimitJokes`
   and roughly when the next cat comes ("in ~6 minutes"), and stops.
3. It asks Telegram how big the pack is. Missing: the first cat creates it. At `capacity`: step 6.
4. It takes the next picture and adds it to the pack. teleclaude makes the sticker: stills are
   fitted, GIFs become video stickers. Then it sends the new sticker.
   - GIFs need ffmpeg where the sidecar runs. Without it, the GIF is skipped for the next still
     (and logged); set `gifShare` to 0 to stop fetching GIFs at all.
5. If Telegram says the pack is full (`STICKERS_TOO_MUCH`), it goes on to step 6.
6. **Full:** it sends a joke from `capacityJokes` and the pack's stickers in turn, one per call.
   The position is kept in `pack.json` in the state directory.

**The global rate limit** is one token bucket for the whole command: all chats and people
together. It holds `rateBurst` cats and refills at `ratePerHour` (by default 15 at once, then one
every 6 minutes). Only a cat that was sent uses up a token: a new sticker, or one sent in rotation
from a full pack. Jokes (on purpose, for errors, or for the limit itself) cost nothing. The bucket
is kept in `bucket.json` in the state directory, so it survives restarts.

**Errors:** the person gets a joke from `errorJokes`; the owner gets the full error in the
command's log (`tc.log`). Nothing is swallowed.

**Isolation (`topics`):** in a mapped group, everything the run says (the sticker, the jokes)
goes out with `topic` and `reply: true`: `tc.send(joke, { topic, reply: true })` and
`tc.stickers({ kind: "pack", op: "send", ..., topic, reply: true })`. teleclaude finds or makes the
topic and answers the command from there. A teleclaude whose `send` refuses a reply to a topic
gets plain replies instead.

**One at a time:** a state directory belongs to one run. A second `/cat` waits up to
`busyWaitSeconds`, then answers with a joke.

**Inline (`inline: true`):**

- Every picture the finder fetches is stashed right away (`tc.stickers({ kind: "stash", op:
  "add", as })`), as a photo (`as: "photo"`) or, for GIFs and with `inlineAs: "sticker"`, as a
  sticker: teleclaude keeps Telegram's file id; the cache entry keeps the stash's id and what it
  became (`stashAs`). Pictures cached before `inline` was on are stashed by the next refill pass.
- An inline query (`kind: "inline"`) reads `state.json` without the lock and answers with
  `tc.inline.answer(...)`: the oldest `inlineCount` stashed cats, or a joke (rate limit, now and
  then a fake failure, or none ready). If teleclaude no longer has one of them, it answers "No
  cats ready" this once and the refill pass stashes them again.
- A posted cat (`kind: "inline-chosen"`, needs `feedback: 1`) is written to `taken.json` (under
  its own small lock), so the next query no longer shows it, and uses a token of the bucket.
- **Refill passes** run after each inline answer, each posted cat, and each `/cat`, whatever the
  pack's state: they take posted cats out of the cache (dropping their stickers), stash what isn't
  stashed yet, drop stashed stickers no cached cat refers to, stash again the cats whose sticker
  teleclaude no longer has (it forgets them on some upgrades), and fetch a batch when fewer than
  `inlineCount` cats are ready. A pass needs the state directory; when another run holds it, the
  pass is skipped (the next one catches up).
- A cat `/cat` takes for the pack drops its stashed sticker.
- The bucket is now written under `bucket.lock` and re-read before each use, since inline runs use
  cats without the state directory's lock.

### Your own pack and jokes

Pick a `pack` name and a `title`, and set `owner` to your Telegram user id. There are three joke lists:
- [`jokes/errors.json`](jokes/errors.json): for failures, on purpose or real.
- [`jokes/capacity.json`](jokes/capacity.json): for a full pack.
- [`jokes/ratelimit.json`](jokes/ratelimit.json): for the rate limit. `{eta}` in a joke becomes
  the rough wait; a joke without it gets "Next cat in ~N minutes." added.

To change them, copy them into your settings, edit them, and point `errorJokes`, `capacityJokes`
and `rateLimitJokes` at the copies. Keep each joke short: it is one Telegram message.

### Dependencies

Node 24 (the sidecar's) is all the command needs. Animated stickers need ffmpeg with libvpx-vp9
on the sidecar's machine. Installing them is up to you.

## The finder

### Using it

```js
import { openCats } from "./commands/cat/index.mjs";

const cats = openCats({ stateDir: "/home/me/.local/state/teleclaude-cat" });
const cat = await cats.nextCat();
if (cat.ok) {
  // cat.file (a JPEG, PNG, WebP or GIF on disk), cat.kind ("image" | "gif"), cat.mime,
  // cat.licence ("cc0" | "pdm"), plus cat.author, cat.landing and cat.attribution as metadata
  // (none of the accepted licences requires a credit, so nothing has to show them).
} else {
  // cat.joke: show it to the person.
  // cat.error: set only when something really failed; it is for the owner, and is logged too.
}
await cats.close(); // waits for a background batch, then releases the state directory
```

From a terminal (this uses the real network):

```sh
node commands/cat/cli.mjs prefetch --state=/tmp/cats --n=10   # fetch a batch
node commands/cat/cli.mjs next --state=/tmp/cats --fail=0     # take one, no joke failures
node commands/cat/cli.mjs stats --state=/tmp/cats
```

#### Options

| Option | Default | |
|---|---|---|
| `stateDir` | (required) | Cache and state. Keep it outside the repository. |
| `batchSize` | 20 | N: how many pictures one batch fetches. |
| `failureRate` | 0.1 | The share of calls that fail on purpose with a joke. |
| `gifShare` | 0.3 | The share of each batch that is GIFs (for animated stickers). |
| `queries` | funny cat, cute kitten, cat gif, cat animation and more (see `index.mjs`) | The search phrases. Each is searched on every source in turn. |
| `maxImageBytes`, `maxGifBytes` | 5 MiB, 8 MiB | Larger downloads are refused. |
| `keepRecent` | 5 | Files of the last used pictures kept on disk; older ones are deleted. |
| `sources` | the whitelist | For tests: fake sources. |
| `fetch`, `rng`, `log` | built-ins | For tests, and for sending the log somewhere else. |
| `prepare` | none | An async function of a fetched picture's entry, returning fields to keep with it (the handler stashes a sticker: `{ stash }`). Run as each picture lands; `prepareReady(deadline)` runs it for the ones still waiting, `forget(field, values)` takes entries out as used. |
| `retry` | 2 s, 5 s, 10 s | Back-off for 429 and 503 answers (`delays`, `maxWaitMs`, `sleep`). Retry-After is honoured, capped at 30 s. |

**Environment:**
- `OPENVERSE_TOKEN`: optional, raises Openverse's rate limit.
- `CAT_USER_AGENT`: Wikimedia asks for a User-Agent that names you and a way to reach you; set it to that. The default names only this repository.
- `CAT_STATE_DIR`: the state directory for the CLI.

Never commit keys.

### How it works

- **Batches:** a batch searches each source, kind and query in turn, one page at a time, and downloads new results until it has N pictures.
  - A source that fails is skipped for that batch.
  - The search position is saved per source, kind and query, so the next batch carries on from where the last one stopped.
- **Prefetch:** once 0.9·N of a batch are used (0.1·N or fewer left), the next batch is fetched in the background. `nextCat()` waits for a batch only when nothing is left.
- **No repeats:** a picture is never handed out twice, matched by its id at the source or by the SHA-256 of its bytes (the same photo is often on several sources).
  - Results that failed to download are remembered and not tried again.
- **Untrusted downloads:** only https URLs are fetched, the size is capped while the file streams, and the bytes must start like a JPEG, PNG, WebP or GIF. A server's word for the type is not enough.
  - Text from the sources (authors, titles) is reduced to plain text and shortened.
- **Licences:** each source's query filters by licence, and every result is checked again here. Anything that isn't CC0 or the Public Domain Mark is dropped.
- **One owner:** a state directory belongs to one process at a time (`owner.lock`). A lock left by a process that died is taken over.
- **Failures:**
  - On purpose: `failureRate` of the calls answer with a joke from [`jokes/errors.json`](jokes/errors.json) and change nothing. (The command turns this off and rolls its own dice.)
  - Real failures are a source being down, nothing new left, or a full disk. The person gets a joke from the same list, but the call returns the error and logs it in full. Nothing is swallowed.

### The whitelist

Kept in [`sources.json`](sources.json). Only those sources are ever searched.

**Licences accepted:** CC0 and the Public Domain Mark only. They allow anything and need no credit.

**Licences refused:**
- CC BY: it allows what we do, but needs a credit with every sticker. The owner chose to avoid licences that require attribution for now; this may be reconsidered later. The author, source page and an attribution line are still kept with each picture, so adding CC BY back would mostly be a filter change plus showing the credit.
- BY-SA: each sticker would have to be under BY-SA, which a sticker pack can't state.
- NC and ND: they forbid what we do.

| Source | Status | Why |
|---|---|---|
| [Openverse](https://api.openverse.org/v1/) | ✅ | Indexes openly licensed media. Every result has a licence, and the API filters by it (`license=cc0,pdm`, `mature=false`). It works without a key. |
| [Wikimedia Commons](https://www.mediawiki.org/wiki/API:Imageinfo) | ✅ | Every file states its licence in its metadata, and only CC0 and PD are kept. No key is needed. GIFs must also have "cat" in the file name, because a full-text search for "funny" finds old cartoons. |
| Unsplash | ❌ | The API guidelines require using Unsplash's own image URLs for every use, so a copy uploaded to Telegram breaks them. |
| Pixabay | ❌ | Its own Content License, not CC0. It forbids distributing content on its own, largely unchanged, and a sticker of a whole photo is close to that. On doubt, it stays out. |
| Pexels | ❌ | Its own licence, not CC0. It forbids redistributing photos as they are, which a sticker of a whole photo is close to. On doubt, it stays out. |
| GIPHY, Tenor | ❌ | No licence to copy content, only to show it through their own services. |
| TheCatAPI | ❌ | Uploaders keep their copyright and license their pictures only to TheCatAPI, not to API users. |

To add a source, write its adapter in [`lib/sources.mjs`](lib/sources.mjs) and add a `sources.json` entry saying why its terms allow storing a copy and making a sticker of it in a public pack. A reviewer checks that reasoning in the PR.

## Tests

```sh
node --test
```

The tests use fake sources, a fake `fetch` and a fake command SDK, never the network or Telegram.
