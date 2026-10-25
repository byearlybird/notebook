import { save } from "@studio/app";
import { useStore } from "@nanostores/react";
import type { DayKey } from "@studio/utils";
import { atom } from "nanostores";
import { compareEntries, pinnedAt, withContent } from "./entry-model";
import type { Content, SiblingPosition } from "./entry-model";
import type { Entry, EntryID } from "./entry-schema";

/**
 * A write the live queries have not delivered yet: a new row, or new content
 * for a row already shown. Live queries re-read only after the write commits,
 * so views lay these over what is stored, and a new row or a committed edit
 * never blinks out or back to its stored state.
 */
type UnsavedEntry = {
  id: EntryID;
  content: Content;
  /** Where a new row is filed; absent when the row is already stored. */
  filing?: {
    date: DayKey;
    parentId: EntryID | null;
    /** Whether a new root is pinned; a child never is. */
    pinned: boolean;
    position: SiblingPosition;
  };
};

// Shared by the day and Pinned editors and every view, so each view finds the
// unsaved rows it shows without the editors passing them down.
const $unsavedEntries = atom<UnsavedEntry[]>([]);

// Unsaved rows whose write has committed. Every query read after that shows the
// write or something newer, such as another device's edit. A write that changed
// nothing makes no query re-read at all, so these can't wait for matching content.
const committed = new WeakSet<UnsavedEntry>();

export function useUnsavedEntries(): UnsavedEntry[] {
  return useStore($unsavedEntries);
}

function dropUnsaved(isDone: (entry: UnsavedEntry) => boolean): void {
  const unsaved = $unsavedEntries.get();
  if (unsaved.some(isDone)) $unsavedEntries.set(unsaved.filter((entry) => !isDone(entry)));
}

/**
 * Shows entry until a live query delivers it; a failed write drops it at once.
 * New content for a row still on its way to storage keeps that row's filing,
 * so an edit made before the row reads back doesn't hide it meanwhile.
 */
export function showUntilSaved(entry: UnsavedEntry, write: Promise<void>): void {
  const unsaved = $unsavedEntries.get();
  const filing = entry.filing ?? unsaved.find((candidate) => candidate.id === entry.id)?.filing;
  const shown = filing ? { ...entry, filing } : entry;
  $unsavedEntries.set([...unsaved.filter((candidate) => candidate.id !== entry.id), shown]);
  save(
    write.then(
      () => committed.add(shown),
      (error: unknown) => {
        dropUnsaved((candidate) => candidate === shown);
        throw error;
      },
    ),
  );
}

/** Stops showing id's unsaved row, for an entry deleted before it may have read back as stored. */
export function discardUnsaved(id: EntryID): void {
  dropUnsaved((entry) => entry.id === id);
}

function sameContent(left: Content, right: Content): boolean {
  return left.kind === right.kind && left.text === right.text && left.status === right.status;
}

/** Drops whatever a query's rows now show as stored, or have read since its write committed. */
export function confirmUnsaved(stored: Entry[]): void {
  if ($unsavedEntries.get().length === 0) return;
  const byId = new Map(stored.map((row) => [row.id, row]));
  dropUnsaved((entry) => {
    const row = byId.get(entry.id);
    return row !== undefined && (committed.has(entry) || sameContent(row, entry.content));
  });
}

/**
 * Stored rows with unsaved content laid over them, and unsaved new rows, in
 * sibling order. Only content is laid over, so a stored row keeps its latest
 * placement.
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
    const { position, pinned, ...placement } = filing;
    // Its real rank is picked when the write lands. Until then a row placed
    // after a sibling sorts just behind it: appending the lowest character
    // ranks above that sibling and below any key that follows it, including
    // another unsaved row's. A row placed first takes the empty key, which
    // ranks below every other. Any other row trails its siblings, in the order
    // the rows were written.
    const anchor = position.kind === "after" ? rowsById.get(position.entryId) : undefined;
    let sortKey: string;
    if (anchor) sortKey = `${anchor.sortKey}\u0000`;
    else if (position.kind === "start") sortKey = "";
    else sortKey = `￿${String(index).padStart(4, "0")}`;
    const row = withContent(
      {
        id,
        createdAt: "",
        sortKey,
        collapsed: false,
        pinned: pinnedAt(placement.parentId, pinned),
        ...placement,
      },
      content,
    );
    rows.push(row);
    rowsById.set(id, row);
  });
  // Nesting keeps children in the order given, and new rows pushed last would
  // show below every sibling, not behind their anchor.
  return rows.sort(compareEntries);
}
