import type { SyncStatus } from "@byearlybird/starling-client/worker";
import { atom } from "nanostores";
import type { ReadableAtom } from "nanostores";

const FAILING_AFTER_MS = 30_000;

/**
 * Whether syncing has failed for a while, as a single failure is an everyday thing, such as a
 * tunnel. Timed rather than counted, as the client tells of a change in status, not of each failure.
 */
export function watchSyncFailing(client: {
  onStatus(listener: (status: SyncStatus) => void): () => void;
}): ReadableAtom<boolean> {
  const $isFailing = atom(false);
  let failing: ReturnType<typeof setTimeout> | undefined;

  client.onStatus((status) => {
    // A retry passes through `syncing`, which says nothing of how the last attempt went.
    if (status === "syncing") return;
    if (status === "offline") {
      failing ??= setTimeout(() => $isFailing.set(true), FAILING_AFTER_MS);
      return;
    }
    clearTimeout(failing);
    failing = undefined;
    $isFailing.set(false);
  });

  return $isFailing;
}
