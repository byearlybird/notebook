import { Dexie } from "dexie";
import type { Table } from "dexie";
import type { Entry } from "./entries/entry-schema.ts";

/** The notebook's IndexedDB database. Entries are stored whole, keyed by id. */
class NotebookDatabase extends Dexie {
  declare entries: Table<Entry, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({ entries: "id" });
  }
}

export { NotebookDatabase };
