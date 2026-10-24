// A Starling app's browser side: `openClient` opens the account's space on this device and runs its session,
// and everything apps use from the database in `./db` is re-exported, so an app depends on this package alone.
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
export type { User } from "@starling/protocol/account";
export { KeyConflictError, type DeviceKey, type DeviceKeys, type KeyClient } from "./keys";
export { deleteDatabase, type Device, type StorageNames } from "./device";
// The conventions apps follow too (docs/decisions/code-conventions.md): failures on bad input as values, and exhaustive switches.
export { absurd, Err, Ok, type Result } from "@starling/protocol/result";

export {
  collection,
  type,
  httpRelay,
  RelayError,
  SyncUpdateRequiredError,
  SpaceMismatchError,
  WrongPassphraseError,
  UnknownKeyError,
  MIN_PASSPHRASE_LENGTH,
  ENCRYPTED_FORMAT,
  isFileRef,
  FileIntegrityError,
  FileNotAvailableError,
  FileRefusedError,
} from "./db/space";
export type {
  Space,
  SyncStatus,
  Relay,
  StorageDescriptor,
  BlobStoreDescriptor,
  CollectionDefinition,
  Definitions,
  IndexDeclaration,
  ReadTransaction,
  RecordType,
  Transaction,
  Watchable,
  OrderBy,
  QueryBuilder,
  QueryCondition,
  QueryCursor,
  QueryFilter,
  QueryOptions,
  QueryResult,
  RecordState,
  AccountKey,
  KeyBundle,
  FileRef,
  Files,
  FileStatus,
} from "./db/space";
