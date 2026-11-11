// A Starling app's browser side: `openClient` opens the account's space on this device and runs its session,
// and what apps use from the database in `./db` is exported here too, so an app depends on this package alone.
// Only names a studio app imports are exported, and the errors it may catch by class; export another when an app needs it.
export { openClient, type Session, type Client, type ClientActions } from "./client";
export type { PassphraseActions } from "./passphrase";
export type { User } from "@byearlybird/starling-protocol/account";
export { KeyConflictError } from "./keys";

export {
  collection,
  s,
  SchemaError,
  type Definitions,
  type Infer,
  type ReadTransaction,
  type Transaction,
  type Watchable,
} from "./db/database";
export type { Space } from "./db/space";
export { SpaceMismatchError, SyncUpdateRequiredError } from "./db/sync";
export type { SyncStatus } from "./db/sync-client";
export { httpRelay } from "./db/relay-http";
export { RelayError } from "./db/http";
export { sqliteStorage } from "./db/storage-sqlite";
export { passphraseProblem, UnknownKeyError, WrongPassphraseError } from "./db/encryption";
