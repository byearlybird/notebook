# Workouts by Early Bird

Installable, offline-first fitness tracking PWA built with React and TypeScript.

## Features

- **Routines**: Build reusable routines from 873 exercises in the Library
- **Timeline**: Starting a routine adds a workout to Home, its planned sets ready to tick off; each shows whether none, some or all of its sets are done
- **Comprehensive Tracking**: Log sets, weights and reps, in any workout, at any time
- **Offline-First**: Full functionality without internet, signed in or not
- **Sync**: Sign in with an emailed code and choose a passphrase to sync, end-to-end encrypted, across devices
- **Installable**: Add to your home screen on iOS, Android, or desktop for a full-screen app

## Try it Out

- **Web**: https://workouts.byearlybird.com

On iOS, open it in Safari and choose **Share → Add to Home Screen** to install it. _This app was developed for and tested primarily on iOS._

## Development

From the repository root:

```bash
pnpm dev:workouts                           # Dev server and Worker on port 1422
pnpm exec vp run --filter workouts build    # Typecheck, then build the client and Worker to dist/
pnpm exec vp run --filter workouts preview  # Serve the build to test offline/install
pnpm exec vp run --filter workouts release  # Build, apply migrations, deploy to workouts.byearlybird.com
pnpm exec vp run --filter workouts types    # Regenerate worker-configuration.d.ts after changing bindings
```

Merging to `main` runs `release` once CI's checks pass (`.github/workflows/deploy.yml`).
Use `release` rather than `deploy`. The app ships to Cloudflare Workers on the
custom domain (`wrangler.jsonc`), the only origin installs, local data and the
relay accept; pull requests get Workers Previews with their own accounts
database. In development, Cloudflare's Vite plugin runs the Worker beside the
client, `dev` applies the D1 migrations locally first, and sign-in codes print
in the dev server's output. The dev server does not run the service worker, so
test offline behaviour with `build` and `preview`.

## Architecture

- **Model**: a **routine** is a plan kept in the Library (its exercises, with
  planned sets, reps and weight). Starting one creates a **workout**, a dated
  instance with the planned sets copied in as incomplete. Workouts are never
  locked or finished: any of them can be opened and edited, and its status
  comes from how many of its sets are done. Deleting a routine keeps the
  workouts started from it.
- **Routing**: TanStack Router, file-based routes in `src/routes/` (generating
  `src/routeTree.gen.ts`). The sections are Home (`/`, the timeline of workouts,
  whose gear button opens the settings sheet on phones) and Library
  (`/library`, routines). Routines open at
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
  and the list sits beside what's open, with the account and the settings gear
  at its foot, as in the notebook. Behaviour that differs by width (sheets from
  the right, where delete leads) reads `useIsDesktop`.
- **UI**: `@studio/ui` primitives and tokens. `src/` is laid out by feature, as
  the other apps are: `page/` holds the shell, navigation and the generic
  pieces every screen uses (`SelectField`, `ConfirmHost`); `routines/`,
  `workouts/`, `exercises/` and `settings/` each hold their views, schema,
  queries and mutations together. Bottom drawers go through `@studio/ui`'s
  `Sheet`, which adds safe-area padding; confirmations use `confirm()`
  from `src/page/confirm.ts`, never `window.confirm`.
- **Data**: [Starling](https://github.com/nickrmurphy/starling)
  (`@byearlybird/starling-client`, with `@byearlybird/starling-react`'s
  `useQuery`), on the device (see **Sync**). `src/db.ts` declares the
  collections (`routines`, `routineExercises`, `workouts`, `workoutExercises`
  and `workoutSets`, in SQLite through `sqliteStorage`); screens read them with
  `@studio/app`'s `useLiveQuery`, which reruns after every write and throws a
  failed read to the route's error boundary. Records are plain JSON with client-made
  UUIDs, so dates are ISO strings and order is stored explicitly: routines by
  `createdAt`, workouts by `startTime`, exercises and sets by `order`.
  Each feature's `*-schema.ts` defines its types, and the exercise catalog's
  parsers return a `Result` (see `docs/decisions/code-conventions.md`); writes that span
  records (starting a workout, deleting, reordering) go through its
  `*-mutations.ts` as one transaction, and list screens read through its
  `*-queries.ts`. What a set is measured in, shared by routines and workouts,
  is in `src/set-units.ts`. The exercise catalog is static JSON in `public/`,
  loaded once by `src/exercises/exercise-data.ts` and referenced by id.
- **Sync**: end-to-end encrypted, through the Worker in `worker/index.ts`
  (`@byearlybird/starling-server`), which serves sign-in, key bundles and sync
  under `/relay/`. Each account's records live in a SQLite-backed Durable Object,
  and accounts in the `workouts-accounts` D1 database, whose schema ships with
  the server package. Signed out, everything works locally; signing in joins
  what the device made to the account. The account panel (from `@studio/app`,
  shared with the other apps) covers sign-in,
  the passphrase and sign-out, which removes the data from that device. Nobody
  can recover a forgotten passphrase: starting over deletes everything synced.
- **State**: confirm prompts are an atom (from `@studio/utils`) in `src/page/confirm.ts`,
  rendered by `ConfirmHost`.
- **PWA**: `vite-plugin-pwa` generates the manifest and a Workbox service
  worker that precaches the shell and exercise data; `@studio/app/pwa`
  registers it and `UpdatePrompt` asks before reloading into a new version.
