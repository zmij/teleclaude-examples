import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { FAILURES, openCats } from "../index.mjs";
import { sniff } from "../lib/download.mjs";
import { isAccepted, normaliseLicence } from "../lib/licence.mjs";
import { openverse, plainText, wikimedia } from "../lib/sources.mjs";

// --- fakes -------------------------------------------------------------------------------

const JPEG = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`jpeg-${n}`.padEnd(16))]);
const GIF = (n) => Buffer.concat([Buffer.from("GIF89a"), Buffer.from(`gif-${n}`.padEnd(16))]);

/** A fake fetch serving https://img.test/<name> from a map. */
function fakeFetch(files, { calls = [] } = {}) {
  const f = async (url) => {
    calls.push(String(url));
    const name = new URL(url).pathname.slice(1);
    if (!(name in files)) return new Response("nope", { status: 404 });
    const body = files[name];
    return new Response(body, { headers: { "content-type": name.endsWith(".html") ? "text/html" : "image/x" } });
  };
  f.calls = calls;
  return f;
}

/** A fake source with `count` results per kind, `per` to a page. */
function fakeSource(id, { count = 50, per = 5, failPages = new Set() } = {}) {
  const searches = [];
  return {
    id,
    searches,
    async search({ query, kind, page }) {
      searches.push({ query, kind, page });
      if (failPages.has(page)) throw new Error(`${id} is down`);
      const start = (page - 1) * per;
      const items = [];
      for (let i = start; i < Math.min(start + per, count); i++) {
        const name = `${id}-${kind}-${query.replace(/\s/g, "_")}-${i}.${kind === "gif" ? "gif" : "jpg"}`;
        items.push({
          source: id,
          id: `${id}:${kind}:${query}:${i}`,
          url: `https://img.test/${name}`,
          kind,
          licence: "cc0",
          licenceUrl: null,
          author: "A. Cat",
          landing: "https://example.test/x",
          title: name,
          attribution: `${name} by A. Cat, CC0`,
        });
      }
      return { items, more: start + per < count };
    },
  };
}

/** Files for every name a fake source can produce; each picture distinct. */
function filesFor(ids, queries, count = 50) {
  const files = {};
  let n = 0;
  for (const id of ids)
    for (const q of queries)
      for (let i = 0; i < count; i++) {
        const base = `${id}-%s-${q.replace(/\s/g, "_")}-${i}`;
        files[`${base.replace("%s", "image")}.jpg`] = JPEG(n++);
        files[`${base.replace("%s", "gif")}.gif`] = GIF(n++);
      }
  return files;
}

/** A seeded rng (deterministic tests). */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const dirs = [];
function stateDir() {
  const d = mkdtempSync(join(tmpdir(), "cat-test-"));
  dirs.push(d);
  return d;
}
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const quiet = () => {};

// --- licences and sources ---------------------------------------------------------------

describe("licences", () => {
  test("normalises source codes", () => {
    assert.equal(normaliseLicence("cc0"), "cc0");
    assert.equal(normaliseLicence("pdm"), "pdm");
    assert.equal(normaliseLicence("pd"), "pdm");
    assert.equal(normaliseLicence("by"), "by");
    assert.equal(normaliseLicence("cc-by-4.0"), "by");
    assert.equal(normaliseLicence("cc-by-sa-4.0"), "by-sa");
    assert.equal(normaliseLicence("cc-by-sa-3.0-de"), "by-sa");
    assert.equal(normaliseLicence("by-nc-nd"), "by-nc-nd");
    assert.equal(normaliseLicence("gfdl"), null);
    assert.equal(normaliseLicence(undefined), null);
  });
  test("accepts only cc0 and pdm: nothing that needs attribution", () => {
    for (const ok of ["cc0", "pdm"]) assert.ok(isAccepted(ok));
    for (const no of ["by", "by-sa", "by-nc", "by-nd", "by-nc-sa", null]) assert.ok(!isAccepted(no));
  });
});

