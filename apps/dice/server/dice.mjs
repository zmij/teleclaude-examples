// The dice's two routes, in the app's own database (one list everyone shares):
//   GET  rolls: the log, oldest first;
//   POST roll {value}: records a roll by the verified caller and pushes it to every open page.
const { run } = await import(process.env.TELECLAUDE_SDK);

const MAX_BYTES = 64 * 1024; // the log's bound: the oldest rolls go once it is bigger

await run({
  appRequest: async (tc) => {
    const { user, app } = tc.invocation;
    const rolls = tc.kv("rolls");
    if (app.route === "rolls") return { rolls: rolls.get("log") ?? [] };

    // The page picks the value (as it always did); the server only checks it.
    const value = app.body?.value;
    if (!Number.isInteger(value) || value < 1 || value > 6) {
      return tc.answer({ error: { code: "bad_value", message: "A roll is 1 to 6" } }, 400);
    }
    // Who rolled is the verified person, never a name the page sends.
    const roll = { user: user.id, name: user.name ?? user.username ?? null, value, at: Date.now() };

    // A read and the write that follows it in one transaction: two rolls at once lose neither.
    const db = tc.db();
    db.exec("BEGIN IMMEDIATE");
    try {
      const log = [...(rolls.get("log") ?? []), roll];
      while (Buffer.byteLength(JSON.stringify(log)) > MAX_BYTES) log.shift();
      rolls.set("log", log);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    await tc.answer({ roll });
    // Everyone with the app open draws it, the roller included.
    await tc.app.push("app", "roll", roll);
  },
});
