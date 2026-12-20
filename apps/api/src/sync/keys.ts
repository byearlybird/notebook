import { newSpaceID } from "@studio/contract/ids";
import type { KeyID, SpaceID } from "@studio/contract/ids";
import type { KeyBundle, User } from "@studio/contract";

// One key serves the account in every app. A new key gives the account a new, empty space in this
// app and deletes its spaces in every app: what the earlier key encrypted can never be read again,
// and devices still bound to an old space stop syncing instead of mixing keys in one space. Other
// apps make their new space on their next `me`.

type SavedKey = { readonly kind: "saved"; readonly account: User } | { readonly kind: "conflict" };

export type Keys = {
  bundleFor(userID: string): Promise<KeyBundle | null>;
  /**
   * Reports a conflict, changing nothing, unless the account's current key is `replaces`, or it has
   * none when that is null.
   */
  saveBundle(account: User, bundle: KeyBundle, replaces: KeyID | null): Promise<SavedKey>;
};

type KeysOptions = {
  db: D1Database;
  appID: string;
  deleteSpace: (spaceID: SpaceID) => Promise<void>;
};

export function createKeys({ db, appID, deleteSpace }: KeysOptions): Keys {
  return {
    async bundleFor(userID) {
      const row = await db
        .prepare("SELECT bundle FROM account_keys WHERE user_id = ?")
        .bind(userID)
        .first<{ bundle: string }>();
      return row ? JSON.parse(row.bundle) : null;
    },

    async saveBundle(account, bundle, replaces) {
      const { keyID } = bundle;
      const json = JSON.stringify(bundle);
      const now = Date.now();
      // Conditional in SQL, so two devices saving at once cannot both win.
      const save =
        replaces === null
          ? db
              .prepare(
                "INSERT INTO account_keys (user_id, key_id, bundle, updated_at_ms) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO NOTHING",
              )
              .bind(account.userID, keyID, json, now)
          : db
              .prepare(
                "UPDATE account_keys SET key_id = ?, bundle = ?, updated_at_ms = ? WHERE user_id = ? AND key_id = ?",
              )
              .bind(keyID, json, now, account.userID, replaces);
      if (keyID === replaces) {
        const { meta } = await save.run();
        return meta.changes === 1 ? { kind: "saved", account } : { kind: "conflict" };
      }
      const spaceID = newSpaceID();
      // One batch, so the account moves to new spaces only if the save wins.
      const [saved, removed] = await db.batch<{ space_id: SpaceID }>([
        save,
        // changes() is the save's, the previous statement in this batch.
        db
          .prepare("DELETE FROM spaces WHERE user_id = ? AND changes() = 1 RETURNING space_id")
          .bind(account.userID),
        // A lost save removed nothing, so this app's space is still there and this does nothing.
        db
          .prepare(
            "INSERT INTO spaces (user_id, app_id, space_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
          )
          .bind(account.userID, appID, spaceID),
      ]);
      if (!saved || !removed) throw new Error("Saving a key bundle returned too few results");
      if (saved.meta.changes !== 1) return { kind: "conflict" };
      // Nothing names the old spaces any more, and nothing could decrypt them.
      // The save has committed, so a failed deletion must not fail the request:
      // the client needs its new space to write its device key, and a
      // leftover space stays unreadable either way.
      for (const { space_id: oldSpaceID } of removed.results) {
        try {
          await deleteSpace(oldSpaceID);
        } catch (error) {
          console.error(`Could not delete the old space ${oldSpaceID}`, error);
        }
      }
      return { kind: "saved", account: { ...account, spaceID } };
    },
  };
}
