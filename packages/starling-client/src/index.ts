// A Starling app's browser side: `openClient` opens the account's space on this device and runs its session,
// and everything apps use from the database in `./db` is exported here too, so an app depends on this package alone.
export {
  openClient,
  type Session,
  type Client,
  type ClientActions,
  type ClientOptions,
} from "./client";
export type {
  ActionsOf,
  Checked,
  DataOwner,
  Encryption,
  EncryptionContext,
  EncryptionState,
  OpenedEncryption,
  StateOf,
} from "./encryption";
export {
  passphraseEncryption,
  type PassphraseActions,
  type PassphraseEncryption,
  type PassphraseOptions,
  type PassphraseState,
} from "./passphrase";
export type { AccountClient, SavedSession, SessionCache } from "./accounts";
export type { User } from "@byearlybird/starling-protocol/account";
export { KeyConflictError, type DeviceKey, type DeviceKeys, type KeyClient } from "./keys";
export { deleteDatabase, type Device, type StorageNames } from "./device";
// The conventions apps follow too (docs/decisions/code-conventions.md): failures on bad input as values, and exhaustive switches.
export { absurd, Err, Ok, type Result } from "@studio/utils";

export {
  collection,
  s,
  SchemaError,
  type CollectionDefinition,
  type DefaultSchema,
  type Definitions,
  type IndexDeclaration,
  type Infer,
  type Input,
  type ObjectSchema,
  type OptionalSchema,
  type OrderBy,
  type QueryCursor,
  type PageOptions,
  type QueryOptions,
  type QueryPage,
  type ReadTransaction,
  type RecordState,
  type Schema,
  type SchemaIssue,
  type Transaction,
  type UnionSchema,
  type Watchable,
  type Where,
} from "./db/database";
export type { Space } from "./db/space";
export { SpaceMismatchError, SyncUpdateRequiredError } from "./db/sync";
export type { SyncStatus } from "./db/sync-client";
export { httpRelay, type Relay } from "./db/relay-http";
export { RelayError } from "./db/http";
export type { StorageDescriptor } from "./db/storage";
export {
  FileIntegrityError,
  isFileRef,
  MIN_PASSPHRASE_LENGTH,
  passphraseProblem,
  UnknownKeyError,
  WrongPassphraseError,
  type AccountKey,
  type FileRef,
  type KeyBundle,
} from "./db/encryption";
export {
  FileNotAvailableError,
  FileRefusedError,
  type BlobStoreDescriptor,
  type Files,
  type FileStatus,
} from "./db/files";
