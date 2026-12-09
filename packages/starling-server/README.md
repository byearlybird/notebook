# Server

`@byearlybird/starling-server`: the Worker side of Starling. One `createServer` call serves sign-in with emailed codes, each account's key bundle, and the sync of each space's [StarlingDB](https://starlingdb.dev) database, all under `/api/`; the app side is [`@byearlybird/starling-client`](../starling-client/README.md). It runs on Cloudflare: each space's database in a SQLite-backed Durable Object, accounts in D1, email through Cloudflare Email Service. See [starling-packages](../../docs/decisions/starling-packages.md).

| Export                         | File           | Contents                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@byearlybird/starling-server` | `src/index.ts` | `createServer({ databases, accounts, email, app, codeRequestLimits?, routes? })`, where `routes` are the app's own, served beside Starling's with who is signed in (`AppRouteContext`); `DatabaseObject`, a space's StarlingDB database; and `signInEmail(env, { from })`, which picks how sign-in codes are sent from a Worker's `vars` |
| `migrations/`                  | `*.sql`        | The accounts schema, for `wrangler d1 migrations apply`                                                                                                                                                                                                                                                                                  |

## Serving it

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

| Route                      | Does                                                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST auth/code`           | Emails a six-digit sign-in code to `{ email }`, answering `{ kind: "sent" }`; 429 with `Retry-After` past the rate limits                                         |
| `POST auth/verify`         | Exchanges `{ email, code }` for a session cookie and `{ account }`, creating the account and its personal space on first sign-in                                  |
| `POST auth/sign-out`       | Ends the session and clears its cookie                                                                                                                            |
| `POST auth/delete-account` | Deletes the session's account: its sessions, key bundle and its spaces in every app, with their records. A 401 without a session                                  |
| `GET`, `POST keys`         | Reads the account's key bundle, `{ bundle }`, null before it has one; saves `{ bundle, replaces }`, a 409 unless `replaces` is the current key ID (null for none) |
| `GET me`                   | `{ me: { userID, email, spaceID } }`, or `{ me: null }` when signed out; clients sync the space it names. Extends a session in use                                |
| `POST database/sync`       | StarlingDB's sync for `?space=`, passed to the space's `DatabaseObject`; 401 without a session, 403 for another account's space, 410 once the space is deleted    |

POSTs that a browser marks as cross-site (`Sec-Fetch-Site`) are refused. A malformed email, code, key bundle or body is a 400 saying why: the stores parse their input and return a `Result`, and the routes turn a failure into the refusal ([code-conventions](../../docs/decisions/code-conventions.md)).

## Sign-in

Users sign in with a six-digit code emailed to them; there are no passwords. The first sign-in creates the account and its personal space.

- **Email** goes through the `email` function, picked per request from `env`. `signInEmail(env, { from })` reads the Worker's `SIGN_IN_EMAIL` var: `email-service` sends through Cloudflare Email Service's `EMAIL` binding, `console` prints codes in the server's output for development, and anything else refuses. Never print codes in production, which would let anyone who reads the logs sign in as anyone. `appName` names the app in the subject, as in "123456 is your My App sign-in code".
- **Apps** sharing a database share accounts and keys. `app.id` names the account's space in the app: made on the account's first sign-in there, and again by `me` after a new key removed it, until when its key route answers 401 so the client asks `me`. Never change an app's ID, which would strand its spaces.
- **Sessions** are random tokens in an `HttpOnly`, `SameSite=Lax` cookie named `session`, stored only as hashes, for 90 days from when they were last in use: `me`, which clients ask at each start, extends the session and its cookie, at most once a day. The cookie is `Secure` except on `localhost`, `127.0.0.1` and `[::1]`, where browsers may drop secure cookies over plain HTTP. No route answers with the token, so scripts in a page never see it.
- **Limits:** a code lasts 10 minutes and allows 5 guesses; each email may request 5 codes an hour and each IP 20, and each email gets 20 guesses a day across all its codes, since every new code brings fresh guesses. The IP is Cloudflare's `CF-Connecting-IP`. `codeRequestLimits` answering `"off"` lifts the request limits, for development only: codes are printed there, and every request shares one IP.
- **Outcomes** are unions told apart by `kind`: `requestCode` gives `sent` or `rate-limited`, `verifyCode` `signed-in` or `invalid`, and saving a key bundle `saved` or `conflict`. A new account's space ID comes from `newSpaceID` in `@byearlybird/starling-protocol/ids`.
- **Deleting an account** takes only its session, as starting over with a new key does. One batch removes the user, its sessions, key bundle and spaces in every app, then each space's database is destroyed; as with a new key, a deletion that fails is logged and not retried, and what it leaves stays unreadable. Rate-limit rows stay until they expire, so deleting an account does not reset its email's limits.
- **Atomicity:** D1 has no interactive transactions, so each step is one statement or one batch with its conditions in SQL. Spending a code is a `DELETE … RETURNING`, so two requests cannot both use it.

## StarlingDB databases

The apps keep their records in [StarlingDB](https://starlingdb.dev) ([plates-starlingdb](../../docs/decisions/plates-starlingdb.md)). A space's ID names a `DatabaseObject`, StarlingDB's `SyncedObject`, in the `databases` namespace `createServer` is given. `database/sync` checks that the session's account owns the space, then hands the request over unread. Deleting a space destroys its database, which then answers every sync with a 410.

## Encryption keys

Records are sealed on the client with the account's key ([encryption](../../docs/decisions/encryption.md)), by StarlingDB; the server passes them on unread and cannot check them. The server keeps each account's key bundle, which only the user's passphrase opens, and never sees the passphrase or the key.

- **Conditional in SQL:** a save applies only if the account's current key ID is `replaces`, so two devices setting up at once cannot both win.
- **A new key ID means new spaces.** The same batch removes the account's space in every app and gives it a new one in the app that saved, then the old spaces' databases are destroyed, since nothing could decrypt them; other apps get theirs on their next `me`; devices still bound to the old space get a `SpaceMismatchError` instead of mixing keys in one space. Saving the same key ID, after a passphrase change, keeps the space. The deletion is not retried: if it fails after the account has moved, what is left stays unreadable.
- The server checks only the bundle's key ID and size (4 KB); the rest is the client's.

## Tests

Tests named `*.worker.test.ts` run inside workerd through `@cloudflare/vitest-plugin`, against `src/test-worker.ts`, configured by `wrangler.jsonc`, with `migrations/` applied. After changing `wrangler.jsonc`, run `pnpm types` here.

## Requirements

### Server (`src/index.ts`)

- A Worker serves sign-in, key bundles and sync with one call, under `/api/`, and refuses every other path
- Unknown paths and methods under `/api/` are refused

### StarlingDB databases (`src/database.ts`, `src/routes/database.ts`)

- An account can sync a StarlingDB database with its own space, and no other account's
- Deleting a space deletes its database

### Accounts (`src/auth.ts`, `src/routes/auth.ts`)

- Users can sign in with a code emailed to them, without a password; the first sign-in creates their account
- An email address belongs to one account, whatever its letter case
- A code works once, for 10 minutes and at most 5 guesses, and a newer code replaces it
- Guesses at an email's codes are limited per day, however many codes it is sent
- Requests for codes are limited per email and per IP address
- Signing in sets a session that lasts until the user signs out or the device goes unused for 90 days; scripts cannot read it, and other sites cannot use it
- Clients can learn which account, if any, their session belongs to
- Codes and session tokens are never stored as they are
- Sign-in emails name the app; apps choose how they are delivered, and a server without a provider refuses to send rather than printing codes
- Accounts and sessions persist across restarts
- Users can delete their account, which removes its sessions on every device, its key and everything it synced in every app; the same email can sign up again, as a new account
- An account has a space of its own in each app sharing the database, and only a session for that account may sync it

### Keys (`src/keys.ts`, `src/routes/keys.ts`)

- An account's key bundle can be read and saved only with a session for that account
- The server stores key bundles without being able to open them
- A save that does not replace the account's current key changes nothing, so devices saving at once cannot overwrite each other
- A new key moves the account to a new, empty space and deletes its spaces in every app; a new passphrase for the same key does neither

### Schema (`migrations/`)

- A new database gets the whole schema from one migration
