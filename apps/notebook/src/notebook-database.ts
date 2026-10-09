import { Dexie } from "dexie";
import dexieCloud, { type DexieCloudTable } from "dexie-cloud-addon";
import type { Entry } from "./entries/entry-schema.ts";

/** The notebook's IndexedDB database. Entries are stored whole, keyed by their client-generated id. */
class NotebookDatabase extends Dexie {
  declare entries: DexieCloudTable<Entry, "id">;

  constructor(name: string) {
    super(name, { addons: [dexieCloud] });
    // Lets a view or an edit read only the rows it shows or places among. IndexedDB
    // leaves null keys out of an index, so roots are found by their filing rather
    // than parentId; period leads so a span of dates within one period is a range.
    this.version(1).stores({ entries: "id, parentId, [period+date]" });
  }
}

export { NotebookDatabase };
