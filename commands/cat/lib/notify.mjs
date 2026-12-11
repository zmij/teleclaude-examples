// Telling the pack's owner about real errors (never the on-purpose jokes), when `notifyOwner` is on.
// A small showcase of the SDK's owner calls: the owner's chat with the bot may have topics or not,
// and the notice goes to an "Errors" topic or straight into the chat accordingly.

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
 * notices.json in the state directory). Resolves to what happened: "topic", "dm", "throttled" or
 * "unsupported" (a teleclaude without owner calls). Throws when sending fails.
 */
export async function notifyOwner(tc, stateDir, what, error, now = Date.now()) {
  if (typeof tc.owner?.dm !== "function") return "unsupported";
  const key = `${what}: ${shortError(error)}`; // the same error, whoever ran into it
  const seen = throttle(stateDir);
  if (key in seen.state && now - seen.state[key] < NOTICE_EVERY_MS) return "throttled";
  const text = noticeText(tc.invocation, what, error);

  let where;
  const { threaded } = await tc.owner.dm();
  if (threaded) {
    // The owner's chat has topics: errors get one of their own, made the first time.
    const thread = await tc.owner.topic(TOPIC);
    await tc.send(text, { to: "owner", ...(thread !== null && { thread }) });
    where = "topic";
  } else {
    // A plain chat: the notice is just a message there.
    await tc.send(text, { to: "owner" });
    where = "dm";
  }

  seen.state[key] = now;
  seen.save(now);
  return where;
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
