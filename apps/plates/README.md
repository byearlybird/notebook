# Plates

A food journal for eating by feel rather than by calories. After a meal, tap
**+**, name it, and rate two things: how full you are, and how healthy the plate
was. A snack takes only the health rating. The timeline shows every meal under its day; Trends shows how often meals
land on target and how that moves month to month. Synced end-to-end encrypted
through Starling.

Plates is an iOS app: this page, bundled and shown in the system webview by
Tauri (`src-tauri`). It signs in and syncs through `earlybird-sync`
(`apps/sync`, `docs/decisions/tauri-apps.md`).

## The two ratings

`src/meals/scales.ts` holds both scales, their wording and their targets.

- **Fullness** (1–10, aim for 6–7) uses the wording of the Hunger-Satiety Scale
  from UC Berkeley's Be Well at Work program.
- **Health** (1–5, aim for 4+) is a plate check. Each level is something you can
  see on the plate, so a rating means the same thing next month. The levels draw
  on NOVA's food-processing classes and Harvard's Healthy Eating Plate. Snacks
  keep the scale and target with their own wording, since a plate's make-up
  doesn't fit an apple: each level follows a NOVA group.

Snacks skip fullness: a snack is meant to take the edge off, not reach the 6–7
a meal aims for, so rating it would only drag the fullness figures down. Health
counts meals and snacks alike; fullness counts meals only.

A meal's time is when it was logged, unless changed in the sheet: the quiet
"Today, now" line under its title opens the phone's own date-and-time picker
(a native `datetime-local` input). A time still to come is refused at Save,
since iOS ignores the input's `max`. Editing a meal moves its time only when
that line changes.

## Screens

There is one screen (`src/app/home-page.tsx`). Timeline and Trends are tabs in
`@studio/ui`'s tab bar, at the bottom left, with the **+** button inline at the
right, at every width. The sheet that logs a meal also edits
and deletes one, opened from the timeline. Every row has a thumbnail: an icon
for what was eaten (a fish, a salad leaf, a pizza slice), in place of a photo,
which Starling couldn't sync anyway: it syncs records, not files
(`docs/decisions/starling-packages.md`).

The icon is picked from the meal's name, in the background
(`src/meals/use-meal-icons.ts`). A meal with no icon is waiting for one: while
the device is online, each such name is picked for once, whether just logged,
renamed, logged offline earlier, or logged before icons existed. A name eaten
before reuses its icon. A new one goes to the ai Worker's `POST /icon`, which
returns one of the keys in `src/meals/meal-icons.ts`, and the key is written to
every meal of that name, so it syncs like the rest. The name is all that leaves
the device, with nothing saying whose it is (`docs/decisions/ai-worker.md`).
Until an answer comes the row shows a fork and knife. A name that got no answer
is asked about again the next time the device comes online or the app opens. Run
`pnpm dev:ai` beside `pnpm dev:plates` to get icons in development. Phosphor has
no chicken, sandwich, burrito or tree nut, so a bird, a loaf, a pepper and an
acorn stand in (its `Nut` is the hardware kind).

Trends' figures come from `src/trends/trends.ts`, kept free of React and tested
in `tests/`. Ranges count local calendar days up to today, and compare with the
same number of days before. The charts and stat cards are `@studio/ui`'s
`LineChart` and `Stat`.

## Data

`src/db.ts` declares one collection, `meals`, keyed by a branded `MealID`. Its
records are a union on `kind`: a `meal` has `fullness`, a `snack` doesn't.
Either may have an `icon`, the key of its thumbnail.
Sign-in and the account panel come from `@studio/app`, as in the other apps.
`openPlates` reaches `earlybird-sync` at `sync.byearlybird.com` through Tauri's
HTTP plugin, which keeps the session cookie, and sync polls. The
meals are in `plates-records.sqlite3` in the app's data directory, through
`plugins/tauri-plugin-sqlite`.

Settings exports every meal and snack as one JSON file and imports one back
(`src/backup/`). Export asks where to save with the system's dialog, since the
webview ignores a download link; choosing a path is what lets the page write
there (`dialog:allow-save`, `fs:allow-write-text-file`). Importing only adds:
a meal already here is left as it is, so importing a file twice adds nothing.
A meal deleted since the export comes back under a derived ID, as Starling
never reuses a deleted one. An import commits in batches that each fit one
Starling transaction; one that fails partway keeps what it added. Delete all data, after a confirmation, deletes
every meal here and, through sync, on the account's other devices.

## Running

The app needs a Mac with Xcode and Rust's iOS targets
([Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/#ios)). From
the repo root:

```sh
pnpm install
pnpm dev:sync                           # earlybird-sync on port 8788, to sign in and sync in development
pnpm --filter plates tauri ios init     # once: generates src-tauri/gen/apple, the Xcode project
pnpm --filter plates tauri ios dev      # the app in the simulator, on the dev server
pnpm --filter plates tauri ios build    # the app to ship
pnpm exec vp run --filter plates test   # unit tests (Vitest)
pnpm exec vp run --filter plates build  # the page (dist), which Tauri bundles
```

`tauri ios dev` starts the page's dev server itself (`pnpm dev`, port 1426). In
development the app signs in and syncs through `pnpm dev:sync`,
`earlybird-sync`'s development Worker on port 8788, run beside it, naming itself
in the `earlybird-app` header as it does to `sync.byearlybird.com`
(`src/db.ts`): D1 migrations apply locally first, and sign-in codes print in its
output. Sign in there in the simulator; a phone gets no session, since
`localhost` there is the phone and the cookie is only kept on loopback outside
HTTPS. The page alone does not work in a browser: its requests go through Tauri.

Change the Tauri project with its CLI where it can (`pnpm --filter plates tauri
add <plugin>`, `tauri icon app-icon.png`). `src-tauri/capabilities/default.json`
lists the URLs the page may reach through the HTTP plugin, and allows the
SQLite plugin.

The iOS icon has light, dark and tinted versions, which `tauri icon` does not
make: they are the three 1024px images in
`src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset`, named in its
`Contents.json`. The dark one is `app-icon.png` itself.

The icons come from two pictures. `app-icon.png` fills its square, as iOS
wants; iOS rounds it. macOS draws an icon as given, so `app-icon-macos.png` is
the same art inset in macOS's rounded square, and the desktop icons
(`icons/*.png`, `icon.icns`, `icon.ico`) come from it:
`tauri icon app-icon-macos.png -o <dir>`, then copy those files over. The iOS
icon is the asset catalog's own, above, not one of these.

## Releasing

The page ships in the app, built with `tauri ios build`; nothing of Plates
deploys. Sign-in codes come from `plates@byearlybird.com`, which
`earlybird-sync` sends.

A build for App Store Connect (TestFlight and the App Store) is exported for
it, with a build number that rises with every upload:

```sh
pnpm --filter plates tauri ios build --export-method app-store-connect --build-number <n>
```

The CLI writes the export options on each build, so
`gen/apple/ExportOptions.plist` (`debugging`) is not what decides this.
`gen/apple/plates_iOS/PrivacyInfo.xcprivacy` is the privacy manifest: the
email address sign-in collects, and the reasons for the system APIs the Rust
side calls. If an upload's email names an API it misses (ITMS-91053), add it
there.
