// GitHub board: open and recent issues and pull requests of one GitHub repository.
// Data comes through the app's `github` route (config.json's "route"), which reads the repository
// with the bot's GitHub token.
const tg = window.Telegram?.WebApp;
if (tg?.initData) {
  tg.ready();
  tg.expand();
}
const root = document.documentElement;
const setScheme = () => {
  if (!tg?.colorScheme) return;
  root.classList.toggle("dark", tg.colorScheme === "dark");
  root.classList.toggle("light", tg.colorScheme === "light");
};
setScheme();
tg?.onEvent?.("themeChanged", setScheme);

// The SDK: reads through the bot's token, GitHub sign-in, and live reload when a new version is
// published. Without it the board can't load anything; load() says so.
let app;
try {
  const { connect } = await import(new URL("../_tc/sdk/teleclaude.js", location.href).href);
  app = await connect({ reload: "auto" });
} catch (e) {
  console.warn("teleclaude SDK unavailable:", e);
}

const $ = (s) => document.querySelector(s);
const ICONS = {
  prOpen: "M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z",
  prDraft: "M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1Zm9.5 14a2.25 2.25 0 1 1 0-4.5 2.25 2.25 0 0 1 0 4.5ZM2.5 3.25a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM3.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm9.5 0a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM14 7.5a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Zm0-4.25a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Z",
  merged: "M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.734 5.734 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218ZM4.25 13.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5 3.25a.75.75 0 1 0 0 .005V3.25Z",
  prClosed: "M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1Zm9.5 5.5a.75.75 0 0 1 .75.75v3.378a2.251 2.251 0 1 1-1.5 0V7.25a.75.75 0 0 1 .75-.75Zm-2.03-5.273a.75.75 0 0 1 1.06 0l.97.97.97-.97a.748.748 0 0 1 1.265.332.75.75 0 0 1-.205.729l-.97.97.97.97a.751.751 0 0 1-.018 1.042.751.751 0 0 1-1.042.018l-.97-.97-.97.97a.749.749 0 0 1-1.275-.326.749.749 0 0 1 .215-.734l.97-.97-.97-.97a.75.75 0 0 1 0-1.06ZM2.5 3.25a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM3.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm9.5 0a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z",
  issueOpen: "M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z",
  issueDone: "M11.28 6.78a.75.75 0 0 0-1.06-1.06L7.25 8.69 5.78 7.22a.75.75 0 0 0-1.06 1.06l2 2a.75.75 0 0 0 1.06 0l3.5-3.5ZM16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0Zm-1.5 0a6.5 6.5 0 1 0-13 0 6.5 6.5 0 0 0 13 0Z",
  notPlanned: "M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm9.78-2.22-5.5 5.5a.749.749 0 0 1-1.275-.326.749.749 0 0 1 .215-.734l5.5-5.5a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042Z",
  comment: "M1 2.75C1 1.784 1.784 1 2.75 1h10.5c.966 0 1.75.784 1.75 1.75v7.5A1.75 1.75 0 0 1 13.25 12H9.06l-2.573 2.573A1.458 1.458 0 0 1 4 13.543V12H2.75A1.75 1.75 0 0 1 1 10.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h4.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z",
};
const svg = (path, cls) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 16 16");
  if (cls) s.setAttribute("class", cls);
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", path);
  s.append(p);
  return s;
};
const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter((c) => c != null));
  return e;
};

const config = await fetch("config.json", { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : {}))
  .catch(() => ({}));
const REPO =
  typeof config.repo === "string" && /^[\w.-]+\/[\w.-]+$/.test(config.repo) && config.repo !== "owner/repo"
    ? config.repo
    : undefined;
// Closed items load a page at a time as the list scrolls (config.json's "pageSize", 1-100); open
// ones load in full, since there are few of them.
const PAGE_SIZE =
  Number.isInteger(config.pageSize) && config.pageSize > 0 && config.pageSize <= 100 ? config.pageSize : 30;
// The app route that reads REPO through the bot's token (app.json's `github` route, whose repo must
// be the same as config.json's).
const ROUTE = typeof config.route === "string" && /^[a-z0-9-]+$/.test(config.route) ? config.route : undefined;
if (REPO) {
  $("#repo").textContent = REPO;
  $("#repo").href = `https://github.com/${REPO}`;
}

