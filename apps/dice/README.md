# Group Dice

A shared dice log for a group: everyone with the app open sees every roll as it happens. It shows
shared storage with live updates, with no session or model involved: the sidecar stores the
rolls and tells open pages.

## Files

- `app.json`: one namespace, `rolls`:
  - `"scope": "app"`: one list everyone shares;
  - `"read": "access", "write": "access"`: everyone who may open the app may read and append
    (app scope is owner-write by default);
  - `"notify": true`: each write sends a `storage` event on the `app` channel to open pages;
  - `"max-value": "64KiB"`: the list is one value; at about 60 bytes a roll it holds roughly a
    thousand, which is also the most `append` allows. A real app would trim or rotate keys.
- `app.js`:
  - reads the list once (`storage.get`);
  - listens on the `app` channel: for an `append`, `event.data.value` is the entry just added;
  - reads the list again on `reset` (events were missed while disconnected);
  - appends a roll with `storage.append` and lets the event draw it, here and everywhere else.
- `index.html`, `style.css`: as in [hello](../hello/).

Rolls are what people wrote, so the page shows them as text, never as HTML. The roller's name is
the first name from Telegram's launch data as the client sees it: fine for display, not for
anything that matters (the signed identity is `app.user.id`).

## Publish and open it

> Publish `apps/dice` from teleclaude-examples as `dice`, open to the members of this group, and
> post a button to it here.

With the bot's direct link set up, one button in the group opens it inside Telegram for every
member. Open it on two phones and roll.
