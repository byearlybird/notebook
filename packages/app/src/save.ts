import { atom } from "nanostores";

/** Set by the first local write that fails, until the person dismisses the notice. */
export const $saveFailed = atom(false);

// Module state, as `$saveFailed` is: quitting must wait for every write the page has begun,
// whichever component began it.
const writesInFlight = new Set<Promise<unknown>>();
const pendingFlushes = new Set<() => void>();

/**
 * Runs a local write without waiting on it. A failure is logged and raises
 * `SaveFailedDialog`, once however many writes fail while it is up, so no
 * caller has to handle one and none goes unnoticed.
 */
export function save(write: Promise<unknown>): void {
  const settled = write.then(
    () => {},
    (error: unknown) => {
      console.error("Could not save a change on this device", error);
      $saveFailed.set(true);
    },
  );
  writesInFlight.add(settled);
  void settled.then(() => writesInFlight.delete(settled));
}

/** Has `flushSaves` run `flush`, which starts a write still waiting on a timer, until the returned function is called. */
export function flushWithSaves(flush: () => void): () => void {
  pendingFlushes.add(flush);
  return () => {
    pendingFlushes.delete(flush);
  };
}

/**
 * Starts every write still waiting on a timer, then waits for the writes in
 * flight, whether they succeed or fail. For the app to call before it quits: a
 * write is several commands to the shell, so one cut short is rolled back.
 */
export async function flushSaves(): Promise<void> {
  for (const flush of pendingFlushes) flush();
  // A write may begin another as it finishes.
  while (writesInFlight.size > 0) await Promise.all(writesInFlight);
}
