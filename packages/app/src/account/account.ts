import type { Account } from "@byearlybird/starling-client";
import type { ReadableAtom } from "nanostores";
import { createContext } from "react";

export type AccountContextValue = {
  readonly account: Account;
  readonly $isSyncFailing: ReadableAtom<boolean>;
};

export const AccountContext = createContext<AccountContextValue | null>(null);
