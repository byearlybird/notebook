# Sync through a server-ordered log, with read-time upgrades

2026-10-11

Clients edit offline and must converge on the same data, across devices running different app versions. Designs that compare client state against the server, with per-field Lamport clocks or bucketed hashes, carry tombstones and clock metadata on every write, and still need special cases for deletes and for clients that were away a long time. A device that migrated its stored records would rewrite shared data, and other devices would see that as edits.

## Decision

- **The relay keeps one append-only log of client transactions per space.** Clients push their outbox and pull the log after their cursor; the log's order decides every conflict, and a client rebases its unconfirmed edits on what it pulls. Payloads are opaque to the relay, which reads only envelope metadata.
- **Records stay exactly as written.** A collection may declare a pure, idempotent `upgrade` that turns any earlier shape into the current one, and every read applies it.
- **Changes older clients can't safely keep writing raise the schema `epoch`.** Every pushed transaction carries its epoch; the relay refuses pushes from an epoch earlier than the log has reached, and a client stops pulling before the first entry from a newer one.

## Consequences

- No clocks: conflict resolution never depends on client time.
- Concurrent edits to different fields merge; for one field, the later edit in log order wins. Deletes are permanent and IDs are never reused.
- Retried pushes are idempotent through per-device mutation IDs.
- No device rewrites another's data, and every device computes the same result from the same log. An outdated client keeps working locally but stops syncing and asks the user to reload.
- Upgrade functions must accept any mix of older shapes and their own output, forever. Indexes hold upgraded values, so changing an upgrade rebuilds them. An upgrade sees one record at a time; a change that needs several is an ordinary write (as in [notebook-records](notebook-records.md)).
- Payloads can be encrypted end to end without the relay changing ([encryption](encryption.md)).
- The log is never compacted: a new device replays it whole. That is cheap at current scale. Client-side compaction into encrypted segments was built and removed on 2026-10-28, before the move to SQLite storage, since no space needed it and it complicated pulls and sync state; it can return as a later feature.
