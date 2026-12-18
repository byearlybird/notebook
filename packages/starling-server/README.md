# @byearlybird/starling-server

The Worker side of Starling: one `createServer` call serves sign-in by emailed
code, each account's key bundle, and end-to-end encrypted sync, on Cloudflare.

```sh
pnpm --filter <your-worker> add @byearlybird/starling-server --workspace
```

```ts
import { createServer, signInEmail } from "@byearlybird/starling-server";
export { DatabaseObject } from "@byearlybird/starling-server";
const server = createServer<Env>({
  databases: (env) => env.DATABASES,
  accounts: (env) => env.ACCOUNTS,
  app: { id: "my-app", name: "My App" },
  email: (env) => signInEmail(env, { from: "my-app@example.com" }),
});
export default { fetch: (request: Request, env: Env) => server.serve(request, env) };
// GET /api/me → {"me":null}
```

It also needs Wrangler bindings and a D1 migration:
[serving it](https://github.com/byearlybird/studio/blob/main/packages/starling-server/docs/serving.md).

## What it does

- **Passwordless sign-in.** A six-digit emailed code, rate limited per email
  and per IP. Sessions are `HttpOnly` cookies, stored only as hashes.
- **Sync per space.** One SQLite-backed Durable Object holds each space's
  [StarlingDB](https://starlingdb.dev) database, sealed on the device.
- **Key bundles.** It keeps each account's wrapped key and never sees the
  passphrase or the key.
- **Shared accounts.** Several apps can share one accounts database.

There are no generated API docs. The reference is
[serving it](https://github.com/byearlybird/studio/blob/main/packages/starling-server/docs/serving.md) (every route),
[sign-in](https://github.com/byearlybird/studio/blob/main/packages/starling-server/docs/sign-in.md),
[databases and keys](https://github.com/byearlybird/studio/blob/main/packages/starling-server/docs/databases-and-keys.md)
and [requirements](https://github.com/byearlybird/studio/blob/main/packages/starling-server/docs/requirements.md).

## Runtimes

Cloudflare Workers only: Durable Objects with SQLite, D1 and Email Service.
Tests run inside workerd. It ships TypeScript source with no build step.

## When not to use it

- On Node or another host. It is built on Workers bindings.
- For password or OAuth sign-in. It does emailed codes only.
- To read or query records on the server. They arrive sealed; it can't.

## Stability

Version 0.x and private to the [early bird studio](https://github.com/byearlybird/studio/blob/main/README.md) workspace: it
is not published to a registry and makes no semver promise. A breaking change
lands in the same commit as the apps it breaks.

Background: [Starling's packages](https://github.com/byearlybird/studio/blob/main/docs/adr/0001-starling-as-private-workspace-packages.md) and
[encryption](https://github.com/byearlybird/studio/blob/main/docs/adr/0003-end-to-end-encryption-unlocked-by-a-passphrase.md). The studio's own deployment is
[`apps/sync`](https://github.com/byearlybird/studio/blob/main/apps/sync/README.md). License: [MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE).
