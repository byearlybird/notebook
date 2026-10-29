# Our own database instead of Dexie

2026-10-29

Sync needs every local write recorded in an outbox inside the same storage transaction, and pulled changes rebased under pending edits. We built this on Dexie through a DBCore middleware, and it worked end to end.

## Decision

Keep our own database and sync client (`packages/starling-client/src/db/`), not Dexie, because the Dexie version:

- relied on two undocumented behaviors: middleware at level -0.5 running below hooks and observability, and `req.trans` being the IndexedDB transaction;
- duplicated the rebase logic, so we would maintain two clients;
- wrote 1.3–1.9× slower than the Dexie Cloud add-on, which also logs every write locally;
- had to include the sync tables in every read-write transaction, so unrelated writers serialized.

## Consequences

We maintain the engine's schema, queries and sync ourselves, compiled to SQL over `@byearlybird/sqlite` ([sql-storage](sql-storage.md)). The Dexie benchmark went with the IndexedDB backend.
