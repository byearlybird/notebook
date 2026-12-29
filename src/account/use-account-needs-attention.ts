import { useSession } from "../client";

/** Signing in waits until the user wants sync, and being offline isn't theirs to fix. */
export function useAccountNeedsAttention(): boolean {
  return useSession().kind === "ended";
}
