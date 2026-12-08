import { atom } from "nanostores";

/** Set by the first local write that fails, until the person dismisses the notice. */
export const $saveFailed = atom(false);

/**
 * Runs a local write without waiting on it. A failure is logged and raises
 * `SaveFailedDialog`, once however many writes fail while it is up, so no
 * caller has to handle one and none goes unnoticed.
 */
export function save(write: Promise<unknown>): void {
  void write.catch((error: unknown) => {
    console.error("Could not save a change on this device", error);
    $saveFailed.set(true);
  });
}
