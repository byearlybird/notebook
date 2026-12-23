# API

`earlybird-sync`: the Worker every early bird app signs in and syncs through,
and that runs the few features needing a model. What a person
writes is encrypted on the device, so the server stores fields it can't read
among ones it can, such as dates, and no Worker a request passes through keeps
logs.

Each app's Worker forwards its origin's `/api/` here, naming the app in the
`earlybird-app` header.

The routes are [`@studio/contract`](../../packages/contract/README.md), served
with oRPC's `OpenAPIHandler`. `POST /api/database/sync` is the one outside it:
the space's Durable Object answers it, and the Worker passes the answer on.

- `src/auth`: sign-in by emailed code, sessions, and each account's space in
  each app.
- `src/sync`: each account's key bundle and its spaces' databases, one Durable
  Object per space.
- `src/ai`: `/api/ai/recap`, which takes `{ "text": "…" }` and reads no session.
- `migrations/`: the accounts D1 schema.

## Run it locally

Needs Node 24 and pnpm. From the repo root:

```sh
pnpm install
pnpm dev:api                         # serves on http://localhost:8788
pnpm exec vp run --filter api test   # runs inside workerd
pnpm exec vp run --filter api types  # after changing bindings
```

`dev:api` first applies the D1 migrations to a local database in
`apps/api/.wrangler`. Sign-in codes print in its terminal instead of being
emailed. The models only run on Cloudflare, so it needs `wrangler login`. For
the full flow, run `pnpm dev:notebook` beside it and sign in at
http://localhost:1420.
