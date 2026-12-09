# Starling's packages

2026-12-08

Starling gives the studio apps email sign-in, end-to-end encryption and sync on Cloudflare. Every app needs the same sign-in, sessions, key bundles and the lifecycle that keeps local data belonging only to the account signed in. That lifecycle is the part apps most often get wrong, so it belongs in the SDK rather than in each app.

## Decision

- **Two SDK packages, private to this workspace:** `@byearlybird/starling-server` (`createServer`: sign-in, key bundles and the sync of each space's StarlingDB database) and `@byearlybird/starling-client` (`openSession`: the session, with the account's key on the device). Apps depend on them with `workspace:*` and build their TypeScript source directly; nothing is bundled or published.
- **Starling keeps no records.** The apps keep theirs in StarlingDB, the published `@starlingdb/*` packages ([plates-starlingdb](plates-starlingdb.md), [notebook-starlingdb](notebook-starlingdb.md)). The session drives an app's data through a `SessionData`: start syncing with a key and a space, say whether changes are unsynced, and delete itself. `accountData` in `@studio/app` is the one both apps give it, over their StarlingDB file.
- **Both sides share `@byearlybird/starling-protocol`, kept as its own package so the dependency direction stays visible:** client → protocol ← server. The webview and Worker packages never depend on each other. Beneath all of them sits `@studio/utils`, whose `Result`, parse helpers and brands every package in the workspace uses, Starling and the apps alike ([code-conventions](code-conventions.md)); it holds no Starling code, so it doesn't count as a side.
- **The server serves every route through one router and one context,** so sign-in, keys and sync share how a request is matched, authenticated and refused.
- **The session is a controller without React.** It enforces every rule; which form to show for a state is the app's.
- **Every route lives below `/api/`**, at the `server` the app gives `openSession`, which for the apps is their own origin. The URLs never name Starling.
- **The server's D1 schema ships in the package** as migrations applied with Wrangler. Starling gets a database of its own, since the table names are generic.
- **One server for every studio app** (2026-11-12). The `earlybird-sync` Worker (`apps/sync`) holds the one accounts database (`earlybird-accounts`) and every space; each request names its app in a header. An account is one email, one session per app, and one key and passphrase across apps, with a space of its own in each app (`spaces` keyed by account and app ID), so apps never sync into each other's records. A new key deletes the account's spaces in every app. Until 2026-11-13 app Previews bound to `earlybird-sync-preview`, with `earlybird-accounts-preview`; it went with them, so there is no server for testing besides each dev server's.
- **Each app's Worker forwards `/api/` to `earlybird-sync`** (2026-12-08) on the app's own domain, over a service binding, so the page's requests are same-origin: the browser sends the session cookie, and the server needs no CORS and its cross-site check is unchanged. The Worker names its app in the `earlybird-app` header; trusting it is safe, since the app only chooses which of the session's own spaces a request reaches. From 2026-11-13 to 2026-12-08 the apps were Tauri builds that called `https://sync.byearlybird.com/api/` through Tauri's HTTP plugin ([web-apps](web-apps.md)).
- **Starling's API serves the studio apps** (2026-11-04). It may be published one day, but a public option or feature no studio app uses is dead weight, as anywhere else, and is removed; it returns when an app needs it. The exception is what an app already in use needs on the day it has to change, such as `names` for renamed storage, so the change needs no SDK release and strands no device's data.

## Consequences

- An SDK change reaches the apps in the same commit, and each app's `tsc -b` type-checks the SDK source under that app's settings.
- The packages can't be installed outside this repo. The versions on npm are deprecated and point here.
- Resetting a passphrase in one app starts every app over, since one key encrypts them all.
- An app cannot put Starling's routes anywhere but below `/api/`. A base path option allowed that until 2026-11-10, when it was removed unused.

## Not adopted

| Tried                                                 | Why not                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Publishing to npm, for now                            | The studio apps were the only consumers. It cost a build per package, declaration tsconfigs, a release workflow, and a bump in every app                                                                                                                                           |
| A database and relay of Starling's own                | Until 2026-12-08 the client held a local-first database in SQLite (`openClient`, with `@byearlybird/starling-react` and a Tauri SQLite plugin) and the server a relay that versioned each encrypted record. Both apps moved to StarlingDB, so all of it was removed unused         |
| Keeping public features for apps outside this repo    | Until 2026-11-04, features such an app might need stayed while no studio app used them; query operators, pagination and `count` were kept that way, then removed unused                                                                                                            |
| A database and spaces per app                         | Until 2026-11-12 each app's Worker served `createServer` with its own D1 and Durable Objects: an account per app, and a database and a preview database for each                                                                                                                   |
| Calling a sync Worker from the page on its own origin | Needs CORS and cookies across origins; the app's Worker forwards `/api/` same-origin, so sessions and the cross-site check are unchanged                                                                                                                                           |
| Encrypted files, as blobs in R2 beside records        | Removed on 2026-10-28 to narrow Starling to records while the data layer settles. Only Meals' unreleased recipe photos used them. The design (per-file keys in a `FileRef`, 64 KiB AES-GCM chunks, client-side collection) is in `docs/decisions/encrypted-files.md` as of d804a70 |
