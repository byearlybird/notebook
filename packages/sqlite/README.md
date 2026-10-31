# @byearlybird/sqlite

SQLite wasm with sensible defaults.

A small, promise-based API over SQLite's own WebAssembly build ([`@sqlite.org/sqlite-wasm`](https://sqlite.org/wasm)). In the browser it keeps a database in the origin's private file system (OPFS) and shares it between tabs, with no `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` headers and no bundler settings. Anywhere, it opens a database in memory.

```sh
pnpm add @byearlybird/sqlite
```

```ts
import { openDatabase } from "@byearlybird/sqlite";

const db = await openDatabase("notes.sqlite3"); // or ":memory:"

await db.exec("CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, body TEXT NOT NULL)");
await db.exec("INSERT INTO notes VALUES (?, ?)", ["a", "Hello"]);

const rows = await db.exec("SELECT id, body FROM notes ORDER BY id");
// [{ id: "a", body: "Hello" }]

await db.transaction(async (tx) => {
  const [note] = await tx.exec("SELECT body FROM notes WHERE id = ?", ["a"]);
  await tx.exec("UPDATE notes SET body = ? WHERE id = ?", [`${note.body}!`, "a"]);
});

await db.close();
```

## API

- **`openDatabase(path)`** opens the database at `path`, read as SQLite's own `sqlite3_open` reads it:
  - `":memory:"`: a database in this process's memory, empty on each open. Works in browsers and Node.
  - any other file name, such as `"notes.sqlite3"`: a file in OPFS, shared by every tab on the origin. Browsers only; a path with directories is refused.

  It rejects with the cause when the database cannot be opened, such as a browser whose workers lack OPFS sync access handles (`FileSystemFileHandle.createSyncAccessHandle`).

- **`db.exec(sql, params?)`** runs one statement in a transaction of its own and returns its rows, each an object keyed by column name; `[]` for a statement without results. Name computed columns with `AS`. SQL holding several statements is refused rather than run in part.
- **`db.transaction(callback)`** runs the callback's statements in one transaction, committed when it returns and rolled back when it throws. **`tx.exec`** is `db.exec` inside it: a failing statement rejects where it ran, and the callback may handle it or let it roll the transaction back. If SQLite itself rolled the transaction back for that error (`INSERT OR ROLLBACK`, a full disk), the transaction's later statements reject. Transactions run one at a time, in the order begun.
- **`db.close()`** waits for transactions in flight, then closes.
- **`deleteDatabase(path)`** deletes the file at `path`. Every tab that has it open sees an empty database.
- Values are `string`, `number`, `bigint`, `null` or `Uint8Array`. Integers beyond `Number.MAX_SAFE_INTEGER` come back as `bigint`. Anything else is refused before it is sent; `isSqlValue(value)` tells which are allowed.
- **`unicode_lower(text)`** is a SQL function in every database, as SQLite's own `lower` knows ASCII only.

## How it works in the browser

- **One tab's worker owns the database; every tab reaches it.** SQLite's `opfs-sahpool` VFS works without cross-origin isolation but lets only one connection open the files. Each tab starts a worker that waits for the Web Lock `byearlybird-sqlite:<path>`; the worker holding it opens the files and runs every tab's transactions, one at a time, over the `BroadcastChannel` of the same name.
- **Closing the owning tab hands the database on.** Another tab's worker takes the lock and the files. A transaction already running on the closed tab's worker rejects, saying that none of it was saved, or that a commit's outcome is unknown when the tab went before confirming it. A transaction that had not begun waits for the next owner.
- **A tab that goes away mid-transaction is rolled back.** Each open database holds a lock while it is open; the owner rolls back what a tab left open once its lock frees.
- **Every database is in WAL mode, always.** It commits several times faster than SQLite's default rollback journal here, and there is no option to turn it off. With `synchronous = NORMAL`, commits survive the tab or browser crashing, but the latest may be lost on power loss; it never corrupts.
- **Browsers:** workers need OPFS sync access handles: Chrome 102+, Safari 17+, Firefox 111+.

Every statement crosses to the owner's worker and back, and every commit syncs the file: about 5 ms for a one-row write and 1.5 ms for a one-row read in headless Chromium. Many writes in one transaction cost about the same as one.

| File              | Contents                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `src/index.ts`    | `openDatabase` and `deleteDatabase`, which parse the path and start this tab's worker      |
| `src/database.ts` | A `Database` over a `Link` to whoever serves its requests                                  |
| `src/memory.ts`   | The `":memory:"` link: a server in this process                                            |
| `src/tab.ts`      | A file's link: this tab's way to the owning tab's worker                                   |
| `src/protocol.ts` | The messages between tabs and the owner, their parsers, and the lock and channel names     |
| `src/owner.ts`    | The server that runs transactions on one connection; the owner that waits for the lock     |
| `src/worker.ts`   | The worker each tab starts: SQLite's module and its `opfs-sahpool` VFS, retried on handoff |
| `src/sql.ts`      | One SQLite connection: pragmas, `unicode_lower`, prepared statements                       |

## Developing

`pnpm --filter @byearlybird/sqlite test` runs on Node, with SQLite in memory and Node's own Web Locks and `BroadcastChannel`: every "tab" is a client and a candidate owner in one process. `pnpm --filter @byearlybird/sqlite test:browser` builds `dist/` and checks OPFS, tabs and handoff in headless Chromium, served by Vite without isolation headers; `--build` checks a production build. It needs a Playwright Chromium (`pnpm exec playwright-core install chromium`) or `CHROMIUM_PATH`.

## Releasing

Bump `version` in `package.json`, merge, then push a tag `sqlite-v<version>`. The `Publish sqlite` workflow checks, tests, builds and publishes to npm with provenance, through npm's trusted publishing for this repository and workflow; no token is stored. The first release of a new package has to be published by hand (`pnpm build && pnpm publish`) before trusted publishing can be configured for it on npmjs.com.
