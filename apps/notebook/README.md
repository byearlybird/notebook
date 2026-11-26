# notebook

A minimal notebook: a ruled list of entries you edit in place, grouped under
the day each is filed under, synced end-to-end encrypted through Starling.
It is a macOS and iOS app: this page, bundled and shown in the system webview
by Tauri (`src-tauri`). It signs in and syncs through `earlybird-sync`
(`apps/sync`, `docs/decisions/tauri-apps.md`).
`docs/decisions/notebook-records.md` says why rows are records rather than one
document.

## Editing

Rows behave like lines in a text editor. A key becomes a command by a pure
function, `commandFor` in `src/editor/entry-keys.ts`, and a paste by
`planPaste` in `src/editor/entry-paste.ts`; both are unit tested. The only DOM
measuring left is the caret's (which visual line it is on, which offset sits
under a column), in `caret-geometry.ts`, checked by hand in the app.

Every edit, from a key, the toolbar, a drag or a view's `+`, is an
`EntryCommand`: plain data handed to the editor's `dispatch`, saying what is
wanted of an entry named by id ("join the row below", "step to the row above").
`applyCommand` in `src/editor/entry-commands.ts` is the one place that decides
what a command does. It is given the entries the editor shows and the same
entries as rows in the order they read down the page (`visibleRows` in
`visible-rows.ts`), so it finds the rows a command involves itself, and no
component reads the page to learn which row is next. It returns the editor's
next state and the effects to carry out, each write among them as data
(`EntryWrite`). It is pure and unit tested; `useEntryEditor` holds the state
and runs the effects. `dispatch` says whether a command changed anything, which
is how a key that did nothing is left to the textarea.

The state is one of three (`EditorState`): idle, editing a row, or holding rows
selected whole. A row opens with a `Caret`: offsets into its text, or a column
across the screen for a caret arriving from the row above or below, which the
row turns into an offset against its own laid-out text.

The editor's state is held outside React's and each row reads its own part of
it (`useEditingOf`), so typing re-renders the row typed in and nothing else. A
day is memoized, and a read keeps the day objects it didn't change
(`keepUnchangedDays`), so a save re-renders only the day it was made in.

- `+` opens a row; Enter commits it and opens the next.
- Enter at the start of a row opens one above; in the middle, splits it. In an
  empty row it steps out of the list: a task loses its checkbox, then a nested
  row is lifted out a level. At the top level it does nothing.
- Backspace at the start of a row joins it to the row above, and Delete at the
  end joins the row below to it, within a day. A row with rows nested under it
  is never joined onto another.
- Shift+Enter inserts a line break. Long text wraps in the editor and the
  settled row.
- The arrow keys move line by line and step to the next row from a row's first
  or last line; ← at the start of a row and → at its end step to the row
  before or after. All four carry on from one day into the next.
- Clicking a row puts the caret where the click landed. Dragging across its
  text, or double-clicking a word, opens it with that text selected.
- Pasting several lines makes a row of each. A Markdown list keeps its nesting,
  up to the nesting limit, and its checkboxes (`[ ]`, `[x]`, `[-]` for
  cancelled), which is how a row with rows under it is copied, so a copied tree
  pastes back as it was. A line without a checkbox takes the kind of the row
  pasted into.
- A row left empty is deleted; one with rows nested under it stays, empty.
- Tab nests a row under the one above; Shift+Tab lifts it out. Where a row
  can't move, the key does nothing.
- Shift+Enter and Escape have no touch equivalent; tapping away stops editing.

### Selecting rows

Text is selected inside one row. Past its ends, rows are selected whole
(the `selecting` mode of `EditorState`), from one row to another as the page
reads. Its keys become commands by `selectionCommandFor` and are read from the
page by `useRowSelectionKeys`, since no input has the keyboard then.

- Shift+↑ or Shift+↓ first selects to the start or end of the text, and from
  there selects the row and the one beyond it. ⌘A selects the text, and pressed
  again the day's rows. Escape stops typing and leaves the row selected.
- With rows selected, ↑ and ↓ move to the next row and Shift extends, across
  days too. Enter opens the row at the moving end; Escape or a click drops the
  selection.
- ⌘C copies the rows as a Markdown list and ⌘X cuts them. Backspace or Delete
  deletes them in one transaction; a row with rows under it that aren't
  selected stays, as there is no undo.
- Tab and Shift+Tab nest or lift out the selected rows together, or none of
  them if any can't move.
- There is no touch equivalent; rows are selected with a keyboard.

