import type { OpenedAccount } from "@byearlybird/starling-client";
import { createContext } from "react";

export type Account = {
  readonly session: OpenedAccount;
  readonly sync: {
    /** In a row; a retry under way leaves it as it is. */
    readonly failures: number;
    readonly onFailures: (listener: () => void) => () => void;
  };
};

export const AccountContext = createContext<Account | null>(null);
