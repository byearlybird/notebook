# @byearlybird/starling-client

The account for an early bird app's page: sign-in by emailed code, the
account's encryption key unlocked with a passphrase, and which of the app's
StarlingDB files the device shows, syncs or removes.

```sh
pnpm --filter <your-app> add @byearlybird/starling-client --workspace
```

```ts
import { connect } from "@byearlybird/starling-client";
import type { DataTarget } from "@byearlybird/starling-client";
import { createClient } from "@starlingdb/worker";

const starling = connect({
  name: "my-app", // names its IndexedDB and localStorage entries
  server: { url: "https://my-app.example.com/api/", fetch },
});

const client = createClient(databases, {
  worker,
  device: starling.device,
  fetch: starling.fetch,
  open: {
    notes: (target: DataTarget) => starling.openOptions(target, { file: "notes", database }),
  },
});

export const account = starling.openAccount({
  open: (target) => client.open("notes", target),
  isEmpty: async (db) => (await db.query.all()).length === 0,
  copy: async (from, to) => to.mutate.addMissing(await from.query.all()),
});
account.subscribe(() => console.log(account.session.kind, account.target?.kind));
// starting undefined, then signed-out local
```

## What it does

- **One state to render.** `account.session` is `starting`, `signed-out`,
  `ended` or `signed-in`, each with the actions that apply.
- **One set of files to show.** `account.target` says whether the device
  shows its own files or an account's, and `openOptions` turns that into how
  StarlingDB opens and syncs each.
- **Passphrase encryption.** Nothing syncs until the device holds the account's
  key; each device asks for the passphrase once.
- **One account's data per device.** Each account's files are its own, what
  was made signed out joins the account on sign-in, and another account's data
  is removed before anything syncs.
- **Offline.** A device that already syncs keeps syncing when the server can't
  be reached.
- **Testable.** `/testing` has the data half alone, so an app can test how
  its records join an account with no session, server or page.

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
  [StarlingDB](https://starlingdb.dev), and it says how each file opens.
- With another database. What it opens and syncs is StarlingDB's.
- Outside a browser. A Worker or script has no device key to hold.

## Stability

Version 0.x and private to the [early bird studio](https://github.com/byearlybird/studio/blob/main/README.md) workspace: it
is not published to a registry and makes no semver promise. A breaking change
lands in the same commit as the apps it breaks.

Background: [Starling's packages](https://github.com/byearlybird/studio/blob/main/docs/adr/0001-starling-as-private-workspace-packages.md) and
[encryption](https://github.com/byearlybird/studio/blob/main/docs/adr/0003-end-to-end-encryption-unlocked-by-a-passphrase.md). License: [MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE).
