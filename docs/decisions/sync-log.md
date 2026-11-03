# Sync through a server-ordered log

2026-11-03

Clients edit offline and must converge on the same data, across devices running different app versions. Designs that compare client state against the server, with per-field Lamport clocks or bucketed hashes, carry tombstones and clock metadata on every write, and still need special cases for deletes and for clients that were away a long time. A device that migrated its stored records would rewrite shared data, and other devices would see that as edits.

## Decision

- **The relay keeps one append-only log of client transactions per space.** Clients push their outbox and pull the log after their cursor; the log's order decides every conflict, and a client rebases its unconfirmed edits on what it pulls. Payloads are opaque to the relay, which reads only envelope metadata.
- **Records stay exactly as written.** Schemas evolve by adding fields, which per-field merging keeps, and apps read records of every shape they wrote. A collection could declare an `upgrade` applied on every read until 2026-10-29; queries now run in SQL on records as stored, where no function on read can reach ([sql-storage](sql-storage.md)).
- **Changes older clients can't safely keep writing raise the schema `epoch`.** Every pushed transaction carries its epoch; the relay refuses pushes from an epoch earlier than the log has reached, and a client stops pulling before the first entry from a newer one.

## Consequences

- No clocks: conflict resolution never depends on client time.
- Concurrent edits to different fields merge; for one field, the later edit in log order wins. Increments, added 2026-11-03, add instead: a field is its last update in log order plus every increment after it, so concurrent increments all count. Deletes are permanent and IDs are never reused.
- Retried pushes are idempotent through per-device mutation IDs.
- No device rewrites another's data, and every device computes the same result from the same log. An outdated client keeps working locally but stops syncing and asks the user to reload.
- A field added later is absent on records written before it, so its type must allow that, or the app writes it in. A change that must rewrite records is an ordinary write (as in [notebook-records](notebook-records.md)).
- Payloads can be encrypted end to end without the relay changing ([encryption](encryption.md)).
- The log is never compacted: a new device replays it whole. That is cheap at current scale. Client-side compaction into encrypted segments was built and removed on 2026-10-28, before the move to SQLite storage, since no space needed it and it complicated pulls and sync state; it can return as a later feature.
