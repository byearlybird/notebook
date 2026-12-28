import { useMemo } from "react";
import type { ReactNode } from "react";
import { AccountContext } from "./account";
import type { AccountContextValue } from "./account";

export function AccountProvider({
  account,
  $isSyncFailing,
  children,
}: AccountContextValue & { children?: ReactNode }) {
  const value = useMemo(() => ({ account, $isSyncFailing }), [account, $isSyncFailing]);
  return <AccountContext value={value}>{children}</AccountContext>;
}
