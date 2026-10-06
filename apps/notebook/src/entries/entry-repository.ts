import type { NotebookDatabase } from "../notebook-database.ts";
import { entrySchema } from "./entry-schema.ts";
import type { Entry } from "./entry-schema.ts";

type EntryUpdate = { key: string; changes: Partial<Entry> };

export function createEntryRepository(database: NotebookDatabase) {
  return {
    list: (): Promise<Entry[]> => database.entries.toArray(),

    async insert(entries: Entry[]): Promise<void> {
      // Parsing strips view-only keys, such as a tree node's children, before they persist.
      if (entries.length > 0) {
        await database.entries.bulkAdd(entries.map((entry) => entrySchema.parse(entry)));
      }
    },

    /** Writes only the changed fields, so an edit never overwrites another tab's changes to the rest. */
    async update(updates: EntryUpdate[]): Promise<void> {
      if (updates.length > 0) await database.entries.bulkUpdate(updates);
    },

    async delete(ids: string[]): Promise<void> {
      if (ids.length > 0) await database.entries.bulkDelete(ids);
    },
  };
}
