import type { Watchable } from "@byearlybird/starling-client";
import { useQuery } from "@byearlybird/starling-react";
import { useState } from "react";
import type { DependencyList } from "react";

/**
 * A read that reruns after every write to the collections it read. Undefined while it loads;
 * a failed read throws to the nearest error boundary. `deps` lists every value `read` uses;
 * like `useQuery`, it starts over when `db` changes too.
 */
export function useLiveQuery<Tx extends object, T>(
  db: Watchable<Tx>,
  read: (tx: Tx) => T | Promise<T>,
  deps: DependencyList,
): Awaited<T> | undefined {
  const query = useQuery(db, read, deps);
  if (query.kind === "error") throw query.error;
  return query.kind === "ready" ? query.data : undefined;
}

/**
 * The last read that landed, for a read that starts over when its deps change:
 * the previous rows stay on screen until the new ones are in, rather than
 * blinking out. Undefined until the first read.
 */
export function useLastRead<T>(latest: T | undefined): T | undefined {
  const [shown, setShown] = useState<T | undefined>(undefined);
  // Set during render, which React settles before painting, so no stale frame shows.
  if (latest !== undefined && latest !== shown) setShown(latest);
  return shown;
}
