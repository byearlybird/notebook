import type { Atom } from "@studio/utils";
import { useSyncExternalStore } from "react";

/** An atom's value, re-rendering when it changes. */
export function useAtom<T>(store: Atom<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}
