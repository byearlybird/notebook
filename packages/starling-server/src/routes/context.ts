import type { User } from "@byearlybird/starling-protocol/account";
import type { Auth } from "../auth";
import type { DatabaseObject } from "../database";
import type { Keys } from "../keys";

export type SyncContext = {
  request: Request;
  user: () => Promise<User | null>;
  databases: DurableObjectNamespace<DatabaseObject>;
};

export type AccountContext = SyncContext & { auth: Auth; keys: Keys };
