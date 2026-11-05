# SQL is the storage model; `@byearlybird/sqlite` runs statements

2026-10-29

Starling's database kept records in a key-value store with two backends, IndexedDB and memory, and did its own work above them: an order-preserving key encoding, scans, declared indexes it kept in step with every write, and filters and sorts in JavaScript. Benchmarks on the branch `claude/sqlite-native-queries` showed SQLite filtering and sorting in SQL 5–7× faster than that JavaScript path on IndexedDB, even with no indexes at all.

## Decision

- **The engine owns a relational schema and compiles every read and write to SQL** (`packages/starling-client/src/db/sql.ts`): `records`, `deleted`, `confirmed` (the server-confirmed value of a record with pending mutations), `outbox` and `meta`. Records are canonical JSON text, and conditions and sorts read them with SQLite's JSON functions, following the rules the engine always had: a comparison holds only against a value of its own type, and a sort orders null, false, true, numbers, strings, then entity IDs.
- **The driver is `@byearlybird/sqlite`** ([sqlite-package](sqlite-package.md)), which knows nothing of Starling: `exec` for each statement and `transaction` for several. One kind of transaction: reads and writes both run in `db.transaction`, as the package runs one at a time anyway.
- **Storage is a `StorageDescriptor`**: `open()` gives a `Database`, `delete()` removes the records for every tab, and `sharedName` names the channel tabs announce changes on. `sqliteStorage({ name })` is a file in OPFS, `bunStorage({ path })` (`@byearlybird/starling-client/bun`) a file through Bun's SQLite, and `memoryStorage()` SQLite in memory, for tests. `openClient` requires one, so the client ships no backend choice of its own; signing out and resetting call `delete()`.
- **Reads cover what apps use** (2026-11-04): equality and range conditions, alternatives of them, one sort, a limit, and `countBy`. Paging cursors (`queryPage`), `count`, and the `ne`, `has` and `contains` operators were removed while no app used them; each can return when one needs it.
- **No indexes.** A scan of a collection in SQL is cheap at app scale. Should one become slow, an index is a plain `CREATE INDEX` over the same `json_extract` expressions, with no engine bookkeeping.
- **No `upgrade`.** Filters and sorts run in SQL on records as stored, where a JavaScript function on read can't reach, so a collection can no longer declare one. Schemas evolve by adding fields, which per-field merging keeps ([record-store](record-store.md)); a change that must rewrite records is an ordinary write, and one older clients can't keep writing raises the `epoch`.
- **The device key and the session stay where they are**, in IndexedDB (`indexedDBDeviceKeys`) and `localStorage`. Only records moved.
- **No data migration.** Devices start with an empty SQLite file; people re-import a backup export, and the relay's data was deleted. The old IndexedDB record databases are left on devices, orphaned and harmless.

## Consequences

- Strings compare as UTF-8 bytes rather than UTF-16 code units, which orders characters from U+E000 to U+FFFF after those beyond U+FFFF, and field names may not hold a double quote.
- SQLite's text is UTF-8, which has no lone surrogates, so a record ID or collection name with one is refused, locally and in pulled mutations.
- The key field reads as the entity ID in conditions and sorts, as it does in reads, whatever the stored JSON holds.
- Every statement crosses to the owning tab's worker, so the engine batches: an entity lookup for a whole pull is one statement over a JSON list of targets.
- Browsers need OPFS sync access handles in workers: Chrome 102+, Safari 17+, Firefox 111+. There is no IndexedDB fallback.
- `testStorage` (`@byearlybird/starling-client/storage-conformance`) checks what the engine needs from any descriptor.

## Not adopted

| Tried                                                          | Why not                                                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A key-value adapter over SQLite, with the engine's indexes     | Kept the key encoding, scans and JavaScript filters that SQL does faster; built and superseded on the branch `claude/starling-sqlite`            |
| Keeping IndexedDB beside SQLite                                | Two backends to keep identical, and the slower one sets what queries can do                                                                      |
| A JavaScript memory backend for tests                          | SQLite in memory runs the same SQL as the browser, so tests check what ships                                                                     |
| Declared indexes compiled to `CREATE INDEX`, with `INDEXED BY` | SQLite's planner, without statistics, often preferred a scan; forcing a plan per query was code to keep for a speed-up no app needed yet         |
| `bunStorage` as a Bun entry of `@byearlybird/sqlite`           | `@byearlybird/sqlite` stays its own thing, SQLite in the browser; the Bun adapter is Starling's, in `storage-bun.ts`, giving the same `Database` |
