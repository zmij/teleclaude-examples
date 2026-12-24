# GitHub board

A board of one GitHub repository's pull requests and issues: open and recently updated ones in two
tabs, with state, labels, authors and comment counts, pull to refresh, and a link to each on
GitHub. People who sign in to GitHub as themselves can approve open pull requests from the board.

## Files

- `app.json`: the id, the title, the files, two routes and a CSP.
  - `github`: a [github route](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#github-routes):
    the sidecar reads the repository with the bot's GitHub token, so the page never calls GitHub
    itself.
  - `gh-user`: a [github-user route](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#github-sign-in):
    sign-in, the signed-in person's account, and Approve. `notify: "owner"` tells the bot's owner
    when someone approves through the board.
  - `csp.img`: GitHub's avatar host, for the authors' and the signed-in person's avatars.
- `config.json`: what the page reads at start: `repo` (the same repository as the routes),
  `pageSize` (closed items per page, 1-100, default 30: open ones load in full, closed ones a
  page at a time as the list scrolls), `route` and `signIn` (the routes' names).
- `index.html`, `app.js`, `style.css`: the page. `app.js` loads the SDK from `../_tc/sdk/`, which
  is right for a permanent app mounted one level below the listener's `base-path` (such as
  `/board/`); for another mount, change that path.
- `DESIGN.md`: how sign-in, Approve and an expired sign-in look and behave.

## Set it up

1. **Choose the repository.** Replace `owner/repo` with it in both routes of `app.json` and in
   `config.json`. Until `config.json` names one, the board shows "Set "repo" in config.json".
2. **Give the bot a GitHub token** that can read it, and list the repository under `github.repos`
   in the bot's `config.yaml` (see
   [GitHub routes](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#github-routes)). A
   route naming a repository outside `github.repos` is still accepted, but every read is refused
   with `forbidden` ("the bot doesn't let apps read that repository"), which the board shows as
   the load error. With no token at all, reads answer `unavailable`.
3. **Sign-in and Approve (optional).** Configure `github.user-auth` with a GitHub App and
   `actions: [approve]` (see
   [GitHub sign-in](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#github-sign-in)).
   Without it the Sign in button stays hidden and the board is read-only.
4. **Serve it.** Declare it as a permanent app in the bot's config:

   ```yaml
   apps:
     public-url: https://example.com/tlc
     permanent:
       github-board: { mount: /board/, dir: ~/teleclaude-examples/apps/github-board, title: GitHub board, access: owner }
   ```

   `access` may also be `{ chats: [<group id>] }` for the members of a group. Run `apps` with
   `action: reload` after changing the files.

## Open it

Ask the session attached to your bot to post a button to it:
`{ "text": "Open the board", "app": "github-board" }`. In a private chat it opens inside Telegram;
in a group a press sends the presser their own entry link, unless the bot has a direct link.

A deep link to one pull request: `t.me/<bot>?startapp=github-board__pr-<n>` opens the board on
the pull requests tab with that one highlighted.
