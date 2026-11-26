// A Starling app's side in its webview: `openClient` opens the account's space on this device and runs its session,
// and what apps use from the database in `./db` is exported here too, so an app depends on this package alone.
// Only names a studio app imports are exported, and the errors it may catch by class; export another when an app needs it.
export { openClient, type Session, type Client, type ClientActions } from "./client";
export type { PassphraseActions } from "./passphrase";
export type { User } from "@byearlybird/starling-protocol/account";
export { KeyConflictError } from "./keys";

export {
  collection,
  type Definitions,
  type ReadTransaction,
  type Transaction,
} from "./db/database";
export { s, SchemaError, type Infer } from "./db/schema";
export type { Watchable } from "./db/watch";
export type { Space } from "./db/space";
export { RecordTooLargeError } from "./db/sync";
export type { SyncStatus } from "./db/sync-client";
export { RelayError } from "./db/http";
export { tauriStorage } from "./db/storage-tauri";
export { browserStorage } from "./db/storage-browser";
export { StorageInUseError } from "./db/storage";
export type { StorageDescriptor } from "./db/storage";
export { passphraseProblem, UnknownKeyError, WrongPassphraseError } from "./db/encryption";
