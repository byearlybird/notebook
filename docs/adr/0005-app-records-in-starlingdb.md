# 0005. The apps keep their records in StarlingDB

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

The apps were built on a database of Starling's own: records in a SQLite file on the device, synced through a relay on the server that versioned each encrypted record. That was a local-first engine, a sync protocol and a SQLite plugin to maintain beside the apps that used them. [StarlingDB](https://starlingdb.dev), published as `@starlingdb/*`, is the database that follows it.

## Decision

We will keep each app's records in a StarlingDB file in the page's OPFS, read and written through queries and mutators that run in a worker, and synced with the space's Durable Object on `earlybird-sync`. The account's key is the `secret` StarlingDB seals records with. Each space has a file of its own, apart from the file a device uses signed out, and Starling keeps no records itself.

## Alternatives

- **Keeping Starling's own database and relay.** Two databases doing one job, with the engine, relay and SQLite plugin used by nothing but these apps.
- **A document store such as Yjs.** It would sit beside record sync or replace it for some data only, and its updates would have to be sealed end to end, so the server couldn't compact them ([notebook 0001](../../apps/notebook/docs/adr/0001-entries-are-records-edited-one-row-at-a-time.md)).
- **Carrying existing records across.** Devices started empty instead. Losing what was stored was accepted, and an export made before the change imports after it.

## Consequences

- The repo holds no database engine, relay or native plugin. Sign-in, the passphrase and the account screens did not change.
- A file only ever syncs with the space it is named for, so another account's data cannot sync into it.
- StarlingDB is in alpha: its file format can change, and a crash of the operating system can lose the newest commit.
- Every query reads its whole collection, and a write runs every mounted query again. The notebook's search and Tasks read every entry, so they slow first as a notebook grows.
- StarlingDB checks no record against a schema. Records are plain types, defaults are set where a record is made, and exports parse every record.
- StarlingDB keeps no list of changes it has yet to send. Whether a device holds unsynced changes is answered by syncing, so a device whose session ended keeps its records until the user signs in again or removes them.
- The records live in the browser's storage for the site, which a browser may clear ([0006](0006-apps-are-installable-web-pages.md)).
- The file needs synchronous OPFS handles, so Safari 16.4 at least and a secure context, and the content security policy must admit `'wasm-unsafe-eval'`.

## Revisit when

- Reading whole collections is felt on a phone. It was measured only on a desktop, where 20,000 entries read in about 100 ms.
- A change to StarlingDB's file format would strand devices' data.
- An app needs the server to push changes rather than be polled.
