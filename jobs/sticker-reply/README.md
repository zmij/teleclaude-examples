# A random sticker on a schedule

A [scheduled job](https://github.com/zmij/teleclaude/blob/master/docs/jobs.md): at each run it
posts a random sticker from one of the bot's sticker packs, as a reply to one message. If that
message has been deleted, the sticker goes out on its own, and the job replies to the sticker
with a mention instead.

It needs no session and no model: the switchboard runs it.

## Setup

In the bot's config (or its settings file), with `dir` pointing at this folder:

```yaml
jobs:
  hourly-sticker:
    schedule: "7 * * * *" # every hour at seven minutes past
    chat: -1001234567890 # the group
    thread: 12 # optional: the forum topic
    handler:
      type: code
      dir: ~/teleclaude-examples/jobs/sticker-reply
      run: main.mjs
      args: [--pack=cats, --reply-to=528, --mention=@someone]
```

- `--pack`: the short name of a sticker pack this bot made (required).
- `--reply-to`: the id of the message to reply to, in the job's chat and topic (optional).
- `--mention`: who to mention under the sticker once that message is gone (optional).

Restart the switchboard after changing `jobs:`.
