import type { Session } from "@byearlybird/starling-client";
import { useStore } from "@nanostores/react";
import { $isSyncFailing, useSession } from "../client";

export function useAccount(): { session: Session; isSyncFailing: boolean } {
  const session = useSession();
  const isSyncFailing = useStore($isSyncFailing);
  return { session, isSyncFailing };
}
