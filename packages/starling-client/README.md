# Client

`@byearlybird/starling-client`: the app side of a Starling app, running in its webview. `openClient` opens the account's space on this device, a local-first database where reads and writes work offline and signed out, and runs its session: who the device syncs as, and the space that syncs, end-to-end encrypted, once the user signs in and the device holds the account's key ([encryption](../../docs/decisions/encryption.md)). It talks to [`@byearlybird/starling-server`](../starling-server/README.md); React apps add [`@byearlybird/starling-react`](../starling-react/README.md). The database's whole API is re-exported, so an app depends on this package alone; its guide is the [database README](src/db/README.md). See [starling-packages](../../docs/decisions/starling-packages.md).

## Starling

Starling is a local-first sync database for an app's webview, with a SQLite relay on Cloudflare Workers. Apps read and write a local SQLite database, a file in the app's data directory, edits work offline, and changes sync through a relay that puts every change in one order, end-to-end encrypted. Its packages are private to this workspace:

| Package                                                            | Runs    | Gives                                                                                                                      |
| ------------------------------------------------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| `@byearlybird/starling-client` (this package)                      | Webview | `openClient`: the local-first database, and the session that signs in with an emailed code and syncs, end-to-end encrypted |
| [`@byearlybird/starling-react`](../starling-react/README.md)       | Webview | `ClientProvider`, `useClient`, `useQuery` and `useSyncStatus`                                                              |
| [`@byearlybird/starling-server`](../starling-server/README.md)     | Worker  | `createServer`: sign-in, key bundles and sync under `/api/`, with the D1 schema                                            |
| [`@byearlybird/starling-protocol`](../starling-protocol/README.md) | Both    | The wire format between the database and the relay, and its parsing; apps don't use it directly                            |

The database and the relay both use the protocol and never each other. React builds on the client; apps use the client and React. One Worker, the studio's `apps/sync`, serves the server for every app, and its `SpaceObject` Durable Object:

```ts
// worker/index.ts
import { createServer, signInEmail } from "@byearlybird/starling-server";
export { SpaceObject } from "@byearlybird/starling-server";
const server = createServer<Env>({
  spaces: (env) => env.SPACES,
  accounts: (env) => env.ACCOUNTS,
  email: (env) => signInEmail(env, { from: "todos@example.com" }),
  app: { id: "todos", name: "Todos" },
});
export default {
  fetch: (request, env) => server.serve(request, env),
} satisfies ExportedHandler<Env>;
```

The [server README](../starling-server/README.md) has the full Worker and `wrangler.jsonc`.

| Export                                    | File                | Contents                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@byearlybird/starling-client`            | `src/index.ts`      | `openClient` and its `Session`, `Client` and `ClientActions`; `PassphraseActions` and `passphraseProblem`; `tauriStorage`; and the database's `collection`, schema constructors `s` and the types apps name; and the error classes an app may catch. Only those are exported                                 |
| `@byearlybird/starling-client/testing`    | `src/testing.ts`    | In-memory storage (`memoryStorage`, SQLite in memory) and device keys, `unusedRelay` for spaces that never sync, and `openSpace`, which opens a space with no session for tests of an app's data and views, whose `receive` stores changes as sync would deliver them, unchecked, after which it never syncs |
| `@byearlybird/starling-client/test-utils` | `src/test-utils.ts` | Not published: fakes of the server's accounts, keys and relay, and fixtures, shared by this package's tests and `@byearlybird/starling-react`'s                                                                                                                                                              |

## Opening it

```ts
import { collection, openClient, s, tauriStorage } from "@byearlybird/starling-client";
import { invoke } from "@tauri-apps/api/core";

const todo = s.object({
  id: s.string(),
  title: s.string(),
  done: s.boolean(),
  createdAt: s.number(),
});

export const client = await openClient({
  name: "my-app", // IndexedDB "my-app:keys"; localStorage "my-app:session"
  collections: {
    todos: collection({ schema: todo, key: "id" }),
  },
  storage: tauriStorage({ name: "my-app", invoke }), // "my-app.sqlite3" in the app's data directory
});

