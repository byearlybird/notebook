import { useEffect, useState } from "react";
import { debounce } from "../utils/timing";
import type { Debounced } from "../utils/timing";

/**
 * Flushes when the app is hidden, since it can be closed from there. `write` is taken once, on
 * mount, so it must only close over values that last the component's life.
 */
export function useDebouncedSave<A extends unknown[]>(
  write: (...args: A) => void,
  delayMs: number,
): Debounced<A> {
  const [debounced] = useState(() => debounce(write, delayMs));

  useEffect(() => {
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") debounced.flush();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      debounced.flush();
    };
  }, [debounced]);

  return debounced;
}
