# github-board: GitHub sign-in and Approve

The board lists one repository's pull requests and issues. This is the board's own part of
signing in to GitHub. The sidecar feature it builds on (the `github-user` route, sign-in, tokens,
the action checks) is designed in teleclaude's
[`docs/design/github-user-sign-in.md`](https://github.com/zmij/teleclaude/blob/master/docs/design/github-user-sign-in.md)
([#193](https://github.com/zmij/teleclaude/pull/193)).

## Signed out: read-only

- The board works without signing in: both tabs, read through the `github` route with the bot's
  token.
- Top right, in the header: a **Sign in** button in GitHub's style (outline button, the GitHub mark,
  "Sign in"). Nothing else changes; no Approve buttons.

## Signing in

- A tap calls `app.github.signIn()`. Normally the webview goes to GitHub and comes back; the board
  then shows a short "Signing in…" in place of the button until `me` answers.
- When `start` says `external: true` (Telegram Web, or after "Use the browser instead"), the button
  becomes a spinner, "Finish signing in in your browser", with **Cancel**. After GitHub, the browser
  is sent back into Telegram through the board's direct link (`t.me/<bot>?startapp=github-board`; on
  desktop via t.me's "Open in Telegram" page), which reopens the board. When the pending sign-in
  arrives, a sheet asks "Continue as @login?" with the avatar; **Continue** calls `confirm`,
  **Not me** signs out.
- A failed sign-in (`#github=failed:…` on return) shows a short toast and the Sign in button again.

## Signed in

- Top right: the person's GitHub avatar (round, 24 px). A tap opens a small menu: "Signed in as
  @login", **Sign out**.
- **Approve** appears on an open pull request row only when `me.canWrite` is true and the person
  isn't its author. It sits at the row's right edge, as a small green button.
- A tap asks with Telegram's `showConfirm`: "Approve #n as @login?". On OK it calls
  `app.github.approve(n, headSha)` with the head SHA the row was drawn with.
- States: the button shows a spinner while it runs; then a green check and "Approved", and the list
  refreshes. `changed` (409): toast "The pull request changed; check it again", and the row reloads.
  Refused or rate limited: a toast with the reason. Nothing is retried by itself.

## Expired

- The avatar is greyed with a small dot; the menu says "Sign in again". Approve buttons become
  "Sign in again".
