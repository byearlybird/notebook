# @studio/app

What every studio app shares above the design system: starting the page, the
account screens, the StarlingDB file an account syncs, and saving. The notebook
and Plates build on it; `@studio/ui` holds the components it draws with.

- **Starting an app.** `mountRoot` (`@studio/app/mount`) starts the page in
  `#root`, with the icons' size and the system's menu kept to text.
- **Offline and updates.** `registerServiceWorker` (`@studio/app/pwa`) registers
  the service worker an app's build makes with `vite-plugin-pwa`, and looks for
  a new version hourly and on coming back to the foreground. `UpdatePrompt`
  asks before reloading into one.
- **Account.** `AccountPanel` and `WelcomeDialog` sign in with an emailed code and
  unlock the account's key with its passphrase (`src/account/`,
  `docs/decisions/encryption.md`). They read an `Account` from `AccountProvider`:
  the Starling session and the sync whose trouble they report, with no database.
  `useAccountNeedsAttention` says when the account needs the user: to sign in
  again or enter the passphrase.
- **StarlingDB data.** `accountData` (`@studio/app/account-data`) is the session's side of it, which
  says which file is open, a local one or the account's, and when it syncs.
  `@studio/app/account-client` holds what the app gives StarlingDB's
  `createClient` for that, and `openAccount`, which opens the session over it and
  gives the account screens the session and the client's sync
  (`docs/decisions/plates-starlingdb.md`). Plates' tests cover it.
- **Saving.** `save` runs a write without waiting on it and shows
  `SaveFailedDialog` if it fails;
  `useDebouncedSave` saves typing after a pause, and what is pending when the
  app goes to the background.
- **Reading.** `useLastRead` keeps a read's last result on screen while the
  next one loads.
- **Pages.** `Page` frames each screen, `PageCover` is a top-level screen's
  header with a large title, and `ReadFailed` is what a screen shows when its
  data can't be read.
- **AI.** `postToAi` (`@studio/app/ai`) calls the `ai` Worker without credentials,
  so the request can't be tied to an account (`docs/decisions/ai-worker.md`).

```bash
pnpm exec vp run --filter @studio/app build   # type-check
```

It has no tests of its own.
