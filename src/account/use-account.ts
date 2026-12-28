import type { Session } from "@byearlybird/starling-client";
import { useStore } from "@nanostores/react";
import { useSyncExternalStore } from "react";
import { $isSyncFailing, account } from "../client";

export function useAccount(): { session: Session; isSyncFailing: boolean } {
  const session = useSyncExternalStore(account.subscribe, () => account.session);
  const isSyncFailing = useStore($isSyncFailing);
  return { session, isSyncFailing };
}
