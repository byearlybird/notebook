# Early Bird Studio

[![Test](https://github.com/byearlybird/studio/actions/workflows/test.yml/badge.svg)](https://github.com/byearlybird/studio/actions/workflows/test.yml)
[![License: MPL 2.0](https://img.shields.io/badge/license-MPL--2.0-blue.svg)](LICENSE)

A small suite of calm, private apps for Apple devices and the web, and the
accounts and sync they share. What a person writes stays on their device and
syncs between their devices end-to-end encrypted. The server can see dates and
how entries are arranged, but not what they say.

## The apps

### Notebook

<!-- Screenshot: apps/notebook -->

A minimal notebook: a ruled list of entries you edit in place, filed under the
day they belong to. Tasks, habits and your iCloud or Fastmail
calendar events sit beside the notes, and each week can end with a short recap. Runs on iOS, and
on the web at [notebook.byearlybird.com](https://notebook.byearlybird.com).
[README](apps/notebook/README.md)

## Starling, accounts and sync

The apps keep their records in [StarlingDB](https://starlingdb.dev), a
local-first database, and sign in and sync through Starling, written for them:

- **Local first.** Reads and writes go to a StarlingDB file on the device, so
  the apps work offline and signed out.
- **End-to-end encrypted.** Each app encrypts its private fields on the device,
  before StarlingDB stores them, with the account's key, which a new device
  unlocks with the user's passphrase. The server never holds the key or the
  passphrase. It can read the fields an app leaves out, which the notebook lists
  in [`records.ts`](apps/notebook/src/records.ts).
- **On the edge.** The server is a Cloudflare Worker with one SQLite-backed
  Durable Object per account's space, and accounts in D1. Sign-in is a code sent
  by email.

Start with the [client README](packages/starling-client/README.md).

```mermaid
graph LR
  apps[notebook] --> app["@studio/app"]
  app --> client[starling-client] --> contract["@studio/contract"]
  apps --> contract
  app --> ui["@byearlybird/ui, on npm"]
  api[apps/api Worker] --> contract
  ai[apps/ai Worker] --> contract
```

## Repository layout

| Path                                                                                   | What it is                                                                                                                                      |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [`apps/notebook`](apps/notebook/README.md)                                             | The app: a React page that installs to a home screen                                                                                            |
| [`apps/api`](apps/api/README.md)                                                       | `earlybird-sync`, the Worker every app signs in and syncs through                                                                               |
| [`apps/ai`](apps/ai/README.md)                                                         | `earlybird-ai`, the Worker behind the few features needing a model                                                                              |
| [`packages/starling-client`](packages/starling-client/README.md)                       | Starling in an app's page: the session, the account's key and which files sync                                                                  |
| [`packages/contract`](packages/contract/README.md)                                     | The API's routes and shapes, which the apps and the Worker share                                                                                |
| [`packages/app`](packages/app/README.md), [`packages/utils`](packages/utils/README.md) | What the apps share: account screens and saving, and small helpers. The design system is [`@byearlybird/ui`](https://github.com/byearlybird/ui) |

## Running it

Needs Bun 1.5 and Node 24.

```sh
bun install
bun dev:api                         # the api Worker on port 8788
bun dev:ai                          # the ai Worker on port 8789
bun dev:notebook                    # the notebook in a browser
```

```sh
bun check       # format, lint and types
bun run test    # every package's tests
bun run build
```

Each app's README covers its own commands and releasing.

## License

[Mozilla Public License 2.0](LICENSE).
