#!/usr/bin/env node
// The /cat command for teleclaude: a code-command handler (docs/commands.md in teleclaude).
// Declare it with `handler: { type: code, dir: <this folder>, run: main.mjs, args: [--config=...] }`.
// Settings: see README.md. The sidecar starts this once per /cat; it ends when the run is done.

import { pathToFileURL } from "node:url";
import { handleCat, loadSettings } from "./lib/handler.mjs";
import { handleInline, handleInlineChosen } from "./lib/inline.mjs";

const sdk = process.env.TELECLAUDE_SDK;
if (!sdk) {
  console.error("/cat: TELECLAUDE_SDK is not set: run this as a teleclaude command");
  process.exit(2);
}
const sdkModule = await import(sdk.startsWith("file:") ? sdk : pathToFileURL(sdk).href);

/** Reads the settings, or tells the owner (log) and returns undefined. */
async function settingsFor(tc) {
  try {
    return loadSettings({ argv: process.argv.slice(2), env: process.env, invocation: tc.invocation });
  } catch (e) {
    await tc.log(`/cat: bad settings: ${e?.message ?? e}`);
    return undefined;
  }
}

const command = async (tc) => {
  const settings = await settingsFor(tc);
  if (settings === undefined) {
    // A setup mistake: the owner reads why in the log, the person gets a cat-shaped apology.
    await tc.reply("The cat is still being set up. Please try again later.");
    return;
  }
  await handleCat(tc, settings);
};

const handlers = {
  command,
  // `@bot cat` and its posted results (teleclaude with inline commands; see README.md).
  inline: async (tc) => {
    const settings = await settingsFor(tc);
    if (settings === undefined) {
      await tc.inline.answer([]);
      return;
    }
    await handleInline(tc, settings);
  },
  inlineChosen: async (tc) => {
    const settings = await settingsFor(tc);
    if (settings !== undefined) await handleInlineChosen(tc, settings);
  },
};

// Older SDKs take one function (and never run this for inline queries).
await sdkModule.run(typeof sdkModule.dispatch === "function" ? handlers : command);