// GitHub sign-in (config.json's "signIn": the app's github-user route). Signed out, the board is
// read-only with a Sign in button top right; signed in, the avatar sits there with a menu.
const SIGN_IN = typeof config.signIn === "string" && /^[a-z0-9-]+$/.test(config.signIn) ? config.signIn : undefined;
const gh = app && SIGN_IN ? app.github(SIGN_IN) : undefined;
const MARK =
  "M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z";
const FAILED = {
  denied: "Sign-in was cancelled on GitHub.",
  expired: "The sign-in took too long; try again.",
  mismatch: "That sign-in belonged to another session; try again.",
  github: "GitHub refused the sign-in; try again.",
  unavailable: "GitHub sign-in isn't available right now.",
};

function toast(text) {
  const t = el("div", { className: "toast", textContent: text });
  document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

function signInButton(label = "Sign in") {
  const b = el("button", { type: "button", className: "signin" }, svg(MARK), label);
  b.addEventListener("click", async () => {
    tg?.HapticFeedback?.impactOccurred("light");
    b.disabled = true;
    b.lastChild.textContent = "Signing in…";
    try {
      await gh.signIn();
    } catch (e) {
      b.disabled = false;
      b.lastChild.textContent = label;
      toast(`Couldn't start the sign-in: ${e?.code ?? e?.message ?? e}`);
    }
  });
  return b;
}

let me = { signedIn: false };
async function refreshAccount() {
  const box = $("#account");
  if (!gh) return;
  try {
    me = await gh.me();
  } catch (e) {
    console.warn("github sign-in unavailable:", e?.code ?? e);
    box.hidden = true;
    return;
  }
  box.hidden = false;
  if (data.pulls.open) render();
  if (!me.signedIn) {
    box.replaceChildren(signInButton());
    return;
  }
  const img = el("img", { src: me.avatar ? `${me.avatar}${me.avatar.includes("?") ? "&" : "?"}s=48` : "", alt: me.login ?? "" });
  const button = el("button", { type: "button", className: `avatar-btn${me.expired ? " expired" : ""}`, title: `@${me.login}` }, img);
  const signOut = el("button", { type: "button", textContent: "Sign out" });
  const again = me.expired ? el("button", { type: "button", textContent: "Sign in again" }) : null;
  const menu = el(
    "div",
    { className: "menu", hidden: true },
    el("div", { className: "who" }, me.expired ? "Sign-in expired for " : "Signed in as ", el("b", { textContent: `@${me.login}` })),
    again,
    signOut,
  );
  button.addEventListener("click", (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
  });
  again?.addEventListener("click", () => gh.signIn().catch((e) => toast(`Couldn't start the sign-in: ${e?.code ?? e}`)));
  signOut.addEventListener("click", async () => {
    menu.hidden = true;
    try {
      await gh.signOut();
    } catch (e) {
      toast(`Couldn't sign out: ${e?.code ?? e}`);
    }
    refreshAccount();
  });
  box.replaceChildren(button, menu);
}
addEventListener("click", () => {
  const menu = document.querySelector(".menu");
  if (menu) menu.hidden = true;
});
if (gh) {
  if (gh.lastError) {
    toast(FAILED[gh.lastError] ?? "The sign-in failed; try again.");
    history.replaceState(null, "", location.pathname + location.search);
  }
  app.events.subscribe(["user"], (event) => {
    if (event.type === "github.signed-in" || event.type === "github.signed-out") refreshAccount();
  });
  refreshAccount();
}


class RateLimited extends Error {
  constructor(reset) {
    super("rate limited");
    this.reset = reset;
  }
}

// What's missing for the board to load at all, or undefined.
function setupProblem() {
  if (!REPO) return 'Set "repo" in config.json (and the same repo in app.json\'s routes).';
  if (!ROUTE) return 'Set "route" in config.json to the app\'s github route.';
  if (!app) return "The teleclaude SDK didn't load, so the board can't reach GitHub.";
  return undefined;
}

// One page through the bot's github route.
async function viaRoute(kind, state, page, perPage) {
  try {
    return await app.api.call(ROUTE, undefined, {
      path: `${kind}?state=${state}&sort=updated&direction=desc&per_page=${perPage}&page=${page}`,
    });
  } catch (e) {
    if (e?.code === "rate_limited") {
      throw new RateLimited(e.retryAfter > 0 ? new Date(Date.now() + e.retryAfter * 1000) : undefined);
    }
    throw new Error(e?.message ?? e?.code ?? String(e));
  }
}

// The issues endpoint lists pull requests too; the Issues tab leaves them out.
const only = (kind, items) => (kind === "issues" ? items.filter((i) => !i.pull_request) : items);

// Every open item of a kind (pages of 100 until a short one).
async function fetchOpen(kind) {
  const items = [];
  for (let page = 1; ; page++) {
    const batch = await viaRoute(kind, "open", page, 100);
    items.push(...only(kind, batch));
    if (batch.length < 100) return items;
  }
}

// The next page of a tab's closed items.
async function fetchClosed(kind) {
  const d = data[kind];
  const batch = await viaRoute(kind, "closed", d.closedPage + 1, PAGE_SIZE);
  d.closedPage++;
  d.closed.push(...only(kind, batch));
  if (batch.length < PAGE_SIZE) d.closedDone = true;
}

const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [name, size] of units) {
    const n = Math.floor(s / size);
    if (n >= 1) return `${n} ${name}${n > 1 ? "s" : ""} ago`;
  }
  return "just now";
};

