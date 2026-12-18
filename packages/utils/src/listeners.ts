type Listeners = {
  readonly subscribe: (listener: () => void) => () => void;
  /** Calls every listener subscribed when the call starts, so one that unsubscribes another mid-call skips none. */
  readonly notify: () => void;
  readonly clear: () => void;
};

export function listeners(): Listeners {
  const set = new Set<() => void>();
  return {
    subscribe: (listener) => {
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    notify: () => {
      for (const listener of Array.from(set)) listener();
    },
    clear: () => set.clear(),
  };
}
