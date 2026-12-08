# The notebook keeps its records in StarlingDB

2026-12-08

The notebook follows Plates onto [StarlingDB](https://starlingdb.dev) ([plates-starlingdb](plates-starlingdb.md)), in both its builds: the iOS app and the web page. What that record says of the file, its sealing, the server's route, polling, iOS 16.4 and the content security policy holds here too, and the code for it is shared (`accountData` and `account-client` in `@studio/app`). This record is what differs.

## Decision

- **One database, in a worker.** `apps/notebook/src/db.ts` defines its queries and mutators; `src/client.ts` starts it and the Starling session. The files are `notebook.starling` signed out and `notebook-<space>.starling` for an account.
- **Every write is a mutator.** The entry, habit and recap actions were async transactions run from the page. A mutator is synchronous and runs in the worker, so each became a function of a `tx` and plain data. An edit to an entry's content was a function from the stored content to the new; it is now a list of `ContentEdit`s, applied in the worker to the content as stored.
- **Records carry their ID in the code, not in storage.** StarlingDB keeps an ID beside a record's values. `src/records.ts` joins the two (`rows`, `row`, `insert`), so the rules written over `Entry`, `Habit` and `Recap` did not change.
- **Types, not schemas.** StarlingDB checks no record. The defaults a schema gave are set where a record is made, and an export still parses every record and lists what it leaves out.
- **An import and a delete of everything are one transaction each**, as in Plates.
- **Signing in moves the signed-out file's records into the account's as they are stored**, each under its own ID (`joining` in `db.ts`): a record is added only where its ID was never used, so it is safe to run twice. A backup's import is not used for this: it leaves out what a file cannot hold and adds records under new IDs, which suits a file from elsewhere and not a device's own records.
- **The tab remounts when signing in changes the file.** The editor's debounced save holds the database it mounted with.
- **No data moved.** A device starts empty. An export made before the update imports after it, the file's format being unchanged. The key a device held is not used: it has no secret for StarlingDB, so the session keeps its key under a new name and asks for the passphrase once.
- **The speed was measured first**, in Chromium on a desktop-class machine, with 12 entries a day: at 20,000 entries Home reads two weeks in 7 ms, a write takes 3 ms, and reading every entry, as search and Tasks do, takes about 100 ms. Not measured on a phone.

## Consequences

- Those of [plates-starlingdb](plates-starlingdb.md): the records are in the page's website data, StarlingDB is in alpha, and the server sees how many records there are, their sizes and when they change.
- Every query reads its whole collection, and a write runs every mounted query again. Search and Tasks read every entry, so they slow first as a notebook grows.
- The device's old records stay where they were, unread: `notebook-records.sqlite3` in the app, and the SQLite file in the browser's OPFS on the web. Nothing opens either any more: the SQLite plugin is out of the app.
- The web page no longer holds its records to one tab: StarlingDB shares the file between a browser's tabs. Two tabs were not tried.
- Run in a browser against a local `earlybird-sync`: two devices signing in, the passphrase, edits both ways, a reload, and signing out and in again. Not run on a phone.
- Nothing read Starling's own database, relay or SQLite plugin any more, so they were removed ([starling-packages](starling-packages.md)). What had synced through the relay was deleted from the server for good: `earlybird-sync`'s `v3` migration deletes every `SpaceObject`, the Durable Object that held a space's old records.
