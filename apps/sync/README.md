# Sync API

`earlybird-sync`: the API every early bird app signs in and syncs through.
An account is one email and one passphrase across apps, and everything it
syncs is sealed on the device, so the server stores records it can't read.

Ask for a sign-in code, against a local server:

```sh
curl -X POST http://localhost:8788/api/auth/code \
  -H 'earlybird-app: notebook' \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com"}'
```

```json
{ "kind": "sent" }
```

## Base URL

Every route is under `/api/`. In production each app's page calls its own
origin, such as `https://notebook.byearlybird.com/api/`, and that app's Worker
forwards the request here, naming the app in the `earlybird-app` header.
Requests without a known app get a 400. To host your own, it is a Cloudflare
Worker with a D1 database and a Durable Object namespace:
[serving it](https://github.com/byearlybird/studio/blob/main/packages/starling-server/docs/serving.md).

## Credentials

There are no API keys. A user signs in with a six-digit code emailed to them:
`POST auth/code`, then `POST auth/verify` with `{"email":"you@example.com","code":"123456"}`,
which sets an `HttpOnly` session cookie. Locally the code prints in the
server's terminal instead of being emailed.

## Reference

- **Routes:** there is no OpenAPI spec. The route table is in
  [serving it](https://github.com/byearlybird/studio/blob/main/packages/starling-server/docs/serving.md). One route is this
  Worker's own: `POST /api/caldav`, which relays a signed-in user's calendar
  reads to iCloud or Fastmail ([calendars](https://github.com/byearlybird/studio/blob/main/docs/adr/0008-calendars-over-caldav.md)).
- **Errors:** JSON, `{ "error": "Invalid email address" }`, with a 4xx status
  that says what kind: 400 malformed, 401 no session, 403 not yours, 409 a key
  conflict, 410 a deleted space.
- **Rate limits:** on sign-in only. Past them the reply is a 429 with
  `Retry-After`; the numbers are in
  [sign-in](https://github.com/byearlybird/studio/blob/main/packages/starling-server/docs/sign-in.md).
- **Pagination:** none. Sync is StarlingDB's own protocol, passed through
  unread.

## Versioning

The API is unversioned and has no deprecation policy. Its only clients are the
studio's apps, which live in the same repo and deploy on the same merge, so a
breaking change ships with the client change that needs it. Don't build a
third-party client against it.

## Run it locally

Needs Node 24 and pnpm. From the repo root:

```sh
pnpm install
pnpm dev:sync   # serves on http://localhost:8788
```

`dev:sync` first applies the D1 migrations to a local database, so there is
nothing else to set up; the data lives in `apps/sync/.wrangler`. It runs the
`development` environment of `wrangler.jsonc`, which prints sign-in codes and
lifts the code-request limits. For the full flow, run `pnpm dev:notebook`
beside it and sign in at http://localhost:1420.

```sh
pnpm exec vp run --filter sync test   # the CalDAV route
pnpm exec vp run --filter sync types  # after changing bindings
```

Everything but `/api/caldav` is
[`@byearlybird/starling-server`](https://github.com/byearlybird/studio/blob/main/packages/starling-server/README.md) and is
tested there.

## Links

- Decisions: [Starling's packages](https://github.com/byearlybird/studio/blob/main/docs/adr/0001-starling-as-private-workspace-packages.md),
  [web apps](https://github.com/byearlybird/studio/blob/main/docs/adr/0006-apps-are-installable-web-pages.md),
  [encryption](https://github.com/byearlybird/studio/blob/main/docs/adr/0003-end-to-end-encryption-unlocked-by-a-passphrase.md)
- License: [MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE)
