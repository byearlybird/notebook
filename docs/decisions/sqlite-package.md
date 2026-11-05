# SQLite as a published package, owned by one tab

2026-10-29

Starling is moving its database onto SQLite, and other projects want the same thing: SQLite's own WebAssembly build in the browser, persisted, shared between tabs, with no ceremony. SQLite's `opfs` VFS needs `SharedArrayBuffer` and `Atomics.wait`, so the page must be cross-origin isolated: COOP and COEP headers, and every cross-origin resource opting in with CORP or CORS, which is easy to break later. A library serving apps it doesn't control can't ask that of them.

## Decision

- **`@byearlybird/sqlite` (`packages/sqlite`) is a general SQL package, published to npm,** with no knowledge of Starling: `openDatabase(path)` returns a database with `exec(sql, params)` for one statement and `transaction(callback)` for several; rows are objects keyed by column. Starling's client will depend on it like any other consumer. It is the one package in this workspace that publishes, from a GitHub workflow on a `sqlite-v*` tag through npm trusted publishing.
- **One `path` argument, read as `sqlite3_open` reads it.** `":memory:"` is a database in this process, which is how tests run and how Node uses it; any other file name is a file in OPFS. One entry point rather than one per backend, so a later `node:sqlite` or native backend is another kind of path, not another import.
- **The `opfs-sahpool` VFS, which needs no headers.** It holds the database's files with sync access handles, which only one connection can hold, and only from a dedicated worker.
- **One owner per database, chosen with a Web Lock.** Every tab starts a worker that waits for the lock; the holder opens the files and runs every tab's transactions, one at a time, on its one connection. Tabs send each statement over a `BroadcastChannel`, the only way to reach a worker in another tab.
- **Each statement travels, not the transaction, and each is awaited.** Transactions are callbacks on the page, so the page sends each statement and waits for its rows or its error, which the callback can handle; rethrown, it rolls the transaction back. A transaction waits for its begin to be confirmed, so one starting as the owner's tab closes goes to the next owner. Parameters are checked on the page before they are sent, so a value the owner would refuse is refused the same way in memory, where SQLite would otherwise bind `true` as `1`.
- **One verb.** `exec` returns rows for every statement, `[]` for one without results, so there is nothing to choose between `query`, `run`, `get` and `all`. One kind of transaction too: a read-only commit is a message round trip, not a file sync, so a `read` that skips it would save under a millisecond.
- **Handoff is safe, not seamless.** A transaction caught on a closing owner rejects, saying whether its commit's outcome is unknown. A worker given the lock retries opening the files while the last owner's handles are still being released, with `preserveOnInitFailure`, since by default a failed start deletes the pool.
- **WAL, with exclusive locking and `synchronous = NORMAL`, always.** A rollback journal is a file the pool adds and removes on every commit, several times slower. Exclusive locking is what WAL needs in this VFS, and costs nothing with one connection.
- **No SQL functions of its own.** A published worker can't take a caller's functions, so any a caller needs would ship in every connection. `unicode_lower`, a Unicode-aware `lower`, did until 2026-11-04, for Starling's `contains`; both were removed unused.
- **The workspace uses the source; npm gets a bundle.** `exports` names `src/index.ts`, as every package here does, so apps and tests need no build first. `publishConfig.exports` names `dist/`, which `vp pack` bundles on release (`index.js` and `worker.js`, with types), so the source imports without extensions like the rest of the workspace; plain `tsc` output would need `.js` extensions, since Node resolves published ESM only with them. The source starts its worker from `./worker.ts`, and the bundle rewrites that to `./worker.js`.

## Consequences

- Every statement is a round trip to a worker, maybe in another tab: about 5 ms to write one row and 1.5 ms to read one in headless Chromium.
- Reads wait for writes: one connection runs one transaction at a time.
- A tab closing can fail another tab's transaction in flight.
- Browsers without OPFS sync access handles in workers can't open a file; opening rejects with the cause.
- Node tests run SQLite in memory with Node's Web Locks and `BroadcastChannel`; OPFS, real tabs and handoff are checked only by `test:browser` in Chromium, not in CI.
- Workspace apps bundle the source with their own Vite build, so a change to the package reaches them without a release; npm users get it only after one.
- `test:browser` checks `dist/`, as npm users get it, not the source that workspace apps bundle.

## Not adopted

| Tried                                                  | Why not                                                                                                                                  |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| The `opfs` VFS                                         | Needs COOP/COEP headers                                                                                                                  |
| wa-sqlite's `OPFSCoopSyncVFS`                          | Allows several connections without headers, but is a third-party build                                                                   |
| A SharedWorker owning the database                     | SharedWorkers can't create sync access handles                                                                                           |
| A rollback journal (SQLite's default)                  | Measured about 20 ms a commit against WAL's 5 ms                                                                                         |
| A key-value storage adapter for Starling (first build) | Tied the package to Starling's `StorageAdapter` and scanned encoded keys; superseded by SQL. Kept on the branch `claude/starling-sqlite` |
| Separate `openDatabase` and `openMemoryDatabase`       | Two imports for one thing; `":memory:"` is what SQLite itself does                                                                       |
