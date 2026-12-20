import type { User } from "@byearlybird/starling-protocol/account";
import type { Accounts } from "./auth/accounts";
import type { SpaceDatabases } from "./sync/database";
import type { Identities } from "./auth/identity";
import type { Keys } from "./sync/keys";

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
