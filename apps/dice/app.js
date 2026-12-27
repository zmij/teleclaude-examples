// The SDK lives at <base-path>/_tc/sdk/teleclaude.js: change /tlc to your listener's base-path.
import { connect } from "/tlc/_tc/sdk/teleclaude.js";

const $ = (selector) => document.querySelector(selector);
const tg = window.Telegram?.WebApp;
const FACES = "⚀⚁⚂⚃⚄⚅";

// Names come from people: show them as text, never as HTML.
function render(rolls) {
  $("#log").replaceChildren(
    ...rolls
      .slice(-10)
      .reverse()
      .map((roll) => {
        const li = document.createElement("li");
        li.textContent = `${roll.name ?? `#${roll.user}`}: ${FACES[roll.value - 1] ?? "?"} ${roll.value}`;
        return li;
      }),
  );
}

try {
  const app = await connect({ reload: "auto" });
  app.ui.ready();
  // Display only: the signed identity is app.user.id, and the server records rolls by it.
  const name = app.user.firstName ?? `#${app.user.id}`;
  $("#who").textContent = `Hi ${name} (${app.telegram ? "inside Telegram" : "in a browser"}).`;

  // One list everyone shares, kept by the app's server code (server/dice.mjs).
  let rolls = [];
  const load = async () => {
    ({ rolls } = await app.api.call("rolls")); // no body: a GET
    render(rolls);
  };

  // The server pushes each roll on the "app" channel, to everyone with the app open.
  app.events.subscribe(
    ["app"],
    (event) => {
      if (event.type !== "roll") return;
      rolls.push(event.data);
      render(rolls);
    },
    (state) => {
      if (state === "reset") load(); // events were missed: read the state again
    },
  );
  await load();

  $("#roll").disabled = false;
  $("#roll").onclick = async () => {
    const value = 1 + Math.floor(Math.random() * 6);
    $("#last").textContent = FACES[value - 1];
    tg?.HapticFeedback?.impactOccurred("medium");
    try {
      // The event renders it, here and on everyone else's open page.
      await app.api.call("roll", { value });
    } catch (error) {
      $("#last").textContent = error.code === "rate_limited" ? "Slow down!" : `Failed: ${error.code}`;
    }
  };
} catch (error) {
  $("#who").textContent = `Sign-in failed: ${error.code ?? error.message}`;
}
