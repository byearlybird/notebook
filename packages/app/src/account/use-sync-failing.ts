import { useSyncExternalStore } from "react";
import { useAccount } from "./use-account";

/** One failed attempt is an everyday thing, such as a train in a tunnel; this many in a row, about half a minute, is worth saying. */
const FAILURES_WORTH_SAYING = 3;

/** Whether sync keeps failing: attempts that have not got through for a while. */
export function useSyncFailing(): boolean {
  const { sync } = useAccount();
  return useSyncExternalStore(sync.onFailures, () => sync.failures) >= FAILURES_WORTH_SAYING;
}
