# /cat

Each `/cat` adds one funny cat (quirks and the odd not-so-funny cat included; there is no
per-picture approval) to a sticker pack of your choice and sends it to the chat
([zmij/teleclaude#166](https://github.com/zmij/teleclaude/issues/166)).

It comes in two parts:
- **The command** ([`main.mjs`](main.mjs), [`lib/handler.mjs`](lib/handler.mjs)): a teleclaude
  code command. It takes a picture, makes it a sticker in your pack, and sends it. When the pack is
  full, it sends the pack's stickers in turn instead.
- **The finder** ([`index.mjs`](index.mjs)): it finds the pictures.
  - It searches a whitelist of openly licensed sources, never a general web search.
  - It downloads the results in batches and keeps them in a local cache.
  - It never hands out the same picture twice.

All of it is plain code: no model takes part. Nothing in this folder is about a particular pack:
the pack, its owner and the jokes come from your settings.

## The command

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
```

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

### What a run does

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
is kept in `bucket.json` in the state directory, so it survives restarts; it is read and written
under the state directory's lock.

**Errors:** the person gets a joke from `errorJokes`; the owner gets the full error in the
command's log (`tc.log`). Nothing is swallowed.

**One at a time:** a state directory belongs to one run. A second `/cat` waits up to
`busyWaitSeconds`, then answers with a joke.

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
