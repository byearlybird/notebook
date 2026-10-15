/** A debounced call plus the two escape hatches its caller needs. */
export type Debounced<A extends unknown[]> = {
  /** Schedules `fn`, replacing whatever call was already pending. */
  call: (...args: A) => void;
  /** Runs the pending call now, if there is one. */
  flush: () => void;
  /** Drops the pending call without running it. */
  cancel: () => void;
};

/**
 * Coalesces bursts of calls into one, `ms` after the last of them. Only the
 * most recent arguments survive -- the earlier calls in a burst are the ones
 * being coalesced away.
 *
 * `flush` exists because a debounce that only fires on a timer loses its last
 * call whenever the thing it was tracking ends first: a field that gets blurred
 * mid-burst, a component that unmounts.
 */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): Debounced<A> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: A | undefined;

  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  };

  const flush = () => {
    if (pending === undefined) return;
    const args = pending;
    // Clear before calling, so a `fn` that schedules another call is not
    // immediately undone by this one's bookkeeping.
    cancel();
    fn(...args);
  };

  return {
    call: (...args: A) => {
      cancel();
      pending = args;
      timer = setTimeout(flush, ms);
    },
    flush,
    cancel,
  };
}
