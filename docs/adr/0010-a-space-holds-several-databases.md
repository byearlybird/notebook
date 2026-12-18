# 0010. A space holds several databases

- **Status:** Accepted
- **Date:** 2026-12-17
- **Supersedes:** the consequence in [0004](0004-one-account-and-sync-server-across-apps.md) that a space is one database on the server and one file on each device

## Context

The notebook app needs several notebooks per account. A space was one StarlingDB database, so every record of an account in an app lived in one file and one Durable Object. StarlingDB opens and syncs any number of databases, each its own file, and its guide splits records into databases that are deleted as a whole or may one day be shared with other people.

## Decision

We will let a space hold several databases, each named by an ID the app chooses, each a file on each device and a Durable Object on the server, all sealed with the account's key. The server checks that a session owns the space, as before, and every request names its database.

## Alternatives

- **A notebook field on every record, in one database.** No server change, and search across notebooks for free. But every query scans every notebook, a deleted notebook leaves its records behind as deletions, and a notebook can never be shared on its own.
- **A space per notebook.** Spaces are made and deleted with accounts and keys, in D1; making one per notebook would mix an app's lists into the accounts schema.

## Consequences

- The server's copy of each space's one database is abandoned. Devices keep their files, so their first sync fills the named databases again; a device that never returns loses what only it had sent, and builds from before this can no longer sync.
- The server cannot read the app's list of databases, so it keeps its own, in D1, filled on first sync and capped per space, to delete them all with the space. Every sync reads one more row, beside the session.
- The server deletes databases only with their space. A database an app deletes is deleted on its devices, while the server keeps its copy, sealed, until the space goes, and it still counts against the cap. Deleting one on the server too would need a route, a mark that keeps a device that has not heard from syncing it back, and a retry from each device.
- An app that lists its databases keeps that list in a database of its own and has to clean up files a list no longer names.
- A write that spans two databases is two writes, not one transaction.
- A device has on it only the databases it has opened.
- Signing out syncs every database to prove nothing is left unsent, which takes longer with many.

## Revisit when

- A database is shared with another account. That needs a key per share and its own ADR, and the server's check would become per database, not per space.
