# Starling's packages

2026-10-29

Starling makes end-to-end encrypted, offline-first apps with email sign-in on Cloudflare. Beyond the database and relay, every app needs the same sign-in, sessions, key bundles and the lifecycle that keeps local data belonging only to the account signed in. That lifecycle is the part apps most often get wrong, so it belongs in the SDK rather than in each app.

## Decision

- **Three SDK packages, private to this workspace for now:** `@byearlybird/starling-server` (`createServer`: sign-in, key bundles and the relay, under `src/relay/`), `@byearlybird/starling-client` (`openClient`: the session and its encryption provider, and the database, under `src/db/`) and `@byearlybird/starling-react` (`ClientProvider` and hooks). Apps depend on them with `workspace:*` and build their TypeScript source directly; nothing is bundled or published.
- **One package is published: `@byearlybird/sqlite`** (`packages/sqlite`), the SQLite driver the client's database runs on, which knows nothing of Starling ([sqlite-package](sqlite-package.md), [sql-storage](sql-storage.md)). The dependency points client → sqlite, never back. Apps pass `openClient` their storage, `sqliteStorage({ name })`, so the client ships no default backend.
- **Both sides share `@byearlybird/starling-protocol`, kept as its own package so the dependency direction stays visible:** react → client → protocol ← server. The browser and Worker packages never depend on each other. Beneath all of them sits `@studio/utils`, whose `Result`, parse helpers and brands every package in the workspace uses, Starling and the apps alike ([code-conventions](code-conventions.md)); it holds no Starling code, so it doesn't count as a side. Publishing Starling would mean publishing it too, or folding what Starling uses into the protocol.
- **The server serves every route through one router and one context,** so sign-in, keys and the relay share how a request is matched, authenticated and refused.
- **The session is a controller without React.** It enforces every rule; which form to show for a state is the app's.
- **Every route lives below `relay/`,** at `/relay/` unless the app gives a base path, which only goes in front (`/sync` → `/sync/relay/`). The URLs never name Starling. In `single-page-application` mode Cloudflare serves the page for navigations only, so calls to `/relay/` reach the Worker with no routing rule.
- **The server's D1 schema ships in the package** as migrations an app applies with Wrangler. Apps give Starling its own database, since the table names are generic.
- **Starling is meant to be published for apps outside this repo, so its public API serves them, not only the studio apps.** Options and extension points such an app would need (a base path, a schema epoch, storage names, other encryption providers) and the public reads and writes they build on (query operators, pagination) belong in the SDK while no studio app uses them yet. Others are there for the day an app already in use has to change: a new `epoch` for a breaking schema change and `names` for renamed storage, so the change needs no SDK release and strands no device's data. What isn't public, or that no app of either kind would need, is dead weight as anywhere else.

## Consequences

- An SDK change reaches the apps in the same commit, and each app's `tsc -b` type-checks the SDK source under that app's settings.
- The packages can't be installed outside this repo. The versions on npm are deprecated and point here.
- An app that needs `/relay/` for something else, or two Starling servers on one origin, gives a base path. A server on another origin is reached by giving its URL as the base path.

## Not adopted

| Tried                                          | Why not                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Publishing to npm, for now                     | The studio apps were the only consumers. It cost a build per package, declaration tsconfigs, a release workflow, and a bump in every app                                                                                                                                           |
| Separate database and relay packages           | Each had one consumer sharing its runtime and tests; the seams were exported only for each other, and a start called `me` twice                                                                                                                                                    |
| Encrypted files, as blobs in R2 beside records | Removed on 2026-10-28 to narrow Starling to records while the data layer settles. Only Meals' unreleased recipe photos used them. The design (per-file keys in a `FileRef`, 64 KiB AES-GCM chunks, client-side collection) is in `docs/decisions/encrypted-files.md` as of d804a70 |
