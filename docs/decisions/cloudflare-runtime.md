# Starling on Workers: a Durable Object per space, accounts in D1

2026-10-12

Starling's server runs on Cloudflare Workers, which have no long-lived process or local disk. Spaces and accounts need different things: a space needs one writer that orders pushes and notifies listeners, while accounts are small rows read on every request, with no ordering between them.

## Decision

- **Each space is a SQLite-backed Durable Object** (`SpaceObject`), addressed by the space's ID. The object serializes pushes, which is the ordering the record store needs, and holds the space's change-feed WebSockets with the hibernation API.
- **The relay owns its schema,** written directly against Durable Object SQL with no storage interface: one row per record with a column per envelope field, and a version table, since Durable Objects forbid `PRAGMA user_version`. It shares nothing with the client's storage.
- **The Worker parses client input** and calls the object with typed requests over RPC, so bad requests never throw across RPC, where workerd would log them as uncaught.
- **Accounts live in D1.** D1 has no interactive transactions, so every step that must be atomic is one statement or one batch with its conditions in SQL; spending a code, for example, is a `DELETE … RETURNING`.
- **Sign-in email** goes through Cloudflare Email Service's `send_email` binding. The `development` Wrangler environment prints codes instead, and the top-level configuration never does.
- **Tests run where their code runs:** workerd for Worker code, Node otherwise. Node tests that need a relay start a test Worker and call real space objects, since browser storage in workerd is slow (fake-indexeddb ran about 400× slower) and lacks cross-tab `BroadcastChannel` delivery.

## Consequences

- Every sync request reads its session from D1 before reaching the space's object, one extra round trip (about 4 ms locally). Caching sessions in the Worker is the first thing to try if this matters.
- Wrangler environments do not inherit bindings, so `wrangler.jsonc` repeats them under `development`.
