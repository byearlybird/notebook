# Plates

A food journal by early bird for eating by feel rather than by calories. After
a meal, rate how full you are and how healthy the plate was; Trends shows how
often meals land on target. It works offline and signed out, and syncs
end-to-end encrypted when you sign in.

**Status:** beta. Live at [plates.byearlybird.com](https://plates.byearlybird.com).

![Plates' timeline: meals under their day, each with a fullness and a health rating](docs/screenshot.png)

## Try it

Open [plates.byearlybird.com](https://plates.byearlybird.com), choose
**Not now** at the sign-in prompt, then **Log food**. Name the meal, set the two
sliders and save: it appears on the timeline under Today. Nothing leaves the
device until you sign in, apart from each meal's name, sent anonymously to pick
its icon.

To run it yourself, see [Develop locally](#develop-locally).

## Features

- **Two ratings, five seconds.** Fullness (1–10, aim for 6–7) and health (1–5,
  aim for 4+). A snack takes only the health rating.
- **Trends.** How often meals are in range over 7, 30 or 90 days, and month by
  month.
- **An icon for every meal.** Picked from the meal's name, in place of a photo.
- **Backup and restore.** Every meal as one JSON file.
- **Private by design.** Meals are sealed on the device with a key only your
  passphrase unlocks; the server holds ciphertext.

## Configuration

There are no settings files. In development, two optional Workers add features:

| Run beside it   | Port | Adds                                          |
| --------------- | ---- | --------------------------------------------- |
| `pnpm dev:sync` | 8788 | Sign-in and sync. Codes print in its terminal |
| `pnpm dev:ai`   | 8787 | Meal icons. Needs `wrangler login`            |

Without them the page still works, signed out, with a fork and knife for every
icon.

## Develop locally

Needs Node 24 and pnpm. Run everything from the repo root:

```sh
pnpm install
pnpm dev:plates                         # the page at http://localhost:1426
pnpm exec vp run --filter plates test   # unit tests
pnpm exec vp run --filter plates build  # type-check and build to dist/
```

`dev:plates` prints `Local: http://localhost:1426/`. Merging to `main` deploys
it.

- On Safari, the page needs 16.4 or later.
- The dev server runs no service worker: test offline and install behaviour
  against a build.
- Records live in the browser's storage for the site, which a browser can
  clear. Signed out, a backup from Settings is the only other copy.

## How it fits in this repo

- [`@studio/app`](../../packages/app/README.md): the account screens and what
  joins a session to the database.
- [`@byearlybird/ui`](https://github.com/byearlybird/ui): the design system, including the
  charts and stat cards.
- [`@byearlybird/starling-client`](../../packages/starling-client/README.md):
  sign-in, the passphrase and the account's key.
- [`apps/sync`](../sync/README.md): the Worker it signs in and syncs through.
- [`apps/ai`](../ai/README.md): the Worker that picks icons.

## Links

- Decisions: [StarlingDB](../../docs/adr/0005-app-records-in-starlingdb.md),
  [the ai Worker](../../docs/adr/0007-anonymous-stateless-ai-worker.md)
- Engineering standards: [CLAUDE.md](../../CLAUDE.md)
- License: [MPL 2.0](../../LICENSE)
