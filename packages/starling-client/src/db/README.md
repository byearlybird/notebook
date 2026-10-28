# Database

A local-first database: apps read and write locally, even offline, and sync through a server that puts every change in one order. The same engine runs on IndexedDB or in memory.

It lives in this folder of [`@byearlybird/starling-client`](../../README.md), which re-exports what apps use from it and adds sign-in and key handling around `openSpace`. This README is the guide to the database itself; its examples import from this folder's modules, such as `./space`.

## Model

Each client records local edits as small **mutations**: create a record, update some of its fields, or delete it. Edits apply locally at once and wait in an outbox, grouped by the transaction that made them. The server appends every transaction to **one ordered log**, and that order is the only source of truth for conflicts: clients pull the log and apply it in order with the same deterministic rule, so they all reach the same data. Unconfirmed local mutations are replayed on top of whatever the client has pulled, so local edits stay visible until the server confirms them. There are no versions or clocks.

- **Updates merge per field.** When two clients edit different fields of a record concurrently, both edits survive; for the same field, the one later in server order wins. JSON null remains a value. The protocol can also remove a field; the database API does not expose that yet. Fields that must agree belong in one field, and values derived from other fields, such as a slug from a title, should be computed on read: a merge can leave a stored one stale.
- **Transactions travel whole.** Every local transaction is one log entry, so other clients apply all of it or, if any of its mutations is invalid, none of it.
- **Deletion permanently retires an entity ID within its collection.** Updates ordered after a deletion are ignored, inserting a deleted ID again rejects, and a replacement record must use a new ID. Deleted IDs are retained locally and the relay keeps the whole log, so deletion keeps winning after any amount of offline time.
- **The server never reads change contents.** Every payload is encrypted end to end with the account's key; there is no plaintext mode. The server stores, orders and returns ciphertext, using only envelope metadata. Validation and merging happen on clients, which skip invalid mutations the same way.

## Getting started

```ts
import { collection, openSpace, s } from "./space";
import { httpRelay } from "./relay-http";
import { indexedDBStorage } from "./storage-indexeddb";

const collections = {
  notes: collection({ schema: s.object({ id: s.string(), title: s.string() }), key: "id" }),
};

const relay = httpRelay(); // /relay/ on the page's origin unless given a URL
const space = await openSpace({ relay, storage: indexedDBStorage({ name: "notes" }), collections });
await space.insert("notes", { id: "first", title: "Hello" }); // works offline and signed out
await space.startSync(accountKey, spaceID); // once the user has signed in
await space.close();
```

A **space** is one log and one local database ([accounts-and-spaces](../../../../docs/decisions/accounts-and-spaces.md)). `openSpace` opens the storage and rejects if it cannot open or holds other data. Sync waits for `startSync()`, so the app decides when, such as once the user signs in; what the space already holds, such as notes made before signing in, syncs then. `stopSync()` stops it again, such as on signing out. The caller names the space: the server gives each account its own, and `openClient` syncs the one the session names.

Storage descriptors are synchronous and do no I/O; import each from its own module. `indexedDBStorage({ name })` persists, and `memoryStorage()` gives an isolated store each time it opens. A custom adapter is any `{ open(): Promise<StorageAdapter> }`. A space owns the adapter it opened. Closing stops sync, drains accepted work and rejects new calls.

## Declaring collections

`openSpace` takes one `collection(...)` per collection, keyed by name. The space's `insert`, `update`, `delete`, `get` and `query` name their collection first, as in `space.insert("notes", …)` above, and the types follow from it: only declared names compile, and records and patches have that collection's type. Names beginning with `~` are reserved for the database's own data.

