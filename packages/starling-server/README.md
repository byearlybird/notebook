# Server

`@byearlybird/starling-server`: the Worker side of a Starling app. One `createServer` call serves sign-in with emailed codes, each account's key bundle, and [the relay](src/relay/README.md)'s sync routes, all under `/api/`; the browser side is [`@byearlybird/starling-client`](../starling-client/README.md). It runs on Cloudflare: spaces in SQLite-backed Durable Objects, accounts in D1, email through Cloudflare Email Service. See [starling-packages](../../docs/decisions/starling-packages.md).

| Export                         | File                | Contents                                                                                                                                                                                                                                                               |
| ------------------------------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@byearlybird/starling-server` | `src/index.ts`      | `createServer({ spaces, accounts, email, app, codeRequestLimits? })`; `SpaceObject`, the relay's Durable Object; the email senders `cloudflareEmail`, `consoleEmail` and `unconfiguredEmail`, and `signInEmail(env, { from })`, which picks one from a Worker's `vars` |
| `migrations/`                  | `0001_starling.sql` | The accounts schema, for `wrangler d1 migrations apply`                                                                                                                                                                                                                |

## Serving it

```ts
// worker/index.ts
import { cloudflareEmail, consoleEmail, createServer } from "@byearlybird/starling-server";

export { SpaceObject } from "@byearlybird/starling-server";

const server = createServer<Env>({
  spaces: (env) => env.SPACES,
  accounts: (env) => env.ACCOUNTS,
  app: { id: "my-app", name: "My App" },
  email: (env) =>
    env.EMAIL_FROM ? cloudflareEmail(env.EMAIL, { from: env.EMAIL_FROM }) : consoleEmail,
});