await client.space.insert("todos", {
  id: crypto.randomUUID(),
  title: "Try Starling",
  done: false,
  createdAt: Date.now(),
});
client.subscribe(() => render(client.session));
```

`openClient` rejects if the space cannot open, such as in an app without `tauri-plugin-sqlite`. Once open, it asks the server who is signed in and syncs the account's space once this device holds the account's key. `client.space` works throughout, whatever the session's state; `space.status` says how sync goes, such as `update-required` when only a newer build of the app can sync. `close()` stops syncing and closes the space. The app passes `server: { url, fetch }`: where the server's routes are, and the app shell's `fetch`, such as the one from Tauri's HTTP plugin, which keeps the session cookie. Pass `epoch` as to `openSpace`, and `names` to keep names an app used before.

## The session

`client.session` is one state, told apart by its `kind`, and `subscribe` calls back whenever it changes:

| Kind         | Means                                                                                                                                                                                                          | Actions                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `starting`   | Finding out: the server has not confirmed a session, or the device is still checking its key. `account` is the one this device last saw, if any                                                                |                                                |
| `signed-out` | Everything works on this device; nothing syncs                                                                                                                                                                 | `requestCode`, `verifyCode`                    |
| `ended`      | The server ended this device's session before some changes synced. The data stays, unsynced, until the user signs in again or removes it                                                                       | `requestCode`, `verifyCode`, `removeLocalData` |
| `signed-in`  | The device works as `account`, and syncs once `encryption.kind` is `ready`; its other kinds say what the key needs first. `confirmed` is false while the server has not confirmed the session, such as offline | `signOut`, `deleteAccount`                     |

`hasUnsyncedChanges()` tells whether signing out or removing local data would lose changes.

- **Sign-in joins what the device made.** `verifyCode` saves the session before anything syncs, so a saved session marks every device that may hold an account's data. Data made signed out joins the account.
- **The session names the space.** The server gives each account its space. The session syncs the space its account names: the saved one at first, so a device syncs offline, then the one the server confirms. A session the server could not confirm at start is asked about again, with growing delays up to a minute and whenever the device comes back online.
- **Local data only ever belongs to the account signed in.** The database remembers the space it first synced with, and refuses any other with a `SpaceMismatchError`, on which the session removes the data before anything syncs; the key the device unlocked tells whose data it holds, so another account's data leaves as soon as the session is confirmed. Signing in as another account than the saved session's, or the server confirming one, removes the data first, even data that never synced and a device that holds no key. Signing out ends the session, then deletes the data, key and saved session and reloads; the server keeps what synced. `deleteAccount` deletes the account on the server, with what it synced in every app and its sessions on every device, then this device's data the same way; if the server refuses or cannot be reached, nothing here changes. A session the server ended removes the data the same way when nothing is unsynced, and otherwise shows `ended`. A session that ends while the app is open is found when the relay or the key route refuses it: the session asks the server who is signed in, and ends the same way. While the server cannot be reached, nothing is removed.
- **Deleting reloads the page.** The default device deletes the app's records with `storage.delete()`, and its key database, then reloads. Tests pass a `device` that records instead.

Apps take `Result`, `Ok`, `Err` and `absurd` from `@studio/utils`, so an app handles its own failures on bad input and its unions the way the SDK does ([code-conventions](../../docs/decisions/code-conventions.md)): switch on `session.kind`, `session.encryption.kind`, or `space.status.kind`, and end with `default: return absurd(x)`, so a new state fails the build until the app handles it.

`storage` is the app's to give: `tauriStorage({ name, invoke })` in a Tauri app, with Tauri's `invoke` and [`tauri-plugin-sqlite`](../../plugins/tauri-plugin-sqlite/README.md) registered in its shell, and `memoryStorage()` in tests. Every other part `openClient` uses can be replaced: `relay`, `accounts`, `session`, `device`, `keys` and `deviceKeys`. Their defaults are the webview's (`localStorage`, IndexedDB, reloading the page) and the routes of `server`, and tests replace them: they use `@byearlybird/starling-client/testing` and fakes of the server. The HTTP clients reject with the same `RelayError` as the relay's routes, and a key saved elsewhere since this device read it with `KeyConflictError`.

## Encryption

Everything that syncs is encrypted with the account's [key](src/db/README.md#encryption), which a device unlocks with the user's passphrase ([encryption](../../docs/decisions/encryption.md)). `session.encryption` says where that stands once signed in, and `client.encryption` has its actions. While the device is still checking its key, the session shows `starting`.

Its states and actions:

| `encryption.kind`  | Means                                                                                                                                | Actions                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| `needs-passphrase` | The account has no key yet                                                                                                           | `setUpPassphrase`           |
| `locked`           | The account has a key this device does not hold. `resetElsewhere` means another device started over, which deleted everything synced | `unlock`, `resetPassphrase` |
| `unavailable`      | The device holds no key, and the server cannot be reached to unlock one                                                              |                             |
| `ready`            | The device holds the key and syncs                                                                                                   | `changePassphrase`          |

- **Nothing syncs without the account's key.** Setting up a passphrase makes the key (`createAccountKey`) and saves its bundle on the server; unlocking reads the bundle and opens it. The device keeps the unlocked key in IndexedDB as a `CryptoKey` it cannot read back out, so each device asks once, with the label key derived from it on unlocking, which names records for the relay; a key kept before records had labels is ignored, so that device asks again. With a confirmed session it checks its key against the server's before syncing, so a key reset elsewhere never syncs; offline, it syncs with the key it holds, and a key found before the server answered, or one the server could not be asked about, syncs no space but the one it already did until that check passes it; a check that could not reach the server runs again with growing delays up to a minute and whenever the device comes back online.
- **A forgotten passphrase starts over.** `resetPassphrase` saves a new key, which moves the account to a new, empty space and deletes the old one on the server; this device deletes its data but keeps the session and the new key, then reloads. Another device whose data is from before the reset shows `locked` with `resetElsewhere`, and unlocking with the new passphrase deletes its data the same way. Saving a key takes the account as the server saved it, so the device syncs the new space even if the network fails right after; the session asks the server again after unlocking or setting up a key, so a reset elsewhere reaches every device.
- **The key tells whose data the device holds.** A device's data and key are deleted together, so a confirmed session for another account than the key belongs to removes everything before anything syncs, and a mismatch with this account's key means a reset elsewhere.

## Internals

| File            | Responsibility                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client.ts`     | `openClient`: the account session's state, and reacting to it and to the device's key: starting and stopping sync, and removing data that is not the account's |
| `passphrase.ts` | `openPassphrase`: the account's key on this device, checking it against the server's bundle, and setting up, unlocking, resetting and changing the passphrase  |
| `accounts.ts`   | `httpAccountClient`, for the server's `auth/*` routes and the relay's `me`, and the session this device saves                                                  |
| `keys.ts`       | `httpKeyClient`, for the server's `keys` route, and the IndexedDB database where the device keeps the key it unlocked                                          |
| `device.ts`     | `webviewDevice`: deleting the app's records and key and reloading the page                                                                                     |
| `db/`           | The local-first database: collections, queries, transactions and sync, in SQL; [its README](src/db/README.md) is the guide                                     |

The database's tests run on plain Node, with SQLite in memory and a real relay from `@byearlybird/starling-server/test-utils`; the session's tests ask for happy-dom with a `@vitest-environment` comment.

## Requirements

### Session (`client.ts`)

- Apps open the account's space with one call, and read and write it whatever the session's state, offline and signed out too
- Apps can see who the device syncs as, and whether it waits for a sign-in, a passphrase, the network, or nothing
- Users can sign in with a code sent to their email, and what they made before signing in joins their account
- Users can sign out, which removes their data from the device, and apps can tell first whether that would lose unsynced changes
- Users can delete their account, which removes what it synced everywhere and their data from the device
- Users whose session ended before their changes synced keep them until they sign in again to sync them, or remove them
- A session that ends while the app is open is noticed without a reload, once the server refuses a request
- Data from one account never syncs into another: the device removes it before anything syncs
- Devices that already sync keep syncing when the server cannot confirm their session because it is unreachable, and the session is confirmed once the server is reachable again, without a reload
- Closing stops the session's background work
- Every webview and server part can be replaced, so apps can test their sessions without either

### Passphrase encryption (`passphrase.ts`)

- Everything that syncs is encrypted with the account's key, which a device unlocks with the user's passphrase; nothing syncs until it has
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
