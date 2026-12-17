// A scheduled job (teleclaude docs/jobs.md): post a random sticker from one of the bot's sticker
// packs as a reply to one message. If that message is gone, the sticker goes out on its own and
// the job mentions the person under it instead.
//
// Its settings come from `handler.args` in the job's config:
//   --pack=<short name of a pack this bot made>   (required)
//   --reply-to=<message id in the job's chat>      (optional)
//   --mention=<@username or text>                  (optional: used once the message is gone)

const { run } = await import(process.env.TELECLAUDE_SDK);

function option(name) {
  const prefix = `--${name}=`;
  const arg = process.argv.slice(2).find((a) => a.startsWith(prefix));
  return arg === undefined ? undefined : arg.slice(prefix.length);
}

const pack = option("pack");
const replyTo = option("reply-to") === undefined ? undefined : Number(option("reply-to"));
const mention = option("mention");

await run({
  job: async (tc) => {
    if (pack === undefined) {
      throw new Error("no --pack=<name> in the job's handler.args");
    }
    if (replyTo !== undefined && !Number.isInteger(replyTo)) {
      throw new Error(`--reply-to must be a message id, not ${option("reply-to")}`);
    }
    const { set } = await tc.stickers({ kind: "pack", op: "info", name: pack });
    if (set.stickers.length === 0) {
      throw new Error(`the pack ${pack} has no stickers`);
    }
    const { position } = set.stickers[Math.floor(Math.random() * set.stickers.length)];
    const sent = await tc.stickers({
      kind: "pack",
      op: "send",
      name: pack,
      position,
      ...(replyTo !== undefined && { reply: replyTo }),
    });
    // The message it should reply to is gone: the sticker went out alone, so name the person.
    if (replyTo !== undefined && sent.replyFallback !== undefined && mention !== undefined) {
      await tc.send(mention, { reply: sent.messageId });
    }
  },
});
