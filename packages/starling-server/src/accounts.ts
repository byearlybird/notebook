import { newSpaceID } from "@byearlybird/starling-protocol/ids";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";

// What a user owns: a space in each app, and the key bundle `keys.ts` saves. Who the user is, and
// how they signed in, is `identity.ts`: here a user is only its ID.

export type Accounts = {
  /**
   * Undefined for a user with no space in the app, as after a new key, until `openSpace` makes
   * one: the routes that need an account answer 401, and the client asks `me` again.
   */
  spaceFor(userID: string): Promise<SpaceID | undefined>;
  /** Makes the user's space in the app if it has none. */
  openSpace(userID: string): Promise<SpaceID>;
  /** The user's key bundle and its spaces in every app, with their records. */
  deleteAccount(userID: string): Promise<void>;
};

type AccountsOptions = {
  db: D1Database;
  appID: string;
  deleteSpace: (spaceID: SpaceID) => Promise<void>;
};

const SPACE_IN_APP = "SELECT space_id FROM spaces WHERE user_id = ? AND app_id = ?";

// The space ID was made by `newSpaceID` when the row was written.
type SpaceRow = { space_id: SpaceID };

export function createAccounts({ db, appID, deleteSpace }: AccountsOptions): Accounts {
  return {
    async spaceFor(userID) {
      const space = await db.prepare(SPACE_IN_APP).bind(userID, appID).first<SpaceRow>();
      return space?.space_id;
    },

    async openSpace(userID) {
      const [, found] = await db.batch<SpaceRow>([
        db
          .prepare(
            "INSERT INTO spaces (user_id, app_id, space_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
          )
          .bind(userID, appID, newSpaceID()),
        db.prepare(SPACE_IN_APP).bind(userID, appID),
      ]);
      const space = found?.results[0];
      if (!space) throw new Error("Opening an account found no space");
      return space.space_id;
    },

    async deleteAccount(userID) {
      const [removed] = await db.batch<SpaceRow>([
        db.prepare("DELETE FROM spaces WHERE user_id = ? RETURNING space_id").bind(userID),
        db.prepare("DELETE FROM account_keys WHERE user_id = ?").bind(userID),
      ]);
      if (!removed) throw new Error("Deleting an account returned too few results");
      // After the batch: no session can reach these spaces any more. A push already past its
      // check may still land after this, leaving records nothing names. The rows are gone by
      // now, so a second request would find no space to delete, and a failure must not fail this
      // one. Whatever either leaves is encrypted with a key whose bundle was just deleted.
      for (const { space_id: spaceID } of removed.results) {
        try {
          await deleteSpace(spaceID);
        } catch (error) {
          console.error(`Could not delete the space ${spaceID} of a deleted account`, error);
        }
      }
    },
  };
}
