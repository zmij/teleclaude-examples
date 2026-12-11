#!/usr/bin/env node
// Try the cat supply from a terminal (real network):
//   node commands/cat/cli.mjs next     [--state=DIR] [--n=20] [--fail=0.1] [--queries=a,b]
//   node commands/cat/cli.mjs prefetch [--state=DIR] [--n=20] [--queries=a,b]
//   node commands/cat/cli.mjs stats    [--state=DIR]
// The state directory defaults to $CAT_STATE_DIR, else ~/.local/state/teleclaude-cat.

import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openCats } from "./index.mjs";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    state: { type: "string" },
    n: { type: "string" },
    fail: { type: "string" },
    queries: { type: "string" },
  },
});
const command = positionals[0] ?? "next";
const stateDir =
  values.state ?? process.env.CAT_STATE_DIR ?? join(homedir(), ".local", "state", "teleclaude-cat");

const cats = openCats({
  stateDir,
  batchSize: values.n ? Number(values.n) : undefined,
  failureRate: values.fail ? Number(values.fail) : undefined,
  queries: values.queries ? values.queries.split(",").map((q) => q.trim()).filter(Boolean) : undefined,
  userAgent: process.env.CAT_USER_AGENT || undefined,
});
try {
  if (command === "next") {
    const cat = await cats.nextCat();
    const { error, ...shown } = cat;
    console.log(JSON.stringify(shown, null, 2));
    if (error) console.error("owner-only error:", error);
  } else if (command === "prefetch") {
    const added = await cats.prefetch();
    console.log(`added ${added}`);
  } else if (command === "stats") {
    console.log(JSON.stringify(cats.stats(), null, 2));
  } else {
    console.error(`unknown command ${command}; use next, prefetch or stats`);
    process.exitCode = 2;
  }
} finally {
  await cats.close();
}
