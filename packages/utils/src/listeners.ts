/** Callbacks for a change, as `subscribe` methods hand them out. */
export type Listeners = {
  /** Adds a listener; the returned function removes it. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Calls every listener subscribed when the call starts, so one that unsubscribes another mid-call skips none. */
  readonly notify: () => void;
  /** Drops every listener, as closing does. */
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
