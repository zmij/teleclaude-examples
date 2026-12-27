# Group Dice

A shared dice log for a group: everyone with the app open sees every roll as it happens. It shows
an app keeping its own data with live updates, with no session or model involved: the app's
[server code](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#server-code) keeps the
rolls in the app's own database and pushes each new one to open pages.

## Files

- `app.json`: two routes, both answered by `server/dice.mjs` (`"type": "code"`):
  - `rolls` (`GET`): the log;
  - `roll` (`POST {value}`): records a roll; `"rate": "30/min"` per person, up from code routes'
    default of 10.

  Both are open to whoever may open the app (a route's default `access`).
- `server/dice.mjs`: the server code, published with the app but never served to pages:
  - keeps the log as one list, `tc.kv("rolls")` key `log`, in the app's own database
    ([Your app's data](https://github.com/zmij/teleclaude/blob/master/docs/apps.md#your-apps-data));
  - records each roll with the person the switchboard verified (`tc.invocation.user`: their id,
    and their name as Telegram showed it), never a name the page sends; the page still picks the
    value, and the server only checks it is 1 to 6;
  - keeps the log under 64 KiB: once it is bigger, the oldest rolls go (at about 65 bytes a roll,
    some 1000 stay). The read and the write are one transaction, so two rolls at once lose neither;
  - answers the roller, then pushes the roll to every open page: `tc.app.push("app", "roll", roll)`.
- `app.js`:
  - reads the log once (`app.api.call("rolls")`);
  - listens on the `app` channel: a `roll` event's `data` is the roll just recorded;
  - reads the log again on `reset` (events were missed while disconnected);
  - rolls with `app.api.call("roll", { value })` and lets the event draw it, here and everywhere
    else.
- `index.html`, `style.css`: as in [hello](../hello/).

Names are what people set in Telegram, so the page shows them as text, never as HTML.

## Publish and open it

> Publish `apps/dice` from teleclaude-examples as `dice`, open to the members of this group, and
> post a button to it here.

With the bot's direct link set up, one button in the group opens it inside Telegram for every
member. Open it on two phones and roll.
