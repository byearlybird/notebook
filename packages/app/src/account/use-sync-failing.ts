import { useSyncExternalStore } from "react";
import { useAccount } from "./use-account";

/**
 * About half a minute of failures; a single one is an everyday thing, such as a train in a tunnel.
 */
const FAILURES_WORTH_SAYING = 3;

export function useSyncFailing(): boolean {
  const { sync } = useAccount();
  return useSyncExternalStore(sync.onFailures, () => sync.failures) >= FAILURES_WORTH_SAYING;
}
