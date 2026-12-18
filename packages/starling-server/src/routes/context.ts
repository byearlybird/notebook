import type { User } from "@byearlybird/starling-protocol/account";
import type { Auth } from "../auth";
import type { SpaceDatabases } from "../database";
import type { Keys } from "../keys";

export type SyncContext = {
  request: Request;
  user: () => Promise<User | null>;
  databases: SpaceDatabases;
};

export type AccountContext = SyncContext & { auth: Auth; keys: Keys };
