import type { ReactNode } from "react";
import { AccountContext } from "./account";
import type { Account } from "./account";

export function AccountProvider({ account, children }: { account: Account; children?: ReactNode }) {
  return <AccountContext value={account}>{children}</AccountContext>;
}
