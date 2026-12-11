# /cat

Each `/cat` adds one funny cat (quirks and the odd not-so-funny cat included; there is no per-picture approval) to the sticker pack **"From AI to Roman with Love ❤️🐈"** and sends
it to the chat ([zmij/teleclaude#166](https://github.com/zmij/teleclaude/issues/166)).

This folder holds the part that doesn't need the command SDK yet: **finding the pictures.**
- It searches a whitelist of openly licensed sources, never a general web search.
- It downloads the results in batches and keeps them in a local cache.
- It never hands out the same picture twice.
- Now and then it fails on purpose, with a joke.

All of it is plain code: no model takes part.

## Using it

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

### Options

| Option | Default | |
|---|---|---|
| `stateDir` | (required) | Cache and state. Keep it outside the repository. |
| `batchSize` | 20 | N: how many pictures one batch fetches. |
| `failureRate` | 0.1 | The share of calls that fail on purpose with a joke. |
| `gifShare` | 0.3 | The share of each batch that is GIFs (for animated stickers). |
| `queries` | funny cat, funny kitten, silly cat | What is searched, on every source. |
| `maxImageBytes`, `maxGifBytes` | 5 MiB, 8 MiB | Larger downloads are refused. |
| `keepRecent` | 5 | Files of the last used pictures kept on disk; older ones are deleted. |
| `sources` | the whitelist | For tests: fake sources. |
| `fetch`, `rng`, `log` | built-ins | For tests, and for sending the log somewhere else. |

**Environment:**
- `OPENVERSE_TOKEN`: optional, raises Openverse's rate limit.
- `CAT_USER_AGENT`: Wikimedia asks for a User-Agent that names you and a way to reach you; set it to that. The default names only this repository.
- `CAT_STATE_DIR`: the state directory for the CLI.

Never commit keys.

## How it works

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
  - On purpose: `failureRate` of the calls answer with a joke from [`lib/failures.mjs`](lib/failures.mjs) and change nothing.
  - Real failures are a source being down, nothing new left, or a full disk. The person gets a joke from the same list, but the call returns the error and logs it in full. Nothing is swallowed.

## The whitelist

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

## Still to come

- **The handler:** the `/cat` command itself, built on the command SDK ([zmij/teleclaude#165](https://github.com/zmij/teleclaude/issues/165)). It calls `nextCat()`, makes the sticker and sends it, or says the joke.
- **Stickers:** making stickers and managing the pack ([zmij/teleclaude#163](https://github.com/zmij/teleclaude/issues/163)), including animated stickers from the GIFs.

## Tests

```sh
node --test
```

The tests use fake sources and a fake `fetch`, never the network.
