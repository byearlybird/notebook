# Client

`@byearlybird/starling-client`: the browser side of a Starling app. `openClient` opens the account's space on this device, a local-first database where reads and writes work offline and signed out, and runs its session: who the device syncs as, and the space that syncs, end-to-end encrypted, once the user signs in and the device holds the account's key ([encryption](../../docs/decisions/encryption.md)). It talks to [`@byearlybird/starling-server`](../starling-server/README.md); React apps add [`@byearlybird/starling-react`](../starling-react/README.md). The database's whole API is re-exported, so an app depends on this package alone; its guide is the [database README](src/db/README.md). See [starling-packages](../../docs/decisions/starling-packages.md).

## Starling

Starling is a local-first sync database for the browser, with a SQLite relay on Cloudflare Workers. Apps read and write a local SQLite database in the browser's private file system (OPFS), edits work offline, and changes sync through a relay that puts every change in one order, end-to-end encrypted. Its packages are private to this workspace:

| Package                                                            | Runs          | Gives                                                                                                                      |
| ------------------------------------------------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `@byearlybird/starling-client` (this package)                      | Browser, Node | `openClient`: the local-first database, and the session that signs in with an emailed code and syncs, end-to-end encrypted |
| [`@byearlybird/starling-react`](../starling-react/README.md)       | Browser       | `ClientProvider`, `useClient`, `useQuery` and `useSyncStatus`                                                              |
| [`@byearlybird/starling-server`](../starling-server/README.md)     | Worker        | `createServer`: sign-in, key bundles and sync under `/relay/`, with the D1 schema                                          |
| [`@byearlybird/starling-protocol`](../starling-protocol/README.md) | Both          | The wire format between the database and the relay, and its parsing; apps don't use it directly                            |

The database and the relay both use the protocol and never each other. The client's database runs on [`@byearlybird/sqlite`](../sqlite/README.md), the one published package. React builds on the client; apps use the client, React and the server. An app's Worker serves the server, and its `SpaceObject` Durable Object:

```ts
// worker/index.ts
import { consoleEmail, createServer } from "@byearlybird/starling-server";
export { SpaceObject } from "@byearlybird/starling-server";
const server = createServer<Env>({
  spaces: (env) => env.SPACES,
  accounts: (env) => env.ACCOUNTS,
  email: () => consoleEmail,
});
export default {
  fetch: (request, env) => server.serve(request, env) ?? new Response("Not found", { status: 404 }),
} satisfies ExportedHandler<Env>;
```

The [server README](../starling-server/README.md) has the full Worker and `wrangler.jsonc`.

| Export                                             | File                            | Contents                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@byearlybird/starling-client`                     | `src/index.ts`                  | `openClient` and its `Session` and `ClientActions`; the encryption provider `passphraseEncryption`, with its states and actions, and the `Encryption` interface for others; `sqliteStorage`; the types of the parts it can be given in place of its browser and server defaults; `deleteDatabase`; and the database's API: `collection`, the schema constructors `s`, errors and types |
| `@byearlybird/starling-client/node`                | `src/node.ts`                   | The parts for running outside a browser, such as a CLI on Node: `fileStore`, files for the session and its token, `nodeDevice`, and the session cache, token store, storage and device keys a CLI opens with; see [Outside a browser](#outside-a-browser)                                                                                                                              |
| `@byearlybird/starling-client/testing`             | `src/testing.ts`                | In-memory storage (`memoryStorage`, SQLite in memory), session cache and device keys, `createAccountKey`, `openSpace`, which opens a space with no session for tests of an app's data and views, whose `receive` stores changes as sync would deliver them, unchecked, after which it never syncs                                                                                      |
| `@byearlybird/starling-client/test-utils`          | `src/test-utils.ts`             | Not published: fakes of the server's accounts, keys and relay, and fixtures, shared by this package's tests and `@byearlybird/starling-react`'s                                                                                                                                                                                                                                        |
| `@byearlybird/starling-client/storage-conformance` | `src/db/storage-conformance.ts` | `testStorage(label, descriptor)`: tests of what the database needs from a `StorageDescriptor`, for a test file to call with each one                                                                                                                                                                                                                                                   |
| `@byearlybird/starling-client/bun`                 | `src/db/storage-bun.ts`         | `bunStorage({ path })`: records in a SQLite file through Bun's `bun:sqlite`, in an entry of its own so browser bundles never import it                                                                                                                                                                                                                                                 |

## Opening it

```ts
import { collection, openClient, s, sqliteStorage } from "@byearlybird/starling-client";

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
  storage: sqliteStorage({ name: "my-app" }), // OPFS "my-app.sqlite3"
});

