# The session

How an account is opened and what its states mean. Part of [`@byearlybird/starling-client`](../README.md). Paths are relative to `packages/starling-client`.

## Opening it

```ts
import { connect } from "@byearlybird/starling-client";

const starling = connect({
  name: "my-app", // IndexedDB "my-app:keys"; localStorage "my-app:session", ":space", ":device"
  server: { url: "https://sync.byearlybird.com/api/", fetch },
});
// createClient(databases, { device: starling.device, fetch: starling.fetch, open: … })
export const account = starling.openAccount({ open, isEmpty, copy });
account.subscribe(() => render(account.session, account.target));
```

`connect` comes first because StarlingDB's client needs three things from it: `device`, which stamps this device's writes; `fetch`, which hears a sync the server refuses; and `openOptions(target, { file, database, syncs })`, which an opener returns. `openAccount` then takes what only the app knows of its data: `open(target)`, everything the app keeps for a target as one handle with `sync`, `close` and `destroy`; `isEmpty`; and `copy(from, to)`, which adds to `to` what it lacks. `server` is where the server's routes are, and the app's `fetch` to reach them, which names the app in a header. Pass `names` to keep names an app used before.

## The files

`account.target` says which files the app shows, and each of the app's openers passes it to `openOptions`:

| Kind               | Means                                                                   | File                      |
| ------------------ | ----------------------------------------------------------------------- | ------------------------- |
| `local`            | No account: what the device made signed out                             | `<file>.starling`         |
| `account-unsynced` | An account's file, opened as it was left, such as after a session ended | `<file>-<space>.starling` |
| `account-syncing`  | An account's file, sealed with the account's key and syncing            | `<file>-<space>.starling` |

- **Each account's space has files of its own**, so what a device shows is only ever the signed-in account's ([records](../../../docs/adr/0005-app-records-in-starlingdb.md)). The device remembers the space its data syncs with in `<name>:space`.
- **`target` is undefined at first on a device that remembers a space**, until the session says whether the account's files sync. A file's options hold for as long as it is open, so one opened without sync would not sync until the page loaded again; if that happens anyway, the page reloads.
- **Signing in joins what the device made.** When the first sync starts, `copy` adds the local files' records to the account's, unless `isEmpty`, and the local files are destroyed. `copy` leaves what the account holds as it is, so joining twice adds nothing.
- **A sync answered 401** is how a device that stays open learns its session ended.

## The session

`account.session` is one state, told apart by its `kind`, and `subscribe` calls back whenever it changes:

| Kind         | Means                                                                                                                                                                                                          | Actions                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `starting`   | Finding out: the server has not confirmed a session, or the device is still checking its key. `account` is the one this device last saw, if any                                                                |                                                              |
| `signed-out` | Everything works on this device; nothing syncs                                                                                                                                                                 | `signIn.requestCode`, `signIn.verifyCode`                    |
| `ended`      | The server ended this device's session before some changes synced. The data stays, unsynced, until the user signs in again or removes it                                                                       | `signIn.requestCode`, `signIn.verifyCode`, `removeLocalData` |
| `signed-in`  | The device works as `account`, and syncs once `encryption.kind` is `ready`; its other kinds say what the key needs first. `confirmed` is false while the server has not confirmed the session, such as offline | `signOut`, `deleteAccount`                                   |

Signing in is `account.signIn`, apart from `account.actions`, which are what a signed-in device can do. `hasUnsyncedChanges()` tells whether signing out or removing local data would lose changes.

- **Sign-in joins what the device made.** `verifyCode` saves the session before anything syncs, so a saved session marks every device that may hold an account's data. Data made signed out joins the account.
- **The session names the space.** The server gives each account its space. The session syncs the space its account names: the saved one at first, so a device syncs offline, then the one the server confirms. A session the server could not confirm at start is asked about again, with growing delays up to a minute and whenever the device comes back online.
- **Local data only ever belongs to the account signed in.** The data remembers the space it first synced with, and refuses any other with a `SpaceMismatchError`, on which the session removes the data before anything syncs; the key the device unlocked tells whose data it holds, so another account's data leaves as soon as the session is confirmed. Signing in as another account than the saved session's, or the server confirming one, removes the data first, even data that never synced and a device that holds no key. Signing out ends the session, then deletes the data, key and saved session and reloads; the server keeps what synced. `deleteAccount` deletes the account on the server, with what it synced in every app and its sessions on every device, then this device's data the same way; if the server refuses or cannot be reached, nothing here changes. A session the server ended removes the data the same way when nothing is unsynced, and otherwise shows `ended`. A session that ends while the app is open is found when the server refuses a sync or the key route refuses it: the session asks the server who is signed in, and ends the same way. While the server cannot be reached, nothing is removed.
- **Deleting reloads the page.** The device deletes the app's files, local and the account's, and its key database, then reloads.

`connect` has no parts to replace. Inside, `openSession` (`src/session.ts`) takes its server clients, saved session, device and key store as options, whose defaults are the webview's (`localStorage`, IndexedDB, reloading the page) and the routes of `server`; this package's tests replace them with the fakes in `src/test-utils.ts`. An app's tests use `accountData` from `@byearlybird/starling-client/testing`, the data half alone, and drive it with `start` as the session does. The HTTP clients reject with a `ServerError` carrying the server's message, and a key saved elsewhere since this device read it with `KeyConflictError`.
