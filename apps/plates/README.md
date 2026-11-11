# Plates

A food journal for eating by feel rather than by calories. After a meal, tap
**+**, name it, and rate two things: how full you are, and how healthy the plate
was. A snack takes only the health rating. The timeline shows every meal under its day; Trends shows how often meals
land on target and how that moves month to month. Synced end-to-end encrypted
through Starling.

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
Sign-in, the account panel, the update prompt and PWA registration come from
`@studio/app`, as in the other apps.

## Running

From the repo root:

```sh
pnpm install
pnpm dev:plates                         # browser at http://localhost:1426
pnpm exec vp run --filter plates test   # unit tests (Vitest)
pnpm exec vp run --filter plates build  # production bundle: client and Worker
pnpm exec vp run --filter plates preview
```

In development the Worker runs beside the client, D1 migrations apply locally
first, and sign-in codes print in the dev server's output. Run
`pnpm exec vp run --filter plates types` after changing bindings in
`wrangler.jsonc`.

## Before the first release

Plates deploys to `plates.byearlybird.com`, which needs setting up first:

1. Create the accounts databases: `wrangler d1 create plates-accounts` and
   `wrangler d1 create plates-accounts-preview`.
2. Add their ids to `wrangler.jsonc` where its comment says.
3. Add `plates` to the app lists in `.github/workflows/deploy.yml`,
   `preview.yml` and `preview-cleanup.yml`.
4. Release: `pnpm exec vp run --filter plates release`.

Sign-in codes come from `plates@byearlybird.com`, on the domain the other apps
already onboarded for email.
