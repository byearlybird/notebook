import type { ClientActions, PassphraseActions, Session, User } from "@byearlybird/starling-client";
import { absurd } from "@studio/utils";
import { use, useSyncExternalStore } from "react";
import { AccountContext } from "./account";

export type AccountSession =
  | Exclude<Session, { kind: "signed-in" }>
  | { readonly kind: "needs-passphrase"; readonly account: User }
  | { readonly kind: "locked"; readonly account: User; readonly resetElsewhere: boolean }
  | { readonly kind: "unavailable"; readonly account: User }
  | { readonly kind: "syncing"; readonly account: User; readonly confirmed: boolean };

export type AccountActions = ClientActions & PassphraseActions;

function accountSession(session: Session): AccountSession {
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

export function useAccount() {
  const account = use(AccountContext);
  if (!account) throw new Error("The account views need an AccountProvider above them");
  const { session: opened, sync } = account;
  const session = useSyncExternalStore(opened.subscribe, () => opened.session);
  const accountActions: AccountActions = { ...opened.actions, ...opened.encryption };
  return {
    sync,
    session: accountSession(session),
    signIn: opened.signIn,
    actions: accountActions,
  };
}
