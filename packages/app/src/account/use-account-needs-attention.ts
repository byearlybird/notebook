import { useAccount } from "./use-account";

/** Signing in waits until the user wants sync, and being offline isn't theirs to fix. */
export function useAccountNeedsAttention(): boolean {
  return useAccount().session.kind === "ended";
}
