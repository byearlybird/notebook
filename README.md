# Early Bird Studio

[![Test](https://github.com/byearlybird/studio/actions/workflows/test.yml/badge.svg)](https://github.com/byearlybird/studio/actions/workflows/test.yml)
[![License: MPL 2.0](https://img.shields.io/badge/license-MPL--2.0-blue.svg)](LICENSE)

A small suite of calm, private apps for Apple devices and the web, and the
local-first sync engine they share. Everything a person writes stays on their
device and syncs between their devices end-to-end encrypted; the server only
ever holds ciphertext.

## The apps

### Notebook

<!-- Screenshot: apps/notebook -->

A minimal notebook: a ruled list of entries you edit in place, filed under the
day they belong to. Tasks, habits and the device's calendar events sit beside
the notes, and each week can end with a short recap. Runs on macOS and iOS, and
on the web at [notebook.byearlybird.com](https://notebook.byearlybird.com).
[README](apps/notebook/README.md)

### Plates

<!-- Screenshot: apps/plates -->

A food journal for eating by feel rather than by calories. After a meal, rate
how full you are and how healthy the plate was; Trends shows how often meals
land on target over the months. Runs on iOS.
[README](apps/plates/README.md)

## Starling, the sync engine

The apps are built on Starling, a local-first database written for them:

- **Local first.** Reads and writes go to SQLite on the device, so the apps
  work offline and signed out. In the native apps that is a file opened by a
  Rust plugin; on the web, SQLite's WebAssembly build in the browser's private
  file system.
- **End-to-end encrypted.** Records are sealed on the device with the account's
  key, which a new device unlocks with the user's passphrase. The relay refuses
  plaintext.
- **On the edge.** The relay is a Cloudflare Worker with one SQLite-backed
  Durable Object per account's space, and accounts in D1. Sign-in is a code sent
  by email.

Start with the [client README](packages/starling-client/README.md).

```mermaid
graph LR
  apps[notebook, plates] --> app["@studio/app"]
  app --> react[starling-react] --> client[starling-client] --> protocol[starling-protocol]
  app --> ui["@studio/ui"]
  sync[apps/sync Worker] --> server[starling-server] --> protocol
```

## Repository layout

| Path                                                                                                                           | What it is                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`apps/notebook`](apps/notebook/README.md), [`apps/plates`](apps/plates/README.md)                                             | The apps: React pages that Tauri ships as native apps                                                                                                                                                                 |
| [`apps/sync`](apps/sync/README.md)                                                                                             | `earlybird-sync`, the Worker every app signs in and syncs through                                                                                                                                                     |
| [`apps/ai`](apps/ai/README.md)                                                                                                 | A stateless Worker for the few features that need a model, built so it can't tell who asked                                                                                                                           |
| [`apps/ui`](apps/ui/README.md)                                                                                                 | A gallery of the shared components                                                                                                                                                                                    |
| [`packages/starling-*`](packages/starling-client/README.md)                                                                    | Starling: client, React bindings, server and wire protocol                                                                                                                                                            |
| [`packages/app`](packages/app/README.md), [`packages/ui`](packages/ui/README.md), [`packages/utils`](packages/utils/README.md) | What the apps share: account screens and saving, the design system, and small helpers                                                                                                                                 |
| `plugins/`                                                                                                                     | Tauri plugins in Rust: [SQLite](plugins/tauri-plugin-sqlite/README.md), [calendars](plugins/tauri-plugin-calendar/README.md) through EventKit, and [keyboard](plugins/tauri-plugin-keyboard/README.md) tuning for iOS |
| [`docs/decisions`](docs/decisions/README.md)                                                                                   | Why it's built this way, and what was turned down                                                                                                                                                                     |

## Stack

TypeScript and React 19, Tailwind CSS v4, Tauri 2 with Rust plugins, Cloudflare
Workers with Durable Objects and D1, and SQLite throughout. pnpm runs the
workspace; Vite+ builds, tests with Vitest, lints with Oxlint and formats with
Oxfmt.

## Running it

Needs Node 24 and pnpm. The native apps also need a Mac with Xcode and Rust
([Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/)).

```sh
pnpm install
pnpm dev:sync                       # the sync Worker on port 8788
pnpm --filter notebook dev:web      # the notebook in a browser
pnpm --filter notebook tauri dev    # the notebook as a macOS app
```

```sh
pnpm check      # format, lint and types
pnpm test       # every package's tests
pnpm build
```

Each app's README covers its own commands and releasing.

## How it's made

Decisions are written down in [`docs/decisions`](docs/decisions/README.md), one
short record per topic, kept current as they change. The code is written with
an AI-assisted workflow; the engineering standards it follows are in
[`CLAUDE.md`](CLAUDE.md).

## License

[Mozilla Public License 2.0](LICENSE).
