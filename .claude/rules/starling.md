---
paths:
  - "packages/starling-client/**"
  - "packages/contract/**"
  - "apps/api/**"
---

# Starling

Starling is what the studio apps sign in and sync with. It is two packages, private to this workspace, and a Worker: `packages/starling-client` (the app side, in its page), `packages/contract` (the oRPC contract both sides share, with the IDs; it covers the AI routes too, which `apps/ai` serves) and `apps/api` (the server). Dependencies point one way: client → contract ← api, and the server never imports `@studio/contract/client`. The apps keep their records in StarlingDB, the published `@starlingdb/*` packages; Starling keeps none itself. `@studio/app` holds the account screens.

- Starling serves the studio apps: a public option or feature no studio app uses is dead weight, removed rather than kept for apps that might publish against it later. The exception is what lets an app already in use change without an SDK release, such as storage `names`. No package is published.
- The packages export TypeScript source with no build step, and apps depend on them with `workspace:*`. `bun check` type-checks them; an app's build doesn't.
- The server is a Cloudflare Worker, `earlybird-sync` (`apps/api`), shared by every app and holding no app's own routes: one SQLite-backed Durable Object per space, holding its StarlingDB database, and accounts in one D1 database, `earlybird-accounts`. Each app's page reaches it at its own origin's `/api/`, which the app's Worker forwards over a service binding, naming the app in the `earlybird-app` header, and each account has a space of its own in each app. `apps/api/wrangler.test.jsonc` configures the Worker its tests run in. The accounts D1 schema is `apps/api/migrations/`. Run `bun types` after changing bindings.
- Worker code runs on workerd, so it uses Web and Workers APIs (Durable Object SQL, D1). Code that runs elsewhere (scripts, tests) uses the standard library before packages.
- Tests run on Bun, with happy-dom for the client's session tests. `apps/api/test-setup.ts` starts the Worker in workerd, with real D1 and Durable Objects, for `apps/api`'s: a test that calls it through `exports` runs it there, while one that imports a module runs that module in Bun. They share one database, so each test uses email addresses of its own.
