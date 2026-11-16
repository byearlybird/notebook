import { debounce } from "@studio/utils";
import type { Debounced } from "@studio/utils";
import { useEffect, useState } from "react";
import { flushWithSaves } from "./save";

/**
 * A write that saves as you type, `delayMs` after the last change, and flushes
 * when the component goes away, the app goes to the background or `flushSaves`
 * runs: a home-screen app can be closed while hidden, and a desktop one quit
 * mid-word, so the last pause in typing can't wait. `write` is taken once, on mount, so it must only close over values that
 * last the component's life, such as the space and the record's ID.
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
    const stopFlushingWithSaves = flushWithSaves(debounced.flush);
    return () => {
      stopFlushingWithSaves();
      document.removeEventListener("visibilitychange", flushWhenHidden);
      debounced.flush();
    };
  }, [debounced]);

  return debounced;
}
