# Early Bird Studio

[![Test](https://github.com/byearlybird/studio/actions/workflows/test.yml/badge.svg)](https://github.com/byearlybird/studio/actions/workflows/test.yml)
[![License: MPL 2.0](https://img.shields.io/badge/license-MPL--2.0-blue.svg)](LICENSE)

A small suite of calm, private apps for Apple devices and the web, and the
accounts and sync they share. Everything a person writes stays on their
device and syncs between their devices end-to-end encrypted; the server only
ever holds ciphertext.

## The apps

### Notebook

<!-- Screenshot: apps/notebook -->

A minimal notebook: a ruled list of entries you edit in place, filed under the
day they belong to. Tasks, habits and your iCloud or Fastmail
calendar events sit beside the notes, and each week can end with a short recap. Runs on iOS, and
on the web at [notebook.byearlybird.com](https://notebook.byearlybird.com).
[README](apps/notebook/README.md)

### Plates

<!-- Screenshot: apps/plates -->

A food journal for eating by feel rather than by calories. After a meal, rate
how full you are and how healthy the plate was; Trends shows how often meals
land on target over the months. Runs on iOS.
[README](apps/plates/README.md)

## Starling, accounts and sync

The apps keep their records in [StarlingDB](https://starlingdb.dev), a
local-first database, and sign in and sync through Starling, written for them:

- **Local first.** Reads and writes go to a StarlingDB file on the device, so
  the apps work offline and signed out.
- **End-to-end encrypted.** Records are sealed on the device with the account's
  key, which a new device unlocks with the user's passphrase. The server never
  holds the key or the passphrase.
- **On the edge.** The server is a Cloudflare Worker with one SQLite-backed
  Durable Object per account's space, and accounts in D1. Sign-in is a code sent
  by email.

Start with the [client README](packages/starling-client/README.md).

```mermaid
graph LR
  apps[notebook, plates] --> app["@studio/app"]
  app --> client[starling-client] --> protocol[starling-protocol]
  app --> ui["@byearlybird/ui, on npm"]
  api[apps/api Worker] --> protocol
```

## Repository layout

| Path                                                                                   | What it is                                                                                                                                      |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [`apps/notebook`](apps/notebook/README.md), [`apps/plates`](apps/plates/README.md)     | The apps: React pages that install to a home screen                                                                                             |
| [`apps/api`](apps/api/README.md)                                                       | `earlybird-sync`, the Worker every app signs in and syncs through, and that runs the few features needing a model                               |
| [`packages/starling-*`](packages/starling-client/README.md)                            | Starling: the session, and what it shares with the server                                                                                       |
| [`packages/app`](packages/app/README.md), [`packages/utils`](packages/utils/README.md) | What the apps share: account screens and saving, and small helpers. The design system is [`@byearlybird/ui`](https://github.com/byearlybird/ui) |

## Running it

Needs Node 24 and pnpm.

```sh
pnpm install
pnpm dev:api                        # the api Worker on port 8788
pnpm dev:notebook                   # the notebook in a browser
pnpm dev:plates                     # Plates in a browser
```

```sh
pnpm check      # format, lint and types
pnpm test       # every package's tests
pnpm build
```

Each app's README covers its own commands and releasing.

## License

[Mozilla Public License 2.0](LICENSE).
