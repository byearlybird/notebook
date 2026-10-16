# Workouts by Early Bird

Installable, offline-first fitness tracking PWA built with React and TypeScript.

## Features

- **Routines**: Build reusable routines from 873 exercises in the Library
- **Timeline**: Starting a routine adds a workout to Home, its planned sets ready to tick off; each shows whether none, some or all of its sets are done
- **Comprehensive Tracking**: Log sets, weights and reps, in any workout, at any time
- **Offline-First**: Full functionality without internet; your data stays on your device
- **Installable**: Add to your home screen on iOS, Android, or desktop for a full-screen app

## Try it Out

- **Web**: https://workouts.byearlybird.com

On iOS, open it in Safari and choose **Share → Add to Home Screen** to install it. _This app was developed for and tested primarily on iOS._

## Development

From the repository root:

```bash
pnpm dev:workouts                           # Dev server on port 1422
pnpm exec vp run --filter workouts build    # Typecheck, then build to dist/ (includes the service worker)
pnpm exec vp run --filter workouts preview  # Serve the build to test offline/install
pnpm exec vp run --filter workouts release  # Build and deploy to workouts.byearlybird.com
```

Merging to `main` runs `release` once CI's checks pass (`.github/workflows/deploy.yml`).
Use `release` rather than `deploy`. The app ships to Cloudflare Workers static
assets on the custom domain only (`wrangler.jsonc`). There are no workers.dev or
preview URLs, because installs and IndexedDB data are tied to one origin. The
dev server does not run the service worker, so test offline behaviour with
`build` and `preview`.

## Architecture

- **Model**: a **routine** is a plan kept in the Library (its exercises, with
  planned sets, reps and weight). Starting one creates a **workout**, a dated
  instance with the planned sets copied in as incomplete. Workouts are never
  locked or finished: any of them can be opened and edited, and its status
  comes from how many of its sets are done. Deleting a routine keeps the
  workouts started from it.
- **Routing**: TanStack Router, file-based routes in `src/routes/` (generating
  `src/routeTree.gen.ts`). The sections are Home (`/`, the timeline of workouts),
  Library (`/library`, routines) and Settings. Routines open at
  `/routines/$routineId` and workouts at `/workouts/$workoutId`, pushed from
  Home, a routine, or a routine's history. History mirrors the screen
  hierarchy, so iOS's edge swipe and the back button agree: back pops
  (`useGoBack`), and anything that isn't drilling down (tab switches) replaces
  the entry instead of pushing one. Any screen can be reached by swiping through
  history, so one whose record is gone renders `NotFound` rather than an empty
  page. Pathless layouts group the routes without changing URLs: `_app` holds
  the navigation, `_home` the timeline and workouts, `_routines` the library and
  routines. A pushed screen renders inside its section's layout, which is how
  the sidebar knows that a workout belongs to Home.
- **Layout**: the component tree is the same at every width. The route decides
  what's open (`SplitView` takes whether a workout or routine is open beside
  its list); CSS decides the arrangement. Phones get the tab bar and one column
  at a time; from Tailwind's `lg` breakpoint the sidebar replaces the tab bar
  and the list sits beside what's open. Behaviour that differs by width (sheets
  from the right, where delete leads) reads `useIsDesktop`.
- **UI**: `@studio/ui` primitives and tokens. Screens compose them in
  `src/lib/components/` (`page/` for the shell and navigation, `shared/` for reusable
  pieces like `Sheet`, `SelectField`, `InputDialog`, `ConfirmHost`,
  `CompletionIcon`, and `features/` for routine and workout views). Bottom
  drawers go through `Sheet`, which adds safe-area padding; confirmations use
  `confirm()` from `$lib/state/confirm`, never `window.confirm`.
- **Data**: Dexie (IndexedDB) with the Dexie Cloud addon, local to the device
  until sync is configured. Tables: `routines`, `routineExercises`, `workouts`,
  `workoutExercises` and `workoutSets`. `src/lib/db/schema/` defines the
  types and the parsers for the static catalog, which return a `Result`
  (see `docs/decisions/0001`); writes that span tables (starting a workout, deleting) go
  through `src/lib/db/mutations/`, and list screens read through
  `src/lib/db/queries/`. The exercise catalog is static JSON in `public/`,
  loaded once by `src/lib/data/exercise-data.ts` and referenced by id.
- **State**: confirm prompts are a nanostores atom in `src/lib/state/`,
  rendered by `ConfirmHost`.
- **PWA**: `vite-plugin-pwa` generates the manifest and a Workbox service
  worker that precaches the shell and exercise data; `src/pwa.ts` asks before
  reloading into a new version.
