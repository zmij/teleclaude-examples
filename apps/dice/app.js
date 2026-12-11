// The SDK lives at <base-path>/_tc/sdk/teleclaude.js: change /tlc to your listener's base-path.
import { connect } from "/tlc/_tc/sdk/teleclaude.js";

const $ = (selector) => document.querySelector(selector);
const tg = window.Telegram?.WebApp;
const FACES = "⚀⚁⚂⚃⚄⚅";

// Rolls are what people wrote: show them as text, never as HTML.
function render(rolls) {
  $("#log").replaceChildren(
    ...rolls
      .slice(-10)
      .reverse()
      .map((roll) => {
        const li = document.createElement("li");
        li.textContent = `${roll.who}: ${FACES[roll.value - 1] ?? "?"} ${roll.value}`;
        return li;
      }),
  );
}

try {
  const app = await connect({ reload: "auto" });
  app.ui.ready();
  // Display only: the name from Telegram's launch data as the client sees it. The signed
  // identity is app.user.id; anything a page stores (like this name) is people's data.
  const name = tg?.initDataUnsafe?.user?.first_name ?? `#${app.user.id}`;
  $("#who").textContent = `Hi ${name} (${app.telegram ? "inside Telegram" : "in a browser"}).`;

  // One list everyone shares: the "rolls" namespace is app scope, writable by everyone.
  let rolls = [];
  const load = async () => {
    rolls = (await app.storage.get("rolls", "log")) ?? [];
    render(rolls);
  };
  await load();

  // "notify" namespaces in app scope send a "storage" event on the "app" channel. For an
  // append, data.value is the entry just added (and data.length the list's new length).
  app.events.subscribe(
    ["app"],
    (event) => {
      if (event.type !== "storage" || event.data.ns !== "rolls" || event.data.op !== "append") return;
      rolls.push(event.data.value);
      render(rolls);
    },
    (state) => {
      if (state === "reset") load(); // events were missed: read the state again
    },
  );

  $("#roll").disabled = false;
  $("#roll").onclick = async () => {
    const value = 1 + Math.floor(Math.random() * 6);
    $("#last").textContent = FACES[value - 1];
    tg?.HapticFeedback?.impactOccurred("medium");
    // The event renders it, here and on everyone else's open page.
    await app.storage.append("rolls", "log", { who: name, value, at: Date.now() });
  };
} catch (error) {
  $("#who").textContent = `Sign-in failed: ${error.code ?? error.message}`;
}
