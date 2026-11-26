# SQL is the storage model; a `Database` runs statements

2026-11-12

Starling's database kept records in a key-value store with two backends, IndexedDB and memory, and did its own work above them: an order-preserving key encoding, scans, declared indexes it kept in step with every write, and filters and sorts in JavaScript. Benchmarks on the branch `claude/sqlite-native-queries` showed SQLite filtering and sorting in SQL 5–7× faster than that JavaScript path on IndexedDB, even with no indexes at all.

## Decision

- **The engine owns a relational schema and compiles every read and write to SQL** (`packages/starling-client/src/db/sql.ts`): `records`, `deleted`, `confirmed` (the server-confirmed value of a record with pending mutations), `outbox` and `meta`. Records are canonical JSON text, and conditions and sorts read them with SQLite's JSON functions, following the rules the engine always had: a comparison holds only against a value of its own type, and a sort orders null, false, true, numbers, strings, then entity IDs.
- **The driver is a `Database`** (`packages/starling-client/src/db/sqlite.ts`), which knows nothing of Starling: `exec` for each statement and `transaction` for several. One kind of transaction: reads and writes both run in `db.transaction`, as each driver runs one at a time anyway.
- **Storage is a `StorageDescriptor`**: `open()` gives a `Database`, `delete()` removes the records. Until 2026-11-12 it could also name a channel on which tabs sharing the storage announced changes, and sync elected one tab to lead with a Web Lock; both went with the last storage tabs could share, as each app is one webview ([tauri-apps](tauri-apps.md)). `tauriStorage({ name, invoke })` is a file in a Tauri app's data directory, run by the app's own plugin ([tauri-apps](tauri-apps.md)), and `memoryStorage()` is Node's own SQLite (`node:sqlite`) in memory, for tests. `sqliteStorage`, a file in the browser's OPFS, was removed on 2026-11-12 once no app used it, and with it `@byearlybird/sqlite`, the published package of SQLite's wasm that ran it and the tests. `browserStorage({ name })` brought OPFS back on 2026-11-25 for the notebook's web page ([tauri-apps](tauri-apps.md)), smaller than before: `@sqlite.org/sqlite-wasm`'s `opfs-sahpool` in a worker (`storage-browser-worker.ts`), held by one tab through a Web Lock, with no handoff between tabs. `openClient` requires one, so the client ships no backend choice of its own; signing out and resetting call `delete()`.
- **Reads cover what apps use** (2026-11-04): equality and range conditions, alternatives of them, one sort, a limit, and `countBy`. Paging cursors (`queryPage`), `count`, and the `ne`, `has` and `contains` operators were removed while no app used them; each can return when one needs it.
- **No indexes.** A scan of a collection in SQL is cheap at app scale. Should one become slow, an index is a plain `CREATE INDEX` over the same `json_extract` expressions, with no engine bookkeeping.
- **No `upgrade`.** Filters and sorts run in SQL on records as stored, where a JavaScript function on read can't reach, so a collection can no longer declare one. Schemas evolve by adding fields, which per-field merging keeps ([record-store](record-store.md)); a change that must rewrite records is an ordinary write, and one older clients can't keep writing is not supported ([record-store](record-store.md)).
- **The device key and the session stay where they are**, in IndexedDB (`indexedDBDeviceKeys`) and `localStorage`. Only records moved.
- **No data migration.** Devices start with an empty SQLite file; people re-import a backup export, and the relay's data was deleted. The old IndexedDB record databases are left on devices, orphaned and harmless.

## Consequences

- Strings compare as UTF-8 bytes rather than UTF-16 code units, which orders characters from U+E000 to U+FFFF after those beyond U+FFFF, and field names may not hold a double quote.
- SQLite's text is UTF-8, which has no lone surrogates, so a record ID or collection name with one is refused, locally and in pulled mutations.
- The key field reads as the entity ID in conditions and sorts, as it does in reads, whatever the stored JSON holds.
- Every statement crosses from the page to whatever runs it, a call into the app's shell, so the engine batches: an entity lookup for a whole pull is one statement over a JSON list of targets.
- `browserStorage` has no automated tests: OPFS and Web Locks exist only in a browser, and the client's tests run on Node. Its SQL is the engine's, tested on Node's SQLite; what it adds is the worker's messages and the lock.

## Not adopted

| Tried                                                          | Why not                                                                                                                                  |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| A key-value adapter over SQLite, with the engine's indexes     | Kept the key encoding, scans and JavaScript filters that SQL does faster; built and superseded on the branch `claude/starling-sqlite`    |
| Keeping IndexedDB beside SQLite                                | Two backends to keep identical, and the slower one sets what queries can do                                                              |
| A JavaScript memory backend for tests                          | SQLite in memory runs the same SQL as the apps, so tests check what ships                                                                |
| Declared indexes compiled to `CREATE INDEX`, with `INDEXED BY` | SQLite's planner, without statistics, often preferred a scan; forcing a plan per query was code to keep for a speed-up no app needed yet |
| `bunStorage`, a file through Bun's own SQLite                  | Built for a command-line client no app came to need; removed 2026-11-11, and cheap to bring back, since it only gives a `Database`       |
