// The SDK lives at <base-path>/_tc/sdk/teleclaude.js: change /tlc to your listener's base-path.
import { connect } from "/tlc/_tc/sdk/teleclaude.js";

const $ = (selector) => document.querySelector(selector);
const tg = window.Telegram?.WebApp;

try {
  const app = await connect({ reload: "auto" });
  app.ui.ready(); // tells Telegram the page is ready (does nothing in a browser)
  $("#where").textContent = app.telegram
    ? `Inside Telegram (${tg?.platform ?? "?"}, ${tg?.colorScheme ?? "?"} theme).`
    : "In a browser, not inside Telegram.";
  // Text only: names come from people, never insert them as HTML.
  $("#who").textContent =
    `Signed in as ${app.user.id} (${app.user.access}), ` +
    `via ${app.telegram ? "Telegram launch data" : "an entry link"}.`;
  // "visits" is a per-person namespace: each person counts their own.
  $("#count").textContent = String(await app.storage.incr("visits", "count"));
} catch (error) {
  $("#who").textContent = `Sign-in failed: ${error.code ?? error.message}`;
}
