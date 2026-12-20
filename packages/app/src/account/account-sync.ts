import type { OverallStatus } from "@starlingdb/worker";
import { listeners } from "@studio/utils";
import type { Account } from "./account";

/** Counts a StarlingDB client's failed syncs in a row, for the account screens to say so. */
export function accountSync(client: {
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
