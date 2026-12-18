# 0004. One account and one sync server across every app

- **Status:** Accepted; that a space is one database is superseded by [0010](0010-a-space-holds-several-databases.md)
- **Date:** 2026-11-12

## Context

Each app's Worker used to run Starling's server with its own accounts database and Durable Objects, so a person had a separate account, passphrase and key in each app, and every app carried its own databases and migrations.

## Decision

We will run one Worker, `earlybird-sync`, with one accounts database in D1, for every studio app. An account is one email and one key and passphrase across apps, with a session per app and a space of its own in each app that only that account syncs. Signing out deletes the device's local data, and data made signed out joins the account that signs in.

## Alternatives

- **A server, database and account per app.** Every app repeats the bindings, migrations and deploys, and the user repeats sign-up and the passphrase.
- **One space per account, shared by its apps.** Apps would sync into each other's records. A space per app keeps each app's database its own.
- **Spaces shared between accounts.** An earlier design, kept on the `archive/shared-spaces` branch. No app shares anything yet, and sharing is more likely to arrive as collections that opt in, with a key per share wrapped for each member.

## Consequences

- One passphrase opens every app, and a new app adds only its ID to the server.
- A space is the unit of access and encryption: one database on the server, one file on each device, one key. The space's database knows nothing about accounts; the server checks that a session owns the space a request names.
- No device holds two accounts' data, because signing out removes it.
- Resetting a passphrase in one app starts every app over, since one key seals them all. Deleting an account deletes what it synced in every app.
- An app's ID names its spaces, so it can never change.
- The server deploys with every app's page: a page on an older build could call routes the server no longer has.
- Every sync request reads its session from D1 before reaching the space, one extra round trip. Caching sessions in the Worker is the first thing to try if that matters.
- D1 has no interactive transactions, so each step that must be atomic is one statement or one batch with its conditions in SQL.
- Nothing is shared between accounts.

## Revisit when

- People need to share records with each other. That needs its own ADR for keys per share.
- An app needs an account apart from the others.
