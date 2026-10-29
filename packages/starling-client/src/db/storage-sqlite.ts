import { deleteDatabase, openDatabase } from "@byearlybird/sqlite";
import type { StorageDescriptor } from "./storage";

/**
 * Records in a SQLite file in the origin's private file system (OPFS), named
 * `<name>.sqlite3` and shared by every tab, which announce their changes to
 * each other. Browsers only.
 */
export function sqliteStorage({ name }: { name: string }): StorageDescriptor {
  const path = `${name}.sqlite3`;
  return {
    open: () => openDatabase(path),
    delete: () => deleteDatabase(path),
    sharedName: `sqlite:${name}`,
  };
}

/** Records in memory, for tests and data the app need not keep. Each open starts empty, so there is nothing to delete. */
export function memoryStorage(): StorageDescriptor {
  return { open: () => openDatabase(":memory:"), delete: async () => {} };
}
