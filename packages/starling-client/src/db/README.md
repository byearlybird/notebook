# Database

A local-first database: apps read and write locally, even offline, and sync through a server that puts every change in one order. Records live in SQLite, through [`@byearlybird/sqlite`](../../../sqlite/README.md): a file in the browser's private file system (OPFS), a file on disk in Bun, or memory in tests ([sql-storage](../../../../docs/decisions/sql-storage.md)).

It lives in this folder of [`@byearlybird/starling-client`](../../README.md), which re-exports what apps use from it and adds sign-in and key handling around `openSpace`. This README is the guide to the database itself; its examples import from this folder's modules, such as `./space`.

## Model

Each client records local edits as small **mutations**: create a record, update some of its fields, or delete it. Edits apply locally at once and wait in an outbox, grouped by the transaction that made them. The server appends every transaction to **one ordered log**, and that order is the only source of truth for conflicts: clients pull the log and apply it in order with the same deterministic rule, so they all reach the same data. Unconfirmed local mutations are replayed on top of whatever the client has pulled, so local edits stay visible until the server confirms them. There are no versions or clocks.

- **Updates merge per field.** When two clients edit different fields of a record concurrently, both edits survive; for the same field, the one later in server order wins. JSON null remains a value. The protocol can also remove a field; the database API does not expose that yet. Fields that must agree belong in one field, and values derived from other fields, such as a slug from a title, should be computed on read: a merge can leave a stored one stale.
- **Increments add.** An increment adds to number fields rather than setting them, so increments on several clients at once all count. A field's value is the last update to it in server order, plus every increment after that update. Use them for amounts that several devices change by some quantity, such as money moved between budget categories; use an update to set an amount outright.
- **Transactions travel whole.** Every local transaction is one log entry, so other clients apply all of it or, if any of its mutations is invalid, none of it.
- **Deletion permanently retires an entity ID within its collection.** Updates ordered after a deletion are ignored, inserting a deleted ID again rejects, and a replacement record must use a new ID. Deleted IDs are retained locally and the relay keeps the whole log, so deletion keeps winning after any amount of offline time.
- **The server never reads change contents.** Every payload is encrypted end to end with the account's key; there is no plaintext mode. The server stores, orders and returns ciphertext, using only envelope metadata. Validation and merging happen on clients, which skip invalid mutations the same way.

## Getting started

```ts
import { collection, openSpace, s } from "./space";
import { httpRelay } from "./relay-http";
import { sqliteStorage } from "./storage-sqlite";

const collections = {
  notes: collection({ schema: s.object({ id: s.string(), title: s.string() }), key: "id" }),
};

const relay = httpRelay(); // /relay/ on the page's origin unless given a URL
const space = await openSpace({ relay, storage: sqliteStorage({ name: "notes" }), collections });
await space.insert("notes", { id: "first", title: "Hello" }); // works offline and signed out
await space.startSync(accountKey, spaceID); // once the user has signed in
await space.close();
```

A **space** is one log and one local database ([accounts-and-spaces](../../../../docs/decisions/accounts-and-spaces.md)). `openSpace` opens the storage and rejects if it cannot open or holds other data. Sync waits for `startSync()`, so the app decides when, such as once the user signs in; what the space already holds, such as notes made before signing in, syncs then. `stopSync()` stops it again, such as on signing out. The caller names the space: the server gives each account its own, and `openClient` syncs the one the session names.

A `StorageDescriptor` says where records live, and making one does no I/O: `open()` gives a `Database` from `@byearlybird/sqlite`, `delete()` removes the records for every tab, as signing out does, and `sharedName`, when tabs share the storage, names the channel they announce changes on. `sqliteStorage({ name })` (`storage-sqlite.ts`) is the file `<name>.sqlite3` in OPFS, shared by every tab of the origin; `bunStorage({ path })` (`storage-bun.ts`) is the file at `path` through Bun's `bun:sqlite`, shared by every handle in the process; `memoryStorage()` is SQLite in memory, empty each time it opens. A space owns the database it opened. Closing stops sync, drains accepted work and rejects new calls. `testStorage` from `@byearlybird/starling-client/storage-conformance` checks a descriptor of your own.

## Declaring collections

`openSpace` takes one `collection(...)` per collection, keyed by name. The space's `insert`, `update`, `delete`, `get` and `query` name their collection first, as in `space.insert("notes", …)` above, and the types follow from it: only declared names compile, and records and patches have that collection's type. Names beginning with `~` are reserved for the database's own data.

