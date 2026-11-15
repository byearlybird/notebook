import { RecordTooLargeError } from "@byearlybird/starling-client";
import { useSyncStatus } from "@byearlybird/starling-react";
import { useState } from "react";
import { useAccount } from "./use-account";

/** One failed attempt is an everyday thing, such as a train in a tunnel; this many in a row, about half a minute, is worth saying. */
const FAILURES_WORTH_SAYING = 3;

/**
 * Why sync is not getting through, if it is not: a record too large for the relay, which only
 * the user can shorten, or attempts that keep failing for any other reason.
 */
export type SyncProblem = { readonly kind: "record-too-large" } | { readonly kind: "failing" };

export function useSyncProblem(): SyncProblem | undefined {
  const { space } = useAccount();
  const status = useSyncStatus(space);
  // Each retry passes through `syncing`, which would blink the problem away.
  const [settled, setSettled] = useState(status);
  if (status.kind !== "syncing" && status !== settled) setSettled(status);
  if (settled.kind !== "retrying") return undefined;
  if (settled.error instanceof RecordTooLargeError) return { kind: "record-too-large" };
  return settled.failures >= FAILURES_WORTH_SAYING ? { kind: "failing" } : undefined;
}
