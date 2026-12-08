import type { ReactNode } from "react";
import { AccountContext } from "./account";
import type { Account } from "./account";

/** Gives the account views below it the app's account. The app opens and closes it. */
export function AccountProvider({ account, children }: { account: Account; children?: ReactNode }) {
  return <AccountContext value={account}>{children}</AccountContext>;
}
