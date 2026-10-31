# tasks

A lightweight issue tracker in the spirit of Linear, synced end-to-end
encrypted through Starling. Tasks are filed in projects, or in none (the
Inbox), and each has a title, a description, a status, a priority, a size, tags
and a thread of comments.

## Tasks

- **Status** is one of Backlog, Todo, In progress, Done and Canceled; new tasks
  start in the Backlog. Lists group tasks by status, what's moving first, and within a
  status sort the most pressing first, then the newest (`groupByStatus`). Done
  and Canceled are hidden until a list is switched to All.
- **Views**: a list shows its tasks as rows under status headings, or as a
  **board** with a column per status, where dragging a card to another column
  sets its status. Every status has a column, so under Open the Done and
  Canceled columns are there, empty, to drop a card into. A card is also a link
  to its task, where the status can be picked, so it can still be moved where
  dragging isn't available, such as with a keyboard. The view is
  remembered on the device (`localStorage`), not synced.
- **Priority** is Urgent, High, Medium, Low or none; **size** is a T-shirt size
  (XS to XL) or none: a guess at effort, not hours or points.
- **Saving**: the title and description save as you type, debounced, and write
  only the fields that changed (`changedText`), so a title fixed on one device
  never overwrites a description edited on another. Status, priority, size and
  project write as soon as they're picked.
- **Tags** are flat labels, shared across projects, typed comma-separated as
  Meals types a recipe's; the tags other tasks use are offered as you type, so
  spellings stay consistent without a list of tags to manage. A list offers
  its tags as a filter row, and search matches them. They save as you type,
  like the text. Tags are one field, so tags edited on two devices at once keep
  the later edit.
- **Comments** are records of their own, not a list on the task, so comments
  added on two devices at once both stay; updates merge per field, and a list
  is one field. They can be deleted but not edited. Deleting a task deletes its
  comments in the same transaction. A comment added on another device before
  that delete syncs outlives the task; it stays stored, but nothing shows it,
  since comments are read only from their task's page.

## Projects

A project is a name and a description. Deleting one moves its tasks to the
Inbox rather than deleting them. A task filed offline in a project another
device has since deleted names a project that is gone; it shows in the Inbox
too (`projectOf`), so no task is ever unreachable.

## Data

Everything is stored on the device and syncs through Starling, set up as
Notebook and Meals set it up: the same Worker, sign-in with an emailed code,
and a passphrase. The account panel, update prompt and PWA registration come
from `@studio/app`. `src/db.ts` declares the collections: `projects`, `tasks`
and `comments`, keyed by branded IDs (`docs/decisions/code-conventions.md`).
Projects and tasks are read whole and filtered and sorted in memory, as a
person's own tracker stays small; comments are read per task.

Fields added before the first release, such as `priority` and `size`, are
declared with `s.default`, which fills inserts only: no stored tasks exist
yet to lack them. Once Tasks ships, a field added later is absent from older
tasks, so it must be `s.optional`, or written in
(`packages/starling-client/src/db/README.md`, "Evolving the schema").

## Screens

Routes are files in `src/routes/`; TanStack Router's Vite plugin generates
`src/routeTree.gen.ts` from them, which is committed. On desktop the lists
(All tasks, the Inbox and each project, with their open counts) are a sidebar
with the account panel at its foot, and a task opens in place of its list. On
phones the lists are the home screen, with the account behind a Settings
button, and each screen is pushed over the last: lists → a list's tasks → a
task. History mirrors that, so iOS's edge swipe and the back buttons agree.

Styling comes from `@studio/ui`; read that package's README before adding any.

## Running

From the repo root:

```sh
pnpm install
pnpm dev:tasks                         # browser at http://localhost:1424
pnpm exec vp run --filter tasks test   # unit tests (Vitest)
pnpm exec vp run --filter tasks build  # production bundle: client and Worker
pnpm exec vp run --filter tasks preview
```

In development the Worker runs beside the client, D1 migrations apply locally
first, and sign-in codes print in the dev server's output. Run
`pnpm exec vp run --filter tasks types` after changing bindings in
`wrangler.jsonc`. The dev server doesn't run the service worker, so test
offline and install behaviour with `build` and `preview`.

## Before the first release

Tasks would deploy to `tasks.byearlybird.com`. None of its Cloudflare
resources exist yet:

1. Create the `tasks-accounts` D1 database, and `tasks-accounts-preview` for
   pull requests' Previews. Put the first's ID in `wrangler.jsonc`'s
   `database_id`, and add a `previews` block and `preview_database_id` as
   Meals' `wrangler.jsonc` has them.
2. Release: `pnpm exec vp run --filter tasks release` builds, applies the
   database's migrations and deploys.
3. Add `tasks` to the app lists in `.github/workflows/deploy.yml`,
   `preview.yml` and `preview-cleanup.yml`.

Sign-in codes come from `tasks@byearlybird.com`, on the domain Notebook
already onboarded for email.
