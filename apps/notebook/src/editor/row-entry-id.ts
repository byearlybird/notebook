import { parseEntryID } from "@studio/notebook-core/entries/entry-schema";
import type { EntryID } from "@studio/notebook-core/entries/entry-schema";

/** The entry a rendered row shows, read back from its `data-id`; null for an element that isn't a row. */
export function rowEntryID(row: HTMLElement): EntryID | null {
  const id = parseEntryID(row.dataset.id);
  return id.ok ? id.value : null;
}
