import { absurd } from "@studio/utils";
import { useAccount } from "./use-account";
import { useSyncProblem } from "./use-sync-problem";

/**
 * Whether the account is waiting on the user: a passphrase to choose or to
 * enter, a session that ended with changes unsynced, or a record too large to sync. An app marks wherever
 * it keeps the account panel with this while the panel is out of sight.
 */
export function useAccountNeedsAttention(): boolean {
  const { session } = useAccount();
  // Sync that keeps failing for another reason is said in the panel, but isn't theirs to fix.
  const recordTooLarge = useSyncProblem()?.kind === "record-too-large";
  if (recordTooLarge) return true;
  switch (session.kind) {
    case "ended":
    case "needs-passphrase":
    case "locked":
      return true;
    // Signing in waits until the user wants sync, and being offline isn't theirs to fix.
    case "starting":
    case "signed-out":
    case "unavailable":
    case "syncing":
      return false;
    default:
      return absurd(session);
  }
}
