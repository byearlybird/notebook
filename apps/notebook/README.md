# Notebook

A minimal, private notebook by early bird: a ruled list of notes and tasks you
edit in place, filed under the day they belong to. It works offline and signed
out, and syncs end-to-end encrypted when you sign in. The server can see dates,
pins, how entries nest and which tasks are done, but not what any of it says.

Needs Safari 18.2, Chrome 140 or Firefox 133, as accounts use
`Uint8Array.fromBase64()`.

**Status:** beta. Live at [notebook.byearlybird.com](https://notebook.byearlybird.com).

![The notebook's Home view: today's notes and tasks, with the month calendar beside them](docs/screenshot.png)

## Develop locally

Needs Bun 1.5. Run everything from the repo root:

```sh
bun install
bun dev:notebook         # the page at http://localhost:1420
bun test apps/notebook   # unit tests
bun run build            # build to dist/
```

Two features need setting up; without them the page still works, signed out:

- Sign-in and sync, on port 3000: clone
  [Starling](https://github.com/byearlybird/starling) and follow its README.
- Weekly recaps: `OPENAI_API_KEY=…` in `apps/notebook/.env`.

A build uses the live Starling, whose address is in `src/starling-url.ts`.

The dev server (`dev.ts`) runs no service worker, so test offline and install
behaviour against a build, which `bun run --filter notebook start` serves on the
same port, given an OpenAI key. Reload the page
after changing what a web worker runs, as hot reloading only updates the page.

## Deploy

It runs on Railway, in a project of its own, from `Dockerfile`. The Deploy
workflow, started by hand, tests it, then uploads it:

```sh
gh workflow run deploy.yml --ref main
```

`.railway/railway.ts`, at the root, declares the project. Pushing doesn't apply
a change to it; the [Railway CLI](https://docs.railway.com/infrastructure-as-code)
does, with `railway config plan`, then `railway config apply`. To set it up again:

1. Run `railway init --name notebook`, then plan and apply.
2. Set `OPENAI_API_KEY` on the `notebook` service. It won't start without one.
3. Create a token for the production environment in the project's settings, and
   give it to the workflow with `gh secret set RAILWAY_TOKEN`.

## Where things live

`server/` serves the built page and its `/api/`: calendars, and the AI routes
through [`@studio/ai`](../../packages/ai/README.md).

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
