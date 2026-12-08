import { absurd } from "@studio/utils";
import { useAccount } from "./use-account";

/**
 * Whether the account is waiting on the user: a passphrase to choose or to
 * enter, or a session that ended with changes unsynced. An app marks wherever
 * it keeps the account panel with this while the panel is out of sight. Sync that keeps
 * failing is said in the panel, but isn't theirs to fix.
 */
export function useAccountNeedsAttention(): boolean {
  const { session } = useAccount();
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
