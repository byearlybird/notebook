import type { OpenedSession } from "@byearlybird/starling-client";
import { createContext } from "react";

export type Account = {
  readonly session: Omit<OpenedSession, "close">;
  readonly sync: {
    /** In a row; a retry under way leaves it as it is. */
    readonly failures: number;
    readonly onFailures: (listener: () => void) => () => void;
  };
};

export const AccountContext = createContext<Account | null>(null);
