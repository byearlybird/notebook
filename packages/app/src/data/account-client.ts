import { openSession } from "@byearlybird/starling-client";
import type { SessionData } from "@byearlybird/starling-client";
import type { OpenOptions, OverallStatus } from "@starlingdb/worker";
import { listeners } from "@studio/utils";
import type { Account } from "../account/account";
import { dataFile } from "./account-data";
import type { AccountData, DataTarget } from "./account-data";

// What an app gives StarlingDB's `createClient` so that its database syncs as the account
// signed in (docs/decisions/plates-starlingdb.md).

/**
 * The name of this device's copy of the data, which stamps its writes and which the server
 * sees. Random, made once and kept under `<name>:device`, so the copy has the same name every
 * time.
 */
export function deviceName(name: string): string {
  const key = `${name}:device`;
  const saved = localStorage.getItem(key);
  if (saved) return saved;
  const device = crypto.randomUUID();
  localStorage.setItem(key, device);
  return device;
}

/**
 * How a target's file opens. An account's file is sealed with the account's secret and syncs
 * with its space's database on the server at `serverUrl`, polling as the Starling apps do: the
 * server has no socket a webview could open with the session's cookie.
 */
export function openOptions(name: string, target: DataTarget, serverUrl: string): OpenOptions {
  const file = dataFile(name, target);
  if (target.kind !== "account-syncing") return { file };
  return {
    file,
    secret: target.secret,
    sync: { url: `${serverUrl}database/sync?space=${target.spaceID}`, pollMs: 5_000 },
  };
}

/**
 * `fetch` for the client's sync requests, and a `SessionData.onSessionRefused` that hears of
 * each one the server answers 401, which is how a device that stays open learns its session
 * ended.
 */
export function syncFetch(fetch: typeof globalThis.fetch): {
  fetch: typeof globalThis.fetch;
  onSessionRefused: SessionData["onSessionRefused"];
} {
  const refused = new Set<(error: unknown) => void>();
  return {
    async fetch(input, init) {
      const response = await fetch(input, init);
      if (response.status === 401) {
        const error = new Error("The server refused the sync: the session ended");
        for (const listener of Array.from(refused)) listener(error);
      }
      return response;
    },
    onSessionRefused(listener) {
      refused.add(listener);
      return () => void refused.delete(listener);
    },
  };
}

/** How many of a StarlingDB client's syncs have failed in a row, for the account views. */
function accountSync(client: {
  onStatus(listener: (status: OverallStatus) => void): () => void;
}): Account["sync"] {
  const changes = listeners();
  let failures = 0;
  client.onStatus((status) => {
    // A retry passes through `syncing`, which says nothing of how the last attempt went.
    if (status === "syncing") return;
    const next = status === "offline" ? failures + 1 : 0;
    if (next === failures) return;
    failures = next;
    changes.notify();
  });
  return {
    get failures() {
      return failures;
    },
    onFailures: changes.subscribe,
  };
}

/**
 * Opens the Starling session of the app called `name` over its data, and gives the account
 * views the session and the client's sync.
 */
export function openAccount({
  name,
  data,
  client,
  server,
}: {
  name: string;
  data: AccountData;
  client: Parameters<typeof accountSync>[0];
  server: Parameters<typeof openSession>[0]["server"];
}): Account {
  const session = openSession({
    name,
    data: data.session,
    // Not `<name>:keys`, where builds that synced through Starling kept a key without the
    // secret StarlingDB takes.
    names: { keys: `${name}:account-key` },
    server,
  });
  // Once the session knows who the device works as, it has started sync if it is going to.
  function settleOnceStarted() {
    if (session.session.kind !== "starting") data.settle();
  }
  session.subscribe(settleOnceStarted);
  settleOnceStarted();
  return { session, sync: accountSync(client) };
}