function stateOf(item, kind) {
  if (kind === "pulls") {
    if (item.merged_at) return { icon: ICONS.merged, cls: "merged", label: "Merged" };
    if (item.state === "closed") return { icon: ICONS.prClosed, cls: "closed", label: "Closed" };
    if (item.draft) return { icon: ICONS.prDraft, cls: "draft", label: "Draft" };
    return { icon: ICONS.prOpen, cls: "open", label: "Open" };
  }
  if (item.state === "open") return { icon: ICONS.issueOpen, cls: "open", label: "Open" };
  if (item.state_reason === "not_planned") return { icon: ICONS.notPlanned, cls: "notplanned", label: "Closed as not planned" };
  return { icon: ICONS.issueDone, cls: "done", label: "Closed as completed" };
}

// Label colours as GitHub draws them: the label's colour as text and border, faintly filled.
function labelChip(label) {
  const hex = /^[0-9a-f]{6}$/i.test(label.color ?? "") ? `#${label.color}` : "#8c959f";
  return el("span", {
    className: "label",
    textContent: label.name,
    style: `color:color-mix(in srgb, ${hex} 75%, var(--fg));background:color-mix(in srgb, ${hex} 18%, transparent);border-color:color-mix(in srgb, ${hex} 40%, transparent)`,
  });
}

function open(url) {
  if (tg?.initData && tg.openLink) tg.openLink(url);
  else window.open(url, "_blank", "noopener");
}

// One-tap Approve: on open pull requests, for a signed-in person who can push and didn't write it.
const APPROVE_ERRORS = {
  not_allowed: "Approving isn't switched on for this bot.",
  not_signed_in: "Sign in with GitHub first.",
  expired: "Your GitHub sign-in expired; sign in again.",
  rate_limited: "Too many approvals in a minute; wait a little.",
  not_found: "GitHub can't find that pull request.",
  closed: "That pull request isn't open any more.",
  own_pr: "GitHub doesn't let you approve your own pull request.",
  no_permission: "You can't push to this repository.",
  github: "GitHub refused the review; try again.",
};
const approved = new Set();
const canApprove = (item) =>
  gh && me.signedIn && !me.expired && me.canWrite && item.state === "open" && item.user?.login !== me.login;

function confirmApprove(text) {
  return new Promise((resolve) => {
    if (tg?.showConfirm && tg.initData) tg.showConfirm(text, (yes) => resolve(Boolean(yes)));
    else resolve(window.confirm(text));
  });
}

