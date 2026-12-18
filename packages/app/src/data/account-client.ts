import { openSession } from "@byearlybird/starling-client";
import type { SessionData } from "@byearlybird/starling-client";
import type { OpenOptions, OverallStatus } from "@starlingdb/worker";
import { listeners } from "@studio/utils";
import type { Account } from "../account/account";
import { dataFile } from "./account-data";
import type { AccountData, DataTarget } from "./account-data";

/** Stamps this device's writes, so it has to stay the same. The server sees it. */
export function deviceName(name: string): string {
  const key = `${name}:device`;
  const saved = localStorage.getItem(key);
  if (saved) return saved;
  const device = crypto.randomUUID();
  localStorage.setItem(key, device);
  return device;
}

/** Syncs by polling: the server has no socket for a change feed. */
export function openOptions(name: string, target: DataTarget, serverUrl: string): OpenOptions {
  const file = dataFile(name, target);
  if (target.kind !== "account-syncing") return { file };
  return {
    file,
    secret: target.secret,
    sync: { url: `${serverUrl}database/sync?space=${target.spaceID}`, pollMs: 5_000 },
  };
}

/** A sync answered 401 is how a device that stays open learns its session ended. */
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
    // Not `<name>:keys`, where a device may still hold a key without the secret StarlingDB takes.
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
