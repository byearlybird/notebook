import { parseEntryID } from "../entries/entry-schema";
import type { EntryID } from "../entries/entry-schema";

export function rowEntryID(row: HTMLElement): EntryID | null {
  const id = parseEntryID(row.dataset.id);
  return id.ok ? id.value : null;
}