describe("openverse", () => {
  test("queries with the licence filter and keeps only accepted, https results", async () => {
    let asked;
    const fetch = async (url) => {
      asked = new URL(url);
      return Response.json({
        page_count: 3,
        results: [
          { id: "a", url: "https://x.test/a.jpg", license: "by", license_url: "https://cc/by", creator: "<b>Ann</b>", title: "A", foreign_landing_url: "https://f/a", attribution: '"A" by Ann is licensed under CC BY 2.0.' },
          { id: "b", url: "https://x.test/b.jpg", license: "by-sa", creator: "Bob" },
          { id: "c", url: "http://x.test/c.jpg", license: "cc0" },
          { id: "d", url: "https://x.test/d.jpg", license: "cc0", creator: "Dee", title: "D" },
          { id: "e", url: "https://x.test/e.jpg", license: "pdm", creator: "<b>Eve</b>", title: "E", attribution: '"E" by Eve is marked with Public Domain Mark 1.0.' },
        ],
      });
    };
    const res = await openverse({ fetch }).search({ query: "funny cat", kind: "image", page: 1, limit: 20 });
    assert.equal(asked.host, "api.openverse.org");
    assert.equal(asked.searchParams.get("license"), "cc0,pdm");
    assert.equal(asked.searchParams.get("mature"), "false");
    assert.deepEqual(res.items.map((i) => i.id), ["openverse:d", "openverse:e"]);
    assert.equal(res.items[1].author, "Eve");
    assert.match(res.items[1].attribution, /Public Domain Mark/);
    assert.match(res.items[0].attribution, /"D" by Dee, CC0/);
    assert.equal(res.more, true);
  });
  test("asks for GIFs by extension", async () => {
    let asked;
    const fetch = async (url) => {
      asked = new URL(url);
      return Response.json({ page_count: 1, results: [] });
    };
    const res = await openverse({ fetch }).search({ query: "cat", kind: "gif", page: 1, limit: 5 });
    assert.equal(asked.searchParams.get("extension"), "gif");
    assert.equal(res.more, false);
  });
});

describe("wikimedia", () => {
  test("keeps only cc0 and pd files of the asked kind; strips HTML from the artist", async () => {
    const page = (pageid, mime, licence, extra = {}) => ({
      pageid,
      title: `File:Cat ${pageid}.jpg`,
      imageinfo: [
        {
          mime,
          url: `https://upload.test/${pageid}`,
          thumburl: `https://thumb.test/${pageid}`,
          descriptionurl: `https://commons.test/${pageid}`,
          extmetadata: {
            License: { value: licence },
            LicenseUrl: { value: "https://creativecommons.org/licenses/by/4.0" },
            Artist: { value: '<a href="//x">Kitty &amp; Co</a>' },
            ...extra,
          },
        },
      ],
    });
    const fetch = async () =>
      Response.json({
        continue: { gsroffset: 20 },
        query: {
          pages: [
            page(1, "image/jpeg", "cc-by-4.0"),
            page(2, "image/jpeg", "cc-by-sa-4.0"),
            page(3, "image/gif", "cc0"),
            page(4, "image/png", "pd"),
            page(5, "image/jpeg", "cc0"),
          ],
        },
      });
    const res = await wikimedia({ fetch }).search({ query: "funny cat", kind: "image", page: 1, limit: 20 });
    assert.deepEqual(res.items.map((i) => i.id), ["wikimedia:4", "wikimedia:5"]);
    assert.equal(res.items[0].url, "https://thumb.test/4");
    assert.equal(res.items[0].author, "Kitty & Co");
    assert.equal(res.items[0].licence, "pdm");
    assert.equal(res.items[1].licence, "cc0");
    assert.equal(res.more, true);
    const gifs = await wikimedia({ fetch }).search({ query: "funny cat", kind: "gif", page: 1, limit: 20 });
    assert.deepEqual(gifs.items.map((i) => [i.id, i.url]), [["wikimedia:3", "https://upload.test/3"]]);
  });
});

test("plainText strips tags and caps length", () => {
  assert.equal(plainText("<i>a</i>  b"), "a b");
  assert.equal(plainText("x".repeat(10), 5), "xxxx…");
  assert.equal(plainText(42), "");
});

test("sniff recognises image types by magic bytes", () => {
  assert.equal(sniff(JPEG(1)).mime, "image/jpeg");
  assert.equal(sniff(GIF(1)).kind, "gif");
  assert.equal(sniff(Buffer.from("<html>not an image</html>")), null);
});

// --- the supply ---------------------------------------------------------------------------

