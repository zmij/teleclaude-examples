// Telling the pack's owner about real errors (never the on-purpose jokes), when `notifyOwner` is on.
// One SDK call does it: `tc.owner.send(text, { topic: "Errors" })` lands in an Errors topic when the
// owner's chat with the bot has topics, and in the chat itself when it doesn't. teleclaude works
// out which; the result says where it went.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The same error is told at most once in this long. */
export const NOTICE_EVERY_MS = 30 * 60 * 1000;
const MAX_ERROR = 300;
const TOPIC = "Errors";

/** The error's first line, shortened: no stacks in anyone's chat. */
export function shortError(error) {
  const message = (error instanceof Error ? error.message : String(error)).split("\n")[0];
  return message.length > MAX_ERROR ? `${message.slice(0, MAX_ERROR)}…` : message;
}

/** The notice: which command failed at what, who ran it where, and the error. */
export function noticeText(invocation, what, error) {
  return [
    `/cat failed: ${what}`,
    `user ${invocation?.user?.id ?? "?"} in chat ${invocation?.chat?.id ?? "?"}`,
    shortError(error),
  ].join("\n");
}

/**
 * Sends the notice to the owner, unless the same error was told within NOTICE_EVERY_MS (kept in
 * notices.json in the state directory). Resolves to what happened: "topic" (in the Errors topic),
 * "chat" (no topics there), "throttled" or "unsupported" (a teleclaude without `tc.owner`).
 * Throws when sending fails.
 */
export async function notifyOwner(tc, stateDir, what, error, now = Date.now()) {
  if (typeof tc.owner?.send !== "function") return "unsupported";
  const key = `${what}: ${shortError(error)}`; // the same error, whoever ran into it
  const seen = throttle(stateDir);
  if (key in seen.state && now - seen.state[key] < NOTICE_EVERY_MS) return "throttled";

  const sent = await tc.owner.send(noticeText(tc.invocation, what, error), { topic: TOPIC });

  seen.state[key] = now;
  seen.save(now);
  return sent?.thread !== undefined ? "topic" : "chat";
}

function throttle(dir) {
  const path = join(dir, "notices.json");
  let state = {};
  if (existsSync(path)) {
    try {
      state = JSON.parse(readFileSync(path, "utf8")) ?? {};
    } catch {
      // A damaged file only forgets what was told.
    }
  }
  return {
    state,
    save(now) {
      for (const [k, at] of Object.entries(state)) if (now - at >= NOTICE_EVERY_MS) delete state[k];
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
      renameSync(tmp, path);
    },
  };
}