export default {
  fetch: (request, env) => server.serve(request, env) ?? new Response("Not found", { status: 404 }),
} satisfies ExportedHandler<Env>;
```

```jsonc
// wrangler.jsonc
{
  "main": "./worker/index.ts",
  // Navigations get the app's page; the client's calls to /api/ match no file and are not navigations, so they reach the Worker.
  "assets": { "not_found_handling": "single-page-application" },
  "durable_objects": { "bindings": [{ "name": "SPACES", "class_name": "SpaceObject" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["SpaceObject"] }],
  "d1_databases": [
    {
      "binding": "ACCOUNTS",
      "database_name": "my-app-accounts",
      "database_id": "…",
      "migrations_dir": "node_modules/@byearlybird/starling-server/migrations",
    },
  ],
  "send_email": [{ "name": "EMAIL" }],
  "vars": { "EMAIL_FROM": "hello@my-app.com" },
}
```

Create the database once with `wrangler d1 create my-app-accounts`, apply the schema with `wrangler d1 migrations apply ACCOUNTS` (`--local` for development, `--remote` before deploying), and run `wrangler types` for `Env`. `EMAIL_FROM` must be on a domain onboarded with `wrangler email sending enable <domain>`. Give Starling a D1 database of its own: its table names (`users`, `sessions`, …) are generic. Servers for several apps can share one database and one `SpaceObject` namespace, as the studio's `apps/sync` does: each `app.id` gives every account a space of its own in that app, and accounts, sessions and keys are shared.

Every route is below `/api/`, so neither side needs configuring. `wrangler.jsonc` needs no routing rule, since nothing navigates to these paths. `serve` answers requests there and returns `undefined` for every other path, which the app handles. Every route gets one context, whose `user()` looks up the session on the first call, and one `serveRoute` serves them all, so errors, JSON and cross-site refusal work the same everywhere. Unknown paths under `/api/` are refused:

| Route                      | Does                                                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST auth/code`           | Emails a six-digit sign-in code to `{ email }`, answering `{ kind: "sent" }`; 429 with `Retry-After` past the rate limits                                         |
| `POST auth/verify`         | Exchanges `{ email, code }` for a session cookie and `{ account }`, creating the account and its personal space on first sign-in                                  |
| `POST auth/sign-out`       | Ends the session and clears its cookie                                                                                                                            |
| `POST auth/delete-account` | Deletes the session's account: its sessions, key bundle and its spaces in every app, with their records. A 401 without a session                                  |
| `GET`, `POST keys`         | Reads the account's key bundle, `{ bundle }`, null before it has one; saves `{ bundle, replaces }`, a 409 unless `replaces` is the current key ID (null for none) |
| `GET me`                   | `{ me: { userID, email, spaceID } }`, or `{ me: null }` when signed out; clients sync the space it names. Extends a session in use                                |
| `sync/*`                   | The relay: sync ([routes](src/relay/README.md#routes))                                                                                                            |

POSTs that a browser marks as cross-site (`Sec-Fetch-Site`) are refused. A malformed email, code, key bundle or body is a 400 saying why: the stores parse their input and return a `Result`, and the routes turn a failure into the refusal ([code-conventions](../../docs/decisions/code-conventions.md)).

## Sign-in

Users sign in with a six-digit code emailed to them; there are no passwords. The first sign-in creates the account and its personal space.

- **Email** goes through the `email` function, picked per request from `env`: `cloudflareEmail(binding, { from })` sends through Cloudflare Email Service, `consoleEmail` prints codes in the server's output for development, and `unconfiguredEmail` refuses. Never print codes in production, which would let anyone who reads the logs sign in as anyone. Any provider is one `EmailSender` function. `appName` names the app in the subject, as in "123456 is your My App sign-in code".
- **Apps** sharing a database share accounts and keys. `app.id` names the account's space in the app: made on the account's first sign-in there, and again by `me` after a new key removed it, until when its sync and key routes answer 401 so the client asks `me`. Never change an app's ID, which would strand its spaces.
- **Sessions** are random tokens in an `HttpOnly`, `SameSite=Lax` cookie named `session`, stored only as hashes, for 90 days from when they were last in use: `me`, which clients ask at each start, extends the session and its cookie, at most once a day. The cookie is `Secure` except on `localhost`, `127.0.0.1` and `[::1]`, where browsers may drop secure cookies over plain HTTP. No route answers with the token, so scripts in a page never see it.
- **Limits:** a code lasts 10 minutes and allows 5 guesses; each email may request 5 codes an hour and each IP 20, and each email gets 20 guesses a day across all its codes, since every new code brings fresh guesses. The IP is Cloudflare's `CF-Connecting-IP`. `codeRequestLimits` answering `"off"` lifts the request limits, for development only: codes are printed there, and every request shares one IP.
- **Outcomes** are unions told apart by `kind`: `requestCode` gives `sent` or `rate-limited`, `verifyCode` `signed-in` or `invalid`, and saving a key bundle `saved` or `conflict`. A new account's space ID comes from `newSpaceID` in `@byearlybird/starling-protocol/ids`.
- **Deleting an account** takes only its session, as starting over with a new key does. One batch removes the user, its sessions, key bundle and spaces in every app, then each space's records are deleted; as with a new key, a deletion that fails is logged and not retried, and what it leaves stays unreadable. Rate-limit rows stay until they expire, so deleting an account does not reset its email's limits.
- **Atomicity:** D1 has no interactive transactions, so each step is one statement or one batch with its conditions in SQL. Spending a code is a `DELETE … RETURNING`, so two requests cannot both use it.

## Encryption keys

Every payload is encrypted on the client ([encryption](../../docs/decisions/encryption.md)); the relay refuses plaintext. The server keeps each account's key bundle, which only the user's passphrase opens, and never sees the passphrase or the key.

- **Conditional in SQL:** a save applies only if the account's current key ID is `replaces`, so two devices setting up at once cannot both win.
- **A new key ID means new spaces.** The same batch removes the account's space in every app and gives it a new one in the app that saved, then the old spaces' records are deleted, since nothing could decrypt them; other apps get theirs on their next `me`; devices still bound to the old space get a `SpaceMismatchError` instead of mixing keys in one space. Saving the same key ID, after a passphrase change, keeps the space. The deletion is not retried: if it fails after the account has moved, what is left stays unreadable.
- The server checks only the bundle's key ID and size (4 KB); the rest is the client's.

## Tests

Tests named `*.worker.test.ts` run inside workerd through `@cloudflare/vitest-plugin`, against `src/test-worker.ts`, configured by `wrangler.jsonc`, with `migrations/` applied. After changing `wrangler.jsonc`, run `pnpm types` here. The relay's tests run there too, and `src/relay/test-utils.ts` (exported, unpublished, as `./test-utils`) runs the relay for Node tests elsewhere from `wrangler.relay-test.jsonc`.

## Requirements

### Server (`src/index.ts`)

- An app's Worker serves sign-in, key bundles and sync with one call, under `/api/`, and handles every other path itself
- Clients can exchange changes through the server, which orders them
- Unknown paths and methods under `/api/` are refused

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
- An account has a space of its own in each app sharing the database, and only a session for that account may push, pull or listen to it

### Keys (`src/keys.ts`, `src/routes/keys.ts`)

- An account's key bundle can be read and saved only with a session for that account
- The server stores key bundles without being able to open them
- A save that does not replace the account's current key changes nothing, so devices saving at once cannot overwrite each other
- A new key moves the account to a new, empty space and deletes its spaces in every app; a new passphrase for the same key does neither
- The server refuses payloads that are not encrypted

### Schema (`migrations/`)

- A new database gets the whole schema from one migration
