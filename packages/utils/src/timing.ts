export type Debounced<A extends unknown[]> = {
  call: (...args: A) => void;
  flush: () => void;
  cancel: () => void;
};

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