await client.space.insert("todos", {
  id: crypto.randomUUID(),
  title: "Try Starling",
  done: false,
  createdAt: Date.now(),
});
client.subscribe(() => render(client.session));
```

`openClient` rejects if the space cannot open, such as in a browser whose workers lack OPFS sync access handles. Once open, it asks the server who is signed in and syncs the account's space once its encryption provider is ready, which with `passphraseEncryption()` is once this device holds the account's key. `client.space` works throughout, whatever the session's state; `space.status` says how sync goes, such as `update-required` when the app must reload. `close()` stops syncing and closes the space. The server's routes are below `relay/` on the page's origin: at `/relay/`, or under `basePath` when the server was given one, as `/sync` reaches `/sync/relay/`. For a server on another origin, give `basePath` as an absolute URL, such as `https://api.example.com`, which reaches `https://api.example.com/relay/`. Requests carry the session as the page's cookies; outside a browser, `credentials` carries it as a token instead ([Outside a browser](#outside-a-browser)). Pass `epoch` as to `openSpace`, and `names` to keep names an app used before.

## The session

`client.session` is one state, told apart by its `kind`, and `subscribe` calls back whenever it changes:

| Kind         | Means                                                                                                                                                                                                                | Actions                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `starting`   | Finding out: the server has not confirmed a session, or the encryption provider is still checking. `account` is the one this device last saw, if any                                                                 |                                                |
| `signed-out` | Everything works on this device; nothing syncs                                                                                                                                                                       | `requestCode`, `verifyCode`                    |
| `ended`      | The server ended this device's session before some changes synced. The data stays, unsynced, until the user signs in again or removes it                                                                             | `requestCode`, `verifyCode`, `removeLocalData` |
| `signed-in`  | The device works as `account`, and syncs once `encryption.kind` is `ready`; the provider's other kinds say what it needs first. `confirmed` is false while the server has not confirmed the session, such as offline | `signOut`                                      |

`hasUnsyncedChanges()` tells whether signing out or removing local data would lose changes.

- **Sign-in joins what the device made.** `verifyCode` saves the session before anything syncs, so a saved session marks every device that may hold an account's data. Data made signed out joins the account.
- **The session names the space.** The server gives each account its space. The session syncs the space its account names: the saved one at first, so a device syncs offline, then the one the server confirms. A session the server could not confirm at start is asked about again, with growing delays up to a minute and whenever the browser comes back online.
- **Local data only ever belongs to the account signed in.** The database remembers the space it first synced with, and refuses any other with a `SpaceMismatchError`, on which the session removes the data before anything syncs; a provider that can tell whose data the device holds, from the key it unlocked, removes another account's data as soon as the session is confirmed. Signing in as another account than the saved session's, or the server confirming one, removes the data first, even data that never synced and a device that holds no key. Signing out ends the session, then deletes the data, key and saved session and reloads; the server keeps what synced. A session the server ended removes the data the same way when nothing is unsynced, and otherwise shows `ended`. While the server cannot be reached, nothing is removed.
- **Deleting reloads every tab.** The browser device deletes the app's records with `storage.delete()`, and its key database, then reloads this tab and tells the others to, over `<name>:reload`. Tests pass a `device` that records instead.

The package also exports `Result`, `Ok`, `Err` and `absurd`, so an app handles its own failures on bad input and its unions the way the SDK does ([code-conventions](../../docs/decisions/code-conventions.md)): switch on `session.kind`, `session.encryption.kind`, or `space.status.kind`, and end with `default: return absurd(x)`, so a new state fails the build until the app handles it.

