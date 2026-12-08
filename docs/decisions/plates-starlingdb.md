# Plates keeps its meals in StarlingDB

2026-12-08

Plates was built on Starling's own database: records in a SQLite file the app opened, synced end-to-end encrypted through `earlybird-sync` ([starling-packages](starling-packages.md), [tauri-apps](tauri-apps.md)). [StarlingDB](https://starlingdb.dev) is the database that follows it, published to npm at 0.2.0, and Plates was the first app to move. The notebook followed, and Starling's own database was removed.

## Decision

- **Plates reads and writes through `@starlingdb/worker` and `@starlingdb/react`.** `apps/plates/src/db.ts` defines the database's queries and mutators, which run in a worker; `src/client.ts` starts it and makes the hooks.
- **The file is in the webview's OPFS**, `plates.starling`, through StarlingDB's wasm build. StarlingDB has no native build for iOS yet, and the wasm build needs only a worker.
- **It syncs through `earlybird-sync`, with Starling's accounts.** Sign-in, the passphrase and the account screens are unchanged: `openSession` in `starling-client` runs them against any data, and Plates gives it its StarlingDB database, through `accountData` (`packages/app/src/data/`), which the notebook uses too. Each space has a `DatabaseObject`, StarlingDB's `SyncedObject`, which `POST /api/database/sync?space=` reaches once the session is checked. Deleting a space, on a passphrase reset or with its account, destroys its database for good.
- **The account's key seals it.** The key a passphrase unlocks is a secret held as an HKDF key, which is exactly what StarlingDB takes as its `secret`, so `AccountKey` is that and its ID. StarlingDB derives its own keys from it under its own labels. One passphrase still opens every app.
- **A file for each space.** Signed out, the meals are in `plates.starling`; an account's are in `plates-<space>.starling`. A file only ever syncs with the space it is named for, so another account's data cannot sync into this one's. Signing in moves what the device made signed out into the account's file.
- **Sync polls every five seconds**, with requests sent from the page through Tauri's HTTP plugin, which holds the session cookie ([tauri-apps](tauri-apps.md)).
- **No data moved.** A device starts with an empty database, and `plates-records.sqlite3` stays in the app's data directory, orphaned. The export's format is unchanged, so a file exported before the update imports after it.
- **Types, not schemas.** StarlingDB checks no record against a schema. `meal-schema.ts` holds plain types, the defaults a schema gave (the ID, the time) are set in the `add` mutator, and the export still parses every meal.
- **An import and a delete of everything are one transaction each.** The old engine refused a transaction over 786,404 bytes, so both committed in batches; StarlingDB sets no such limit.
- **Plates starts with `mountRoot`** (`src/main.tsx`) from `@studio/app`, and uses that package's pages, error boundary, `save` and its dialog.
- **iOS 16.4 at least.** WebKit before it gives OPFS file handles whose `flush`, `getSize`, `truncate` and `close` return promises, and StarlingDB calls them synchronously.
- **The content security policy admits `'wasm-unsafe-eval'`** in `script-src`, which compiling wasm needs. Scripts still load only from the bundle.

## Consequences

- This went back on the move of records out of OPFS on 2026-11-12 ([tauri-apps](tauri-apps.md)). The meals are in the webview's website data again: not a file the system backs up by name or a developer can open, and one iOS may clear. Signed out, an export is the only other copy.
- StarlingDB is in alpha: its file format can change, and a crash of the operating system can lose the newest commit.
- Every query reads its whole collection. A year of meals is about a thousand small records.
- A write tells the whole database's queries to load again. Plates has one.
- The page on a phone's dev server has no OPFS, as a webview offers it only to a secure context: `localhost` in the simulator, or a build.
- StarlingDB keeps no list of changes it has yet to send. Whether a device holds unsynced changes is answered by syncing: in step means none, and a sync that fails means there may be some. So a session the server ended always keeps its meals until the user signs in again or removes them.
- An open file syncs until it closes, so nothing stops sync on the device when a session ends: the server refuses it. A file opened without sync, on a device whose session had ended, syncs again only after the page reloads, which signing in again does.
- The server sees what StarlingDB's sealing leaves visible: how many records there are, their sizes, and when they change.
- Meals synced through Starling's own database before 2026-12-08 were deleted from the server with it ([notebook-starlingdb](notebook-starlingdb.md)).
- Not yet run on a phone, and never against a real server: the route is tested in workerd, and the file logic in Node, but not sign-in to sync end to end. OPFS under `tauri://localhost` worked for the SQLite wasm builds before 2026-11-12, but this engine, its worker and the policy's wasm allowance are untried there.
- The notebook followed on the same day ([notebook-starlingdb](notebook-starlingdb.md)).

## Not adopted

| Considered                                        | Why not                                                                                               |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Moving the meals from the SQLite file             | Losing them was accepted, and an export and import carries them for anyone who wants them             |
| A native file through a Tauri plugin              | StarlingDB's `SyncFile` is synchronous and Tauri's commands are not; OPFS in a worker works today     |
| Removing sync and changing the engine in one step | Two changes to review as one; the step between costs a `fetch` that always fails, deleted in this one |
