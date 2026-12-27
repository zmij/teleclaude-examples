# Hello, Mini App

The smallest useful Mini App: it says where it was opened (inside Telegram or in a browser), who
signed in and how, and counts each person's visits. Use it to check that a bot's apps work end to
end, from a private chat, a group button, or the menu button.

## Files

- `app.json`: the id, the title, the files to publish, and one route, `visit`, answered by the
  app's [server code](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#server-code)
  (`"type": "code"`).
- `server/visit.mjs`: the route's program. It counts the visits of the person the switchboard
  verified (`tc.invocation.user.id`) with `tc.kv("visits").incr(...)`, in the app's own database
  ([Your app's data](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#your-apps-data)),
  and answers `{count}`. It is published with the app but never served to pages.
- `index.html`: loads Telegram's `telegram-web-app.js` first, then `app.js` as a module (pages
  get no inline scripts).
- `app.js`: `connect({ reload: "auto" })`, then `app.telegram`, `app.user` and
  `app.api.call("visit", {})` (a body makes it a POST).
- `style.css`: Telegram's theme colours, with fallbacks, and padding for fullscreen safe areas.

The SDK is imported from `/tlc/_tc/sdk/teleclaude.js`: change `/tlc` to your listener's
`base-path`.

## Publish and open it

Ask the session attached to your bot:

> Publish `apps/hello` from teleclaude-examples as `hello`, open to the members of this group,
> and post a button to it here.

The session runs `app_publish` (with `access: { "chats": [<group id>] }` for a group, or leaves the
default, owner only) and then sends a message with an `{ "text": "Open Hello", "app": "hello" }`
button. In a private chat the button opens the app inside Telegram. In a group it does too when the
bot has a direct link (`apps.direct-link: main-app`, see
[Direct links](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#direct-links-apps-in-groups));
without one, a press sends the presser their own entry link, which opens in a browser.

Opened inside Telegram it should say "Inside Telegram" and "via Telegram launch data"; from an
entry link, "In a browser" and "via an entry link". Each open adds one to your count.