`storage` is the app's to give: `sqliteStorage({ name })` in the browser, `bunStorage({ path })` in Bun, `memoryStorage()` in tests. Every other part `openClient` uses can be replaced: `relay`, `accounts`, `session` and `device`, and the passphrase provider's `keys` and `deviceKeys`. Their defaults are a browser's (`localStorage`, IndexedDB, reloading tabs, routes on the page's origin), so in Bun the app gives all of them. Tests use `@byearlybird/starling-client/testing` and fakes of the server. The HTTP clients reject with the same `RelayError` as the relay's routes, and a key saved elsewhere since this device read it with `KeyConflictError`.

## Outside a browser

A CLI on Node runs the same client, with `@byearlybird/starling-client/node` in place of the browser's parts:

```ts
import { join } from "node:path";
import { homedir } from "node:os";
import { openClient, passphraseEncryption } from "@byearlybird/starling-client";
import {
  fileStore,
  localSessionCache,
  memoryDeviceKeys,
  memoryStorage,
  nodeDevice,
  storedTokens,
} from "@byearlybird/starling-client/node";

const files = fileStore(join(homedir(), ".config", "my-app"));
const session = localSessionCache(files, "session");
const storage = memoryStorage();
const client = await openClient({
  name: "my-app",
  basePath: "https://my-app.com", // absolute: there is no page to be relative to
  collections,
  storage,
  credentials: { kind: "token", tokens: storedTokens(files, "token") },
  session,
  device: nodeDevice(storage, session, () => process.exit(0)),
  encryption: passphraseEncryption({ deviceKeys: memoryDeviceKeys() }),
});
// …
await client.close(); // Lets the process exit.
```

- **The session is a token, not a cookie.** With `credentials: { kind: "token", tokens }`, `verifyCode` signs in through the server's `auth/token`, saves the token it answers with in `tokens`, and every request, the change feed's WebSocket too, sends it as a bearer token; signing out removes it. Node's WebSocket can send headers, which a browser's cannot, so token credentials are for Node, and browsers keep the default, the page's cookies.
- **Only the session is kept on disk.** `fileStore` keeps the saved session and the token in files only the user can read. Records stay in memory, so each run pulls the space again and works only online, and the key stays in memory, so each run asks for the passphrase.
- **A reset restarts the process.** `nodeDevice` deletes the records, and the saved session on a reset, then calls the `restart` it was given, where a browser would reload.

## Encryption

Everything that syncs is encrypted with the account's key, and `encryption` chooses how the device comes by that key ([encryption](../../docs/decisions/encryption.md)): an `Encryption` provider decides whether the space may sync yet and with which [key](src/db/README.md#encryption), and brings its own states and actions: `session.encryption` is its state once signed in, and `client.encryption` its actions. Every provider has `checking`, shown as `starting`, and `ready`.

With `passphraseEncryption()`, the default, a device unlocks the key with the user's passphrase. The provider's states and actions:

| `encryption.kind`  | Means                                                                                                                                | Actions                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| `needs-passphrase` | The account has no key yet                                                                                                           | `setUpPassphrase`           |
| `locked`           | The account has a key this device does not hold. `resetElsewhere` means another device started over, which deleted everything synced | `unlock`, `resetPassphrase` |
| `unavailable`      | The device holds no key, and the server cannot be reached to unlock one                                                              |                             |
| `ready`            | The device holds the key and syncs                                                                                                   | `changePassphrase`          |

- **Nothing syncs without the account's key.** Setting up a passphrase makes the key (`createAccountKey`) and saves its bundle on the server; unlocking reads the bundle and opens it. The device keeps the unlocked key in IndexedDB as a `CryptoKey` it cannot read back out, so each device asks once, with the label key derived from it on unlocking, which names records for the relay; a key kept before records had labels is ignored, so that device asks again. With a confirmed session it checks its key against the server's before syncing, so a key reset elsewhere never syncs; offline, it syncs with the key it holds, and a key found before the server answered, or one the server could not be asked about, syncs no space but the one it already did until that check passes it; a check that could not reach the server runs again with growing delays up to a minute and whenever the browser comes back online. Tabs that unlock or reset tell the others, over a `BroadcastChannel` named `<name>:keys`.
- **A forgotten passphrase starts over.** `resetPassphrase` saves a new key, which moves the account to a new, empty space and deletes the old one on the server; this device deletes its data but keeps the session and the new key, then reloads. Another device whose data is from before the reset shows `locked` with `resetElsewhere`, and unlocking with the new passphrase deletes its data the same way. Saving a key takes the account as the server saved it, so the device syncs the new space even if the network fails right after; the provider asks the server again after unlocking or setting up a key, and when another tab says the key changed, so a reset elsewhere reaches every device.
- **The key tells whose data the device holds.** A device's data and key are deleted together, so a confirmed session for another account than the key belongs to removes everything before anything syncs, and a mismatch with this account's key means a reset elsewhere.

