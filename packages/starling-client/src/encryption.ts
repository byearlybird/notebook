import type { User } from "@byearlybird/starling-protocol/account";
import type { AccountKey } from "./db/encryption";
import type { Credentials } from "./db/http";
import type { Device, StorageNames } from "./device";

// How a session comes by the account's key, which encrypts everything that
// syncs. An encryption provider decides whether the space may sync yet and
// with which key, and brings the states and actions that take, such as a
// passphrase to set up or enter (`passphraseEncryption` in ./passphrase). The
// session stays the same whatever the provider (docs/decisions/encryption.md).

/**
 * What a provider says of the account's encryption on this device, told apart
 * by `kind`. Every provider has `ready`, when the space can sync, and
 * `checking`, while it finds out, which the session shows as `starting`; the
 * rest are the provider's own, such as a passphrase to enter.
 */
export type EncryptionState = { readonly kind: string };

/** The provider's state once it has checked, which the session carries when signed in. */
export type Checked<K extends EncryptionState> = Exclude<K, { kind: "checking" }>;
export const isChecked = <K extends EncryptionState>(state: K): state is Checked<K> =>
  state.kind !== "checking";

/** Whose data this device holds, as far as the provider can tell: the signed-in account's, another account's, or it cannot tell. */
export type DataOwner = "this" | "other" | "unknown";

/** What the session gives a provider when it opens. */
export type EncryptionContext = {
  /** The app's `name`, for naming what the provider keeps on the device or shares between tabs. */
  name: string;
  names: StorageNames;
  /** Where the server's routes are, a `relayBase`. */
  routes: URL;
  /** How requests to `routes` carry the session. */
  credentials: Credentials;
  device: Device;
  /** Asks the server for the signed-in account again, such as after a key change moved it to a new space, and resolves once the session has it. */
  reconfirm(): Promise<void>;
  /** Takes the account as the server saved it, such as in answer to saving a key, when it is still the one signed in. */
  signedIn(account: User): void;
};

/** A provider open on one device, following its session. */
export interface OpenedEncryption<State extends EncryptionState, Actions> {
  readonly state: State;
  readonly actions: Actions;
  /** The account's key, which the space syncs with, once `state` is `ready`; null until then. */
  readonly key: AccountKey | null;
  /**
   * Whether `key` was checked against the server since the session was
   * confirmed. Until it is, such as offline, the key may be another account's
   * or one replaced elsewhere, so it syncs no space but the one it already did.
   */
  readonly confirmed: boolean;
  /** Whose data this device holds, when the provider keeps something that tells, such as the key it unlocked. */
  readonly owner: DataOwner;
  /** Calls back whenever anything above changes. */
  subscribe(listener: () => void): () => void;
  /** Told who the device works as, null when signed out, and whether the server confirmed it; called whenever either changes. */
  setAccount(userID: string | null, confirmed: boolean): void;
  close(): void;
}

/** A way for a session to come by the account's key: it opens once per session, on the session's device. */
export interface Encryption<State extends EncryptionState = EncryptionState, Actions = unknown> {
  open(context: EncryptionContext): OpenedEncryption<State, Actions>;
}

export type StateOf<E extends Encryption> =
  E extends Encryption<infer State, unknown> ? State : never;
export type ActionsOf<E extends Encryption> =
  E extends Encryption<EncryptionState, infer Actions> ? Actions : never;