Edits save as you type, debounced, and flush on blur, when the app goes to the
background, and before the window closes or the app quits from its menu or
Cmd+Q (`src/main.tsx`). Quitting from the Dock or logging out ends the app
unasked, and can lose the last 300 ms typed. The row you are in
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
own tools end it (a task's complete and cancel);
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
keyboard by `$keyboardInsetPx`, with larger hit areas.

## Tabs

Home, Tasks and Habits. From Tailwind's `md` breakpoint they switch
from the nav sidebar on the left, with Search above them, Pinned below them and
Settings at its foot; a phone, from a tab bar along the bottom at the left,
with a search button at the right, that steps aside while the keyboard is up.
Settings (`src/settings/`) opens over the tab: on a phone from the gear at the
right of Home's top bar, as a full-height sheet; on a wide screen from the
sidebar's Settings, as a wide drawer. The Mac app's window has no
title bar: the sidebar leaves a strip for its traffic lights, and that strip
and the band above the tab drag the window.

Each tab is a route of a [Nano Stores router](https://github.com/nanostores/router)
(`$router` in `src/app/router.ts`), read from the URL's path and rendered by the
`switch` in `src/app/app.tsx`. The app's page has no address bar and always
loads `/`, so it opens at Home, at today; a reload keeps the tab. Opening a date
from Tasks, search or a pinned entry goes to Home's other route, `/day/<day>`.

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

The selected day's events from the device's calendars show under the month
calendar, read-only (`src/calendar/`). The selected day follows the scroll, so
the list shows the day at the top of the view, or the one picked in the
calendar. All-day events come first, then any that began the day before, then
the rest by start, merged across calendars; on today, those that have ended dim and the one under way
has its time in blue. A row opens the event in a drawer: its run time,
calendar, place, link (opened in the browser) and attendees. On a narrow
screen, each day shows one event under its header instead, today's next or
another day's first, with how many more there are; it opens a drawer with all
of them in full. Events aren't entries: they never show in the days,
Tasks, Pinned or recaps.

- The calendars are EventKit's, read through `plugins/tauri-plugin-calendar`
  (`docs/decisions/calendars.md`): every account the device has, such as
  iCloud, Google, Exchange or a subscription added in the Calendar app.
  Nothing about them is stored or synced. Settings asks for access, then has
  a switch for each calendar, kept on this device (`calendar-store.ts`).
- The app reads them on opening, whenever EventKit says they changed, and on
  coming back to the app (`useCalendarSync`, mounted in the root layout).
- Events show from the start of last year to the end of next, within
  EventKit's four-year limit; days outside that range show none.

### Pinned

Every pinned entry in the notebook, oldest day first, listed in the nav
sidebar (`NavPinned`) and in search before anything is typed, where a phone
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

A palette over the app, not a tab: Cmd+K anywhere, Search in the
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

Up to three habits are active at once: the ones being built. The tab shows a
month (`src/habits/habit-month.tsx`), each day with a dot per habit, filled
where it was done and grey where missed. It is only to read: days are marked
from the habit buttons in Home's day headers. Below it, a card per active habit
counts the days since it began toward about 66, the median time to a habit
feeling automatic in Lally et al. (2009), with this week's days done, a trend
and the last ten weeks (`src/habits/habit-progress.ts`). There are no streaks:
a habit isn't meant to be done every day, and in that study missing the odd day
didn't set people back. The trend compares the share of days done over the
last four full weeks with the four before, once there are eight; the week
still going is never full, even on its Sunday.

Tapping a card opens the habit's drawer (`src/habits/habit-detail.tsx`): its
progress toward 66 days, days a week lately, the trend, every week and each
weekday as bars, and "It's a habit now". That asks first, since
restoring a habit starts its count again, then archives the habit as built,
setting `archivedAs` and `builtOn`, and it moves to the Built list at the foot
of the tab, to make room for the next. A habit archived from the drawer below is
dropped rather than built, and isn't listed. A patch can't clear a field, so
every archive writes `archivedAs`, and restoring leaves it and `builtOn` behind.
A version from before `archivedAs` archives without writing it, so a habit also
counts as built only when `builtOn` is on or after its `createdOn`, which
restoring moves on.

The tab's drawer (`src/habits/habit-panel.tsx`, full height on a phone) lists
the habits, active and archived, and opens a screen to add one or to rename,
archive, restore or delete one. A name is one habit, compared ignoring case and
spacing: adding an archived habit's name restores it, and an active habit's name
is refused. Duplicates from before that, or added offline on two devices, are
merged each time the notebook opens; an imported habit named like one here
adds its days to that one. A habit is due from the day it last became
active (`createdOn`), so the days it spent archived show only where it was done,
never as missed. That hides the misses from before it was archived too: a week
done 4 of 7 days shows 4 once the habit is restored. Keeping each active span
would fix that, and isn't worth its cost yet.

A merge keeps the duplicate, archived and hidden, with `mergedInto` naming the
habit it became, rather than deleting it: a deleted record keeps nothing to
find that habit by. So a day another device marks on the duplicate before the
merge reaches it shows on the habit it became, and the next merge moves it
there. Marking, archiving and deleting a habit take in the days of those merged
into it, and deleting it deletes them; exports leave them out. One merged into a
habit since deleted on another device shows again as the archived habit it is.

### Settings

The account panel (from `@studio/app`) covers signing in, the passphrase, and
signing out, which removes the notes from that device. While the account waits
on you, for a passphrase or a session that ended before everything synced,
Settings wears a dot, in the sidebar or on the gear in Home's top bar.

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
in the webview, `@byearlybird/starling-react` for hooks, and
`@byearlybird/starling-server` in the shared `earlybird-sync` Worker (`apps/sync`). The app works the same signed
out; signing in with an emailed code and choosing a passphrase starts sync,
and notes written before sign-in join the account. Nobody can recover a
forgotten passphrase: starting over deletes the synced notes.

- **Collections** (`src/db.ts`): `entries`, `habits`, `habitCompletions` and
  `recaps`, each keyed by id, in a SQLite file in the app's data directory
  (`tauriStorage`), or in the browser's OPFS on the web (`browserStorage`). Each record is stored whole, in the shape the app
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
- **Reads**: `useQuery` re-reads a view's filing after every commit, from the
  app or sync, and owns root filtering and ordering for the days. A small tree materializer assembles the flat parent relation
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

The apps need a Mac with Xcode and Rust, with its iOS targets for the phone
([Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/)). From the
repo root:

```sh
pnpm install
pnpm dev:sync                             # earlybird-sync on port 8788, to sign in and sync in development
pnpm --filter notebook tauri dev          # the macOS app, on the dev server
pnpm --filter notebook tauri build        # the macOS app to ship
pnpm --filter notebook tauri ios init     # once: generates src-tauri/gen/apple, the Xcode project
pnpm --filter notebook tauri ios dev      # the iOS app in the simulator, on the dev server
pnpm --filter notebook tauri ios build    # the iOS app to ship
pnpm exec vp run --filter notebook build  # the page (dist), which Tauri bundles
pnpm exec vp run --filter notebook test   # unit tests (Vitest)
pnpm --filter notebook dev:web            # the page in a browser, /api/ proxied to pnpm dev:sync
pnpm --filter notebook build:web          # the web page (dist-web)
pnpm --filter notebook release:web        # build and deploy it to notebook.byearlybird.com
```

- What differs between the app and the web is in `src/platform/`: `tauri.ts`
  and `web.ts` each give a `Platform` (storage, the server, saving a file,
  opening a link, calendars), and the `#platform` alias picks one by Vite mode.
  Nothing else imports Tauri. On the web there are no calendars, and one tab
  holds the records at a time
  ([tauri-apps](../../docs/decisions/tauri-apps.md)).

- `openNotebook` reaches `earlybird-sync` at `sync.byearlybird.com` through
  Tauri's HTTP plugin, which keeps the session cookie, naming the notebook in
  the `earlybird-app` header, and sync polls.
  Records are in `notebook-records.sqlite3` in the app's data directory,
  through `plugins/tauri-plugin-sqlite`.
  Exporting a backup asks where to save with the system's dialog. On the web
  the page reaches it at its own origin's `/api/`, which the `earlybird-notebook`
  Worker (`worker/index.ts`) hands to `earlybird-sync`.
- Change the Tauri project with its CLI where it can (`pnpm --filter notebook
  tauri add <plugin>`, `tauri icon app-icon.png`).
  `src-tauri/capabilities/default.json` lists what the page may ask of the app.
- The iOS icon has light, dark and tinted versions, which `tauri icon` does
  not make: they are the three 1024px images in
  `src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset`, named in its
  `Contents.json`. The dark one is `app-icon.png` itself.
- The icons come from two pictures. `app-icon.png` fills its square, as iOS
  wants; iOS rounds it. macOS draws an icon as given, so
  `app-icon-macos.png` is the same art inset in macOS's rounded square, and the
  desktop icons (`icons/*.png`, `icon.icns`, `icon.ico`) come from it:
  `tauri icon app-icon-macos.png -o <dir>`, then copy those files over. The
  iOS icon is the asset catalog's own, above, not one of these.
- On macOS 26 and later the icon is `src-tauri/icons/AppIcon.icon`, an Icon
  Composer document with a light and a dark book, which the system also tints.
  `tauri build` compiles it with Xcode 26's `actool`; without that it only
  logs, and the app ships `icon.icns` alone, which is also what older macOS
  shows. Open the document in Icon Composer to change it.
- `tauri dev` and `tauri ios dev` start the page's dev server themselves
  (`pnpm dev`, port 1420). In development the app signs in and syncs through
  `pnpm dev:sync`, `earlybird-sync`'s development Worker on port 8788, run
  beside it: the D1 migrations apply locally first, and sign-in codes print in
  its output. Without it the app still works, signed out. A phone gets no
  session, since `localhost` there is the phone and the cookie is only kept
  on loopback outside HTTPS.

## Releasing

The page ships in the apps, built with `tauri build` and `tauri ios build`,
and on the web with `release:web`. Sign-in codes come from
`notebook@byearlybird.com`, which `earlybird-sync` sends.

An iOS build for App Store Connect (TestFlight and the App Store) is exported
for it, with a build number that rises with every upload:

```sh
pnpm --filter notebook tauri ios build --export-method app-store-connect --build-number <n>
```

The CLI writes the export options on each build, so
`gen/apple/ExportOptions.plist` (`debugging`) is not what decides this.
`gen/apple/notebook_iOS/PrivacyInfo.xcprivacy` is the iOS privacy manifest:
the email address sign-in collects, and the reasons for the system APIs the
Rust side calls. If an upload's email names an API it misses (ITMS-91053), add
it there.
