# @byearlybird/starling-client

The account for an early bird app's page: sign-in by emailed code, the
account's encryption key unlocked with a passphrase, and which of the app's
StarlingDB files the device shows, syncs or removes.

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
```

```sh
pnpm exec vp run --filter @byearlybird/starling-client test
```
