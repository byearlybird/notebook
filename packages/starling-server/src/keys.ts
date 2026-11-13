import { Err, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { newSpaceID, parseKeyID } from "@byearlybird/starling-protocol/ids";
import type { KeyID, SpaceID } from "@byearlybird/starling-protocol/ids";
import type { User } from "@byearlybird/starling-protocol/account";

// Each account's key bundle: its encryption key, wrapped by the client with a
// key derived from the user's passphrase, so the server stores what it cannot
// open. One key serves the account in every app. A new key also gives the
// account a new, empty space in this app, and deletes its spaces in every app:
// what the earlier key encrypted can never be read again, such as after a
// forgotten passphrase, and devices still bound to an old space stop syncing
// instead of mixing keys in one space. Other apps make their new space on
// their next `me`.

/** The largest bundle the server stores, in UTF-8 bytes; real ones are a few hundred. */
const MAX_BUNDLE_BYTES = 4096;

type SavedKey = { readonly kind: "saved"; readonly account: User } | { readonly kind: "conflict" };

export type Keys = {
  /** The account's key bundle as the client saved it, or null before the account has one. */
  bundleFor(userID: string): Promise<unknown>;
  /**
   * Saves a bundle if the account's current key is `replaces`, or the account
   * has none when it is null; otherwise changes nothing and reports a conflict.
   * A bundle with a new key ID moves the account to a new space in this app
   * and deletes its spaces in every app; one with the same key ID, such as
   * after a passphrase change, only replaces the bundle. A deletion that
   * fails is logged, not retried, and still reports the save: the leftover
   * space is unreadable regardless. Fails, changing nothing, for a malformed
   * bundle.
   */
  saveBundle(
    account: User,
    bundle: unknown,
    replaces: KeyID | null,
  ): Promise<Result<SavedKey, ParseError>>;
};

/** Checks only what the server relies on: the key ID it compares, and a bounded size. The rest is the client's. */
function parseBundle(value: unknown): Result<{ keyID: KeyID; json: string }, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "key bundle" });
  const keyID = parseKeyID(value.keyID);
  if (!keyID.ok) return Err({ kind: "invalid", label: "key bundle" });
  const json = JSON.stringify(value);
  if (new TextEncoder().encode(json).byteLength > MAX_BUNDLE_BYTES)
    return Err({ kind: "too-large", label: "a key bundle", max: MAX_BUNDLE_BYTES, unit: "bytes" });
  return Ok({ keyID: keyID.value, json });
}

type KeysOptions = {
  db: D1Database;
  /** The app saving the key, whose new space the save makes. */
  appID: string;
  /** Deletes a space's records, once nothing names it. */
  deleteSpace: (spaceID: SpaceID) => Promise<void>;
  nowMs?: () => number;
};

export function createKeys({ db, appID, deleteSpace, nowMs = Date.now }: KeysOptions): Keys {
  return {
    async bundleFor(userID) {
      const row = await db
        .prepare("SELECT bundle FROM account_keys WHERE user_id = ?")
        .bind(userID)
        .first<{ bundle: string }>();
      return row ? (JSON.parse(row.bundle) as unknown) : null;
    },

    async saveBundle(account, bundleInput, replaces) {
      const bundle = parseBundle(bundleInput);
      if (!bundle.ok) return bundle;
      const { keyID, json } = bundle.value;
      const now = nowMs();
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
      // The same key, such as after a passphrase change, keeps the account's space.
      if (keyID === replaces) {
        const { meta } = await save.run();
        return Ok(meta.changes === 1 ? { kind: "saved", account } : { kind: "conflict" });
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
      if (saved.meta.changes !== 1) return Ok({ kind: "conflict" });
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
      return Ok({ kind: "saved", account: { ...account, spaceID } });
    },
  };
}
