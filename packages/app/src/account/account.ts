import type { OpenedSession } from "@byearlybird/starling-client";
import { createContext } from "react";

/**
 * What the account views need of an app: its Starling session, and the sync whose trouble
 * they report. They need no database.
 */
export type Account = {
  readonly session: Omit<OpenedSession, "close">;
  readonly sync: {
    /** How many sync attempts have failed in a row; a retry under way leaves it as it is. */
    readonly failures: number;
    /** Calls back after each change of `failures`. Returns a function that stops it. */
    readonly onFailures: (listener: () => void) => () => void;
  };
};

/** Set by `AccountProvider`, read by `useAccount`. */
export const AccountContext = createContext<Account | null>(null);
