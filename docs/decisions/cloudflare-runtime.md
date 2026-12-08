# Starling on Workers: a Durable Object per space, accounts in D1

2026-12-08

Starling's server runs on Cloudflare Workers, which have no long-lived process or local disk. Spaces and accounts need different things: a space needs one writer that merges what each device sends, while accounts are small rows read on every request, with no ordering between them.

## Decision

- **Each space is a SQLite-backed Durable Object** (`DatabaseObject`), addressed by the space's ID. It is StarlingDB's `SyncedObject`: the server's copy of the space's StarlingDB database, which each of the account's devices syncs with ([plates-starlingdb](plates-starlingdb.md)). The object answers one sync request at a time.
- **The Worker checks the session and hands the request over unread.** The body is StarlingDB's own, sealed with the account's key, so the Worker parses only the space's ID, from the query.
- **Destroying the object deletes the space for good.** It answers every later sync with a 410, which is what a space nothing names any more should say.
- **Accounts live in D1.** D1 has no interactive transactions, so every step that must be atomic is one statement or one batch with its conditions in SQL; spending a code, for example, is a `DELETE … RETURNING`.
- **Sign-in email** goes through Cloudflare Email Service's `send_email` binding. The `development` Wrangler environment prints codes instead, and the top-level configuration never does.
- **Tests run where their code runs:** workerd for Worker code, Node otherwise.

## Consequences

- Every sync request reads its session from D1 before reaching the space's object, one extra round trip (about 4 ms locally). Caching sessions in the Worker is the first thing to try if this matters.
- Wrangler environments do not inherit bindings, so `wrangler.jsonc` repeats them under `development`.
- Until 2026-12-08 each space was a `SpaceObject`, the relay of Starling's own database: one row per encrypted record, versioned and ordered by the object. It went when both apps had moved to StarlingDB, and `earlybird-sync`'s `v3` migration deleted every such object with its records.