Apps can write their own provider: `Encryption.open` gets the app's names, the server's routes, the device and a way to take the account as the server saved it, and returns the state, actions, key, whether the key was checked against the server, and whose data the device holds.

## Internals

| File            | Responsibility                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client.ts`     | `openClient`: the account session's state, and reacting to it and to its encryption provider: starting and stopping sync, and removing data that is not the account's |
| `encryption.ts` | `Encryption`, the provider interface the session opens                                                                                                                |
| `passphrase.ts` | `passphraseEncryption`: the account's key on this device, checking it against the server's bundle, and setting up, unlocking, resetting and changing the passphrase   |
| `accounts.ts`   | `httpAccountClient`, for the server's `auth/*` routes and the relay's `me`, and the session this device saves                                                         |
| `keys.ts`       | `httpKeyClient`, for the server's `keys` route, and the IndexedDB database where the device keeps the key it unlocked                                                 |
| `device.ts`     | `browserDevice`: deleting the app's records and key and reloading its tabs                                                                                            |
| `node.ts`       | `fileStore` and `nodeDevice`, for a client outside a browser                                                                                                          |
| `db/`           | The local-first database: collections, queries, transactions and sync, in SQL; [its README](src/db/README.md) is the guide                                            |

The database's tests run on plain Node, with SQLite in memory and a real relay from `@byearlybird/starling-server/test-utils`; the session's tests ask for happy-dom with a `@vitest-environment` comment.

## Requirements

### Session (`client.ts`, `encryption.ts`)

- Apps open the account's space with one call, and read and write it whatever the session's state, offline and signed out too
- Apps can see who the device syncs as, and whether it waits for a sign-in, its encryption provider, the network, or nothing
- Users can sign in with a code sent to their email, and what they made before signing in joins their account
- Apps choose how the device comes by the account's key, through an encryption provider; the session is the same whatever the provider, and an app's types say which states it can see
- Users can sign out, which removes their data from the device, and apps can tell first whether that would lose unsynced changes
- Users whose session ended before their changes synced keep them until they sign in again to sync them, or remove them
- Data from one account never syncs into another: the device removes it before anything syncs
- Devices that already sync keep syncing when the server cannot confirm their session because it is unreachable, and the session is confirmed once the server is reachable again, without a reload
- Closing stops the session's background work
- Every browser and server part can be replaced, so apps can test their sessions without either
- Apps outside a browser, such as a CLI on Node, sign in and sync with the session as a token, which outlasts the process in a file only the user can read

### Passphrase encryption (`passphrase.ts`)

- Everything that syncs is encrypted with the account's key, which a device unlocks with the user's passphrase; nothing syncs until it has
- Users choose a passphrase for their account the first time they sync, and enter it once on each other device; tabs of one browser unlock together
- Users who forget their passphrase can start over with a new one, which deletes all their data on the server and every device
- Users can change their passphrase without syncing anything again
- A device whose data is from before a reset on another device asks for the new passphrase, then removes that data
- A device never syncs with a key that is no longer the account's
- The key tells whose data a device holds, so another account's data leaves as soon as the session is confirmed, before the user unlocks anything

### Server clients (`accounts.ts`, `keys.ts`)

- Requests go to the server's routes under one base path, with the page's cookies or, outside a browser, the session's token
- Responses are parsed on arrival, and refusals carry the server's message; a key saved elsewhere since this device read it is reported as such
- The device keeps the key it unlocked so that it cannot be read back out, and its saved session survives restarts
