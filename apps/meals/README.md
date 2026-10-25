# meals

Recipes with a checklist to cook from, synced end-to-end encrypted through
Starling. A recipe is a title, a description, a photo if you add one, tags, a
list of ingredients and a list of steps, each written one per line however you
like: nothing about quantities or units is parsed or enforced.

## Recipes

- **Saving**: the edit screen saves as you type, debounced, and writes only the
  fields that changed (`changedContent`), so a title fixed on one device never
  overwrites steps edited on another. The list reads every recipe and sorts
  and searches in memory.
- **Tags** are flat: one list of labels, typed comma-separated, with no kinds
  such as cuisine or diet, since the labels say what they are and only a
  grouped filter would need kinds. Search matches them. The edit screen offers
  the tags other recipes use, read from the recipes in memory, so spellings
  stay consistent without a separate list to keep.
- **Photos** are Starling files: `photo` holds the `FileRef` that
  `space.files.put` returns, and the file uploads, encrypted, to the Worker's
  R2 bucket as sync runs. `shrinkPhoto` resizes it to a JPEG at screen size
  first, since a phone photo is several megabytes and every device downloads
  it. Replacing or removing a photo needs no cleanup: Starling drops files no
  record names.
- **Older recipes**, saved before descriptions, photos or tags, read back with
  an empty description, `photo: null` and no tags (`upgradeRecipe`).

## Importing

A recipe can be imported as a [schema.org Recipe](https://schema.org/Recipe),
the JSON-LD recipe sites embed and Claude writes when asked: pasted, or from a
page's link. `parseSchemaOrgRecipe` says what it keeps. A browser can't fetch
another site's page, so a link goes through the ai Worker's `POST /import`,
which replies with the page's JSON-LD blocks for the same parser
(`docs/decisions/ai-worker.md`). Run `pnpm dev:ai` beside `pnpm dev:meals` to
import links in development.

## Cooking

Cooking mode shows the recipe full screen as one checklist, keeps the screen
on where the browser allows it, and remembers what is checked until you tap
Done. Progress (`src/cooking/cooking-progress.ts`) is per device and never
syncs: it lives in `localStorage` as line positions, not text, so leaving
cooking mode, a reload or the back gesture keeps it, and Done clears it. An
edit that moves lines mid-cook can leave a check on the wrong line.

## Data

Recipes are stored on the device and sync through
[Starling](https://github.com/nickrmurphy/starling), set up as Notebook sets
it up: the same Worker, sign-in with an emailed code, and a passphrase. The
account panel, update prompt and PWA registration come from `@studio/app`.
`src/db.ts` declares one collection, `recipes`, stored whole and keyed by a
branded `RecipeID` (`docs/decisions/code-conventions.md`).

## Screens

Routes are files in `src/routes/`, as in Workouts; TanStack Router's Vite
plugin generates `src/routeTree.gen.ts` from them, which is committed. The
list sits beside the open recipe or its edit screen (`_list/route.tsx`, a
`SplitView` from `@studio/app`, shared with Workouts); cooking mode is outside that layout so it fills
the screen. Below Tailwind's `lg` breakpoint one column shows at a time, and
history mirrors the screens so iOS's edge swipe and the back buttons agree.
The account panel sits at the foot of the list on desktop and, as in Notebook,
behind a Settings button on phones.

Styling comes from `@studio/ui`; read that package's README before adding any.

## Running

From the repo root:

```sh
pnpm install
pnpm dev:meals                         # browser at http://localhost:1423
pnpm exec vp run --filter meals test   # unit tests (Vitest)
pnpm exec vp run --filter meals build  # production bundle: client and Worker
pnpm exec vp run --filter meals preview
```

In development the Worker runs beside the client, D1 migrations apply locally
first, and sign-in codes print in the dev server's output. Run
`pnpm exec vp run --filter meals types` after changing bindings in
`wrangler.jsonc`. The dev server doesn't run the service worker, so test
offline and install behaviour with `build` and `preview`.

## Before the first release

Meals deploys to `meals.byearlybird.com`. Pull requests already get Previews,
backed by `meals-accounts-preview` and the `meals-files-preview` bucket.
Production's database, `meals-accounts`, and photo bucket, `meals-files`,
exist; the first release applies the database's migrations:

```sh
pnpm exec vp run --filter meals release  # build, apply migrations, deploy
```

Then add `meals` to the app list in `.github/workflows/deploy.yml`. Sign-in
codes come from `meals@byearlybird.com`, on the domain Notebook already
onboarded for email.
