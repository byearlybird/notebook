# Notebook

A minimal, private notebook by early bird: a ruled list of notes and tasks you
edit in place, filed under the day they belong to. It works offline and signed
out, and syncs end-to-end encrypted when you sign in. The server can see dates,
pins, how entries nest and which tasks are done, but not what any of it says.

Needs Safari 17.5, Chrome 123 or Firefox 120, as its colors use `light-dark()`.

**Status:** beta. Live at [notebook.byearlybird.com](https://notebook.byearlybird.com).

![The notebook's Home view: today's notes and tasks, with the month calendar beside them](docs/screenshot.png)

## Develop locally

Needs Bun 1.5 and Node 24. Run everything from the repo root:

```sh
bun install
bun dev:notebook         # the page at http://localhost:1420
bun test apps/notebook   # unit tests
bun run build            # build to dist/
```

One optional Worker adds features; without it the page still works, signed
out:

| Run beside it | Port | Adds                                                                                 |
| ------------- | ---- | ------------------------------------------------------------------------------------ |
| `bun dev:api` | 8788 | Sign-in, sync and weekly recaps. Codes print in its terminal. Needs `wrangler login` |

Merging to `main` deploys it. The dev server (`dev.ts`) runs no service worker, so
test offline and install behaviour against a build (`build.ts`). Reload the page
after changing what a web worker runs, as hot reloading only updates the page.

## Where things live

Each notebook is a StarlingDB file of its own, and a home database lists them:

- `src/notebooks/notebook-list.ts`: the home database.
- `src/notebooks/all-notebooks.ts`: every notebook as one handle, for signing
  in, signing out and the check for unsent changes.
- `src/client.ts`: how each file is opened and synced.
- `src/libs/encryption.ts`: how an account's private fields are encrypted.
  `src/records.ts` lists them.
- `src/notebooks/open-notebook.ts`: which notebook this device has open.

Each feature's records, queries, mutators and logic sit in `src/libs/<feature>`,
which imports nothing of React or the page. The rest of `src/` is the page:
views, hooks and how the libs are put together.