- **`schema` describes the record with `s`:** `s.object({ id: s.string(), done: s.boolean() })`, or `s.union("kind", { … })` of such objects, told apart by a tag field. The record type is `Infer<typeof schema>`, so the schema is the one place a record's shape is written, field comments included; `Input<typeof schema>` is what an insert takes, with defaulted fields optional. The constructors: `s.string()` (with a type parameter for a branded string, which only the brand's own parser checks), `s.number()` (finite), `s.boolean()`, `s.null()`, `s.enum([...])` of strings, `s.nullable(x)`, `s.optional(x)` for a field that may be absent, `s.default(x, create)` for a field an insert may leave out, filled with what `create()` returns before the record is checked and stored, and required once filled, as in `s.default(s.string(), () => new Date().toISOString())` or `s.default(s.boolean(), () => false)`, `s.array(x)`, `s.record(x)` for any string keys, `s.json()` for any JSON value, `s.file()` for a `FileRef`, `s.object({ … })`, whose `fields` can be spread into another, and `s.union(tag, variants)`, whose `variants` can too. `s.optional` and `s.default` are only for an object's fields: `s.nullable`, `s.array` and `s.record` refuse them. Objects are plain objects, as JSON holds them; a class instance is refused rather than stored without its prototype.
- **Local writes are checked against the schema; nothing else is** ([schema-validation](../../../../docs/decisions/schema-validation.md)). An insert's absent defaulted fields are filled first, then it must fit whole; the key field may be one of them. A field set to `undefined` is absent in an insert, at any depth the schema declares, as JSON has none (inside an `s.json()` value it is refused, as any value JSON cannot hold); a patch refuses one with a `SchemaError` naming it, since it could mean unchanged or cleared, and a patch cannot clear a field. A patch may name only declared fields. Each field a patch names is checked as written against that field as the record's variant declares it, or, for a variant this client does not know, as some variant does: not through `upgrade`, which could hide a bad value by repairing it, and with nested defaulted fields required, since a patch never fills. Fields it does not name are not checked, so a record that fails elsewhere, such as a newer version's variant or a damaged value, stays editable and cannot poison a transaction that touches it. The record it makes, read through `upgrade`, decides the variant, and a patch naming a union's tag must leave a whole record that fits the new variant: a field alone cannot tell whether it fits the other fields it joins, as `{ kind: "task" }` on a note whose `status` is null. A write that does not fit rejects with a `SchemaError`, whose `issues` say which fields fail and why, and writes nothing. `SchemaError` is thrown, not returned as a `Result`: a form checks user input with `~standard` first, which returns its issues, so a write that does not fit is a bug in the app. Pulled changes are applied unchecked, since a client on a newer app version writes shapes an older one's schema does not know, and every client must apply the same log; reads are unchecked too, and see records as stored, through `upgrade`. So a record may hold fields the schema does not declare, which writes leave alone. A schema never changes a value, and an insert fills only absent defaulted fields, so what is stored is what was written and per-field merging holds. That is why validators from outside, such as Zod, are not accepted as a collection's schema: their `validate` may change a present value, and the database cannot read their fields to check a patch or fill an insert.
- **Every schema is a [Standard Schema](https://standardschema.dev)**, through its `~standard` property, so a form library or router validates input with the schema the collection was declared with, before the write. Validating fills absent defaulted fields, as an insert does and as Zod's `.default()` does, so its output is the record type and its input `Input<typeof schema>`; an insert is this same validation. A form for some of a record's fields builds its schema from the collection's, as in `s.object({ title: todo.fields.title })`, rather than validating with the whole one.
- **`key` names the string field that identifies a record.** `insert(collection, record)` stores the record under the ID in that field, which must be a non-empty string, and resolves to the record as stored, so an ID the schema defaults, such as `s.default(s.string<TodoID>(), newTodoID)`, can be used next; `update`, `delete` and `get` take the ID after the collection. Patches cannot hold the key field, so a record's ID never changes. Reads always return the key field holding the record's ID, even for records synced without it.
- **`indexes` and `upgrade`** are covered below. Both are type-checked against the record type.

## Evolving the schema

Values must be JSON. When a type changes, describe how older records become the current shape with an `upgrade` function per collection:

```ts
const todo = s.object({
  id: s.default(s.string<TodoID>(), newTodoID),
  title: s.string(),
  done: s.boolean(),
  priority: s.enum(["low", "high"]),
});
type Todo = Infer<typeof todo>;

const space = await openSpace({
  storage,
  epoch: 2, // raised for the rename below
  collections: {
    todos: collection({
      schema: todo,
      key: "id",
      upgrade: (stored) =>
        ({
          priority: "low", // added in a later release; older records have none
          ...stored,
          title: (stored.title ?? stored.name) as string, // renamed from `name`
        }) as Todo,
    }),
  },
});
```

- **Upgrades run on read, never on stored data.** `get`, `query` (filters and projections included) and reads inside transactions return the upgraded record. Storage keeps exactly what was synchronized, so no device rewrites shared data, and every device computes the same result from the same log.
- **Defaults fill inserts only.** Reads never call `create`, since every read would make another value, so a field added to a collection later is absent from its older records until the upgrade fills it, as `priority` above.
- **An upgrade must be pure and idempotent.** A record can hold fields written by several app versions at once, so it must accept any mix of older shapes and its own output.
- **Writes compare against stored data.** An update sends the fields that differ from what is stored, so writing a value the upgrade only derived stores it.
- **Writes see the record through the upgrade.** It decides a patched record's variant, and the rest of the record when a patch changes the variant; the patch's own values are checked as written. A record of an older shape stays writable without an upgrade, unless a patch changes its variant; an upgrade that throws fails a write to a union's record, as it fails reads of it.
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

Missing fields never match, including `ne`. Equality distinguishes null from missing. Range comparisons require values of the same type, string or number. Records hold their key field and nothing else from the database.

To read in pages, `space.queryPage` takes the same options plus a required `limit`, and returns `{ data, cursor }`. Pass the returned cursor to continue:

```ts
let cursor: QueryCursor | null = null;
do {
  const page = await space.queryPage("todos", {
    limit: 25,
    where,
    fields: ["id", "title"],
    cursor,
  });
  renderPage(page.data);
  cursor = page.cursor;
} while (cursor);
```

A cursor means at least one more match follows, and a null cursor means there are none. Keep the same `where`, order and fields when resuming; the limit can change. Omit `fields` to read whole records. Each page is its own read, so later pages see current data rather than a snapshot.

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

- **Order:** by the field's value, then by entity ID, both in the chosen direction. Values of different types sort null, false, true, numbers, then strings; strings compare by UTF-16 code unit, not by locale.
- **Records without a single value in the field are left out**, including ones holding an object or array.
- **Cursors are positions, not offsets,** so inserts and deletes between pages never cause skips or duplicates. A record whose own sort value changes while you page may be skipped or seen twice.
- **Cost depends on indexes; results never do.** When an index's fields are the query's equality fields followed by the sort field, such as `["listID", "createdAt"]` above, pages come straight from the index. Otherwise each page reads every match while keeping only `limit` of them in memory. See [bench/results.md](../../bench/results.md) for measurements.

## Indexes

Declare indexes for fields your queries test for equality, when a value matches a small share of a collection. Each entry is a field, or a list of fields for a compound index:

```ts
collection({ schema: todo, key: "id", indexes: ["listID", ["listID", "completed"]] });

await space.query("todos", { where: { listID: id } }); // uses "listID"
await space.query("todos", { where: { listID: id, completed: false } }); // uses the compound index
await space.query("todos", { where: { completed: false } }); // no matching index: scans
```

- **Index selective fields only.** An index reads each matching record with its own lookup, while a scan reads records in bulk, so an index matching half a collection is slower than a scan. A flag like `completed` alone is usually better scanned; combine it with a selective field instead. Each index also adds writes.
- **Indexes change what a query costs, never what it returns.** An unsorted query uses an index when its `where` is one object that gives every indexed field a value to equal; an array of objects always scans. With several candidates, the one with the most fields wins. Every candidate still passes through the whole `where`, and results stay in entity-ID order with the same cursors.
- **Indexes also serve sorting:** see [Ordering](#ordering).
- **Only fields that hold one string, number, boolean or null are indexed.** A record is in an index when every indexed field holds such a value. Index keys contain the whole value, so index short values, not long text.
- **Indexes hold upgraded records,** so filters on fields an `upgrade` derives can use them. A record whose upgrade throws is left out of indexes rather than blocking writes or sync.
- **Each device keeps its own.** Index entries are local, kept current in the same transaction as every write and pulled change. They never travel, so adding or dropping one needs no epoch.
- **Changes rebuild automatically.** Opening a database with different index declarations, or a different `upgrade` source or key field for an indexed collection, rebuilds every index. If two tabs run different declarations, each write rebuilds for the writer's version, and the other version scans until its own next write. An upgrade that reads values from outside its own source text must change for its indexes to rebuild.

## Transactions and reactive reads

`space.transaction` commits several writes together. Calls are serialized; reads see earlier writes; a failure rolls everything back. A transaction whose changes would encode to more than 1 MiB, the most the relay accepts, rejects with a `RangeError` and changes nothing; keep large content out of records, and store files with [`space.files`](#files). Inside the callback, await only `tx` operations: IndexedDB may close the transaction while waiting for a network request or timer.

```ts
await space.transaction(async (tx) => {
  for (const todo of await tx.query("todos", { where: { completed: true } })) {
    await tx.delete("todos", todo.id);
  }
});
```

`space.read` reads several collections from one consistent snapshot, with only `get` and `query`, and does not wait behind writes.

`space.subscribe(callback)` calls back once per commit with the set of collections it changed. Pulls that change nothing visible, read-only transactions and rollbacks do not notify. Each commit is also announced on a `BroadcastChannel` named after the storage, so other handles on the same storage, such as other browser tabs, notify too. In-memory stores are independent.

`space.watch(read, onData, onError?)` keeps a `space.read` callback live: it delivers the result, then reruns after each commit to a collection the latest read used. Only the latest read delivers. It returns a function that stops watching. The React hook over it, `useQuery`, lives in [`@byearlybird/starling-react`](../../../starling-react/README.md) so the database has no React dependency.

## Sync

Every database exposes its side of sync, a `SyncPort`, as `db["~sync"]`; the tilde marks it as meant for sync code rather than apps. The server keeps a log per space, each a `SpaceObject` Durable Object in [the server's relay](../../../starling-server/src/relay/README.md), and the [sync client](#sync-client) connects the two.

- **Spaces:** each space has its own log, such as one per account. A database syncs with exactly one: the first sync binds it (`bindSpace`), and binding it to another space afterwards throws, since its cursor and device ID mean nothing elsewhere. A database that has never synced is bound to nothing, so data made before signing in joins whichever space it first syncs with. An app with several spaces opens a database for each.

- **Push:** a client sends its outbox in order as envelopes `{ mutationID, epoch, format, keyID, payload }`, one per local transaction. Mutation IDs increase per device, and the relay skips IDs it has already accepted, so retrying a push never duplicates a change. A payload may be up to 1 MiB in UTF-8.
- **Pull:** the client asks for entries after its cursor. Each entry adds `seq` and `deviceID`, and the response carries the log's highest `epoch`. The caller's own entries come back without payloads, since it still holds them in its outbox. Each item names its `kind`: `entry`, `own-entry` or `segment`.
- **Mutations** inside a payload are `{ kind: "create", collection, entityID, value }`, `{ kind: "update", collection, entityID, value, unset? }` or `{ kind: "delete", collection, entityID }`. Space, device, key and blob IDs, log positions, mutation IDs and epochs are branded types from `@byearlybird/starling-protocol/ids`, so one cannot be passed for another ([code-conventions](../../../../docs/decisions/code-conventions.md)).
- **Apply:** pulled pages rebase atomically (see [below](#following-an-operation)). A transaction containing any invalid mutation is skipped whole. A payload in an unknown `format` stops the pull instead, so an older client never silently diverges.
- **Compaction** ([compaction](../../../../docs/decisions/compaction.md)): the relay cannot read payloads, so clients fold the log for it. A _segment_ replaces a stretch of entries with, for each record, at most three mutations with the same effect: a deletion; or the updates before the first creation, that creation, and the updates after it. A pull returns segments' parts, then entries; each part holds whole records in order and applies on its own, so the cursor can rest partway through a segment, and the last part acknowledges the caller's own mutations it holds. A device whose position is inside a segment's range gets the whole segment and applies it over its data: clients update only records they can see, so no update precedes its record's first creation, and applying the fold again gives the same result. The relay holds compaction back for devices that pulled within its retention period, so they catch up from entries instead of large segments.

## Encryption

Everything that syncs is encrypted end to end, and sync cannot start without the account's key ([encryption](../../../../docs/decisions/encryption.md)). A payload is a transaction's mutations, `{ mutations: [...] }`, encrypted just before pushing and decrypted just after pulling:

```ts
import { createAccountKey, unlockAccountKey } from "./space";

const { key, bundle } = await createAccountKey(passphrase, userID); // once per account; the server stores `bundle`
const unlocked = await unlockAccountKey(bundle, passphrase, userID); // on each other device
await space.startSync(unlocked, spaceID);
```

- **Keys:** an account key is a random AES-256-GCM key. `createAccountKey` wraps it with a key derived from the passphrase (PBKDF2-SHA-256, 600,000 iterations, a random salt) into a `KeyBundle` the server can store but not open; `unlockAccountKey` reverses it, rejecting with `WrongPassphraseError`. Both return the key as a non-extractable `CryptoKey`, which a device can keep in IndexedDB but never read back out. `changePassphrase` re-wraps the same key, so nothing synced changes. Passphrases need `MIN_PASSPHRASE_LENGTH` (12) characters, since anyone holding the bundle can guess offline.
- **Segments** encrypt each part like a payload, with additional data naming its space, the range it replaced, its epoch, its key ID, its index and whether it is the last.
- **Payloads** (format 1) are AES-GCM with a fresh 12-byte IV, sent as base64url of the IV then the ciphertext. The additional data is the payload's place in the log: its space, device, mutation ID, epoch and key ID. A payload moved anywhere else, or altered, decodes as invalid and is skipped like any invalid transaction. A payload under another key throws `UnknownKeyError`, and one in another format an error, stopping the pull, so data is never skipped for want of a key.
- **Size:** encryption grows a payload by a third, so a transaction can hold at most 786,404 bytes of mutations, to fit the relay's 1 MiB.

## Files

Records hold JSON, at most 786,404 bytes a transaction, so files travel apart from them ([encrypted-files](../../../../docs/decisions/encrypted-files.md)). `space.files.put` keeps a file on the device and returns a `FileRef`; store the reference in a record like any other value, and read the file back with `space.files.get` on any device:

```ts
import { indexedDBBlobs } from "./blobs-indexeddb";

const space = await openSpace({
  storage,
  relay,
  collections,
  blobs: indexedDBBlobs({ name: "notes:files" }),
});
const file = await space.files.put(input.files[0]); // works offline and signed out
await space.insert("notes", { id, title: "Receipt", file });
const blob = await space.files.get(note.file); // from this device, or downloaded and decrypted
const range = space.files.stream(note.file, { start, end }); // only the chunks it falls in
const stop = space.files.watch(note.file, (status) => render(status.kind));
```

- **Keys:** each file has its own random AES-256-GCM key, kept in its `FileRef` with a random blob ID, its size, media type and chunk size. The reference is in a record, so the account key encrypts it wherever the record syncs, and changing the passphrase changes nothing about files.
- **Encryption:** a file is split into 64 KiB chunks, each sealed with AES-GCM under the file's key. A key seals exactly one file, so a chunk's nonce is its index; the additional data marks the last chunk, so chunks cannot be reordered or the file cut short. The blob is the sealed chunks in order, 16 bytes larger per chunk, so a range of the file is a range of the blob. A blob that was altered rejects with `FileIntegrityError`.
- **Uploads** wait in the blob store and start once sync runs; the record that names a file syncs at once without waiting. The leading tab uploads each file in one request, or in 8 MiB parts it resumes after a failure. A file the relay refuses, for its own size or the space's quota, waits until sync restarts, with a `FileRefusedError` as its status error. The uploader reads a `FileTransport`'s outcomes by `kind` — `complete`, `reserved`, `multipart` or `refused`, `uploaded` or `gone` — so nothing in it depends on HTTP; `httpRelay` maps the relay's statuses to them. A queued file that no record names 10 minutes after it was put, such as one replaced before it uploaded, is dropped unsent. Adding files needs `blobs`: an upload kept only in memory would be lost with the page while its record had already synced. Until a file reaches the relay, `hasPendingChanges()` is true, even once every record has synced, so apps that delete local data on signing out keep it. Without a relay that stores files (`httpRelay` without `syncFiles`), nothing uploads: files stay on this device as `ready`, and keep `hasPendingChanges()` true, since they are nowhere else.
- **Status:** `files.status` and `files.watch` report a `FileStatus` whose `kind` is `uploading` (with bytes uploaded, and the last error in the uploading tab), `ready` (here and on the relay), `remote` (on the relay; `get` downloads it), `pending` (on neither yet, such as while another device uploads it) or `offline` (the relay cannot be asked). `get` rejects with `FileNotAvailableError`, whose `kind` is one of the last two.
- **Cache:** downloaded files stay in the blob store until they total `fileCacheBytes` (256 MiB), least recently used going first. `get` holds a whole file in memory; use `stream` for large ones.
- **Deletion:** only clients can read which files records name, so the leading tab collects, at most hourly once caught up: it reads which files visible records name in one transaction, so a reference moving between records can't hide between pages, then removes copies on the device that none names, deletes blobs at the relay that no record names once the relay's clock says they are a week old, so a device that uploaded one but has not yet synced its record can, and uploads again a named file the relay lacks.

## The relay

`httpRelay({ url?, syncFiles? })`, from `relay-http.ts`, speaks to the routes [the server's relay](../../../starling-server/src/relay/README.md) serves, sending the page's cookies. `openSpace` makes its sync and file calls through it. Its file calls come only with `syncFiles: true`, for a server given `files`; without them, files stay on this device. Responses are parsed with `@byearlybird/starling-protocol`, whose parsers return a `Result`; one that fails rejects with a `TypeError` saying why, and refusals reject with a `RelayError` carrying the status and the relay's message.

## Sync client

A space syncs in the background through the sync client in `sync-client.ts`, which is internal: `startSync()` starts it, and `stopSync()` and `close()` stop it.

```ts
await space.startSync(accountKey, spaceID); // rejects with a SpaceMismatchError for another space
space.status; // a SyncStatus, { kind: "stopped" } until started
const stop = space.onStatus(() => console.log(space.status.kind));
await space.syncNow(); // one attempt now, even during a retry delay
await space.hasPendingChanges(); // whether local changes or files still wait for the relay
```

- **One space per database.** `startSync(accountKey, spaceID)` syncs the space it is given; which space an account has, the server decides. The first start binds the database to that space, with no request, so sync starts offline too. A database bound to another space, such as another account's data left on the device, never syncs: `startSync` rejects with a `SpaceMismatchError` and `status` stays `stopped`, because a cursor in one space's log means nothing in another.
- **`syncNow()`** rejects until sync has started. It makes one attempt and settles with its result. It joins an attempt that has not begun; during one in progress, it waits for a follow-up that sends changes made before the call. Attempts never overlap.
- **Background sync** follows local commits, the change feed and polling until it stops or the space closes, which cancels attempts in progress. `status.kind` is `stopped`, `syncing`, `idle`, `retrying` (with the error) or `update-required`.
- **One tab syncs.** Tabs of one browser share storage, so each started client asks for a Web Lock named after the storage. The holder leads, syncing other tabs' commits too, which reach it through the database's cross-tab notifications. The others follow: their `status` mirrors the leader's over a `BroadcastChannel`, whose messages are told apart by `kind` and parsed on arrival, so unknown ones are ignored; tabs on code from before a change to that format must reload. When the leader stops or closes, the browser hands the lock on. A leader that needs an app update resigns so a newer tab can lead. Without `navigator.locks` every client leads.
- **Transports only move requests:** `push`, `pull`, an optional `events` change feed, whose messages say the log has a new head. A `Relay` is a transport; `httpRelay` speaks to the routes and WebSocket that the server's `createServer` serves. The client checks every result and enforces the deadline itself, so a transport cannot corrupt local state or stall sync.
- **Timing:** each request of an attempt has a 15-second deadline (`timeoutMs`) covering it, its body read and the local reads before it, so an attempt catching up on a long log keeps going while each page arrives in time. Once applying a pulled page starts, it finishes its atomic commit. Failures retry with jittered exponential delays capped near a minute; local changes and polls respect a scheduled retry. With the change feed connected, clients poll every 60 seconds as a fallback; otherwise every 5.
- **Compaction** runs beside sync on the leader only: a minute after it first syncs, then every ten minutes (`compaction: { firstAfterMs, everyMs }`, or `false`), it asks the relay for up to eight jobs, and folds each with `compactOnce` from `compaction.ts`. A job reads and writes only the relay, never local data; merging segments streams one part of each at a time. Failures log a warning and change nothing.
- **Update required:** once the log needs a newer epoch, background sync stops, restarting does not clear it, and `syncNow()` rejects without a request. The app shows a reload notice.

## Internals

| File             | Responsibility                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `database.ts`    | Collection definitions and handles, and the engine under them: initialization, shutdown, transactions, writes, and subscriptions       |
| `schema.ts`      | `s`, the schema constructors; checking a value against a schema, as a Standard Schema; and `SchemaError`                               |
| `state.ts`       | Mutations and the merge rule, validation, persisted entities, the outbox, and sync metadata                                            |
| `compaction.ts`  | Folding a record's mutations, splitting and packing them into segment parts, and running a compaction job against the relay            |
| `query.ts`       | Parsing `where`, matching, bounded pagination, and document assembly                                                                   |
| `indexes.ts`     | Declared indexes: entry keys, upkeep on writes, rebuilds, and choosing an index for a query                                            |
| `storage.ts`     | Storage types, canonical serialization, ordered keys, and shared transaction behavior                                                  |
| `storage-*.ts`   | The IndexedDB and memory adapters                                                                                                      |
| `sync.ts`        | Envelopes, and decoding and rebasing pulled entries and segments                                                                       |
| `encryption.ts`  | Account keys wrapped with a passphrase, encrypting and decrypting payloads and segment parts, and file references and chunk encryption |
| `watch.ts`       | `db.watch`: rerunning reads after commits                                                                                              |
| `space.ts`       | `openSpace`: storage, database and sync client for one space                                                                           |
| `sync-client.ts` | The sync loop: attempts, pushing and pulling, retries, background triggers and compaction scheduling                                   |
| `leader.ts`      | Electing one syncing client per shared storage with Web Locks, and sharing its status over a `BroadcastChannel`                        |
| `abortable.ts`   | `abortable`: settling a promise early once its signal aborts                                                                           |
| `retry.ts`       | `retryDelayMs`: the jittered exponential delay sync and file uploads wait before retrying                                              |
| `http.ts`        | Requests to the server's routes below `relay/`, which sign-in and keys share, and the `RelayError` their refusals reject with          |
| `relay-http.ts`  | `httpRelay` and `httpTransport`: sync, change feed and file calls over HTTP and WebSocket                                              |
| `files.ts`       | `space.files`: keeping files on the device, uploading and downloading them, their status, and collecting unnamed blobs                 |
| `blobs-*.ts`     | The IndexedDB and memory blob stores                                                                                                   |

### Stored keys

| Key                                                | Value                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `["meta", "sync"]`                                 | `{ spaceID, deviceID, nextMutationID, cursor, segment? }`: the server space this client syncs with (null before its first sync), its identity there, its next mutation ID, the last log position applied, and, partway through the segment at `cursor`, `{ end, applied }`: that segment's end and how many of its parts were applied |
| `["live", collection, entityID]`                   | The visible document of a live entity                                                                                                                                                                                                                                                                                                 |
| `["deleted", collection, entityID]`                | `true`; the entity ID is permanently retired                                                                                                                                                                                                                                                                                          |
| `["outbox", mutationID]`                           | `{ epoch, mutations }`: one local transaction the server has not acknowledged, and the epoch of the handle that made it                                                                                                                                                                                                               |
| `["confirmed", collection, entityID]`              | `{ value? }`: the server-confirmed value of an entity with pending mutations; `value` is absent when the server does not know the entity yet                                                                                                                                                                                          |
| `["meta", "indexes"]`                              | The version of the index declarations and upgrades the stored index entries were built with; absent with no indexes                                                                                                                                                                                                                   |
| `["index", collection, name, ...values, entityID]` | `true`; one entry per declared index for each live record whose indexed fields all hold a single value. `name` is the field list as JSON, and each value is encoded as a string that sorts by type, then by value                                                                                                                     |

Live and deleted records use separate prefixes so scans read live documents directly. Visible state is confirmed state with pending local mutations applied on top; entities without pending mutations need no separate confirmed copy.

### Following an operation

- **Write:** a transaction opens one storage write transaction and runs its operations one at a time. Each operation validates and copies its input, fills an insert's defaults and checks it against the collection's schema, reads the visible entity, checks the fields a patch changes against the variant of the upgraded record it makes, writes the next visible value and its index entries, and records a mutation. Updates record only fields that change; an update that changes nothing writes nothing. The first pending mutation of an entity saves its confirmed value. At the end, the transaction's mutations become one outbox entry, and affected collections notify after commit.
- **Read:** a read prepares the filter and cursor, then reads candidates in batches of at most 128: from an index prefix when an index answers the filter and the stored index version is current, otherwise from live documents. Each record passes through the collection's `upgrade`, then the filter and projection. With `orderBy`, a matching index is read in the sort's direction, bounded by conditions on the sort field, until the page is full; without one, every candidate is read and only the first `limit + 1` are kept. Both paths return identical pages and cursors.
- **Sync:** pushing encodes each outbox transaction into one envelope. Decoding a pulled page cuts it before the first entry from a newer epoch. Applying the page is one write transaction: our own transactions in it leave the outbox, each affected entity's confirmed value advances through the incoming mutations, its remaining pending mutations replay on top to give the visible value, and index entries follow.
- **Indexes:** opening the database and every write transaction compare `["meta", "indexes"]` with the declared version and rebuild every index from live records when they differ. Reads use an index only when the versions match, so a tab on another app version scans instead.
- **Open:** empty storage gets sync metadata with a new device ID; later opens reuse it.

Tests run each backend through the same behavior checks. `test-utils.ts` shares backend setup, inspection and mutation fixtures across the tests. Sync tests use a real relay: `@byearlybird/starling-server/test-utils` runs the relay's test Worker in local workerd with `createTestHarness()`; `sync.test.ts` calls its relay objects directly, and `http-transport.test.ts` syncs over HTTP with `testSyncURL()`.

### Storage adapters

The storage layer knows ordered keys, JSON values and transactions; everything else lives in the database. Import public types from `storage.ts` and factories from each `storage-*.ts` directly. The adapters are verified together in `storage.test.ts`.

```ts
const storage = await createMemoryStorage();
await storage.write((tx) => tx.putMany([{ key: ["notes", "first"], value: { title: "Hello" } }]));
const page = await storage.read((tx) => tx.scan({ prefix: ["notes"] }, { limit: 25 }));
await storage.close();
```

- `Key` is a readonly array of strings or safe integers. Numbers precede strings; numbers compare numerically, strings by UTF-16 code units, and shorter matching tuples precede longer ones. One binary key codec is shared by every adapter.
- Values are finite, acyclic JSON with plain objects and dense arrays; invalid values reject rather than disappearing. `null` is a value; `undefined` means a missing entry. Inputs are captured when a method is called, and returned values are detached.
- `getMany(keys)` returns one value or `undefined` per key, in order. `putMany` and `removeMany` apply in input order.
- `scan({ prefix, start?, end? }, { limit, after?, reverse? })` returns `{ items, hasMore }` in key order, at most `limit` items. `start` and `end` are `{ key, inclusive }` and cover or leave out `key` together with every key extending it. `after` continues an earlier scan in the same direction.
- `read` gives a consistent snapshot; `write` adds read-your-writes and atomic commit. Calls on a handle are serialized. Any operation failure poisons the transaction, even if caught; callback failures roll back. Handles expire when callbacks finish.
- Inside callbacks, await only transaction methods: IndexedDB can auto-commit while waiting for anything else. Callbacks are never retried.
- `close()` rejects new transactions, drains accepted work and releases resources.

**IndexedDB** uses one `entries` object store with binary keys and JSON text values. Scans use bounded `getAllKeys` and `getAll` requests, and reverse scans walk keys with a key cursor, so scans never open a value cursor. Writes are issued without waiting for each request, since IndexedDB runs a transaction's requests in order; a failed write aborts the transaction and is reported at commit.

**Memory** keeps serialized entries in a sorted array. Transactions are serialized, and a touched-key journal rolls back without cloning the store.

## Requirements

### Database (`database.ts`)

- Clients can read and write while offline, and local edits are visible immediately
- Local edits are recorded so they can be shared later, and are kept until the server confirms them
- Clients apply changes from the server in the server's order, so every client reaches the same data
- Concurrent edits to different fields of one record all survive; for the same field, the later edit in server order wins
- Local edits that the server has not confirmed yet stay visible on top of confirmed changes
- Creating an existing record or updating a missing one is rejected; deleting an absent one is safe
- Data can be queried in a way that is memory efficient
- Callers can retrieve a record by its collection and entity key without searching unrelated records
- Apps declare their collections in one schema: each collection's record type, the field that identifies its records, its indexes and how its older records upgrade
- Collections are named by string in every read and write, and the types follow the name: undeclared names do not compile and reject at runtime, and records are typed by their collection
- A record is written whole with its key, and the key cannot change afterwards; reads return records with their key, even when synced without it
- Record lookups inside a transaction reflect its earlier writes, and a transaction cannot be used after it completes
- Reads across several collections can see one consistent snapshot, without waiting behind writes
- Subscribers hear once per committed change, with the collections it changed, made through any handle on the same stored data, including other browser tabs; failed operations and operations that change nothing do not notify
- A failing subscriber does not block other subscribers or fail the write that notified it
- Conflict resolution does not require synchronized clocks
- Delayed updates do not resurrect deleted records
- Deleted IDs cannot be reused within their collection
- Contents of deleted records are removed while their deletion is retained
- Local transactions and incoming changes are applied atomically, and other clients receive each local transaction whole
- A transaction too large for the relay to accept is rejected when it is made, so it never blocks sync
- The same database behavior works across storage backends
- Persistent storage retains data, pending edits and synchronization progress across restarts
- Storage holding other data is rejected without changing it
- Apps can describe how stored records of earlier shapes become the current shape; reads return the current shape while stored data stays as it was synchronized
- Upgrading how records are read never rewrites or resynchronizes stored data, so every client sees the same result from the same data
- Apps can declare indexes on fields their filters test for equality, the key field included; queries use them automatically and return the same results in the same order as without them
- Indexes are local to each device and kept current with every local write and pulled change, so they never affect what is synchronized
- Changing index declarations or the upgrades they read through rebuilds indexes without app code, and handles running different declarations never return wrong results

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

- A record changes through creation, updates to some of its fields, or deletion
- Applying the same changes in the same order always produces the same result
- Updates change only the fields they name, so concurrent edits to different fields all survive
- Updates can remove fields; a removed field is missing, and a later update can set it again
- When changes set the same field, the later one in order wins
- Deletion permanently retires a record ID within its collection
- Changes ordered after a deletion cannot restore or reuse the deleted ID
- Creating an ID that already exists, or updating a record that does not exist, has no effect
- Deleted records retain only the information that they were deleted
- Missing fields remain distinct from fields containing null
- Invalid changes are recognized so every client can skip them the same way: `parseMutation` returns a `Result`, and a transaction with any change that fails to parse is skipped whole
- State behavior is independent of the storage backend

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
- Callers can choose which fields appear in results independently of the fields used for filtering
- Queries can limit result size while using memory efficiently
- Paged queries can be continued without skips or duplicates when the data is unchanged, and return a continuation only when another match follows
- Each read returns consistent data, while later pages can reflect subsequent changes
- Invalid queries and incompatible continuations are rejected
- Results can be sorted by one field, ascending or descending, with ties in entity-key order; records without a single value in that field are excluded
- Sorted results can be paged by position, so changes between pages never cause skips or duplicates of unchanged records
- Sorting keeps memory proportional to the requested result size
- Queries whose equality conditions cover a declared index examine only the records the index lists, with the same results, order and continuations as a full scan

### Indexes (`indexes.ts`)

- Apps declare indexes per collection as single fields or ordered lists of fields
- An index lists every live record whose indexed fields all hold a single string, number, boolean or null, as reads see the record after upgrades
- Values of different types never collide, and values sort by type, then by value, as JavaScript compares values of one type
- A query uses an index only when its top-level equality conditions cover every indexed field, and prefers the index covering the most fields
- Records found through an index come back in entity-ID order, as a full scan returns them
- A sorted query uses an index whose last field is the sort field when its equality conditions cover the earlier fields, reads it in the sort's direction, and bounds the read by its conditions on the sort field
- Sorted pages read through an index are identical to sorted pages read without one
- Index entries change in the same transaction as the record they describe
- A record whose upgrade fails is left out of indexes instead of failing the write or pull
- Stored index entries record the declarations and upgrades they were built with, and are rebuilt when those differ
- Invalid declarations are rejected

### Storage (`storage*.ts`)

- Data can be stored, retrieved, replaced, and removed by key
- Data can be read in a consistent order and in bounded pages, in either direction, and narrowed to a range of keys
- Missing entries remain distinct from stored null values
- Changes to caller-owned inputs or returned values do not unexpectedly change stored data
- Reads observe consistent data
- Writes within a transaction either all succeed or leave stored data unchanged
- Transaction reads include earlier writes in the same transaction
- Invalid data and invalid operations are rejected
- Storage behavior is consistent across supported browser, server, and in-memory environments
- Persistent storage retains data across restarts, while independent in-memory stores remain isolated
- Access conflicts are reported so callers can decide how to recover
- Closing storage completes accepted work, rejects new work, and releases resources
- Storage that other handles can open identifies its data, so handles can tell each other about changes

### Sync (`sync.ts`)

- A server decides the single order of all changes, and clients apply that order
- Clients send their local changes in the order they were made, and can resend them safely
- Clients receive changes they have not seen yet, in order, from any point they have reached
- Every client that has applied the same changes holds the same confirmed data
- Unconfirmed local changes are reapplied on top of newly received changes, and are dropped once the server confirms them
- Each local transaction travels and applies as one unit: other clients never see part of it
- Concurrent edits to different fields survive; for the same field, the later change in server order wins
- Updates can remove fields, and the removal synchronizes like any other field change
- Deletion wins over concurrent and later updates, and deleted IDs are never reused
- Invalid changes are skipped the same way on every client, together with the rest of their transaction
- Changes in a format a client does not understand stop synchronization instead of being skipped
- Change contents are encrypted just before sending and decrypted just after receiving; nothing syncs unencrypted
- Segments that replaced stretches of the log apply in their place, each part on its own, and progress through a segment persists between pulls
- What a client receives must continue from where it is, so the server cannot make it apply anything twice
- A client whose position a segment replaced applies the whole segment over its data, which gives the same result as the entries it replaced, and keeps its unconfirmed changes
- A segment confirms the receiving client's own changes it holds, even when the client never received them as entries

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
- A segment's part decrypts only in the space, range, epoch and position it was made for, and dropping a segment's last parts is detected
- Receiving changes is atomic, and progress persists across restarts
- Clients with incompatible synchronization behavior are rejected
- Each change records the schema compatibility epoch of the client that made it
- Once the log holds changes from a newer epoch, clients on an earlier epoch apply everything before them, then stop synchronizing until they update; their local reads and writes keep working and their changes stay pending
- Changes from earlier epochs remain readable by later clients
- Each pending local change records the epoch of the client that made it; a client never sends changes made on a newer epoch, such as by a newer version open in another tab, and stops before them until it updates. Pending changes from earlier epochs are sent on the sending client's epoch

### Spaces (`space.ts`, `relay-http.ts`)

- A space works on this device alone until `startSync` names the space it syncs with, which binds its storage to that space and syncs in the background until `stopSync` or close; storage bound to another space is refused
- What a space holds before its first sync joins the space it first syncs with
- Apps can tell whether a space holds changes the relay has not confirmed, or files it has not received
- A space syncs only once given the account's key
- Collections are named by string, and unknown names do not compile
- Relay responses are parsed on arrival, and refusals carry the relay's message
- Spaces expose their files, which upload while sync runs and close with the space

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

### Compaction (`compaction.ts`)

- A segment has the same effect as the changes it replaced on any earlier state, so applying it, or applying those changes, gives every client the same data
- A segment applied over a state that already holds the start of its range gives the same result, provided no update precedes its record's first creation, as clients ensure
- Each record in a segment takes at most three changes; a deleted record takes one, kept so later changes cannot restore it
- Merging segments gives the same result as folding everything they replaced
- Compaction never reads or changes the compacting client's own data, and needs memory for one part of each segment it merges, or one bounded stretch of the log
- Parts fit the relay's payload limit once encrypted; changes too large for one part split into changes of disjoint fields
- Invalid changes are left out exactly as clients applying them skip them, and changes in an unknown format or key stop compaction
- A failed or abandoned job changes nothing, and compaction never delays synchronization
- Only the client syncing in the background compacts, on a schedule the app can change or turn off

### Files (`files.ts`, `blobs-*.ts`, file references in `encryption.ts`)

- Apps can attach files of any size to records, offline too; a record holds a small reference, and the file's bytes travel separately
- Files are encrypted end to end, each with its own key kept in the record that names it, so the relay stores only ciphertext, and changing the passphrase changes no file
- A file that was altered, reordered or cut short fails to decrypt instead of returning wrong bytes
- Records that name a file sync without waiting for its upload, and other devices can tell a file still on its way from one they can download
- Uploads resume from the last part the relay acknowledged, including those an earlier version stored in IndexedDB, and a failed upload retries with increasing delays without holding up others; one the relay refuses for its size waits until sync restarts
- Only one client on a shared storage uploads, and another takes over when it stops
- Apps can read any range of a file, downloading only the chunks it falls in
- Downloaded files stay on the device up to a size limit; files waiting to upload always stay
- A queued file no record names a while after it was put is dropped without uploading
- Files that no record names are deleted, on the device at once and at the relay once old enough by the relay's clock that no device can still be about to name them; a named file the relay lacks uploads again
- Which files records name is read from one snapshot, so a change moving a file from one record to another never makes it look unnamed
- Adding files needs storage the app chose for them, so an upload is never lost with the page

### Watch (`watch.ts`)

- Applications can watch any read across one or more collections and receive each result or error
- Watched results refresh after committed changes to any collection the latest read used, and not after changes to others
- A change that lands while a read runs is not missed
- Results from outdated reads do not replace the latest requested results
- Later successful reads recover from earlier errors
- Stopping a watch prevents further updates to the caller
- Errors in a watch listener do not disrupt committed database changes
- Watching can be used independently of a UI framework
