import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { withContent } from "./entry-model.ts";
import type { Content } from "./entry-model.ts";
import type { Entry, EntryID, EntryPeriod } from "./entry-schema.ts";

/**
 * A write the live queries have not delivered yet: a new row, or new content
 * for a row already shown. Live queries re-read only after the write commits,
 * so views lay these over what is stored, and a settled draft or a committed edit
 * never blinks back to its stored state.
 */
type UnsavedEntry = {
  id: EntryID;
  content: Content;
  /** Where a new row is filed; absent when the row is already stored. */
  filing?: { date: string; period: EntryPeriod; parentId: EntryID | null; after?: EntryID };
};

// Shared by the day and week editors and every view, so each view finds the
// unsaved rows it shows without the editors passing them down.
const $unsavedEntries = atom<UnsavedEntry[]>([]);

export function useUnsavedEntries(): UnsavedEntry[] {
  return useStore($unsavedEntries);
}

function dropUnsaved(isDone: (entry: UnsavedEntry) => boolean): void {
  const unsaved = $unsavedEntries.get();
  if (unsaved.some(isDone)) $unsavedEntries.set(unsaved.filter((entry) => !isDone(entry)));
}

/** Shows entry until a live query delivers it; a failed write drops it at once. */
export function showUntilSaved(entry: UnsavedEntry, write: Promise<void>): void {
  $unsavedEntries.set([
    ...$unsavedEntries.get().filter((candidate) => candidate.id !== entry.id),
    entry,
  ]);
  write.catch((error: unknown) => {
    dropUnsaved((candidate) => candidate === entry);
    console.error("Failed to save entry", error);
  });
}

function sameContent(left: Content, right: Content): boolean {
  return left.kind === right.kind && left.text === right.text && left.status === right.status;
}

/** Drops whatever a query's rows now show as stored. */
export function confirmUnsaved(stored: Entry[]): void {
  if ($unsavedEntries.get().length === 0) return;
  const byId = new Map(stored.map((row) => [row.id, row]));
  dropUnsaved((entry) => {
    const row = byId.get(entry.id);
    return row !== undefined && sameContent(row, entry.content);
  });
}

/**
 * Stored rows with unsaved content laid over them, followed by unsaved new
 * rows. Only content is laid over, so a stored row keeps its latest placement.
 */
export function withUnsaved(stored: Entry[], unsaved: UnsavedEntry[]): Entry[] {
  if (unsaved.length === 0) return stored;
  const byId = new Map(unsaved.map((entry) => [entry.id, entry]));
  const rows = stored.map((row) => {
    const shown = byId.get(row.id);
    return shown ? withContent(row, shown.content) : row;
  });
  const storedIds = new Set(stored.map((row) => row.id));
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  unsaved.forEach(({ id, content, filing }, index) => {
    if (!filing || storedIds.has(id)) return;
    const { after, ...placement } = filing;
    // Its real rank is picked when the write lands. Until then a row placed
    // after a sibling sorts just behind it: appending the lowest character
    // ranks above that sibling and below any key that follows it, including
    // another unsaved row's. Any other row trails its siblings, in the order
    // the rows were written.
    const anchor = after ? rowsById.get(after) : undefined;
    const sortKey = anchor ? `${anchor.sortKey}\u0000` : `￿${String(index).padStart(4, "0")}`;
    const row = withContent(
      { id, createdAt: "", sortKey, collapsed: false, ...placement },
      content,
    );
    rows.push(row);
    rowsById.set(id, row);
  });
  return rows;
}
