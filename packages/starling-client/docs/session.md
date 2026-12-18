# The session

How `openSession` is opened and what its states mean. Part of [`@byearlybird/starling-client`](../README.md). Paths are relative to `packages/starling-client`.

## Opening it

```ts
import { openSession } from "@byearlybird/starling-client";

export const session = openSession({
  name: "my-app", // IndexedDB "my-app:keys"; localStorage "my-app:session"
  data, // the app's records, a `SessionData`
  server: { url: "https://sync.byearlybird.com/api/", fetch },
});
session.subscribe(() => render(session.session));
```

`data` is what the session drives: `startSync(key, spaceID)`, `hasPendingChanges()`, `onSessionRefused(listener)` and `delete()`. The apps build theirs with `accountData` from `@studio/app`, which opens the account's StarlingDB file sealed with `key.secret`. `server` is where the server's routes are, and the app's `fetch` to reach them, which names the app in a header. Pass `names` to keep names an app used before. `close()` stops the session's background work.

## The session

`session.session` is one state, told apart by its `kind`, and `subscribe` calls back whenever it changes:

| Kind         | Means                                                                                                                                                                                                          | Actions                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `starting`   | Finding out: the server has not confirmed a session, or the device is still checking its key. `account` is the one this device last saw, if any                                                                |                                                |
| `signed-out` | Everything works on this device; nothing syncs                                                                                                                                                                 | `requestCode`, `verifyCode`                    |
| `ended`      | The server ended this device's session before some changes synced. The data stays, unsynced, until the user signs in again or removes it                                                                       | `requestCode`, `verifyCode`, `removeLocalData` |
| `signed-in`  | The device works as `account`, and syncs once `encryption.kind` is `ready`; its other kinds say what the key needs first. `confirmed` is false while the server has not confirmed the session, such as offline | `signOut`, `deleteAccount`                     |

`hasUnsyncedChanges()` tells whether signing out or removing local data would lose changes.

- **Sign-in joins what the device made.** `verifyCode` saves the session before anything syncs, so a saved session marks every device that may hold an account's data. Data made signed out joins the account.
- **The session names the space.** The server gives each account its space. The session syncs the space its account names: the saved one at first, so a device syncs offline, then the one the server confirms. A session the server could not confirm at start is asked about again, with growing delays up to a minute and whenever the device comes back online.
- **Local data only ever belongs to the account signed in.** The data remembers the space it first synced with, and refuses any other with a `SpaceMismatchError`, on which the session removes the data before anything syncs; the key the device unlocked tells whose data it holds, so another account's data leaves as soon as the session is confirmed. Signing in as another account than the saved session's, or the server confirming one, removes the data first, even data that never synced and a device that holds no key. Signing out ends the session, then deletes the data, key and saved session and reloads; the server keeps what synced. `deleteAccount` deletes the account on the server, with what it synced in every app and its sessions on every device, then this device's data the same way; if the server refuses or cannot be reached, nothing here changes. A session the server ended removes the data the same way when nothing is unsynced, and otherwise shows `ended`. A session that ends while the app is open is found when the server refuses a sync or the key route refuses it: the session asks the server who is signed in, and ends the same way. While the server cannot be reached, nothing is removed.
- **Deleting reloads the page.** The default device deletes the app's records with the data's `delete()`, and its key database, then reloads. Tests pass a `device` that records instead.

Every part `openSession` uses can be replaced: `accounts`, `session`, `device`, `keys` and `deviceKeys`. Their defaults are the webview's (`localStorage`, IndexedDB, reloading the page) and the routes of `server`; tests replace them with the fakes in `src/test-utils.ts`. The HTTP clients reject with a `ServerError` carrying the server's message, and a key saved elsewhere since this device read it with `KeyConflictError`.
