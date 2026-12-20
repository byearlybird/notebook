# Serving it

The Worker and Wrangler setup, and every route. Part of [`@byearlybird/starling-server`](../README.md). Paths are relative to `packages/starling-server`.

```ts
// worker/index.ts
import { serve, signInEmail } from "@byearlybird/starling-server";

export { DatabaseObject } from "@byearlybird/starling-server";

export default {
  fetch: (request, env) =>
    serve(request, {
      databases: env.DATABASES,
      accounts: env.ACCOUNTS,
      app: { id: "my-app", name: "My App" },
      email: signInEmail(env, { from: "my-app@example.com" }),
    }),
} satisfies ExportedHandler<Env>;
```

```jsonc
// wrangler.jsonc
{
  "main": "./worker/index.ts",
  "durable_objects": { "bindings": [{ "name": "DATABASES", "class_name": "DatabaseObject" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["DatabaseObject"] }],
  "d1_databases": [
    {
      "binding": "ACCOUNTS",
      "database_name": "my-app-accounts",
      "database_id": "…",
      "migrations_dir": "node_modules/@byearlybird/starling-server/migrations",
    },
  ],
  "send_email": [{ "name": "EMAIL" }],
  "vars": { "SIGN_IN_EMAIL": "email-service" },
}
```

Create the database once with `wrangler d1 create my-app-accounts`, apply the schema with `wrangler d1 migrations apply ACCOUNTS` (`--local` for development, `--remote` before deploying), and run `wrangler types` for `Env`. `EMAIL_FROM` must be on a domain onboarded with `wrangler email sending enable <domain>`. Give Starling a D1 database of its own: its table names (`users`, `sessions`, …) are generic. Several apps can share one database and one `DatabaseObject` namespace, as the studio's `apps/sync` does by choosing `app` per request: each `app.id` gives every account a space of its own in that app, and accounts, sessions and keys are shared.

Every route is below `/api/`, and `serve` answers every request, with a 404 for a path outside it or unknown under it. The routes, and what each takes and answers, are [the wire protocol](../../starling-protocol/docs/wire.md), which the client shares. Every route gets one context, whose `user()` looks up the session and its account on the first call, and one `serveRoute` serves them all, so errors, JSON and cross-site refusal work the same everywhere.

POSTs that a browser marks as cross-site (`Sec-Fetch-Site`) are refused. A malformed email, code, key bundle or body is a 400 saying why: the stores parse their input and return a `Result`, and the routes turn a failure into the refusal ([code-conventions](../../../docs/adr/0009-result-kind-unions-and-branded-ids.md)).