- **`schema` describes the record with `s`:** `s.object({ id: s.string(), done: s.boolean() })`, or `s.union("kind", { … })` of such objects, told apart by a tag field. The record type is `Infer<typeof schema>`, so the schema is the one place a record's shape is written, field comments included; `Input<typeof schema>` is what an insert takes, with defaulted fields optional. The constructors: `s.string()` (with a type parameter for a branded string, which only the brand's own parser checks), `s.number()` (finite), `s.boolean()`, `s.null()`, `s.enum([...])` of strings, `s.nullable(x)`, `s.optional(x)` for a field that may be absent, `s.default(x, create)` for a field an insert may leave out, filled with what `create()` returns before the record is checked and stored, and required once filled, as in `s.default(s.string(), () => new Date().toISOString())` or `s.default(s.boolean(), () => false)`, `s.array(x)`, `s.record(x)` for any string keys, `s.json()` for any JSON value, `s.object({ … })`, whose `fields` can be spread into another, and `s.union(tag, variants)`, whose `variants` can too. `s.optional` and `s.default` are only for an object's fields: `s.nullable`, `s.array` and `s.record` refuse them. Objects are plain objects, as JSON holds them; a class instance is refused rather than stored without its prototype.
- **Local writes are checked against the schema; nothing else is** ([schema-validation](../../../../docs/decisions/schema-validation.md)). An insert's absent defaulted fields are filled first, then it must fit whole; the key field may be one of them. A field set to `undefined` is absent in an insert, at any depth the schema declares, as JSON has none (inside an `s.json()` value it is refused, as any value JSON cannot hold); a patch refuses one with a `SchemaError` naming it, since it could mean unchanged or cleared, and a patch cannot clear a field. A patch may name only declared fields. Each field a patch names is checked as written against that field as the record's variant declares it, or, for a variant this client does not know, as some variant does: with nested defaulted fields required, since a patch never fills. Fields it does not name are not checked, so a record that fails elsewhere, such as a newer version's variant or a damaged value, stays editable and cannot poison a transaction that touches it. The record it makes, as reads return it, decides the variant, and a patch naming a union's tag must leave a whole record that fits the new variant: a field alone cannot tell whether it fits the other fields it joins, as `{ kind: "task" }` on a note whose `status` is null. A write that does not fit rejects with a `SchemaError`, whose `issues` say which fields fail and why, and writes nothing. `SchemaError` is thrown, not returned as a `Result`: a form checks user input with `~standard` first, which returns its issues, so a write that does not fit is a bug in the app. Pulled changes are applied unchecked, since a client on a newer app version writes shapes an older one's schema does not know, and every client must apply the same log; reads are unchecked too, and see records as stored. So a record may hold fields the schema does not declare, which writes leave alone. A schema never changes a value, and an insert fills only absent defaulted fields, so what is stored is what was written and per-field merging holds. That is why validators from outside, such as Zod, are not accepted as a collection's schema: their `validate` may change a present value, and the database cannot read their fields to check a patch or fill an insert.
- **Every schema is a [Standard Schema](https://standardschema.dev)**, through its `~standard` property, so a form library or router validates input with the schema the collection was declared with, before the write. Validating fills absent defaulted fields, as an insert does and as Zod's `.default()` does, so its output is the record type and its input `Input<typeof schema>`; an insert is this same validation. A form for some of a record's fields builds its schema from the collection's, as in `s.object({ title: todo.fields.title })`, rather than validating with the whole one.
- **`key` names the string field that identifies a record.** `insert(collection, record)` stores the record under the ID in that field, which must be a non-empty string, and resolves to the record as stored, so an ID the schema defaults, such as `s.default(s.string<TodoID>(), newTodoID)`, can be used next; `update`, `delete` and `get` take the ID after the collection. Patches cannot hold the key field, so a record's ID never changes. Reads always return the key field holding the record's ID, even for records synced without it.
- **An ID made from the record's own fields can be created on two devices at once.** A random ID, such as `crypto.randomUUID()`, is never made twice. An ID built from what a record is about, such as `${month}:${categoryId}` for one record per category per month, is made by every device that needs that record. Each device that finds no record, with `state` saying `absent`, inserts one, and once they sync, the create later in server order is dropped: a create applies only to an ID not yet created, so whatever it carried is lost with it, and no device is told. So create such a record with only the fields every device would give it alike, its ID and what the ID is made from, and set everything else by `update` or `increment` after the insert, in the same transaction. Those are kept whichever create wins. `apps/budget`'s assignments work this way.

## Evolving the schema

Values must be JSON, and records are read exactly as stored: there is no migration step and no function on read, since filters and sorts run in SQL on the stored records ([sql-storage](../../../../docs/decisions/sql-storage.md)).

- **Prefer adding fields to renaming them.** A field added later is absent from older records, so declare it with `s.optional`, or write it in. `s.default` fills inserts only: reads never call `create`, since every read would make another value, so older records stay without the field until a write sets it.
- **A change that must rewrite records is an ordinary write,** run by the app, such as on opening; it syncs like any other edit.
- **The epoch protects breaking changes.** Every pushed transaction carries the client's `epoch` (1 by default). Raise it only when clients on an earlier epoch cannot safely keep writing, such as after a rename. Adding a field or a collection needs no new epoch: updates merge per field, so older clients never erase fields they do not know.
- **Older clients pause sync, not the app.** Epochs never decrease along the log: the relay refuses pushes from an earlier epoch than it has seen, and a pull stops before the first entry from a newer one. The client applies everything it can read, then sync reports `update-required`. Local reads and writes keep working, and pending writes push once the app updates. Pending changes record the epoch that made them, so with two app versions open in tabs of one browser, the older tab never sends the newer tab's changes.

## Reads and bounded pages

`space.query("todos", options)` returns the matching records in **entity-ID order**: every match, or the first `limit` of them. `where` is plain data: each field maps to the value it must equal, or to operators it must meet: `ne`, `lt`, `lte`, `gt`, `gte`, `has` for an array field holding a value, and `contains` for a string field containing some text, ignoring case. Every condition in one object must hold; an array of objects matches records meeting any one of them:

```ts
const completed = await space.query("todos", { where: { completed: true } });
await space.query("todos", { where: { listID, dueDate: { gte: today, lt: nextWeek } } });
await space.query("todos", {
  where: [{ tags: { has: "urgent" } }, { title: { contains: "asap" } }],
});
```

A condition the database does not know, such as a misspelled operator, an empty `where`, or a field set to `undefined`, rejects with a `TypeError` rather than matching more than asked.

`space.get("todos", id)` reads one record by its key, and returns `undefined` for a missing or deleted one. `tx.get("todos", id)` sees earlier writes in its transaction, so read-modify-write needs no scan:

```ts
await space.transaction(async (tx) => {
  const todo = await tx.get("todos", id);
  if (todo) await tx.update("todos", id, { completed: !todo.completed });
});
```

To tell a deleted ID from one never seen, `state("todos", id)` returns `{ kind: "live", record }`, `{ kind: "deleted" }` or `{ kind: "absent" }`, as this device knows it: pending local writes and pulled changes count, changes not yet pulled do not. A deleted ID can never be inserted again, so check for `"absent"` before reusing one:

```ts
const state = await tx.state("todos", id);
switch (state.kind) {
  case "live":
    return state.record;
  case "deleted":
    return undefined;
  case "absent":
    return tx.insert("todos", { id, title: "", completed: false });
  default:
    return absurd(state);
}
```

Missing fields never match, including `ne`. Equality distinguishes null from missing. Range comparisons require values of the same type, string or number. Records hold their key field and nothing else from the database, and conditions and sorts on the key field see the record's ID, as reads do.

To read in pages, `space.queryPage` takes the same options plus a required `limit`, and returns `{ data, cursor }`. Pass the returned cursor to continue:

```ts
let cursor: QueryCursor | null = null;
do {
  const page = await space.queryPage("todos", {
    limit: 25,
    where,
    cursor,
  });
  renderPage(page.data);
  cursor = page.cursor;
} while (cursor);
```

A cursor means at least one more match follows, and a null cursor means there are none. Keep the same `where` and order when resuming; the limit can change. Each page is its own read, so later pages see current data rather than a snapshot.

### Ordering

Pass `orderBy` to sort by one field, ascending by default:

```ts
const page = await space.queryPage("todos", {
  where: { listID },
  orderBy: { field: "createdAt", direction: "desc" },
  limit: 25,
  cursor,
});
```

- **Order:** by the field's value, then by entity ID, both in the chosen direction. Values of different types sort null, false, true, numbers, then strings; strings and entity IDs compare as UTF-8 bytes, not by locale, which orders characters from U+E000 to U+FFFF after those beyond U+FFFF.
- **Records without a single value in the field are left out**, including ones holding an object or array.
- **Cursors are positions, not offsets:** a cursor holds the last record's sort value and ID, and the next page starts after them, so inserts and deletes between pages never cause skips or duplicates. A record whose own sort value changes while you page may be skipped or seen twice.
- **Cost:** a query is one SQL statement that reads the collection's records, so it costs about the same whatever the `where`, and a page asks SQLite for `limit + 1` rows. There are no indexes: at app scale a scan is cheap.

### Counts

`space.count("todos", { where })` counts the matching records without reading them, and `space.countBy("todos", field, { where })` counts them by one field's value, as a `Map` from value to count. Both take the same `where` as `query`, and nothing else:

```ts
const open = await space.count("todos", { where: { completed: false } });
const openByList = await space.countBy("todos", "listID", { where: { completed: false } });
openByList.get(listID) ?? 0;
```

Groups follow the same rules as conditions: null and a missing field are apart, and values of different types, such as `1`, `"1"` and `true`, never share a group. Records without a single value in the field, missing it or holding an object or array, count under `undefined`, so the counts always sum to `count` with the same `where`. A count costs what a query does, but reads no records into JavaScript.

## Increments

`space.increment("todos", id, { estimate: 2 })` adds to number fields of an existing record; a negative amount subtracts. An update sets a field, which two devices doing at once resolve by keeping the later one; increments made at once all count:

```ts
await space.transaction(async (tx) => {
  await tx.increment("assignments", groceries, { amountMilli: -20_000 });
  await tx.increment("assignments", eatingOut, { amountMilli: 20_000 });
});
```

- **Updates and increments order by the server.** An update to a field replaces it, increments before it included, and increments after it in the server's order add to it.
- **A missing field counts from zero.** One that holds something other than a number, as another app version may have written, is left as it is, and so is a sum too large for a number.
- **Amounts must be finite numbers** naming declared fields that hold numbers, as an update of those fields would be checked; the key field is refused. Adding zero changes nothing and records nothing. A missing record rejects, as for an update.
- **Floating-point sums can drift,** as they do in JavaScript, though every client computes the same drift. Integers, such as cents, add exactly up to `Number.MAX_SAFE_INTEGER`.
- **A transaction holding an increment syncs in payload format 2** (see [Encryption](#encryption)): a client that predates increments would skip it as invalid and hold different data from everyone else, so it stops at the format instead.

## Transactions and reactive reads

`space.transaction` commits several writes together. Calls are serialized; reads see earlier writes; a failure rolls everything back. A transaction whose changes would encode to more than 1 MiB, the most the relay accepts, rejects with a `RangeError` and changes nothing; keep large content, such as files, out of records. Inside the callback, await only `tx` operations: transactions run one at a time for every tab, so waiting on a network request or timer holds up all of them.

```ts
await space.transaction(async (tx) => {
  for (const todo of await tx.query("todos", { where: { completed: true } })) {
    await tx.delete("todos", todo.id);
  }
});
```

`space.read` reads several collections from one consistent snapshot, with only `get` and `query`. It is a transaction too, so it waits its turn behind writes.

`space.subscribe(callback)` calls back once per commit with the set of collections it changed. Pulls that change nothing visible, read-only transactions and rollbacks do not notify. Each commit is also announced on a `BroadcastChannel` named after the storage, so other handles on the same storage, such as other browser tabs, notify too. In-memory databases are independent.

`space.watch(read, onData, onError?)` keeps a `space.read` callback live: it delivers the result, then reruns after each commit to a collection the latest read used. Only the latest read delivers. It returns a function that stops watching. The React hook over it, `useQuery`, lives in [`@byearlybird/starling-react`](../../../starling-react/README.md) so the database has no React dependency.

## Sync

Every database exposes its side of sync, a `SyncPort`, as `db["~sync"]`; the tilde marks it as meant for sync code rather than apps. The server keeps a log per space, each a `SpaceObject` Durable Object in [the server's relay](../../../starling-server/src/relay/README.md), and the [sync client](#sync-client) connects the two.

- **Spaces:** each space has its own log, such as one per account. A database syncs with exactly one: the first sync binds it (`bindSpace`), and binding it to another space afterwards throws, since its cursor and device ID mean nothing elsewhere. A database that has never synced is bound to nothing, so data made before signing in joins whichever space it first syncs with. An app with several spaces opens a database for each.

- **Push:** a client sends its outbox in order as envelopes `{ mutationID, epoch, format, keyID, payload }`, one per local transaction. Mutation IDs increase per device, and the relay skips IDs it has already accepted, so retrying a push never duplicates a change. A payload may be up to 1 MiB in UTF-8.
- **Pull:** the client asks for entries after its cursor. Each entry adds `seq` and `deviceID`, and the response carries the log's highest `epoch`. The caller's own entries come back without payloads, since it still holds them in its outbox. Each item names its `kind`: `entry` or `own-entry`. A new device replays the whole log; there is no compaction yet ([sync-log](../../../../docs/decisions/sync-log.md)).
- **Mutations** inside a payload are `{ kind: "create", collection, entityID, value }`, `{ kind: "update", collection, entityID, value, unset? }`, `{ kind: "increment", collection, entityID, value }`, whose `value` maps fields to the finite numbers to add, or `{ kind: "delete", collection, entityID }`. Space, device and key IDs, log positions, mutation IDs and epochs are branded types from `@byearlybird/starling-protocol/ids`, so one cannot be passed for another ([code-conventions](../../../../docs/decisions/code-conventions.md)).
- **Apply:** pulled pages rebase atomically (see [below](#following-an-operation)). A transaction containing any invalid mutation is skipped whole. A payload in an unknown `format` stops the pull instead, so an older client never silently diverges.

## Encryption

Everything that syncs is encrypted end to end, and sync cannot start without the account's key ([encryption](../../../../docs/decisions/encryption.md)). A payload is a transaction's mutations, `{ mutations: [...] }`, encrypted just before pushing and decrypted just after pulling:

```ts
import { createAccountKey, unlockAccountKey } from "./space";

const { key, bundle } = await createAccountKey(passphrase, userID); // once per account; the server stores `bundle`
const unlocked = await unlockAccountKey(bundle, passphrase, userID); // on each other device
await space.startSync(unlocked, spaceID);
```

- **Keys:** an account key is a random AES-256-GCM key. `createAccountKey` wraps it with a key derived from the passphrase (PBKDF2-SHA-256, 600,000 iterations, a random salt) into a `KeyBundle` the server can store but not open; `unlockAccountKey` reverses it, rejecting with `WrongPassphraseError`. Both return the key as a non-extractable `CryptoKey`, which a device can keep in IndexedDB but never read back out. `changePassphrase` re-wraps the same key, so nothing synced changes. Passphrases need `MIN_PASSPHRASE_LENGTH` (12) characters, since anyone holding the bundle can guess offline.
- **Payloads** (format 1) are AES-GCM with a fresh 12-byte IV, sent as base64url of the IV then the ciphertext. A transaction holding an increment is sent as format 2, encrypted the same way, so a client from before increments stops rather than skipping it. The additional data is the payload's place in the log: its space, device, mutation ID, epoch, format and key ID. A payload moved anywhere else, or altered, decodes as invalid and is skipped like any invalid transaction. A payload under another key throws `UnknownKeyError`, and one in another format an error, stopping the pull, so data is never skipped for want of a key.
- **Size:** encryption grows a payload by a third, so a transaction can hold at most 786,404 bytes of mutations, to fit the relay's 1 MiB.

## The relay

`httpRelay({ url? })`, from `relay-http.ts`, speaks to the routes [the server's relay](../../../starling-server/src/relay/README.md) serves, sending the page's cookies. `openSpace` makes its sync calls through it. Responses are parsed with `@byearlybird/starling-protocol`, whose parsers return a `Result`; one that fails rejects with a `TypeError` saying why, and refusals reject with a `RelayError` carrying the status and the relay's message.

## Sync client

A space syncs in the background through the sync client in `sync-client.ts`, which is internal: `startSync()` starts it, and `stopSync()` and `close()` stop it.

```ts
await space.startSync(accountKey, spaceID); // rejects with a SpaceMismatchError for another space
space.status; // a SyncStatus, { kind: "stopped" } until started
const stop = space.onStatus(() => console.log(space.status.kind));
await space.syncNow(); // one attempt now, even during a retry delay
await space.hasPendingChanges(); // whether local changes still wait for the relay
```

- **One space per database.** `startSync(accountKey, spaceID)` syncs the space it is given; which space an account has, the server decides. The first start binds the database to that space, with no request, so sync starts offline too. A database bound to another space, such as another account's data left on the device, never syncs: `startSync` rejects with a `SpaceMismatchError` and `status` stays `stopped`, because a cursor in one space's log means nothing in another.
- **`syncNow()`** rejects until sync has started. It makes one attempt and settles with its result. It joins an attempt that has not begun; during one in progress, it waits for a follow-up that sends changes made before the call. Attempts never overlap.
- **Background sync** follows local commits, the change feed and polling until it stops or the space closes, which cancels attempts in progress. `status.kind` is `stopped`, `syncing`, `idle`, `retrying` (with the error) or `update-required`.
- **One tab syncs.** Tabs of one browser share storage, so each started client asks for a Web Lock named after the storage. The holder leads, syncing other tabs' commits too, which reach it through the database's cross-tab notifications. The others follow: their `status` mirrors the leader's over a `BroadcastChannel`, whose messages are told apart by `kind` and parsed on arrival, so unknown ones are ignored; tabs on code from before a change to that format must reload. When the leader stops or closes, the browser hands the lock on. A leader that needs an app update resigns so a newer tab can lead. Without `navigator.locks` every client leads.
- **Transports only move requests:** `push`, `pull`, an optional `events` change feed, whose messages say the log has a new head. A `Relay` is a transport; `httpRelay` speaks to the routes and WebSocket that the server's `createServer` serves. The client checks every result and enforces the deadline itself, so a transport cannot corrupt local state or stall sync.
- **Timing:** each request of an attempt has a 15-second deadline (`timeoutMs`) covering it, its body read and the local reads before it, so an attempt catching up on a long log keeps going while each page arrives in time. Once applying a pulled page starts, it finishes its atomic commit. Failures retry with jittered exponential delays capped near a minute; local changes and polls respect a scheduled retry. With the change feed connected, clients poll every 60 seconds as a fallback; otherwise every 5.
- **Update required:** once the log needs a newer epoch, background sync stops, restarting does not clear it, and `syncNow()` rejects without a request. The app shows a reload notice.

## Internals

| File                     | Responsibility                                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `database.ts`            | Collection definitions and handles, and the engine under them: initialization, shutdown, transactions, writes, and subscriptions |
| `schema.ts`              | `s`, the schema constructors; checking a value against a schema, as a Standard Schema; and `SchemaError`                         |
| `state.ts`               | Mutations and the merge rule, validation, persisted entities, the outbox, and sync metadata                                      |
| `query.ts`               | Parsing `where` and cursors, running a query's SQL, and document assembly                                                        |
| `sql.ts`                 | The engine's tables, and compiling a query to SQL with its keyset continuation                                                   |
| `storage.ts`             | `StorageDescriptor`, canonical serialization, and the transaction queue                                                          |
| `storage-sqlite.ts`      | `sqliteStorage` and `memoryStorage`                                                                                              |
| `storage-bun.ts`         | `bunStorage`, for Bun                                                                                                            |
| `storage-conformance.ts` | `testStorage`: tests of what the engine needs from a descriptor                                                                  |
| `sync.ts`                | Envelopes, and decoding and rebasing pulled entries                                                                              |
| `encryption.ts`          | Account keys wrapped with a passphrase, encrypting and decrypting payloads                                                       |
| `watch.ts`               | `db.watch`: rerunning reads after commits                                                                                        |
| `space.ts`               | `openSpace`: storage, database and sync client for one space                                                                     |
| `sync-client.ts`         | The sync loop: attempts, pushing and pulling, retries, background triggers                                                       |
| `leader.ts`              | Electing one syncing client per shared storage with Web Locks, and sharing its status over a `BroadcastChannel`                  |
| `abortable.ts`           | `abortable`: settling a promise early once its signal aborts                                                                     |
| `retry.ts`               | `retryDelayMs`: the jittered exponential delay sync waits before retrying                                                        |
| `http.ts`                | Requests to the server's routes below `relay/`, which sign-in and keys share, and the `RelayError` their refusals reject with    |
| `relay-http.ts`          | `httpRelay` and `httpTransport`: sync and change feed calls over HTTP and WebSocket                                              |

### Tables

| Table       | Columns                             | Holds                                                                                                                                                                                                              |
| ----------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `records`   | `collection`, `id`, `value`         | The visible document of each live entity, as canonical JSON                                                                                                                                                        |
| `deleted`   | `collection`, `id`                  | Each permanently retired entity ID                                                                                                                                                                                 |
| `confirmed` | `collection`, `id`, `value`         | The server-confirmed value of an entity with pending mutations: SQL NULL while the server does not know the entity yet, `'null'` once deleted, otherwise its JSON                                                  |
| `outbox`    | `mutation_id`, `epoch`, `mutations` | One local transaction the server has not acknowledged, and the epoch of the handle that made it                                                                                                                    |
| `meta`      | `key`, `value`                      | The row `sync`: `{ spaceID, deviceID, nextMutationID, cursor }`, the server space this client syncs with (null before its first sync), its identity there, its next mutation ID, and the last log position applied |

Live and deleted records are separate tables, so queries read live documents directly. Visible state is confirmed state with pending local mutations applied on top; entities without pending mutations need no separate confirmed copy. The tables are `STRICT` and have no indexes beyond their primary keys.

### Following an operation

- **Write:** a transaction opens one storage write transaction and runs its operations one at a time. Each operation validates and copies its input, fills an insert's defaults and checks it against the collection's schema, reads the visible entity, checks the fields a patch changes against the variant of the record it makes, writes the next visible value, and records a mutation. Updates record only fields that change; an update that changes nothing writes nothing. The first pending mutation of an entity saves its confirmed value. At the end, the transaction's mutations become one outbox entry, and affected collections notify after commit.
- **Read:** a read parses the filter and cursor and compiles them to one `SELECT` over `records` (`sql.ts`): conditions read fields with `json_extract` and `json_type`, a sort orders by the field's type rank, value and ID, and a cursor adds a keyset condition after its position. It asks for `limit + 1` rows, so a cursor comes back only when another match follows.
- **Sync:** pushing encodes each outbox transaction into one envelope. Decoding a pulled page cuts it before the first entry from a newer epoch. Applying the page is one write transaction: our own transactions in it leave the outbox, each affected entity's confirmed value advances through the incoming mutations, its remaining pending mutations replay on top to give the visible value. The affected entities are read in one statement, over a JSON list of them.
- **Open:** opening creates the tables if absent; empty storage gets sync metadata with a new device ID, and later opens reuse it.

Tests run on SQLite in memory. `test-utils.ts` shares setup, inspection and mutation fixtures across the tests; `sql.test.ts` checks the compiled SQL against the same rules written out in JavaScript, for values of every type. Sync tests use a real relay: `@byearlybird/starling-server/test-utils` runs the relay's test Worker in local workerd with `createTestHarness()`; `sync.test.ts` calls its relay objects directly, and `http-transport.test.ts` syncs over HTTP with `testSyncURL()`.

## Requirements

### Database (`database.ts`)

- Clients can read and write while offline, and local edits are visible immediately
- Local edits are recorded so they can be shared later, and are kept until the server confirms them
- Clients apply changes from the server in the server's order, so every client reaches the same data
- Concurrent edits to different fields of one record all survive; for the same field, the later edit in server order wins
- Number fields can be incremented, and concurrent increments to one field all count; an increment names only declared number fields, and adding zero records nothing
- Local edits that the server has not confirmed yet stay visible on top of confirmed changes
- Creating an existing record or updating a missing one is rejected; deleting an absent one is safe
- Data can be queried in a way that is memory efficient
- Callers can retrieve a record by its collection and entity key without searching unrelated records
- Apps declare their collections in one schema: each collection's record type and the field that identifies its records
- Collections are named by string in every read and write, and the types follow the name: undeclared names do not compile and reject at runtime, and records are typed by their collection
- A record is written whole with its key, and the key cannot change afterwards; reads return records with their key, even when synced without it
- Record lookups inside a transaction reflect its earlier writes, and a transaction cannot be used after it completes
- Reads across several collections can see one consistent snapshot
- Subscribers hear once per committed change, with the collections it changed, made through any handle on the same stored data, including other browser tabs; failed operations and operations that change nothing do not notify
- A failing subscriber does not block other subscribers or fail the write that notified it
- Conflict resolution does not require synchronized clocks
- Delayed updates do not resurrect deleted records
- Deleted IDs cannot be reused within their collection
- Contents of deleted records are removed while their deletion is retained
- Local transactions and incoming changes are applied atomically, and other clients receive each local transaction whole
- A transaction too large for the relay to accept is rejected when it is made, so it never blocks sync
- Records are stored in SQLite: a file shared by every tab in the browser, or memory in tests; apps choose which with a storage descriptor
- Persistent storage retains data, pending edits and synchronization progress across restarts
- Storage holding other data is rejected without changing it

### Schema (`schema.ts`)

- A collection's record type comes from its schema, so declaring a collection takes one call, and a record's shape is written in one place
- Local writes are checked against the schema: an insert whole, and a patch in the fields it names, as written, against the variant of the record it leaves as the app reads it, or whole when it changes the variant; a write that does not fit changes nothing and says which fields fail and why
- Changes pulled from the log are applied unchecked, so clients on different app versions reach the same data
- Records may hold fields the schema does not declare, which writes leave alone
- A field set to undefined is absent in an insert, at any depth the schema declares, and refused at the top of a patch, by name, rather than failing as data JSON cannot hold
- Schemas never change a value, so what is stored is what was written; an insert's absent defaulted fields are filled before it is checked, so IDs, timestamps and starting values need no caller
- Every schema is a Standard Schema, so forms and routers validate with the one the collection declares, and fill its defaults as an insert does
- The database does not depend on any validation library

### State (`state.ts`)

- A record changes through creation, updates to some of its fields, increments to some of its number fields, or deletion
- Applying the same changes in the same order always produces the same result
- Updates change only the fields they name, so concurrent edits to different fields all survive
- Updates can remove fields; a removed field is missing, and a later update can set it again
- When changes set the same field, the later one in order wins
- Increments add to a field: one counts a missing field from zero, and leaves a field without a number, or a sum too large for one, unchanged
- Deletion permanently retires a record ID within its collection
- Changes ordered after a deletion cannot restore or reuse the deleted ID
- Creating an ID that already exists, or updating a record that does not exist, has no effect
- Deleted records retain only the information that they were deleted
- Missing fields remain distinct from fields containing null
- Invalid changes are recognized so every client can skip them the same way: `parseMutation` returns a `Result`, and a transaction with any change that fails to parse is skipped whole

### Queries (`query.ts`)

- Records can be filtered using combined equality and range conditions
- Records can be filtered by whether an array field holds a value, and by whether a text field contains some text regardless of case
- Filters are plain data, and one the database cannot read rejects rather than matching more records than asked
- Queries return application data in a predictable order
- Callers can retrieve a record by its entity key without searching unrelated records
- Keyed lookups return no record for missing or deleted entities
- Keyed state reads tell live, deleted and never-seen entities apart
- Deleted records are excluded from results
- Enumerating visible records does not examine deleted entities
- Missing fields remain distinct from fields containing null when filtering
- Queries can limit result size while using memory efficiently
- Paged queries can be continued without skips or duplicates when the data is unchanged, and return a continuation only when another match follows
- Each read returns consistent data, while later pages can reflect subsequent changes
- Invalid queries and incompatible continuations are rejected
- Results can be sorted by one field, ascending or descending, with ties in entity-key order; records without a single value in that field are excluded
- Sorted results can be paged by position, so changes between pages never cause skips or duplicates of unchanged records
- Filters and sorts run in SQLite, so a query reads at most one row past its page; filters and sorts on the key field see the entity ID
- Matching records can be counted, in total or by one field's value, in SQLite without reading them; groups keep null, missing and differently typed values apart, and sum to the total

### Storage (`storage*.ts`, `sql.ts`)

- Records live in SQLite, opened through a storage descriptor that does no I/O until opened, so it can open again
- Writes within a transaction either all succeed or leave stored data unchanged, and transactions run one at a time
- Text, numbers, bigints, null and binary values round-trip, and `unicode_lower` lowers text beyond ASCII
- Persistent storage retains data across restarts and is shared by every tab, while in-memory databases stay isolated
- Storage that other handles can open names itself, so handles can tell each other about changes
- Deleting storage empties it for every handle, so signing out removes the records from every tab
- Record IDs and collection names are well-formed Unicode, since SQLite's text is UTF-8

### Sync (`sync.ts`)

- A server decides the single order of all changes, and clients apply that order
- Clients send their local changes in the order they were made, and can resend them safely
- Clients receive changes they have not seen yet, in order, from any point they have reached
- Every client that has applied the same changes holds the same confirmed data
- Unconfirmed local changes are reapplied on top of newly received changes, and are dropped once the server confirms them
- Each local transaction travels and applies as one unit: other clients never see part of it
- Concurrent edits to different fields survive; for the same field, the later change in server order wins, and increments ordered after it add to it
- A transaction holding a change older clients would skip as invalid travels in a newer payload format, which they stop at instead
- Updates can remove fields, and the removal synchronizes like any other field change
- Deletion wins over concurrent and later updates, and deleted IDs are never reused
- Invalid changes are skipped the same way on every client, together with the rest of their transaction
- Changes in a format a client does not understand stop synchronization instead of being skipped
- Change contents are encrypted just before sending and decrypted just after receiving; nothing syncs unencrypted
- What a client receives must continue from where it is, so the server cannot make it apply anything twice

### Encryption (`encryption.ts`)

- Change contents can be encrypted end to end, so the server stores only ciphertext
- An account's key is stored on the server only wrapped with a key derived from the user's passphrase, and unlocks only with that passphrase, for that account
- Unlocked keys cannot be read out of the device that holds them
- Users can change their passphrase without changing their key or anything encrypted with it
- An encrypted change decrypts only in the space, device, position and epoch it was made for; one moved or altered is skipped as invalid
- Changes encrypted with a key a client does not hold stop synchronization instead of being skipped
- Short passphrases are refused
- A transaction that a database accepts fits the relay's limit once encrypted
- A client can catch up from any point it reached, however long ago, and keeps its unconfirmed local changes
- Receiving changes is atomic, and progress persists across restarts
- Clients with incompatible synchronization behavior are rejected
- Each change records the schema compatibility epoch of the client that made it
- Once the log holds changes from a newer epoch, clients on an earlier epoch apply everything before them, then stop synchronizing until they update; their local reads and writes keep working and their changes stay pending
- Changes from earlier epochs remain readable by later clients
- Each pending local change records the epoch of the client that made it; a client never sends changes made on a newer epoch, such as by a newer version open in another tab, and stops before them until it updates. Pending changes from earlier epochs are sent on the sending client's epoch

### Spaces (`space.ts`, `relay-http.ts`)

- A space works on this device alone until `startSync` names the space it syncs with, which binds its storage to that space and syncs in the background until `stopSync` or close; storage bound to another space is refused
- What a space holds before its first sync joins the space it first syncs with
- Apps can tell whether a space holds changes the relay has not confirmed
- A space syncs only once given the account's key
- Collections are named by string, and unknown names do not compile
- Relay responses are parsed on arrival, and refusals carry the relay's message

### Sync client (`sync-client.ts`, `leader.ts`)

- Local and remote changes synchronize automatically once synchronization is started for a database
- A database syncs with one server space, bound on its first synchronization; synchronizing it with another space fails without contacting the server
- Apps can see whether synchronization is stopped, in progress, caught up, retrying after a failure, refused for writing, refused entirely, or waiting for an app update
- Synchronization can be stopped and started again; while one is running, starting another for it is refused
- Apps can request one synchronization attempt on demand, without background synchronization and even during a retry delay, and learn whether it succeeded
- Attempts for one client never overlap; an on-demand request joins an attempt that has not begun, or otherwise waits for one that sends changes made before the request
- Clients send their pending changes to the server and receive changes from other clients
- Connection failures do not prevent local changes
- Synchronization can recover after a connection failure
- The server can announce new changes so clients synchronize promptly, with polling as a fallback
- Synchronization needs the account's key, which encrypts what it sends and decrypts what it receives
- Stalled requests and response bodies cannot prevent later synchronization attempts indefinitely
- Failed attempts retry with increasing, bounded delays that spread retries between clients
- Local changes and regular polling do not bypass a scheduled retry delay
- Changes made during synchronization are sent by a subsequent attempt
- Invalid server responses are rejected, whatever transport carried them
- Synchronization runs over any transport that can push changes and pull the log; a change feed is optional
- When the server holds changes from a newer schema epoch, synchronization applies what this client can read, then stops without retrying, including after a restart, and reports that the app must update
- Stopping synchronization prevents further exchanges and application of pending responses
- Stopping synchronization cancels scheduled retries and releases pending network work
- Of all clients on one shared storage, such as tabs of one browser, only one synchronizes in the background, including changes the others make; when it stops or closes, another takes over
- Clients that are not synchronizing show the synchronizing client's status
- A synchronizing client that needs an app update hands over to another client, and clients on an earlier epoch than the synchronizing one report that they must update

### Watch (`watch.ts`)

- Applications can watch any read across one or more collections and receive each result or error
- Watched results refresh after committed changes to any collection the latest read used, and not after changes to others
- A change that lands while a read runs is not missed
- Results from outdated reads do not replace the latest requested results
- Later successful reads recover from earlier errors
- Stopping a watch prevents further updates to the caller
- Errors in a watch listener do not disrupt committed database changes
- Watching can be used independently of a UI framework
