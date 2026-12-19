# Notebook

A minimal, private notebook by early bird: a ruled list of notes and tasks you
edit in place, filed under the day they belong to. It works offline and signed
out, and syncs end-to-end encrypted when you sign in.

**Status:** beta. Live at [notebook.byearlybird.com](https://notebook.byearlybird.com).

![The notebook's Home view: today's notes and tasks, with the month calendar beside them](docs/screenshot.png)

## Try it

Open [notebook.byearlybird.com](https://notebook.byearlybird.com) and choose
**Not now** at the sign-in prompt. You land on today; click **Note** and type.
Nothing leaves the device until you sign in.

To run it yourself, see [Develop locally](#develop-locally).

## Features

- **Edits like a text editor.** Enter, Backspace, Tab and the arrow keys work
  across rows and days; pasting a Markdown list keeps its nesting and checkboxes.
- **Notes, tasks and habits by day.** Tasks complete in place, and
  the Tasks tab gathers every open one, with a review that steps through those
  left on past days. The Habits tab is where habits are added and edited, and
  reads them back: a month of days done for each, and the days done per week
  over the last twelve, and a tap on a habit's icon marks today done.
- **Several notebooks.** Switch at the head of the sidebar, or from the
  notebook button on a phone. Search, Tasks, Habits and backups cover the open
  one.
- **Your calendar beside your notes.** Events from iCloud or Fastmail show
  read-only, and one click adds an event to the day's notes.
- **Weekly recaps.** A short summary of the week, written on request.
- **Private by design.** Records are sealed on the device with a key only your
  passphrase unlocks; the server holds ciphertext.

## Configuration

There are no settings files. In development, two optional Workers add features:

| Run beside it   | Port | Adds                                          |
| --------------- | ---- | --------------------------------------------- |
| `pnpm dev:sync` | 8788 | Sign-in and sync. Codes print in its terminal |
| `pnpm dev:ai`   | 8787 | Weekly recaps. Needs `wrangler login`         |

Without them the page still works, signed out.

## Develop locally

Needs Node 24 and pnpm. Run everything from the repo root:

```sh
pnpm install
pnpm dev:notebook                         # the page at http://localhost:1420
pnpm exec vp run --filter notebook test   # unit tests
pnpm exec vp run --filter notebook build  # type-check and build to dist/
```

`dev:notebook` prints `Local: http://localhost:1420/`. Merging to `main`
deploys it. A pull request gets a Preview of the page, which opens
signed out and empty.

- On Safari, the page needs 16.4 or later.
- The dev server runs no service worker: test offline and install behaviour
  against a build.
- Records live in the browser's storage for the site, which a browser can
  clear. Signed out, a backup from Settings is the only other copy.

## Where things live

Each notebook is a StarlingDB file of its own, and a home database lists them
([several databases](../../docs/adr/0010-a-space-holds-several-databases.md)):

- `src/notebooks/notebook-list.ts`: the home database. The first notebook is
  the file the only notebook had, so what a device holds carries over.
- `src/notebooks/all-notebooks.ts`: every notebook as one handle, for signing
  in, signing out and the check for unsent changes.
- `src/client.ts`: how each file is opened and synced.
- `src/notebooks/open-notebook.ts`: which notebook this device has open.

## How it fits in this repo

- [`@studio/app`](../../packages/app/README.md): the account screens, saving
  and what joins a session to the database.
- [`@byearlybird/ui`](https://github.com/byearlybird/ui): the design system. Read it
  before adding styles; the color palette is closed.
- [`@byearlybird/starling-client`](../../packages/starling-client/README.md):
  sign-in, the passphrase and the account's key.
- [`apps/sync`](../sync/README.md): the Worker it signs in and syncs through.
- [`apps/ai`](../ai/README.md): the Worker that writes recaps.

## Links

- Decisions: [records](docs/adr/0001-entries-are-records-edited-one-row-at-a-time.md),
  [StarlingDB](../../docs/adr/0005-app-records-in-starlingdb.md),
  [several notebooks](../../docs/adr/0010-a-space-holds-several-databases.md),
  [calendars](../../docs/adr/0008-calendars-over-caldav.md)
- Engineering standards: [CLAUDE.md](../../CLAUDE.md)
- License: [MPL 2.0](../../LICENSE)
