import { useEffect, useState } from "react";
import type { DependencyList } from "react";
import type { Watchable } from "@byearlybird/starling-client";

/** A live read's state. After an error, `data` keeps the last successful result, if there was one. */
export type QueryState<T> =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly data: T }
  | { readonly kind: "error"; readonly error: unknown; readonly data: T | undefined };

const loadingState: QueryState<never> = { kind: "loading" };

function sameDeps(a: DependencyList, b: DependencyList): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

/**
 * Runs `read` on a snapshot of `db` and reruns it after commits to any collection
 * it read. Like `useEffect`, it starts over, from a loading state, only when
 * `db` or a value in `deps` changes, so `deps` must list every value `read` uses.
 */
export function useQuery<Tx extends object, Data>(
  db: Watchable<Tx>,
  read: (tx: Tx) => Data | Promise<Data>,
  deps: DependencyList,
): QueryState<Awaited<Data>> {
  const key = [db, ...deps];
  const [result, setResult] = useState<{ key: unknown[]; state: QueryState<Awaited<Data>> }>(
    () => ({ key, state: loadingState }),
  );

  useEffect(() => {
    let data: Awaited<Data> | undefined;
    return db.watch(
      read,
      (next) => {
        data = next;
        setResult({ key, state: { kind: "ready", data: next } });
      },
      (error) => setResult({ key, state: { kind: "error", error, data } }),
    );
  }, key);

  // Effects run after render, so hide the old result immediately when deps change.
  return sameDeps(result.key, key) ? result.state : loadingState;
}
