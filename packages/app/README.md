# @studio/app

What every early bird app shares above the design system: starting the page,
the account screens, the synced data file, and saving.

```sh
pnpm --filter <your-app> add @studio/app --workspace
```

```tsx
import { mountRoot } from "@studio/app/mount";
import { registerServiceWorker } from "@studio/app/pwa";
import { App } from "./app/app";

registerServiceWorker();
mountRoot()(<App />);
// renders <App /> in #root, and installs the build's service worker
```

## What's in it

- **Starting and updating.** `mountRoot`, `registerServiceWorker`, and
  `UpdatePrompt`, which asks before reloading into a new version.
- **Account screens.** `AccountPanel` and `WelcomeDialog` sign in with an
  emailed code and unlock the account's key with its passphrase.
- **Synced data.** `accountData` (`/account-data`) and `openAccount`
  (`/account-client`) join a Starling session to an app's StarlingDB data,
  one file or a handle over several. `openOptions` syncs a file with one of
  the space's databases.
- **Saving and reading.** `save`, `useDebouncedSave`, `SaveFailedDialog` and
  `useLastRead`.
- **Pages.** `Page`, `PageCover` and `ReadFailed`.
- **AI.** `postToAi` (`/ai`) calls the ai Worker without credentials.

There are no generated API docs. Exports are listed in
[`src/index.ts`](https://github.com/byearlybird/studio/blob/main/packages/app/src/index.ts) and the `exports` of
[`package.json`](https://github.com/byearlybird/studio/blob/main/packages/app/package.json).

## Runtimes

Browsers, with React 19 as a peer dependency and an app built with Vite and
`vite-plugin-pwa`. It ships TypeScript source with no build step. It has no
tests of its own; Plates' tests cover the data side.

## When not to use it

- For something one app needs. Keep it in that app until a second app wants it.
- For a styled component with no account or data in it. That belongs in
  [`@studio/ui`](https://github.com/byearlybird/studio/blob/main/packages/ui/README.md).
- For the session itself. That is
  [`@byearlybird/starling-client`](https://github.com/byearlybird/studio/blob/main/packages/starling-client/README.md).

## Stability

Version 0.x and private to the [early bird studio](https://github.com/byearlybird/studio/blob/main/README.md) workspace: it
is not published to a registry and makes no semver promise. A breaking change
lands in the same commit as the apps it breaks.

Background: [encryption](https://github.com/byearlybird/studio/blob/main/docs/adr/0003-end-to-end-encryption-unlocked-by-a-passphrase.md),
[StarlingDB in the apps](https://github.com/byearlybird/studio/blob/main/docs/adr/0005-app-records-in-starlingdb.md) and
[the ai Worker](https://github.com/byearlybird/studio/blob/main/docs/adr/0007-anonymous-stateless-ai-worker.md). License:
[MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE).
