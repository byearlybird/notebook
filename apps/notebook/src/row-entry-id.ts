import { parseEntryID, type EntryID } from "./entries/entry-schema.ts";

/** The entry a rendered row shows, read back from its `data-id`; null for a draft's row, which has none. */
export function rowEntryID(row: HTMLElement): EntryID | null {
  const id = parseEntryID(row.dataset.id);
  return id.ok ? id.value : null;
}
