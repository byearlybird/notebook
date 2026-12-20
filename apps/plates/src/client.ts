import { connect } from "@byearlybird/starling-client";
import type { DataTarget } from "@byearlybird/starling-client";
import { parseDatabaseID } from "@byearlybird/starling-protocol/ids";
import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { accountSync } from "@studio/app";
import type { Account } from "@studio/app";
import { orThrow } from "@studio/utils";
import { databases } from "./db";

const appFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("earlybird-app", "plates");
  return fetch(input, { ...init, headers });
};

const starling = connect({
  name: "plates",
  /**
   * The Worker that serves the page hands this path to earlybird-sync (worker/index.ts); `pnpm
   * dev:sync` answers it in development.
   */
  server: { url: new URL("/api/", window.location.origin), fetch: appFetch },
  // Not `plates:keys`, where a device may still hold a key without the secret StarlingDB takes.
  names: { keys: "plates:account-key" },
});

const PLATES_DATABASE = orThrow(parseDatabaseID("plates"), "Plates' database ID");

const client = createClient(databases, {
  // Written out here because Vite finds a worker only by this form.
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  device: starling.device,
  fetch: starling.fetch,
  open: {
    plates: (target: DataTarget) =>
      starling.openOptions(target, { file: "plates", database: PLATES_DATABASE }),
  },
});

export const account: Account = {
  session: starling.openAccount({
    open: (target) => client.open("plates", target),
    isEmpty: async (db) => (await db.query.meals()).length === 0,
    copy: async (from, to) => to.mutate.addMissing(await from.query.meals()),
  }),
  sync: accountSync(client),
};

export const { useDatabase, useQuery } = createHooks(client);
