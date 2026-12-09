# Plates

A food journal for eating by feel rather than by calories. After a meal, tap
**+**, name it, and rate two things: how full you are, and how healthy the plate
was. A snack takes only the health rating. The timeline shows every meal under its day; Trends shows how often meals
land on target and how that moves month to month. Signed in, meals sync between
devices, end-to-end encrypted.

Plates is a web page at `plates.byearlybird.com`, which installs to a home
screen and opens offline. It signs in and syncs through `earlybird-sync`
(`apps/sync`).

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
for what was eaten (a fish, a salad leaf, a pizza slice), in place of a photo.

The icon is picked from the meal's name, in the background
(`src/meals/use-meal-icons.ts`). A meal with no icon is waiting for one: while
the device is online, each such name is picked for once, whether just logged,
renamed, logged offline earlier, or logged before icons existed. A name eaten
before reuses its icon. A new one goes to the ai Worker's `POST /icon`, which
returns one of the keys in `src/meals/meal-icons.ts`, and the key is written to
every meal of that name. The name is all that leaves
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

The meals are a [StarlingDB](https://starlingdb.dev) database, a file in the
page's origin private file system (OPFS)
(`docs/decisions/plates-starlingdb.md`). StarlingDB reads and writes the file in
a worker, since only a worker gets the synchronous file handle it needs.

Signed out, the file is `plates.starling`, and nothing leaves the device. Signing
in and unlocking with the passphrase moves those meals into the account's file,
`plates-<space>.starling`, which syncs with the account's database on
`earlybird-sync`, sealed with the account's key so the server cannot read it.
Sign-in, the passphrase and the account panel are Starling's, as in the notebook
(`@studio/app`, `openSession` in `@byearlybird/starling-client`); only the
records are StarlingDB's. `accountData` in `@studio/app` is where the two meet:
which file is open, when it syncs, and deleting it on signing out.

- `src/db.ts` defines the database: its one collection, `meals`, the query that
  reads them and the mutators that write them. The page and the worker both
  import it. A mutator is one transaction, and runs in the worker.
- `src/db.worker.ts` is the worker. `src/client.ts` starts it and the session,
  sending sync requests to the page's own origin under `/api/`, so they carry
  the session cookie. `src/plates.ts` has the hooks: `useMeals()` loads again after every
  write and sync, and `usePlates()` gives the mutators.
- `src/meals/meal-schema.ts` has the types. A record is a union on `kind`: a
  `meal` has `fullness`, a `snack` doesn't. Either may have an `icon`, the key of
  its thumbnail. StarlingDB has no schemas, so nothing checks a stored record
  against these types; the export parses each meal for that reason.

The browser's storage for the site is not a file the system backs up by name,
and a browser can clear it. Signed out, an export is the only copy outside the
app.

Settings exports every meal and snack as one JSON file and imports one back
(`src/backup/`). Importing only adds:
a meal already here is left as it is, so importing a file twice adds nothing.
A meal deleted since the export comes back under a derived ID, as StarlingDB
never reuses a deleted one. An import is one transaction: it adds every new meal
or none. Delete all data, after a confirmation, deletes
every meal here and, through sync, on the account's other devices.

## Running

From the repo root:

```sh
pnpm install
pnpm dev:sync                           # earlybird-sync on port 8788, to sign in and sync in development
pnpm dev:plates                         # the page at http://localhost:1426, /api/ proxied to dev:sync
pnpm exec vp run --filter plates build  # the page (dist)
pnpm exec vp run --filter plates test   # unit tests (Vitest)
pnpm --filter plates release            # build and deploy it to plates.byearlybird.com
```

- The `earlybird-plates` Worker (`worker/index.ts`, `wrangler.jsonc`) serves the
  build and hands `/api/` to `earlybird-sync` over a service binding, naming
  Plates in the `earlybird-app` header. Being same-origin, the page's `fetch`
  carries the session cookie.
- The page installs as a PWA: `vite-plugin-pwa` generates the manifest and a
  Workbox service worker that keeps every file of the build, StarlingDB's wasm
  included, so the installed app opens offline. `main.tsx` registers it
  (`@studio/app/pwa`), and `UpdatePrompt` asks before reloading into a new
  version. The dev server runs no service worker: test offline and install
  behaviour against a build.
- The page needs Safari 16.4: older WebKit's file handles lack the synchronous
  calls StarlingDB makes.
- `public/_headers` holds the content security policy Cloudflare sends with
  the page; `'wasm-unsafe-eval'` lets it compile StarlingDB's wasm.
- The icons in `public/` are `app-icon.png` resized, with `sips -z <px> <px>
  app-icon.png --out public/<name>.png`: 192 and 512 for the manifest, 180 for
  `apple-touch-icon.png`, 64 for `favicon.png`. The art fills its square, which
  iOS rounds.
- In development the page signs in and syncs through `pnpm dev:sync`,
  `earlybird-sync`'s development Worker on port 8788, run beside it: sign-in
  codes print in its output. Run `pnpm dev:ai` too to get icons.

## Releasing

Every merge to `main` builds the page and deploys it with `release`
(`.github/workflows/deploy.yml`). An open or installed page offers the new
version the next time it looks for one: on coming back to the foreground, and
hourly. Sign-in codes come from `plates@byearlybird.com`, which
`earlybird-sync` sends.
