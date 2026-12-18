# @byearlybird/starling-client

The account's session for an early bird app's page: sign-in by emailed code,
the account's encryption key unlocked with a passphrase, and when the app's
data syncs or leaves the device.

```sh
pnpm --filter <your-app> add @byearlybird/starling-client --workspace
```

```ts
import { openSession } from "@byearlybird/starling-client";

export const session = openSession({
  name: "my-app", // names its IndexedDB and localStorage entries
  data, // the app's records, a `SessionData`
  server: { url: "https://my-app.example.com/api/", fetch },
});
session.subscribe(() => console.log(session.session.kind));
// starting, then signed-out
```

## What it does

- **One state to render.** `session.session` is `starting`, `signed-out`,
  `ended` or `signed-in`, each with the actions that apply.
- **Passphrase encryption.** Nothing syncs until the device holds the account's
  key; each device asks for the passphrase once.
- **One account's data per device.** Another account's data is removed before
  anything syncs.
- **Offline.** A device that already syncs keeps syncing when the server can't
  be reached.
- **Testable.** Every browser and server part can be replaced with a fake.

There are no generated API docs. The reference is
[the session](https://github.com/byearlybird/studio/blob/main/packages/starling-client/docs/session.md),
[encryption](https://github.com/byearlybird/studio/blob/main/packages/starling-client/docs/encryption.md) and
[requirements](https://github.com/byearlybird/studio/blob/main/packages/starling-client/docs/requirements.md).

## Runtimes

Browsers with IndexedDB, `localStorage` and Web Crypto. Tests run on Node 24
with happy-dom. It ships TypeScript source with no build step.

## When not to use it

- As a general auth library. It only talks to
  [`@byearlybird/starling-server`](https://github.com/byearlybird/studio/blob/main/packages/starling-server/README.md).
- To store records. It keeps none; apps keep theirs in
  [StarlingDB](https://starlingdb.dev) and hand the session their file.
- Outside a browser. A Worker or script has no device key to hold.

## Stability

Version 0.x and private to the [early bird studio](https://github.com/byearlybird/studio/blob/main/README.md) workspace: it
is not published to a registry and makes no semver promise. A breaking change
lands in the same commit as the apps it breaks.

Background: [Starling's packages](https://github.com/byearlybird/studio/blob/main/docs/adr/0001-starling-as-private-workspace-packages.md) and
[encryption](https://github.com/byearlybird/studio/blob/main/docs/adr/0003-end-to-end-encryption-unlocked-by-a-passphrase.md). License: [MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE).
