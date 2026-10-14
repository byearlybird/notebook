# notebook

A minimal notebook app built with React + Vite. Entries are a
ruled list you edit in place, grouped under the day they are filed under: `+`
opens a row, Enter commits it and opens the next, Shift+Enter inserts a line
break, Escape discards a draft, and clearing a row's text deletes it. Long text
wraps in both the editor and the settled row.

Everything is stored locally in the browser; there are no accounts and no
sync. Entries live in an IndexedDB database named `notebook`, managed by Dexie
(`src/notebook-database.ts`). Each entry is stored whole, keyed by id, in the
same shape the app uses, and Zod validates entries before they are written.
The notes and tasks discriminated union keeps `type` and `status` a valid pair.

The domain is split across `src/entries/`. An eager TanStack DB Query Collection
is the in-memory view. Collection mutations update it optimistically and persist
through a small Dexie repository, and updates write only the fields that
changed, so concurrent edits from another tab are not overwritten. Every
successful write refetches the table so the optimistic state is replaced by what
was stored, and a Dexie `liveQuery` feeds the table into the view whenever it
changes, so a change made in another tab appears here too. `useLiveQuery` owns
root filtering and ordering for the daily and weekly views. A small tree
materializer assembles the flat parent relation into an arbitrary-depth tree,
and the daily view pads query results with empty calendar days for display.

Edits save as you type, debounced, and flush on blur -- the row you are in
renders from a local buffer rather than from the cache, so the caret never waits
even on the optimistic write.

A row is a note or a task. The two controls are split by how often you reach
for them: a task's circle is a checkbox, clicked whenever you finish something,
while the type picker only appears in the row you are editing -- classification
is a one-time act, so it stays out of the list at rest. The picker takes the
right edge while you are in a row, which also makes it the legend for what a
minus and a circle mean. A new row opens as whatever type you last picked, so
adding several tasks in a row means choosing once.

Rows carry fractional rank keys. Those ranks are comparable within one sibling
scope, allowing a drag or nesting change to write only the moved entry instead
of renumbering its neighbours.

Days are separated by a sticky header -- Today and Yesterday by name, older
ones by date with the weekday alongside. Each entry's date-time remains an ISO
string rather than a `Date`, so what is stored is exactly what is in memory.
Date labels come from `@studio/utils` (`formatCalendarDate`), so the formatting
rules are stated once. The daily-notes view includes every date from last week,
this week, and next week, opening at today and advancing at local midnight.

Styling comes from `@studio/ui` -- read that package's README before adding
any, since the color palette is deliberately closed.

Run these from the repo root:

```sh
pnpm install
pnpm dev:notebook                         # browser at http://localhost:1420
pnpm exec vp run --filter notebook build  # production web bundle
pnpm exec vp run --filter notebook test   # unit tests (Vitest)
pnpm exec vp run --filter notebook preview
```

The app installs as a PWA: `vite-plugin-pwa` generates the manifest and a
Workbox service worker that precaches the shell, so it opens offline.
`src/pwa.ts` registers the worker, and `UpdatePrompt` asks before reloading into
a new version. The dev server does not run the service worker, so test offline
and install behaviour with `build` and `preview`.

The build outputs a static `dist/` with no server-side component. It deploys as
a Cloudflare Workers static-assets site (`wrangler.jsonc`), served from
`notebook.byearlybird.com`, with unknown paths falling back to `index.html`:

```sh
pnpm exec vp run --filter notebook release # build, then wrangler deploy
```
