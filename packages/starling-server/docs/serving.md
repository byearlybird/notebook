# Serving it

The Worker and Wrangler setup, and every route. Part of [`@byearlybird/starling-server`](../README.md). Paths are relative to `packages/starling-server`.

```ts
// worker/index.ts
import { createServer, signInEmail } from "@byearlybird/starling-server";

export { DatabaseObject } from "@byearlybird/starling-server";

const server = createServer<Env>({
  databases: (env) => env.DATABASES,
  accounts: (env) => env.ACCOUNTS,
  app: { id: "my-app", name: "My App" },
  email: (env) => signInEmail(env, { from: "my-app@example.com" }),
});

export default {
  fetch: (request, env) => server.serve(request, env),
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

Create the database once with `wrangler d1 create my-app-accounts`, apply the schema with `wrangler d1 migrations apply ACCOUNTS` (`--local` for development, `--remote` before deploying), and run `wrangler types` for `Env`. `EMAIL_FROM` must be on a domain onboarded with `wrangler email sending enable <domain>`. Give Starling a D1 database of its own: its table names (`users`, `sessions`, …) are generic. Servers for several apps can share one database and one `DatabaseObject` namespace, as the studio's `apps/sync` does: each `app.id` gives every account a space of its own in that app, and accounts, sessions and keys are shared.

Every route is below `/api/`, and `serve` answers every request, with a 404 for a path outside it. Every route gets one context, whose `user()` looks up the session on the first call, and one `serveRoute` serves them all, so errors, JSON and cross-site refusal work the same everywhere. Unknown paths under `/api/` are refused:

| Route                      | Does                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST auth/code`           | Emails a six-digit sign-in code to `{ email }`, answering `{ kind: "sent" }`; 429 with `Retry-After` past the rate limits                                                                         |
| `POST auth/verify`         | Exchanges `{ email, code }` for a session cookie and `{ account }`, creating the account and its personal space on first sign-in                                                                  |
| `POST auth/sign-out`       | Ends the session and clears its cookie                                                                                                                                                            |
| `POST auth/delete-account` | Deletes the session's account: its sessions, key bundle and its spaces in every app, with their records. A 401 without a session                                                                  |
| `GET`, `POST keys`         | Reads the account's key bundle, `{ bundle }`, null before it has one; saves `{ bundle, replaces }`, a 409 unless `replaces` is the current key ID (null for none)                                 |
| `GET me`                   | `{ me: { userID, email, spaceID } }`, or `{ me: null }` when signed out; clients sync the space it names. Extends a session in use                                                                |
| `POST database/sync`       | StarlingDB's sync for `?space=` and `&database=`, passed to its `DatabaseObject`; 401 without a session, 403 for another account's space, 409 past a space's limit, 410 once its space is deleted |

POSTs that a browser marks as cross-site (`Sec-Fetch-Site`) are refused. A malformed email, code, key bundle or body is a 400 saying why: the stores parse their input and return a `Result`, and the routes turn a failure into the refusal ([code-conventions](../../../docs/adr/0009-result-kind-unions-and-branded-ids.md)).
