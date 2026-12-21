import type { User } from "@studio/contract";
import type { SpaceID } from "@studio/contract/ids";
import { absurd } from "@studio/utils";
import type { AccountKey, KeyBundle } from "./account-key";
import type { Binding } from "./binding";
import type { PassphraseState, Session } from "./session";

/** What the server last said. A request that could not reach it changes nothing. */
export type Server =
  | { readonly kind: "unknown" }
  | { readonly kind: "signed-out" }
  /** `bundle` is null for an account with no passphrase yet. */
  | {
      readonly kind: "signed-in";
      readonly account: User;
      readonly bundle: KeyBundle | null | "unreachable";
    };

export type SyncTarget = { readonly spaceID: SpaceID; readonly key: AccountKey };

/** `wipe` removes everything, as signing out does; `clear` removes the data but keeps the binding. */
export type DataAction = "keep" | "wipe" | "clear";

type Verdict = {
  readonly session: Session;
  /** Null syncs nothing new; nothing here stops a sync already started. */
  readonly sync: SyncTarget | null;
  readonly data: DataAction;
};

const keep = (session: Session, sync: SyncTarget | null = null): Verdict => ({
  session,
  sync,
  data: "keep",
});

/**
 * What the device shows and does, from whose data it holds and what the server last said.
 * `binding` is undefined until read. Once the server says signed out, `pending` says whether the
 * data holds changes the server lacks, and is undefined until the data answers.
 */
export function reconcile(
  binding: Binding | null | undefined,
  server: Server,
  pending: boolean | undefined,
): Verdict {
  if (binding === undefined) return keep({ kind: "starting", account: null });
  switch (server.kind) {
    case "unknown": {
      // Offline, the device works as the account it is bound to once it holds a key to sync with.
      if (!binding?.key) return keep({ kind: "starting", account: binding?.account ?? null });
      const { account, key } = binding;
      const session: Session = {
        kind: "signed-in",
        account,
        confirmed: false,
        encryption: { kind: "ready" },
      };
      const ownSpace = binding.spaceID === null || binding.spaceID === account.spaceID;
      return keep(session, ownSpace ? { spaceID: account.spaceID, key } : null);
    }
    case "signed-out": {
      if (!binding) return keep({ kind: "signed-out" });
      // The session ended: the data leaves, as on signing out, unless it holds unsynced changes.
      const starting: Session = { kind: "starting", account: binding.account };
      if (pending === undefined) return keep(starting);
      if (pending) return keep({ kind: "ended", account: binding.account });
      return { session: starting, sync: null, data: "wipe" };
    }
    case "signed-in":
      return signedIn(binding, server);
    default:
      return absurd(server);
  }
}

function signedIn(
  binding: Binding | null,
  { account, bundle }: Extract<Server, { kind: "signed-in" }>,
): Verdict {
  if (binding && binding.account.userID !== account.userID) {
    return { session: { kind: "starting", account: null }, sync: null, data: "wipe" };
  }
  const verdict = (
    encryption: PassphraseState,
    sync: SyncTarget | null = null,
    data: DataAction = "keep",
  ): Verdict => ({
    session: { kind: "signed-in", account, confirmed: true, encryption },
    sync,
    data,
  });
  const key = binding?.key ?? null;
  const target = key && { spaceID: account.spaceID, key };
  if (bundle === null) return verdict({ kind: "needs-passphrase" });
  if (bundle === "unreachable") {
    if (!target) return verdict({ kind: "unavailable" });
    // A reset moves the account to a new space, so data that synced with its space has its key.
    return verdict({ kind: "ready" }, binding?.spaceID === account.spaceID ? target : null);
  }
  if (!target || target.key.keyID !== bundle.keyID) {
    // Holding an older key means another device reset it, which deleted everything synced.
    return verdict({ kind: "locked", resetElsewhere: key !== null });
  }
  if (binding?.spaceID && binding.spaceID !== account.spaceID) {
    // Data from a space the account left on a reset elsewhere goes too, keeping the new key.
    return verdict({ kind: "ready" }, null, "clear");
  }
  return verdict({ kind: "ready" }, target);
}
