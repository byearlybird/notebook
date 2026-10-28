import { listeners } from "./listeners";

/** A value held outside any component, for state set from plain code or kept past an unmount. */
export type Atom<T> = {
  readonly get: () => T;
  /** Replaces the value and notifies subscribers, unless it is the same value (`Object.is`). */
  readonly set: (value: T) => void;
  readonly subscribe: (listener: () => void) => () => void;
};

export function atom<T>(initial: T): Atom<T> {
  let value = initial;
  const changed = listeners();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      changed.notify();
    },
    subscribe: changed.subscribe,
  };
}
