import type { User } from "@byearlybird/starling-protocol/account";
import type { Auth } from "../auth";
import type { DatabaseObject } from "../database";
import type { Keys } from "../keys";

/**
 * What the sync route gets: the request, who sent it, looked up on the first
 * call so routes that never ask skip the lookup, and the spaces' databases.
 */
export type SyncContext = {
  request: Request;
  user: () => Promise<User | null>;
  databases: DurableObjectNamespace<DatabaseObject>;
};

/** What a sign-in or key route gets: the sync route's context and the accounts and keys stores. */
export type AccountContext = SyncContext & { auth: Auth; keys: Keys };
