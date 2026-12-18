import { SyncedObject } from "@starlingdb/cloudflare";
import type { DatabaseID, SpaceID } from "@byearlybird/starling-protocol/ids";

/**
 * Records arrive sealed with the account's key, and a merge compares only their stamps, so the
 * object needs no key and can read none of them. `destroy` deletes it for good: every sync is
 * answered 410 from then on.
 */
export class DatabaseObject extends SyncedObject {}

/**
 * Enough for any app's lists, and a bound on the objects one account can make. Databases an app
 * deleted count too: the server keeps them until the space is deleted.
 */
export const DATABASES_PER_SPACE = 1000;

type Listed = { kind: "listed"; object: DurableObjectStub<DatabaseObject> };

export type SpaceDatabases = {
  listed(spaceID: SpaceID, database: DatabaseID): Promise<Listed | { kind: "unlisted" }>;
  /** Lists it if it is not, unless the space has as many databases as it may. */
  add(spaceID: SpaceID, database: DatabaseID): Promise<Listed | { kind: "full" }>;
  /** Every database listed in `space_databases` for the space. */
  deleteSpace(spaceID: SpaceID): Promise<void>;
};

// A database ID has no `/`, so the pair names one object whatever the space ID holds.
const objectName = (spaceID: SpaceID, database: DatabaseID): string => `${spaceID}/${database}`;

export function spaceDatabases({
  objects,
  accounts,
}: {
  objects: DurableObjectNamespace<DatabaseObject>;
  /** Needs this package's `migrations/` applied. */
  accounts: D1Database;
}): SpaceDatabases {
  const stub = (spaceID: SpaceID, database: DatabaseID) =>
    objects.getByName(objectName(spaceID, database));

  const listed: SpaceDatabases["listed"] = async (spaceID, database) => {
    const row = await accounts
      .prepare("SELECT 1 FROM space_databases WHERE space_id = ? AND database_id = ?")
      .bind(spaceID, database)
      .first();
    if (!row) return { kind: "unlisted" };
    return { kind: "listed", object: stub(spaceID, database) };
  };

  return {
    listed,

    async add(spaceID, database) {
      // The count is in SQL, so two first syncs at once cannot both pass the limit.
      await accounts
        .prepare(
          `INSERT INTO space_databases (space_id, database_id)
           SELECT ?1, ?2
           WHERE (SELECT count(*) FROM space_databases WHERE space_id = ?1) < ?3
           ON CONFLICT DO NOTHING`,
        )
        .bind(spaceID, database, DATABASES_PER_SPACE)
        .run();
      const added = await listed(spaceID, database);
      return added.kind === "unlisted" ? { kind: "full" } : added;
    },

    async deleteSpace(spaceID) {
      const { results } = await accounts
        .prepare("SELECT database_id FROM space_databases WHERE space_id = ?")
        .bind(spaceID)
        .all<{ database_id: DatabaseID }>();
      await Promise.all([
        // The one database a space had before databases were named, named by the space alone.
        // Its records were abandoned for the named databases, which devices fill again, but
        // they are still the account's.
        objects.getByName(spaceID).destroy(),
        ...results.map(({ database_id: database }) => stub(spaceID, database).destroy()),
      ]);
      await accounts.prepare("DELETE FROM space_databases WHERE space_id = ?").bind(spaceID).run();
    },
  };
}
