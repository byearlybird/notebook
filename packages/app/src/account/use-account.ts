import type { Account, Session } from "@byearlybird/starling-client";
import { useStore } from "@nanostores/react";
import { use, useSyncExternalStore } from "react";
import { AccountContext } from "./account";

export function useAccount(): { account: Account; session: Session; isSyncFailing: boolean } {
  const context = use(AccountContext);
  if (!context) throw new Error("The account views need an AccountProvider above them");
  const { account, $isSyncFailing } = context;
  const session = useSyncExternalStore(account.subscribe, () => account.session);
  const isSyncFailing = useStore($isSyncFailing);
  return { account, session, isSyncFailing };
}