function approveButton(item) {
  const done = approved.has(item.number);
  const b = el("button", { type: "button", className: "approve", textContent: done ? "✓ Approved" : "Approve", disabled: done });
  b.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!(await confirmApprove(`Approve #${item.number} as @${me.login}?`))) return;
    b.disabled = true;
    b.textContent = "Approving…";
    try {
      await gh.approve(item.number, item.head.sha);
      approved.add(item.number);
      b.textContent = "✓ Approved";
      tg?.HapticFeedback?.notificationOccurred("success");
    } catch (err) {
      tg?.HapticFeedback?.notificationOccurred("error");
      b.disabled = false;
      b.textContent = "Approve";
      if (err?.code === "stale_head") {
        toast(`#${item.number} changed since you opened it; check it and approve again.`);
        reloadPull(item.number);
      } else {
        toast(APPROVE_ERRORS[err?.code] ?? `Couldn't approve: ${err?.code ?? err?.message ?? err}`);
        if (err?.code === "expired" || err?.code === "not_signed_in") refreshAccount();
      }
    }
  });
  return b;
}

// Reads one pull request again (after it moved under the page), then redraws.
async function reloadPull(n) {
  let fresh;
  try {
    fresh = await app.api.call(ROUTE, undefined, { path: `pulls/${n}` });
  } catch {
    fresh = undefined;
  }
  if (!fresh || !data.pulls.open) return load();
  const swap = (list) => list.map((p) => (p.number === n ? fresh : p));
  data.pulls.open = swap(data.pulls.open).filter((p) => p.state === "open");
  data.pulls.closed = swap(data.pulls.closed);
  if (fresh.state === "open" && !data.pulls.open.some((p) => p.number === n)) data.pulls.open.push(fresh);
  if (fresh.state !== "open" && !data.pulls.closed.some((p) => p.number === n)) data.pulls.closed.unshift(fresh);
  render();
  highlight(n);
}

// A deep link to one pull request: t.me/<bot>?startapp=github-board__pr-<n> (the launcher passes
// "pr-<n>" as the app's param).
const rawParam = app?.param ?? tg?.initDataUnsafe?.start_param ?? "";
const DEEP = Number(/(?:^|__)pr-(\d{1,7})$/.exec(rawParam)?.[1]) || undefined;
let deepDone = false;
function highlight(n) {
  const li = document.querySelector(`li[data-pr="${n}"]`);
  if (!li) return false;
  for (const old of document.querySelectorAll("li.hl")) old.classList.remove("hl");
  li.classList.add("hl");
  li.scrollIntoView({ block: "center", behavior: "smooth" });
  return true;
}

function row(item, kind) {
  const st = stateOf(item, kind);
  const icon = svg(st.icon, `state ${st.cls}`);
  icon.setAttribute("aria-label", st.label);
  const a = el(
    "a",
    { className: "row", href: item.html_url, target: "_blank", rel: "noopener" },
    icon,
    el(
      "div",
      { className: "body" },
      el("div", { className: "headline", textContent: item.title }),
      item.labels?.length ? el("div", {}, ...item.labels.map(labelChip)) : null,
      el(
        "div",
        { className: "meta" },
        el("span", { textContent: `#${item.number}` }),
        item.user?.avatar_url ? el("img", { src: `${item.user.avatar_url}&s=32`, alt: "", loading: "lazy" }) : null,
        el("span", { textContent: item.user?.login ?? "ghost" }),
        el("span", { textContent: `· updated ${ago(item.updated_at)}` }),
        item.comments ? el("span", { className: "comments" }, svg(ICONS.comment), String(item.comments)) : null,
      ),
    ),
  );
  a.addEventListener("click", (e) => {
    e.preventDefault();
    open(item.html_url);
  });
  const li = el("li", {}, a);
  if (kind === "pulls") {
    li.dataset.pr = String(item.number);
    if (canApprove(item)) {
      li.classList.add("has-action");
      li.append(el("div", { className: "actions" }, approveButton(item)));
    }
  }
  return li;
}

const fresh = () => ({ open: null, closed: [], closedPage: 0, closedDone: false, extra: [] });
const data = { pulls: fresh(), issues: fresh() };
let tab = "pulls";

