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

/** A single pending timeout: scheduling again replaces whatever was already waiting. */
export type SingleTimer = {
  /** Clears any pending timeout, then schedules `fn` to run after `ms`. */
  schedule: (fn: () => void, ms: number) => void;
  /** Clears the pending timeout, if there is one. */
  clear: () => void;
};

/**
 * Wraps a `setTimeout` handle that a module reschedules over its lifetime --
 * a refresh, a retry -- so callers never have to remember to clear the
 * previous one before setting a new one.
 */
export function singleTimer(): SingleTimer {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  return {
    schedule: (fn, ms) => {
      clear();
      timer = setTimeout(fn, ms);
    },
    clear,
  };
}

/** A coalesced task plus the escape hatch to drop a run it queued but hasn't started. */
export type Coalesced = {
  /** Starts `fn`, or if one is already in flight, queues exactly one more run after it. */
  run: () => Promise<void>;
  /** Drops a queued rerun. Does not stop a run already in flight. */
  cancelPending: () => void;
};

/**
 * Runs `fn`, but a call that arrives while one is already in flight does not
 * start a second, overlapping run -- it queues one more run for right after
 * the current one finishes, so the latest request is never dropped.
 */
export function coalesceAsync(fn: () => Promise<void>): Coalesced {
  let inFlight: Promise<void> | undefined;
  let rerunRequested = false;

  function run(): Promise<void> {
    if (inFlight) {
      rerunRequested = true;
      return inFlight;
    }
    inFlight = fn().finally(() => {
      inFlight = undefined;
      if (rerunRequested) {
        rerunRequested = false;
        return run();
      }
    });
    return inFlight;
  }

  return { run, cancelPending: () => (rerunRequested = false) };
}
