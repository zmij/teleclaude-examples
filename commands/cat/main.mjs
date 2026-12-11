#!/usr/bin/env node
// The /cat command for teleclaude: a code-command handler (docs/commands.md in teleclaude).
// Declare it with `handler: { type: code, dir: <this folder>, run: main.mjs, args: [--config=...] }`.
// Settings: see README.md. The sidecar starts this once per /cat; it ends when the run is done.

import { pathToFileURL } from "node:url";
import { handleCat, loadSettings } from "./lib/handler.mjs";

const sdk = process.env.TELECLAUDE_SDK;
if (!sdk) {
  console.error("/cat: TELECLAUDE_SDK is not set: run this as a teleclaude command");
  process.exit(2);
}
const { run } = await import(sdk.startsWith("file:") ? sdk : pathToFileURL(sdk).href);

await run(async (tc) => {
  let settings;
  try {
    settings = loadSettings({ argv: process.argv.slice(2), env: process.env, invocation: tc.invocation });
  } catch (e) {
    // A setup mistake: the owner reads why in the log, the person gets a cat-shaped apology.
    await tc.log(`/cat: bad settings: ${e?.message ?? e}`);
    await tc.reply("The cat is still being set up. Please try again later.");
    return;
  }
  await handleCat(tc, settings);
});