function render() {
  const list = $("#list");
  const d = data[tab];
  if (!d.open) return;
  const byUpdated = (a, b) => new Date(b.updated_at) - new Date(a.updated_at);
  const open = [...d.open].sort(byUpdated);
  const seen = new Set([...d.open, ...d.closed].map((i) => i.number));
  const closed = [...d.closed, ...d.extra.filter((i) => !seen.has(i.number) && i.state !== "open")];
  const rows = [];
  if (open.length) rows.push(el("li", { className: "divider", textContent: `${open.length} open` }), ...open.map((i) => row(i, tab)));
  if (closed.length || !d.closedDone) {
    const label = tab === "pulls" ? "merged or closed" : "closed";
    rows.push(el("li", { className: "divider", textContent: d.closedDone ? `${closed.length} ${label}` : `Recently ${label}` }), ...closed.map((i) => row(i, tab)));
  }
  list.replaceChildren(...rows);
  $("#more").hidden = d.closedDone;
  $("#status").textContent = open.length || closed.length || !d.closedDone ? "" : `No ${tab === "pulls" ? "pull requests" : "issues"} yet.`;
  if (DEEP && !deepDone && tab === "pulls") {
    deepDone = true;
    showDeep();
  }
  watchMore();
}

// The deep-linked pull request: read on its own when it isn't among the loaded ones.
async function showDeep() {
  if (highlight(DEEP)) return;
  try {
    const pr = await app.api.call(ROUTE, undefined, { path: `pulls/${DEEP}` });
    if (pr.state === "open") data.pulls.open.push(pr);
    else data.pulls.extra.push(pr);
    render();
    highlight(DEEP);
  } catch {
    toast(`Couldn't find #${DEEP}.`);
  }
}

function setTab(next) {
  tab = next;
  for (const b of document.querySelectorAll("nav button")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  render();
  window.scrollTo(0, 0);
  if (!data[tab].open) load();
}
for (const b of document.querySelectorAll("nav button")) b.addEventListener("click", () => setTab(b.dataset.tab));

function showError(e) {
  const status = $("#status");
  status.classList.add("error");
  status.textContent =
    e instanceof RateLimited
      ? `GitHub's hourly request limit is used up${e.reset ? `; try again after ${e.reset.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}.`
      : `Couldn't load from GitHub: ${e.message}`;
}

// The next page of closed items, when the end of the list comes into view.
let paging = false;
async function more() {
  const d = data[tab];
  if (paging || loading || !d.open || d.closedDone) return;
  paging = true;
  const kind = tab;
  $("#more").textContent = "Loading…";
  try {
    await fetchClosed(kind);
    if (kind === tab) render();
  } catch (e) {
    showError(e);
  } finally {
    paging = false;
    $("#more").textContent = "Load more";
  }
}
$("#more").addEventListener("click", more);
const observer = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
  if (entries.some((e) => e.isIntersecting)) more();
}, { rootMargin: "400px" }) : undefined;
// Re-observed after each render, so a page that added nothing visible (the Issues tab skips pull
// requests) still leads to the next one.
function watchMore() {
  if (!observer) return;
  observer.disconnect();
  if (!data[tab].closedDone) observer.observe($("#more"));
}

let loading = false;
async function load() {
  if (loading) return;
  const status = $("#status");
  const problem = setupProblem();
  if (problem) {
    status.classList.add("error");
    status.textContent = problem;
    return;
  }
  loading = true;
  status.classList.remove("error");
  const kind = tab;
  if (!data[kind].open) status.textContent = "Loading…";
  $("#refresh").classList.add("spin");
  try {
    // Both tabs' open items (for the counts), then the shown tab's first page of closed ones.
    const [pulls, issues] = await Promise.all([fetchOpen("pulls"), fetchOpen("issues")]);
    const next = { pulls: fresh(), issues: fresh() };
    next.pulls.open = pulls;
    next.issues.open = issues;
    next.pulls.extra = data.pulls.extra;
    Object.assign(data, next);
    $("#count-pulls").textContent = String(pulls.length);
    $("#count-issues").textContent = String(issues.length);
    await fetchClosed(kind);
    render();
  } catch (e) {
    showError(e);
    if (data[tab].open) render();
  } finally {
    loading = false;
    $("#refresh").classList.remove("spin");
  }
}
$("#refresh").addEventListener("click", () => {
  tg?.HapticFeedback?.impactOccurred("light");
  load();
});
// Pull to refresh: a downward drag from the top of the list.
let startY = null;
addEventListener("touchstart", (e) => { startY = scrollY === 0 ? e.touches[0].clientY : null; }, { passive: true });
addEventListener("touchend", (e) => {
  if (startY !== null && e.changedTouches[0].clientY - startY > 80) load();
  startY = null;
}, { passive: true });

load();
