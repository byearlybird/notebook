import type { User } from "@byearlybird/starling-protocol/account";
import type { Accounts } from "../accounts";
import type { SpaceDatabases } from "../database";
import type { Identities } from "../identity";
import type { Keys } from "../keys";

export type SyncContext = {
  request: Request;
  user: () => Promise<User | null>;
  databases: SpaceDatabases;
};

export type AccountContext = SyncContext & {
  identities: Identities;
  accounts: Accounts;
  keys: Keys;
};
