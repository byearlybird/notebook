# notebook

A minimal notebook app built with React + Vite, synced with Starling. Entries are a
ruled list you edit in place, grouped under the day they are filed under: `+`
opens a row, Enter commits it and opens the next, Shift+Enter inserts a line
break, Escape stops editing, and a row left empty is deleted (one with rows nested under it stays, empty). Long text
wraps in both the editor and the settled row. Rows otherwise behave like lines
in a text editor: Enter at the start of a row opens one above and in the middle
splits it, Backspace at the start joins it to the row above, the arrow keys move
line by line and step to the next row from its first or last line, and pasting
several lines makes a row of each. The keys are decided in `src/editor/entry-keys.ts`
and pastes in `src/editor/entry-paste.ts`; decision 0004 says why rows are records
rather than one document.

Entries are stored on the device and sync, end-to-end encrypted, through
[Starling](https://github.com/nickrmurphy/starling): `@byearlybird/starling-client`
in the browser, `@byearlybird/starling-react` for hooks, and
`@byearlybird/starling-server` in the Worker. The app works the same signed out;
signing in with an emailed code and choosing a passphrase starts sync, and notes
written before sign-in join the account. Nobody can recover a forgotten
passphrase: starting over deletes the synced notes. The account panel on the
Settings tab (from `@studio/app`),
covers signing in, the passphrase, and signing out, which removes the notes from that device. While the account waits on you -- a passphrase to choose or
enter, or a session that ended before everything synced -- the Settings tab
wears a dot, so it's seen from the other tabs.

Settings exports the whole notebook -- entries, habits and their check-ins -- as
one JSON file, and imports one back (`src/backup/`). A file is parsed whole at
the boundary and refused if any record is malformed. Importing only adds:
records already here are left alone, and the rest are added under an ID derived
from their own, since Starling never reuses a deleted ID. That makes importing
the same file twice a no-op while still restoring entries deleted since the
export. An import adds what it can't find in one transaction, or nothing.

`src/db.ts` declares one collection, `entries`, keyed by id and indexed by
`parentId`, `date`, `[date, parentId]`, `pinned`, and the `period` left on
entries from before pins. Each entry is stored whole, in the same shape
the app uses. `src/entries/entry-schema.ts` writes the type by hand: notes and
tasks are a union on `kind`, which keeps `kind` and `status` a valid pair, and
entry IDs are a branded `EntryID`, made only by `newEntryID` and `parseEntryID`
(see `docs/decisions/0001`). Starling doesn't validate records, so new entries
are built field by field, and view-only keys such as a tree node's `children`
never reach storage.

The domain is split across `src/entries/`. `createEntryActions` runs each edit
as one Starling transaction, so a second keystroke never computes its placement
from rows the first is changing, and updates write only the fields that change,
so a content edit never overwrites a move made on another device. Conflicting
edits to the same field resolve by the server's order: the later one wins.
`useQuery` re-reads a view's filing after every commit, from this tab, another
tab, or sync, and owns root filtering and ordering for the days and for
Pinned. A small tree materializer assembles the flat parent relation into an
arbitrary-depth tree. Edits on two devices can leave an entry whose parents
never reach a root -- its parent deleted elsewhere, two entries indented under
each other, or a child left on its root's old date -- so those show at the top
level rather than disappearing. The daily view pads query results with empty
calendar days for display.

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

Days are separated by a sticky header -- Yesterday, Today and Tomorrow by
name, other days by date with the weekday alongside. Each entry's date-time remains an ISO
string rather than a `Date`, so what is stored is exactly what is in memory.
Date labels come from `@studio/utils` (`formatCalendarDate`), so the formatting
rules are stated once. The daily-notes view includes every date from last week,
this week, and next week, opening at today and advancing at local midnight.

The app has tabs: Home, the days and Pinned above, Tasks, Habits and Settings. A
wide screen switches between them from the nav sidebar on the left, with
Settings pinned to its foot; a phone, from a tab bar
along the bottom that steps aside while the keyboard is up. Tasks lists every
incomplete task in the notebook under Today, Past and Upcoming, in the order
its day shows it (`src/tasks/`). A task
ticked off there stays, checked, until you leave the tab, and its date opens
that day in Home, where it is edited.

Habits shows a row of lanes per week, newest first: each habit's days stamped
with its icon where it was done and dotted where it was missed, from the day it
began until today (`src/habits/habit-lanes.ts`). Tapping a day marks it or
undoes it, as the habit buttons in Home's day headers do. Up to three habits
are active at once; they are added and archived from a drawer on the tab, and
an archived habit keeps a lane only in weeks it was done.

On a wide screen Home's right sidebar holds the month calendar over Pinned:
every pinned entry in the notebook, oldest day first, whichever day is on
screen. A pinned entry stays on its own day too; it's one record shown in both
places. Only a top-level entry is pinned, and its nested entries come with it.
Pin or unpin from the toolbar, or drag an entry into Pinned; `+` there adds a
pinned entry to today, and a row added in Pinned is pinned. Nesting an entry
unpins it. Pins replaced entries filed under a week; on opening, the app pins
any left from before, on the day each was created (`src/entries/pin-week-entries.ts`,
decision 0005). Below Tailwind's `lg` breakpoint the columns stack into one, still a
single component tree so the row being edited survives a rotation: `MobileTopBar` stands in
for the sidebars, opening the month calendar and Pinned as bottom sheets.
Clicking the bullet of a note with nested entries folds them away, and the
bullet wears a ring while folded. The fold is stored on the entry's
`collapsed` field and syncs like any other edit. A task's checkbox is taken,
so a task folds from the toolbar, and its checkbox wears the ring. Tab into a
folded entry unfolds it.

Pressing and holding any saved row for 300ms lifts it to drag, with a mouse or
a finger. With a mouse, hovering a row also shows a grip in its left gutter
that drags it without the hold. The row being edited carries `EntryToolbar`.
The kinds lead it and the kind's own tools end it: a
task's complete and cancel, a top-level note's extract. Neither end moves; the
actions between them scroll sideways when they don't fit. Those are outdent,
indent, fold, pin (top-level rows only), move to date, copy, which copies the entry's text, or with children the whole tree as a
Markdown list (`src/editor/entry-copy.ts`),
and last delete (disabled on a row with children, since there is no undo). Move
to date opens the month calendar, in a dialog or, on a narrow screen, a bottom
sheet; the day picked takes the entry and everything nested under it, last
among its entries, while the view stays where it was. Only a top-level entry
moves this way, since a nested one is filed with its root; a pinned entry
stays pinned. A cancelled task keeps its place with an X for a
check, struck through; like a completed one it leaves the Tasks tab and isn't
carried forward, and tapping its checkbox reopens it. Every toolbar action has a
shortcut while the row is edited (`SHORTCUTS` in `src/editor/entry-keys.ts`), and with a
mouse each button's tooltip shows it. With a mouse the toolbar floats at the
bottom of the window, centred under the days; where the primary pointer is
coarse it spans the screen, held above the keyboard by `useKeyboardInsetPx`,
and glyphs get larger hit areas.
Shift+Enter line breaks and Escape have no touch equivalent; tapping away
stops editing.

Styling comes from `@studio/ui` -- read that package's README before adding
any, since the color palette is deliberately closed.

Run these from the repo root:

```sh
pnpm install
pnpm dev:notebook                         # browser at http://localhost:1420
pnpm exec vp run --filter notebook build  # production bundle: client and Worker
pnpm exec vp run --filter notebook test   # unit tests (Vitest)
pnpm exec vp run --filter notebook preview
```

The app installs as a PWA: `vite-plugin-pwa` generates the manifest and a
Workbox service worker that precaches the shell, so it opens offline.
`registerServiceWorker` from `@studio/app/pwa` registers the worker, and
`UpdatePrompt` asks before reloading into a new version. The dev server does not run the service worker, so test offline
and install behaviour with `build` and `preview`.

The Worker (`worker/index.ts`) serves Starling's routes under `/relay/`:
sign-in, key bundles and sync. Each account's log lives in a SQLite-backed
Durable Object, and accounts in a D1 database whose schema ships with
`@byearlybird/starling-server`. The relay accepts writes only from its own
origin, so the app and the Worker share `notebook.byearlybird.com`. In
development, Cloudflare's Vite plugin runs the Worker beside the client, `pnpm
dev:notebook` applies the D1 migrations locally first, and sign-in codes print
in the dev server's output. Tests use `vitest.config.ts`, which leaves the
Cloudflare plugin out. Run `pnpm exec vp run --filter notebook types` after
changing bindings in `wrangler.jsonc`.

In production Cloudflare serves the built client, with navigations that match
no file falling back to `index.html`, and runs the Worker for other requests
that match no file. Before the first release:

```sh
wrangler d1 create notebook-accounts          # add its database_id to wrangler.jsonc
wrangler d1 create notebook-accounts-preview  # for Workers Previews, likewise
wrangler email sending enable byearlybird.com # sign-in codes come from EMAIL_FROM
```

Merging to `main` releases it once CI's checks pass (`.github/workflows/deploy.yml`).
To release by hand:

```sh
pnpm exec vp run --filter notebook release # build, apply migrations, deploy
```