describe("openCats", () => {
  const queries = ["funny cat"];
  let src;
  let files;
  beforeEach(() => {
    src = fakeSource("fake", { count: 50, per: 5 });
    files = filesFor(["fake"], queries);
  });

  function open(extra = {}) {
    return openCats({
      stateDir: extra.stateDir ?? stateDir(),
      batchSize: 10,
      failureRate: 0,
      gifShare: 0.3,
      queries,
      sources: [src],
      fetch: fakeFetch(files),
      rng: seeded(7),
      log: quiet,
      ...extra,
    });
  }

  test("hands out a batch of N without repeats, with licence and attribution", async () => {
    const cats = open();
    const seen = new Set();
    for (let i = 0; i < 9; i++) {
      const cat = await cats.nextCat();
      assert.equal(cat.ok, true, JSON.stringify(cat));
      assert.ok(!seen.has(cat.id), `repeat ${cat.id}`);
      seen.add(cat.id);
      assert.ok(existsSync(cat.file));
      assert.equal(cat.licence, "cc0");
      assert.match(cat.attribution, /A\. Cat/);
      assert.ok(["image", "gif"].includes(cat.kind));
    }
    await cats.close();
  });

  test("a batch mixes GIFs and stills by gifShare", async () => {
    const cats = open();
    await cats.prefetch();
    const s = cats.stats();
    assert.equal(s.ready, 10);
    assert.equal(s.readyGifs, 3);
    await cats.close();
  });

  test("prefetches the next batch once 0.9·N are used", async () => {
    const cats = open();
    await cats.prefetch();
    for (let i = 0; i < 8; i++) await cats.nextCat();
    assert.equal(cats.stats().filling, false, "2 left: no prefetch yet");
    await cats.nextCat(); // 9 of 10 used, 1 left = 0.1·N
    assert.equal(cats.stats().filling, true);
    await cats.close();
    const again = open({ stateDir: dirs.at(-1) });
    assert.equal(again.stats().ready, 11);
    await again.close();
  });

  test("never repeats across restarts, and skips the same picture from another result", async () => {
    const dir = stateDir();
    // Two results share bytes: the second is rejected as a duplicate.
    files["fake-image-funny_cat-1.jpg"] = files["fake-image-funny_cat-0.jpg"];
    const used = new Set();
    for (let round = 0; round < 3; round++) {
      const cats = open({ stateDir: dir });
      for (let i = 0; i < 6; i++) {
        const cat = await cats.nextCat();
        assert.equal(cat.ok, true);
        assert.ok(!used.has(cat.id), `repeat ${cat.id}`);
        assert.ok(!used.has(cat.sha256), `same picture again ${cat.id}`);
        used.add(cat.id);
        used.add(cat.sha256);
      }
      await cats.close();
    }
  });

  test("fails on purpose at failureRate, with a joke and no error", async () => {
    const cats = open({ failureRate: 1 });
    const cat = await cats.nextCat();
    assert.deepEqual(Object.keys(cat).sort(), ["joke", "ok"]);
    assert.equal(cat.ok, false);
    assert.ok(FAILURES.includes(cat.joke));
    assert.equal(cats.stats().used, 0);
    await cats.close();
  });

  test("a real error becomes a joke for the person and is kept and logged for the owner", async () => {
    const logged = [];
    const down = fakeSource("down", { failPages: new Set([1, 2, 3]) });
    const cats = open({ sources: [down], log: (msg, err) => logged.push([msg, err]) });
    const cat = await cats.nextCat();
    assert.equal(cat.ok, false);
    assert.ok(FAILURES.includes(cat.joke));
    assert.match(String(cat.error?.message), /no new cats/);
    assert.ok(logged.some(([, e]) => /down is down/.test(String(e?.message))));
    assert.ok(logged.some(([m]) => m === "nextCat failed"));
    await cats.close();
  });

  test("falls through to another source when one is down", async () => {
    const down = fakeSource("down", { failPages: new Set([1, 2, 3, 4, 5]) });
    const cats = open({ sources: [down, src] });
    const cat = await cats.nextCat();
    assert.equal(cat.ok, true);
    assert.equal(cat.source, "fake");
    await cats.close();
  });

  test("refuses downloads that are not images, are too big, or are missing", async () => {
    files["fake-image-funny_cat-0.jpg"] = Buffer.from("<html>surprise</html>".padEnd(40));
    files["fake-image-funny_cat-1.jpg"] = Buffer.concat([JPEG(999), Buffer.alloc(4096)]);
    delete files["fake-image-funny_cat-2.jpg"];
    const cats = open({ maxImageBytes: 1024, gifShare: 0 });
    await cats.prefetch();
    const dir = dirs.at(-1);
    await cats.close();
    const { readFileSync } = await import("node:fs");
    const state = JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));
    assert.match(state.rejected["fake:image:funny cat:0"], /not a JPEG/);
    assert.match(state.rejected["fake:image:funny cat:1"], /cap/);
    assert.match(state.rejected["fake:image:funny cat:2"], /404/);
    assert.ok(!state.ready.some((c) => ["0", "1", "2"].includes(c.id.split(":").at(-1))));
  });

  test("keeps only the most recent used files on disk", async () => {
    const cats = open({ keepRecent: 2 });
    const used = [];
    for (let i = 0; i < 5; i++) used.push((await cats.nextCat()).file);
    assert.deepEqual(used.map(existsSync), [false, false, false, true, true]);
    await cats.close();
  });

  test("one process at a time owns the state directory", async () => {
    const dir = stateDir();
    const cats = open({ stateDir: dir });
    assert.throws(() => open({ stateDir: dir }), /in use/);
    await cats.close();
    const again = open({ stateDir: dir });
    await again.close();
  });

  test("concurrent nextCat calls never hand out the same cat", async () => {
    const cats = open();
    const got = await Promise.all(Array.from({ length: 8 }, () => cats.nextCat()));
    const ids = got.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    await cats.close();
  });
});
