# notebook

A minimal notebook: a ruled list of entries you edit in place, grouped under
the day each is filed under, synced end-to-end encrypted through Starling.
Each day, and Pinned, is one [Lexical](https://lexical.dev) document over the
entries it shows; `docs/decisions/notebook-records.md` says why the entries
stay records underneath.

## Editing

A day's rows edit as the lines of a text editor do: the caret, selection, undo
and the arrow keys are Lexical's, across rows. Each row is an `EntryNode`
(`src/editor/entry-node.ts`), flat in the document with a depth, as an
`OutlineRow` is. The notebook's own rules are in `src/editor/entry-commands.ts`:

- `+` opens a row; Enter makes the next; Escape stops editing. Clicking an
  empty day and typing makes a row too.
- Enter inside a row splits it; at the start of its text, opens a row above, so
  the entry keeps its text, status and pin. Under a row with children showing,
  Enter opens its first child. In a blank row Enter does nothing.
- Backspace at the start of a row joins it to the row above. A task loses its
  checkbox first, and a row with folded children stays.
- Shift+Enter inserts a line break; a touch keyboard has no way to ask for one.
- Pasting several lines makes a row of each (`entry-paste.ts`). Text is plain:
  there is no bold or italic.
- A row the caret leaves blank is deleted; one with rows nested under it stays.
- Tab nests a row under the one above; Shift+Tab lifts it out, past its old
  parent's other children. Both are edits to the document, so undo takes them
  back, except nesting under a folded row, which unfolds it from storage.
- Undo covers the edits made since the day last changed from elsewhere:
  another device, another tab, or an action such as a drag.

### Saving

The stored entries are the truth, and the document follows them
(`src/editor/outline-sync.ts`):

- An edit is saved 300ms after typing stops, on blur and when the page is
  hidden, as the difference between the document and the rows it last agreed
  with storage on (`outlineChange`), in one transaction (`writeOutline`), so
  neither half of a split or a merge is stored without the other.
- Only what changed is written: typing writes a row's text alone, so a task
  ticked on another device meanwhile stays ticked.
- Stored rows, from this device or another, replace the document's whenever it
  has no edit of its own waiting; a row that stays keeps its caret. A read made
  before the document's last save is never applied, since it would undo what
  was typed (`src/entries/storage-tick.ts`).
- Home's days show once their entries are first read, not empty before then.
- Home's last read is kept while Home is closed, so coming back shows its rows
  with the page, and the fresh read replaces them a moment later
  (`src/entries/use-home-entries.ts`).
- Folding, pinning, dragging, moving to a date and nesting under a folded row
  are written to storage at once (`entry-actions.ts`), and the document
  follows. A row lifted out from under its parent comes out unpinned.
- A new row is stored as soon as it is saved, blank or not, so those actions
  always work on a stored entry; the cost is a blank row another device may
  see for a moment.
- Deleting an entry retires its ID, so a row undo brings back is a new entry.
  A deleted row with folded children is cleared rather than deleted.

The editing rules and the sync are unit tested without a browser
(`tests/entry-node.test.ts`, `tests/outline-sync.test.ts`). What depends on
layout (the caret between rows, dragging, the toolbar) is checked by hand in
one.

## Rows

A row is a note or a task. A task's circle is a checkbox, clicked
whenever you finish something; the type picker appears only in the row being
edited, since classifying is a one-time act. A new row opens as whatever type
you last picked.

- **Tasks**: ⌘↵ completes, ⇧⌘↵ cancels. A cancelled task keeps its place,
  struck through with an X; like a completed one it leaves the Tasks tab and
  isn't carried forward. Tapping its checkbox reopens it.
- **Folding**: click the bullet of a note with nested rows to fold them; the
  bullet wears a ring while folded. A task folds from the toolbar, its checkbox
  wearing the ring. Tab into a folded row unfolds it. The fold is stored on the
  entry's `collapsed` field and syncs like any edit.
- **Dragging**: with a mouse, hovering a row shows a grip in its left gutter
  that drags it. With a mouse or a finger, pressing and holding a row's bullet
  or checkbox for 300ms drags it too; the text itself never drags, so a press
  there places the caret or selects. A line shows where the row would land,
  and how far in the pointer is picks the level among those the rows around
  the gap allow. Rows nested under it move with it.

### The toolbar

The row the caret is in has `EntryToolbar`. The kinds lead it and the kind's
own tools end it (a task's complete and cancel, a top-level note's extract);
the actions between scroll sideways when they don't fit:

- outdent, indent, fold
- pin (top-level rows only)
- move to date: opens the month calendar (a dialog, or a bottom sheet on a
  narrow screen). The day picked takes the entry and everything nested under
  it, last among its entries, while the view stays put. Only a top-level entry
  moves this way; a pinned one stays pinned.
- copy: the entry's text, or with children the whole tree as a Markdown list
  (`src/editor/entry-copy.ts`)
- delete, disabled on a row with children since there is no undo

Every action has a shortcut while the caret is in the row (`SHORTCUTS` in
`src/editor/entry-keys.ts`); with a mouse, each button's tooltip shows it.
With a mouse the toolbar floats at the bottom of the window, centred under the
days. Where the primary pointer is coarse it spans the screen, held above the
keyboard by `useKeyboardInsetPx`, with larger hit areas.

## Tabs

Home, Tasks, Habits and Settings. A wide screen switches between them from the
nav sidebar on the left, Settings pinned to its foot; a phone, from a tab bar
along the bottom that steps aside while the keyboard is up.

Each tab is a route, as in Meals and Workouts: TanStack Router's file-based
routes in `src/routes/` (`/`, `/tasks`, `/habits`, `/settings`), generating
`src/routeTree.gen.ts`, which is committed. Switching tabs replaces the history
entry rather than pushing one, so back never steps between tabs. Opening a
date from Tasks or search carries the day in history state, not the URL; Home's date
isn't in the URL yet.

### Home

The days, with Pinned beside them. Days are separated by a sticky header:
Yesterday, Today and Tomorrow by name, other days by date with the weekday.
The view includes every date from last week, this week and next week, opens at
today, and advances at local midnight. Date labels come from `@studio/utils`
(`formatCalendarDate`).

On a wide screen the right sidebar holds the month calendar, the selected
day's calendar events, and Pinned. Below Tailwind's `lg` breakpoint the
columns stack into one, still a single component tree so the caret survives
a rotation; `MobileTopBar` opens the month calendar, with its events,
and Pinned as bottom sheets.

### Calendar events

With calendars added in Settings, the selected day's events from all of them
show under the month calendar, read-only (`src/calendar/`). The selected day
follows the scroll, so the list shows the day at the top of the view, or the
one picked in the calendar. All-day events come first, then any that began the
day before, then the rest by start, merged across calendars, each named after
its calendar when there are several; on today, those that have ended dim and
the one under way has its time in blue. Events aren't entries: they never show
in the days, Tasks, Pinned or recaps.

- A calendar is a name and its private iCal link, in the synced `calendars`
  collection (`@studio/notebook-core/calendars/calendar-schema`), so it's
  added once per account. The link is a secret, so Settings shows only its
  host, and backups leave calendars out.
- A browser can't fetch most calendars' feeds, so the ai Worker's `/calendar`
  fetches each (`docs/decisions/ai-worker.md`): on opening and when one is
  added, then every 15 minutes while the app is in view, never in a background
  tab (`useCalendarRefresh`, mounted in the root layout). Feeds are kept in
  memory, not stored; after a failed refresh the last copy stays.
- `ical.js` reads each feed, with its time zones, repeats, and moved or
  cancelled occurrences, in a Web Worker (`calendar-worker.ts`). Expanding a
  repeat steps through every occurrence since it began, which for a few dozen
  weekly events going back years takes about half a second.
- Events show from the start of last year to the end of next; days outside
  that range show none.

### Pinned

Every pinned entry in the notebook, oldest day first, whichever day is on
screen. A pinned entry stays on its own day too: one record shown in both
places. Only a top-level entry is pinned, and its nested entries come with it;
nesting an entry unpins it. Pin or unpin from the toolbar, or drag an entry
into Pinned; `+` there adds a pinned entry to today.

Pins replaced entries filed under a week. A backup from before imports each
one pinned on the day it was created (`packages/notebook-core/src/backup/pin-week-entries.ts`;
why in `docs/decisions/notebook-records.md`).

Moods are gone too: a backup's moods import as notes, keeping their text and
place.

### Weekly recaps

Between each Sunday and the Monday after it sits the week's recap slot
(`src/recaps/`; why in `docs/decisions/notebook-records.md`). Once a week's
Sunday has come, and if anything was written or a habit done that week, the
slot offers "Recap Oct 12 - 18": the week's days, as Home shows them, and how
many days each habit was done go to the ai service as an outline, and the summary that comes back is saved as the week's recap,
shown as a card in the slot. Its menu regenerates, copies or deletes it. Recaps
are their own records, not entries, so they never show in Tasks or Pinned and
never go into a later recap of the same week.

A Days / Weeks switch atop the sidebar, or the rows toggle in the top bar, folds Home to one
card per week, newest first, eight weeks at a time while older entries remain (`src/home/weeks-view.tsx`):
the week's recap, or the offer of one, its tasks done and open, and each
habit's days done. Only weeks with entries get a card; a run of empty weeks
between two is a short dotted rule. While the weeks show, the calendar picks
weeks: each row is one button, weeks after this one can't be picked, and the
day's events step aside. Picking a week scrolls to its card, outlined, reading
further back first if need be; a week with nothing written lights up the gap it
falls in. Open returns to the days at that week's Monday. The mode isn't
remembered; Home opens on the days.

### Tasks

Every incomplete task in the notebook under Today, Past and Upcoming, in the
order its day shows it (`src/tasks/`, reading with `packages/notebook-core/src/tasks/`). A task ticked off there stays, checked,
until you leave the tab. Its date opens that day in Home, where it is edited.

### Search

A palette over the app, not a tab: Cmd+K or Ctrl+K anywhere, Search in the
sidebar on a wide screen, or the magnifying glass in Home's top bar on a phone
(`src/search/`, drawn by `SearchPalette` from `@studio/ui`). It finds entries
by their text as it is typed, ignoring case: newest day first, the match
marked, a nested entry under its parent's text; the arrow keys walk the
results and Enter opens one's day in Home, where it is edited. Every entry is
read once while the palette is open and filtered in memory
(`packages/notebook-core/src/search/`), which a notebook's worth is small
enough for; an index in SQLite (FTS5) is the next step should that slow. The
search is kept until the page reloads, selected so typing replaces it.

### Habits

A row of lanes per week, newest first: each habit's days stamped with its icon
where it was done and dotted where missed, from the day it began until today
(`packages/notebook-core/src/habits/habit-lanes.ts`). Tapping a day marks or unmarks it, as the habit
buttons in Home's day headers do. Up to three habits are active at once; they
are added and archived from a drawer on the tab, and an archived habit keeps a
lane only in weeks it was done.

### Settings

The account panel (from `@studio/app`) covers signing in, the passphrase, and
signing out, which removes the notes from that device. While the account waits
on you, for a passphrase or a session that ended before everything synced,
the Settings tab wears a dot.

The Calendars section adds and removes calendars (see Calendar events above),
and says why one didn't load.

Settings also exports the whole notebook (entries, habits, check-ins and recaps) as
one JSON file, and imports one back (`src/backup/`, with the format and import in `packages/notebook-core/src/backup/`):

- A file is parsed whole at the boundary and refused if any record is
  malformed. Moods, from versions before they were dropped, read as notes.
- Importing only adds. Records already here are left alone; the rest are added
  under an ID derived from their own, since Starling never reuses a deleted ID.
  Importing the same file twice is a no-op, and entries deleted since the
  export come back; one deleted after an earlier import of the file stays
  deleted.
- An import commits in batches that each fit one Starling transaction, so a
  notebook of any size imports. One that fails partway keeps the batches before
  it, and importing the file again adds the rest.

Delete all data deletes every record, calendars included, as ordinary deletes
that sync to the account's other devices; the account and passphrase stay.

## Data

Entries are stored on the device and sync, end-to-end encrypted, through
[Starling](https://github.com/nickrmurphy/starling): `@byearlybird/starling-client`
in the browser, `@byearlybird/starling-react` for hooks, and
`@byearlybird/starling-server` in the Worker. The app works the same signed
out; signing in with an emailed code and choosing a passphrase starts sync,
and notes written before sign-in join the account. Nobody can recover a
forgotten passphrase: starting over deletes the synced notes.

- **Collections** (`packages/notebook-core/src/db.ts`; the app opens them in `src/db.ts`): `entries`, `habits`, `habitCompletions` and
  `recaps`, each keyed by id, in a SQLite file in the browser's private file
  system (`sqliteStorage`). Each record is stored whole, in the shape the app
  uses.
- **Schema** (`packages/notebook-core/src/entries/entry-schema.ts`): written by hand. Notes and
  tasks are a union on `kind`, which keeps `kind` and `status` a valid
  pair; entry IDs are a branded `EntryID`, made only by `newEntryID` and
  `parseEntryID` (`docs/decisions/code-conventions.md`). Starling doesn't
  validate records, so new entries are built field by field and view-only keys
  such as a tree node's `children` never reach storage. Dates stay ISO strings, so what is stored is
  exactly what is in memory.
- **Writes** (`packages/notebook-core/src/entries/entry-actions.ts`): an editor's edits go through
  `writeOutline`, and everything else through `createEntryActions`, each as
  one transaction, so one write never computes its placement from rows another
  is changing. Updates write only the fields that change, so a content edit
  never overwrites a move made on another device. Conflicting edits to one
  field resolve by the server's order: later wins.
- **Ranks**: rows carry fractional rank keys, comparable within one sibling
  scope, so a drag, a nesting change or a row typed between two others writes
  only the entries that moved.
- **Reads**: `useQuery` re-reads a view's filing after every commit, from this
  tab, another tab or sync, and owns root filtering and ordering for the days
  and for Pinned. A small tree materializer assembles the flat parent relation
  into an arbitrary-depth tree. Edits on two devices can leave an entry whose
  parents never reach a root (its parent deleted elsewhere, two entries
  indented under each other, a child left on its root's old date); those show
  at the top level rather than disappearing. The daily view pads query results
  with empty calendar days.

The notebook's data and its rules, everything but the UI and the ai service,
are in [`@studio/notebook-core`](../../packages/notebook-core/README.md), so
code outside the browser can share them; the app keeps its views, hooks,
editor and ai features.

Styling comes from `@studio/ui`. Read that package's README before adding any:
the color palette is deliberately closed.

## Running

From the repo root:

```sh
pnpm install
pnpm dev:notebook                         # browser at http://localhost:1420
pnpm exec vp run --filter notebook build  # production bundle: client and Worker
pnpm exec vp run --filter notebook test   # unit tests (Vitest)
pnpm exec vp run --filter notebook preview
```

- The app installs as a PWA: `vite-plugin-pwa` generates the manifest and a
  Workbox service worker that precaches the shell. `mountApp` from
  `@studio/app/mount` registers it as it starts the app, and `UpdatePrompt`
  asks before reloading into a new version. The dev server doesn't run the service worker, so test
  offline and install behaviour with `build` and `preview`.
- The Worker (`worker/index.ts`) serves Starling's routes under `/relay/`:
  sign-in, key bundles and sync. Each account's records live in a SQLite-backed
  Durable Object, and accounts in a D1 database whose schema ships with
  `@byearlybird/starling-server`. The relay accepts writes only from its own
  origin, so the app and the Worker share `notebook.byearlybird.com`.
- In development, Cloudflare's Vite plugin runs the Worker beside the client,
  `pnpm dev:notebook` applies the D1 migrations locally first, and sign-in
  codes print in the dev server's output. Tests use `vitest.config.ts`, which
  leaves the Cloudflare plugin out. Run `pnpm exec vp run --filter notebook types`
  after changing bindings in `wrangler.jsonc`.

## Releasing

In production Cloudflare serves the built client, with navigations that match
no file falling back to `index.html`, and runs the Worker for other requests.
Merging to `main` releases once CI's checks pass (`.github/workflows/deploy.yml`).
By hand:

```sh
pnpm exec vp run --filter notebook release # build, apply migrations, deploy
```

Before the first release:

```sh
wrangler d1 create notebook-accounts          # add its database_id to wrangler.jsonc
wrangler d1 create notebook-accounts-preview  # for Workers Previews, likewise
wrangler email sending enable byearlybird.com # sign-in codes come from EMAIL_FROM
```
