// Read on first use, since tests import this package without a window, and
// once only: a device doesn't swap its primary pointer mid-session.
let coarsePointer: boolean | undefined;

/** Whether the primary pointer is a finger, so there is a touch keyboard and no hover. */
export function isCoarsePointer(): boolean {
  coarsePointer ??= window.matchMedia("(pointer: coarse)").matches;
  return coarsePointer;
}
