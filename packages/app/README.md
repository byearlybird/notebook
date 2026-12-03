# @studio/app

What every studio app shares above the design system: starting the app on its
Starling client, the account screens, saving, and reading live data. The notebook
and Plates build on it; `@studio/ui` holds the components it draws with.

- **Starting an app.** `mountApp` (`@studio/app/mount`) opens the app's client and
  renders the app under it, or says why its data couldn't be opened, such as
  another tab holding it.
- **Account.** `AccountPanel` and `WelcomeDialog` sign in with an emailed code and
  unlock the account's key with its passphrase (`src/account/`,
  `docs/decisions/encryption.md`). `useAccountNeedsAttention` says when the account
  needs the user: to sign in again, enter the passphrase, or deal with a record
  too large to sync.
- **Saving.** `save` runs a write without waiting on it and shows
  `SaveFailedDialog` if it fails;
  `useDebouncedSave` saves typing after a pause, and `flushSaves` saves what is
  pending before the app quits.
- **Reading.** `useLiveQuery` reruns a read after every write to the
  collections it read, and `useLastRead` keeps the last result on screen while
  the next one loads.
- **Pages.** `Page` frames each screen, `PageCover` is a top-level screen's
  header with a large title, and `ReadFailed` is what a screen shows when its
  data can't be read.
- **AI.** `postToAi` (`@studio/app/ai`) calls the `ai` Worker without credentials,
  so the request can't be tied to an account (`docs/decisions/ai-worker.md`).

```bash
pnpm exec vp run --filter @studio/app build   # type-check
```

It has no tests of its own; the notebook's tests cover `flushSaves`.
