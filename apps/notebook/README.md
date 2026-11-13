# notebook

A minimal notebook: a ruled list of entries you edit in place, grouped under
the day each is filed under, synced end-to-end encrypted through Starling.
`docs/decisions/notebook-records.md` says why rows are records rather than one
document.

## Editing

Rows behave like lines in a text editor. The keys are decided by a pure
function, `commandFor` in `src/editor/entry-keys.ts`, and pastes by `planPaste`
in `src/editor/entry-paste.ts`; both are unit tested. The DOM measuring they
depend on (which visual line the caret is on, which column to land in) is in
`caret-geometry.ts` and is checked by hand in a browser.

Every edit, from a key, the toolbar, a drag or a view's `+`, is an
`EntryCommand`: plain data handed to the editor's `dispatch`, naming its entry
by id. `applyCommand` in `src/editor/entry-commands.ts` is the one place that
decides what a command does: given the entries the editor shows, it returns
which row is open next and the effects to carry out, each write among them as
data (`EntryWrite`). It is pure and unit tested; `useEntryEditor` holds the
state and runs the effects.

The editor's state is held outside React's and each row reads its own part of
it (`useEditingOf`), so typing re-renders the row typed in and nothing else. A
day is memoized, and a read keeps the day objects it didn't change
(`keepUnchangedDays`), so a save re-renders only the day it was made in.

- `+` opens a row; Enter commits it and opens the next; Escape stops editing.
- Enter at the start of a row opens one above; in the middle, splits it.
- Backspace at the start of a row joins it to the row above.
- Shift+Enter inserts a line break. Long text wraps in the editor and the
  settled row.
- The arrow keys move line by line and step to the next row from a row's first
  or last line.
- Pasting several lines makes a row of each.
- A row left empty is deleted; one with rows nested under it stays, empty.
- Tab nests a row under the one above; Shift+Tab lifts it out.
- Shift+Enter and Escape have no touch equivalent; tapping away stops editing.

Edits save as you type, debounced, and flush on blur. The row you are in
renders from a local buffer rather than the cache, so the caret never waits on
a write. Splits and merges are each one transaction (`splitEntry`,
`mergeEntry`), so neither half of a cut is lost if the app closes between
writes. A new row is stored the moment it opens and deleted if it is left
empty, so every editing action works on a stored entry rather than an unsaved
twin; the cost is one more write per new row, and an empty row another device
may see for a moment.

A write shows before it reads back (`src/entries/unsaved-entries.ts`): a new
row, a committed edit, and a row nested or lifted out with Tab are laid over
the stored rows until the live query delivers them, so a key pressed right
after acts on the row where it now shows. A nested or lifted row is placed
where its write will put it; if the write finds otherwise, the stored place
shows as soon as it reads back.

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
- **Dragging**: press and hold any saved row for 300ms, with a mouse or a
  finger. With a mouse, hovering a row shows a grip in its left gutter that
  drags without the hold.

### The toolbar

The row being edited carries `EntryToolbar`. The kinds lead it and the kind's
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

Every action has a shortcut while the row is edited (`SHORTCUTS` in
`src/editor/entry-keys.ts`); with a mouse, each button's tooltip shows it.
With a mouse the toolbar floats at the bottom of the window, centred under the
days. Where the primary pointer is coarse it spans the screen, held above the
keyboard by `useKeyboardInsetPx`, with larger hit areas.

## Tabs

Home, Tasks and Habits. From Tailwind's `md` breakpoint they switch
from the nav sidebar on the left, with Search above them, Pinned below them and
Settings at its foot; a phone, from a tab bar along the bottom at the left,
with a search button at the right, that steps aside while the keyboard is up.
On a phone Settings is the More tab's page, titled Settings; on a wide screen the sidebar's
Settings opens the same sections in a wide drawer over the tab
(`src/settings/`), or, on `/more` (a phone turned on its side, say), is the
current item rather than opening a second copy.

Each tab is a route (`/`, `/tasks`, `/habits`, `/more`), declared with
a map of paths in `src/app/router.ts` and rendered by the `switch` in
`src/app/app.tsx`. Switching tabs replaces the history entry rather than pushing
one, so back never steps between tabs. Opening a date from Tasks or search
carries the day in an atom (`$openDay`), not the URL, so a reload is back at
today; Home's date isn't in the URL yet.

The shell, everything that knows about every tab, is `src/app/`: the routes,
the navigation and `TabPage`, the frame a tab draws in. Each tab's screen is
`<tab>-view.tsx` in its own folder, which imports only `router.ts` and
`tab-page.tsx` from the shell.

### Home

The days. Days are separated by a sticky header:
Yesterday, Today and Tomorrow by name, other days by date with the weekday.
The view includes every date from last week, this week and next week, opens at
today, and advances at local midnight. Date labels come from `@studio/utils`
(`formatCalendarDate`).

On a wide screen the right sidebar holds the Days/Weeks switch, the month
calendar and the selected day's calendar events. Below Tailwind's `lg`
breakpoint the columns stack into one, still a single component tree so the
row being edited survives a rotation; `MobileTopBar` holds the switch and opens
the month calendar, with its events, as a bottom sheet.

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
  collection (`src/calendar/calendar-schema.ts`), so it's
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

