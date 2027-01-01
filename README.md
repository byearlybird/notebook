# Notebook

[![Test](https://github.com/byearlybird/notebook/actions/workflows/test.yml/badge.svg)](https://github.com/byearlybird/notebook/actions/workflows/test.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

A minimal, private notebook by early bird: a ruled list of notes and tasks you
edit in place, filed under the day they belong to. Habits and your iCloud or
Fastmail calendar events sit beside them, and each week can end with a short
recap. It works offline and signed out, and syncs end-to-end encrypted when you
sign in. The server can see dates, pins, how entries nest and which tasks are
done, but not what any of it says.

Needs Safari 18.2, Chrome 140 or Firefox 133, as accounts use
`Uint8Array.fromBase64()`.

**Status:** beta. Live at [notebook.byearlybird.com](https://notebook.byearlybird.com).

![The notebook's Home view: today's notes and tasks, with the month calendar beside them](site/public/notebook/screenshot.png)

## Develop locally

Needs Bun 1.5.

```sh
bun install
bun dev         # the page at http://localhost:1420
bun check       # format, lint and types
bun run test
bun run build   # build to dist/
bun dev:site    # the landing page in site/, at http://localhost:5173/notebook/
bun build:site  # build it to dist-site/
bun start       # serve the build, given an OpenAI key
```

Two features need setting up; without them the page still works, signed out:

- Sign-in and sync, on port 3000: clone
  [Starling](https://github.com/byearlybird/starling) and follow its README.
- Weekly recaps: `OPENAI_API_KEY=…` in `.env`.

A build uses the Starling at `STARLING_URL`, or the local one if that's unset.

The dev server (`dev.ts`) runs no service worker, so test offline and install
behaviour against a build. Reload the page after changing what a web worker
runs, as hot reloading only updates the page.

## The iOS and Mac apps

`src-tauri/` wraps the page in a [Tauri](https://tauri.app) app for iOS 18.2 and
macOS 15.2, and later. It needs Xcode and Rust and, for iOS, the
`aarch64-apple-ios` and `aarch64-apple-ios-sim` targets.

```sh
bun tauri ios dev "iPhone 17 Pro"   # in a simulator, with hot reloading
bun tauri ios build                 # carries the page from dist-app/, and uses the live servers
bun tauri dev                       # the same two, for the Mac
bun tauri build
```

What the apps do differently from the web page is in `src/platform/`. `src-tauri/plugins/tauri-plugin-keyboard`
is the native keyboard handling.

To release both, set `version` in `src-tauri/tauri.conf.json`, then push a tag to
match, such as `v0.7.0`. The iOS app goes to TestFlight, and the Mac app, for
Apple silicon, to a GitHub release as a notarized DMG, where installed Mac apps
find it and offer to update.

## Deploy

It runs on Railway, in one project with its Starling. A push to `main` deploys
once its tests pass.

`.railway/railway.ts` declares the project. Pushing doesn't apply a change to it;
the [Railway CLI](https://docs.railway.com/infrastructure-as-code) does, with
`railway config plan`, then `railway config apply`.

The landing page (`site/`) is a service of its own, `site`, which Railway hosts
as a static [Website](https://docs.railway.com/websites). `railway.ts` can't
declare that it's a Website, or its custom domain, `byearlybird.com`.

`site/public/_redirects` sends the bare domain to `/notebook`, as nothing else is on
it yet. Keep that a 302: browsers would remember a permanent redirect.

To add an environment, such as `stage`, with accounts and data of its own:

1. Run `railway environment new stage`, then `railway environment stage` to link it.
2. Plan and apply.
3. Set `OPENAI_API_KEY` on the `notebook` service, and `ADMIN_PASSWORD`, of at
   least 12 characters, on `starling`. Neither starts without its own.
4. Generate a domain for each service, then redeploy `notebook`, which is built
   with Starling's address and won't build without one.
5. Run `railway environment production` to link production again.

To set the project up from nothing, run `railway init --name notebook`, then
follow steps 2 to 4. For the first apply, leave out the `cdn` line of `site`, which
Railway refused on a new service. Then make `site` a Website with the
`serviceKindUpdate` mutation (`railway api describe ServiceKindUpdateInput`).
Custom domains are added in Railway too.

## Accounts and sync

The notebook keeps its records in [StarlingDB](https://starlingdb.dev), a
local-first database, and signs in and syncs through
[Starling](https://github.com/byearlybird/starling), a server written for it:

- **Local first.** Reads and writes go to a StarlingDB file on the device.
- **End-to-end encrypted.** Private fields are encrypted on the device, before
  StarlingDB stores them, with the account's key, which a new device unlocks with
  the user's password. The server never sees the key or the password, and a
  recovery code only the user has replaces a forgotten one. It can read the
  fields that [`records.ts`](src/records.ts) doesn't list.

## Where things live

`server/` serves the built page and its `/api/`: calendars, and the few features
needing a model (`server/ai`). It keeps no data, logs none of the text it's sent,
and reads no session but to check a calendar request's. `src/libs/recaps/recap-api.ts`
is what the page and server send each other for a recap.

Each notebook is a StarlingDB file of its own, and a home database lists them:

- `src/libs/notebooks/notebook-list.ts`: the home database.
- `src/notebooks/use-notebooks.ts`: the list the page shows, and the blank
  notebook it starts with.
- `src/client.ts`: Starling's client, which opens and syncs each database, and
  moves or deletes them all as the user signs in or out.
- `src/records.ts`: a notebook's records, and which of their fields an account
  encrypts.
- `src/notebooks/open-notebook.ts`: which notebook this device has open.

Each feature's records, queries, mutators and logic sit in `src/libs/<feature>`,
which imports nothing of React or the page. The rest of `src/` is the page:
views, hooks and how the libs are put together.

## License

[Apache 2.0](LICENSE)
