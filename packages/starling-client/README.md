# Client

`@byearlybird/starling-client`: the account's session in a studio app's webview. `openSession` says who the device works as, signs in with an emailed code, holds the account's key once the user unlocks it with their passphrase ([encryption](../../docs/decisions/encryption.md)), and tells the app's data when to sync and when to leave the device. It keeps no records: the apps keep theirs in StarlingDB and hand the session their file ([plates-starlingdb](../../docs/decisions/plates-starlingdb.md)). It talks to [`@byearlybird/starling-server`](../starling-server/README.md). See [starling-packages](../../docs/decisions/starling-packages.md).

Its one export, `src/index.ts`, gives `openSession` with its `Session`, `SessionData`, `ClientActions`, `OpenedSession` and `PassphraseActions`, `SpaceMismatchError` and `passphraseProblem`. Only names a studio app imports are exported.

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

`data` is what the session drives: `startSync(key, spaceID)`, `hasPendingChanges()`, `onSessionRefused(listener)` and `delete()`. The apps build theirs with `accountData` from `@studio/app`, which opens the account's StarlingDB file sealed with `key.secret`. `server` is where the server's routes are, and the app shell's `fetch`, such as the one from Tauri's HTTP plugin, which keeps the session cookie. Pass `names` to keep names an app used before. `close()` stops the session's background work.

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

## Encryption

Everything that syncs is sealed with the account's key, which a device unlocks with the user's passphrase ([encryption](../../docs/decisions/encryption.md)). `session.encryption` says where that stands once signed in, and the opened session's `encryption` has its actions. While the device is still checking its key, the session shows `starting`.

Its states and actions:

| `encryption.kind`  | Means                                                                                                                                | Actions                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| `needs-passphrase` | The account has no key yet                                                                                                           | `setUpPassphrase`           |
| `locked`           | The account has a key this device does not hold. `resetElsewhere` means another device started over, which deleted everything synced | `unlock`, `resetPassphrase` |
| `unavailable`      | The device holds no key, and the server cannot be reached to unlock one                                                              |                             |
| `ready`            | The device holds the key and syncs                                                                                                   | `changePassphrase`          |

- **Nothing syncs without the account's key.** Setting up a passphrase makes the key (`createAccountKey`) and saves its bundle on the server; unlocking reads the bundle and opens it. The device keeps the unlocked key in IndexedDB as a `CryptoKey` it cannot read back out, so each device asks once. What it keeps is the key's `secret`, an HKDF key that only derives keys, which StarlingDB seals the app's records with; a key kept before 2026-12-08 holds none and is ignored, so that device asks for the passphrase again. With a confirmed session it checks its key against the server's before syncing, so a key reset elsewhere never syncs; offline, it syncs with the key it holds, and a key found before the server answered, or one the server could not be asked about, syncs no space but the one it already did until that check passes it; a check that could not reach the server runs again with growing delays up to a minute and whenever the device comes back online.
- **A forgotten passphrase starts over.** `resetPassphrase` saves a new key, which moves the account to a new, empty space and deletes the old one on the server; this device deletes its data but keeps the session and the new key, then reloads. Another device whose data is from before the reset shows `locked` with `resetElsewhere`, and unlocking with the new passphrase deletes its data the same way. Saving a key takes the account as the server saved it, so the device syncs the new space even if the network fails right after; the session asks the server again after unlocking or setting up a key, so a reset elsewhere reaches every device.
- **The key tells whose data the device holds.** A device's data and key are deleted together, so a confirmed session for another account than the key belongs to removes everything before anything syncs, and a mismatch with this account's key means a reset elsewhere.

## Internals

| File             | Responsibility                                                                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `session.ts`     | `openSession`: the account session's state, and reacting to it and to the device's key: starting and stopping sync of its data, a `SessionData`, and removing data that is not the account's. It knows no database |
| `passphrase.ts`  | `openPassphrase`: the account's key on this device, checking it against the server's bundle, and setting up, unlocking, resetting and changing the passphrase                                                      |
| `account-key.ts` | The account's key and its bundle: making a key, wrapping it with a passphrase, unwrapping it, and parsing a bundle                                                                                                 |
| `accounts.ts`    | `httpAccountClient`, for the server's `auth/*` routes and `me`, and the session this device saves                                                                                                                  |
| `keys.ts`        | `httpKeyClient`, for the server's `keys` route, and the IndexedDB database where the device keeps the key it unlocked                                                                                              |
| `device.ts`      | `webviewDevice`: deleting the app's records and key and reloading the page                                                                                                                                         |
| `http.ts`        | Requests to the server's routes, and `ServerError` for the ones it refuses                                                                                                                                         |

```bash
pnpm exec vp run --filter @byearlybird/starling-client test
```

The tests run against fakes of the server and of an app's data, each file asking for happy-dom with a `@vitest-environment` comment.

## Requirements

### Session (`session.ts`)

- Apps can see who the device syncs as, and whether it waits for a sign-in, a passphrase, the network, or nothing
- Users can sign in with a code sent to their email, and what they made before signing in joins their account
- Users can sign out, which removes their data from the device, and apps can tell first whether that would lose unsynced changes
- Users can delete their account, which removes what it synced everywhere and their data from the device
- Users whose session ended before their changes synced keep them until they sign in again to sync them, or remove them
- A session that ends while the app is open is noticed without a reload, once the server refuses a request
- Data from one account never syncs into another: the device removes it before anything syncs
- The session drives its data through four calls and a delete, and knows no database
- Devices that already sync keep syncing when the server cannot confirm their session because it is unreachable, and the session is confirmed once the server is reachable again, without a reload
- Closing stops the session's background work
- Every webview and server part can be replaced, so apps can test their sessions without either

### Passphrase encryption (`passphrase.ts`, `account-key.ts`)

- Everything that syncs is sealed with the account's key, which a device unlocks with the user's passphrase; nothing syncs until it has
- Users choose a passphrase for their account the first time they sync, and enter it once on each other device
- Users who forget their passphrase can start over with a new one, which deletes all their data on the server and every device
- Users can change their passphrase without syncing anything again
- A device whose data is from before a reset on another device asks for the new passphrase, then removes that data
- A device never syncs with a key that is no longer the account's
- The key tells whose data a device holds, so another account's data leaves as soon as the session is confirmed, before the user unlocks anything

### Server clients (`accounts.ts`, `keys.ts`)

- Requests go to the routes of the `server` the app names, through its shell's `fetch`, which keeps the session cookie
- Responses are parsed on arrival, and refusals carry the server's message; a key saved elsewhere since this device read it is reported as such
- The device keeps the key it unlocked so that it cannot be read back out, and its saved session survives restarts