Every pinned entry in the notebook, oldest day first, listed in the nav
sidebar (`PinnedLinks`) and in search before anything is typed, where a phone
keeps them. Each is a link: it
opens Home at the entry's day, where it is edited. Only a top-level entry is
pinned; nesting an entry unpins it. Pin or unpin from the toolbar.

Pins replaced entries filed under a week. A backup from before imports each
one pinned on the day it was created (`src/backup/pin-week-entries.ts`;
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
order its day shows it (`src/tasks/`). A task ticked off there stays, checked,
until you leave the tab. Its date opens that day in Home, where it is edited.

### Search

A palette over the app, not a tab: Cmd+K or Ctrl+K anywhere, Search in the
sidebar on a wide screen, or the button beside the tab bar on a phone
(`src/search/`, drawn by `SearchPalette` from `@studio/ui`). Before anything is
typed it lists the pinned entries. It finds entries
by their text as it is typed, ignoring case: newest day first, the match
marked, a nested entry under its parent's text; the arrow keys walk the
results and Enter opens one's day in Home, where it is edited. Every entry is
read once while the palette is open and filtered in memory
(`src/search/entry-search.ts`), which a notebook's worth is small
enough for; an index in SQLite (FTS5) is the next step should that slow. The
search is kept until the page reloads, selected so typing replaces it.

### Habits

A row of lanes per week, newest first: each habit's days stamped with its icon
where it was done and dotted where missed, from the day it began until today
(`src/habits/habit-lanes.ts`). Tapping a day marks or unmarks it, as the habit
buttons in Home's day headers do. Up to three habits are active at once; they
are added and archived from a drawer on the tab, and an archived habit keeps a
lane only in weeks it was done.

### Settings

The account panel (from `@studio/app`) covers signing in, the passphrase, and
signing out, which removes the notes from that device. While the account waits
on you, for a passphrase or a session that ended before everything synced,
Settings wears a dot, in the sidebar or on the phone's More tab.

The Calendars section adds and removes calendars (see Calendar events above),
and says why one didn't load.

Settings also exports the whole notebook (entries, habits, check-ins and recaps) as
one JSON file, and imports one back (`src/backup/`):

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
`@byearlybird/starling-server` in the shared `earlybird-sync` Worker (`apps/sync`). The app works the same signed
out; signing in with an emailed code and choosing a passphrase starts sync,
and notes written before sign-in join the account. Nobody can recover a
forgotten passphrase: starting over deletes the synced notes.

- **Collections** (`src/db.ts`): `entries`, `habits`, `habitCompletions` and
  `recaps`, each keyed by id, in a SQLite file in the browser's private file
  system (`sqliteStorage`). Each record is stored whole, in the shape the app
  uses.
- **Schema** (`src/entries/entry-schema.ts`): written by hand. Notes and
  tasks are a union on `kind`, which keeps `kind` and `status` a valid
  pair; entry IDs are a branded `EntryID`, made only by `newEntryID` and
  `parseEntryID` (`docs/decisions/code-conventions.md`). Starling doesn't
  validate records, so new entries are built field by field and view-only keys
  such as a tree node's `children` never reach storage. Dates stay ISO strings, so what is stored is
  exactly what is in memory.
- **Writes** (`src/entries/entry-actions.ts`): `createEntryActions` runs each
  edit as one transaction, so a second keystroke never computes its placement
  from rows the first is changing. Updates write only the fields that change,
  so a content edit never overwrites a move made on another device.
  Conflicting edits to one field resolve by the server's order: later wins.
- **Ranks**: rows carry fractional rank keys, comparable within one sibling
  scope, so a drag or nesting change writes only the moved entry.
- **Reads**: `useQuery` re-reads a view's filing after every commit, from this
  tab, another tab or sync, and owns root filtering and ordering for the days. A small tree materializer assembles the flat parent relation
  into an arbitrary-depth tree. Edits on two devices can leave an entry whose
  parents never reach a root (its parent deleted elsewhere, two entries
  indented under each other, a child left on its root's old date); those show
  at the top level rather than disappearing. The daily view pads query results
  with empty calendar days.

The notebook's data and its rules (schemas, writes, the reads behind each view,
backups) are modules without React or browser APIs, beside the views and hooks
that use them, so `tests/` runs them on Node with each notebook in SQLite in
memory (`tests/testing.ts`).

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
- The Worker (`worker/index.ts`) forwards what reaches it past the assets,
  Starling's routes under `/api/`, to `earlybird-sync` (`apps/sync`) over a
  service binding. That Worker keeps the accounts every app shares and each
  account's spaces. The server accepts writes only from the page's own origin,
  so the app and the Worker share `notebook.byearlybird.com`.
- In development, Cloudflare's Vite plugin runs the Worker and `earlybird-sync`
  beside the client, `pnpm dev:notebook` applies the D1 migrations locally first, and sign-in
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

Release `earlybird-sync` (`pnpm exec vp run --filter sync release`) before the
first release, since the Worker binds to it.
