import { Dexie } from "dexie";
import dexieCloud, { type DexieCloudTable } from "dexie-cloud-addon";
import type { Entry } from "./entries/entry-schema.ts";

/** The notebook's IndexedDB database. Entries are stored whole, keyed by their client-generated id. */
class NotebookDatabase extends Dexie {
  declare entries: DexieCloudTable<Entry, "id">;

  constructor(name: string) {
    super(name, { addons: [dexieCloud] });
    this.version(1).stores({ entries: "id" });
  }
}

export { NotebookDatabase };
