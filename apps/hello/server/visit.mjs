// The "visit" route: counts the visits of the person who called it, in the app's own database.
const { run } = await import(process.env.TELECLAUDE_SDK);

await run({
  appRequest: async (tc) => {
    // tc.invocation.user is the person the switchboard verified: each person counts their own.
    const count = tc.kv("visits").incr(String(tc.invocation.user.id));
    return { count };
  },
});
