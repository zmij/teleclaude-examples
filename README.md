# teleclaude examples

Public examples for [teleclaude](https://github.com/zmij/teleclaude): Mini Apps that a session
publishes, and bot commands built on them.

## Layout

- `apps/<id>/`: one Mini App per folder. It holds an `app.json` manifest (optional) next to its
  files. A session publishes it with `app_publish`; a permanent app is declared in the bot's
  config with `dir:` pointing at the folder. Each has a README.
  - [`apps/hello/`](apps/hello/): who signed in and how, and a per-person visit counter in a code route: the smallest end-to-end check.
  - [`apps/dice/`](apps/dice/): a group's shared dice log kept by the app's server code, with live events updating every open page.
  - [`apps/github-board/`](apps/github-board/): a repository's pull requests and issues through a github route, with GitHub sign-in and Approve.
- `commands/`: examples of bot commands that open apps or call their routes.
  - [`commands/cat/`](commands/cat/): `/cat`, a sticker pack of openly licensed cats: a code command for the command SDK.
- `jobs/`: examples of [scheduled jobs](https://github.com/zmij/teleclaude/blob/master/docs/jobs.md), run by the switchboard on a schedule.
  - [`jobs/sticker-reply/`](jobs/sticker-reply/): a random sticker from a pack, as a reply to one message, with a mention once it's gone.
- `scripts/check.mjs`: the checks CI runs (manifests parse and use valid ids), next to `node --test`.

See [docs/apps.md](https://github.com/zmij/teleclaude/blob/master/docs/apps.md) for the
manifest, server code and the app's own data, routes and the client library.

## Using an example

Clone this repository next to your checkout or settings repository. Then either ask the session
attached to your bot to publish a folder (`app_publish` with its path), or declare it as a
permanent app in your bot's config:

```yaml
apps:
  public-url: https://example.com/tlc
  permanent:
    board: { mount: /board/, dir: ~/teleclaude-examples/apps/board, title: Board, access: owner }
```

Examples are public: never put tokens, user ids or anything private in them. Keep private
apps in your own settings repository.

## Dependencies

Examples may bring their own dependencies, native ones included. Installing and maintaining
them is up to whoever runs the example; teleclaude does not manage them.

## Contributing

Changes land through pull requests (squash-merged); commits follow
[Conventional Commits](https://www.conventionalcommits.org/). Each example should be small,
self-contained, and work without a build step.

## Licence

Apache 2.0, as teleclaude itself.
