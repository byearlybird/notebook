import type {
  Client,
  ClientActions,
  Definitions,
  PassphraseActions,
  PassphraseEncryption,
  PassphraseState,
  Session,
  User,
} from "@byearlybird/starling-client";
import { useClient } from "@byearlybird/starling-react";
import { absurd } from "@studio/utils";

/**
 * Where the account stands, as the account views show it: Starling's session
 * with the passphrase state of a signed-in one folded in, so each view
 * switches over one union.
 */
export type AccountSession =
  | Exclude<Session<PassphraseState>, { kind: "signed-in" }>
  /** The account has no key yet: the user chooses a passphrase. */
  | { readonly kind: "needs-passphrase"; readonly account: User }
  /** The account has a key this device does not hold; `resetElsewhere` means another device reset it. */
  | { readonly kind: "locked"; readonly account: User; readonly resetElsewhere: boolean }
  /** The device holds no key and the server cannot be reached to unlock one. */
  | { readonly kind: "unavailable"; readonly account: User }
  /** The device holds the key and syncs; `confirmed` is false while the server has not confirmed the session. */
  | { readonly kind: "syncing"; readonly account: User; readonly confirmed: boolean };

/** The session's actions and the passphrase's together, which the account views offer side by side. */
export type AccountActions = ClientActions & PassphraseActions;

export function accountSession(session: Session<PassphraseState>): AccountSession {
  if (session.kind !== "signed-in") return session;
  const { account, confirmed, encryption } = session;
  switch (encryption.kind) {
    case "needs-passphrase":
      return { kind: "needs-passphrase", account };
    case "locked":
      return { kind: "locked", account, resetElsewhere: encryption.resetElsewhere };
    case "unavailable":
      return { kind: "unavailable", account };
    case "ready":
      return { kind: "syncing", account, confirmed };
    default:
      return absurd(encryption);
  }
}

/**
 * The provider's client as the account views use it. They read no
 * collections, so any app's client will do, opened with the default
 * passphrase encryption.
 */
export function useAccount() {
  const { space, session, actions, encryption } =
    useClient<Client<Definitions, PassphraseEncryption>>();
  const accountActions: AccountActions = { ...actions, ...encryption };
  return { space, session: accountSession(session), actions: accountActions };
}
