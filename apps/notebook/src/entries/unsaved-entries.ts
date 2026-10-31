import { save, useAtom } from "@studio/app";
import { absurd, atom } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { compareEntries, pinnedAt, withContent } from "@studio/notebook-core/entries/entry-model";
import type { Content, SiblingPosition } from "@studio/notebook-core/entries/entry-model";
import type { Entry, EntryID } from "@studio/notebook-core/entries/entry-schema";

/**
 * A write the live queries have not delivered yet: a new row, or new content
 * for a row already shown. Live queries re-read only after the write commits,
 * so views lay these over what is stored, and a new row or a committed edit
 * never blinks out or back to its stored state.
 *
 * Typing changes only a row's text, so it is laid over as text alone: a task
 * ticked elsewhere while its row is open keeps showing ticked.
 */
type UnsavedEntry =
  | { kind: "content"; id: EntryID; content: Content; filing?: Filing }
  | { kind: "text"; id: EntryID; text: string };

/** Where a new row is filed; absent when the row is already stored. */
type Filing = {
  date: DayKey;
  parentId: EntryID | null;
  /** Whether a new root is pinned; a child never is. */
  pinned: boolean;
  position: SiblingPosition;
};

// Shared by the day and Pinned editors and every view, so each view finds the
// unsaved rows it shows without the editors passing them down.
const $unsavedEntries = atom<UnsavedEntry[]>([]);

// Unsaved rows whose write has committed. Every query read after that shows the
// write or something newer, such as another device's edit. A write that changed
// nothing makes no query re-read at all, so these can't wait for matching content.
const committed = new WeakSet<UnsavedEntry>();

export function useUnsavedEntries(): UnsavedEntry[] {
  return useAtom($unsavedEntries);
}

function dropUnsaved(isDone: (entry: UnsavedEntry) => boolean): void {
  const unsaved = $unsavedEntries.get();
  if (unsaved.some(isDone)) $unsavedEntries.set(unsaved.filter((entry) => !isDone(entry)));
}

/**
 * Shows entry until a live query delivers it; a failed write drops it at once.
 * New content for a row still on its way to storage keeps that row's filing,
 * and new text keeps its content, so an edit made before the row reads back
 * doesn't hide it meanwhile.
 */
export function showUntilSaved(entry: UnsavedEntry, write: Promise<void>): void {
  const unsaved = $unsavedEntries.get();
  const shown = laidOver(
    entry,
    unsaved.find((candidate) => candidate.id === entry.id),
  );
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

function laidOver(entry: UnsavedEntry, earlier: UnsavedEntry | undefined): UnsavedEntry {
  if (earlier?.kind !== "content") return entry;
  switch (entry.kind) {
    case "content":
      return { ...entry, filing: entry.filing ?? earlier.filing };
    case "text":
      return { ...earlier, content: { ...earlier.content, text: entry.text } };
    default:
      return absurd(entry);
  }
}

/** Stops showing id's unsaved row, for an entry deleted before it may have read back as stored. */
export function discardUnsaved(id: EntryID): void {
  dropUnsaved((entry) => entry.id === id);
}

/** Whether row already shows what entry lays over it. */
function shows(row: Entry, entry: UnsavedEntry): boolean {
  switch (entry.kind) {
    case "content": {
      const { kind, text, status } = entry.content;
      return row.kind === kind && row.text === text && row.status === status;
    }
    case "text":
      return row.text === entry.text;
    default:
      return absurd(entry);
  }
}

/** Drops whatever a query's rows now show as stored, or have read since its write committed. */
export function confirmUnsaved(stored: Entry[]): void {
  if ($unsavedEntries.get().length === 0) return;
  const byId = new Map(stored.map((row) => [row.id, row]));
  dropUnsaved((entry) => {
    const row = byId.get(entry.id);
    return row !== undefined && (committed.has(entry) || shows(row, entry));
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
    if (!shown) return row;
    return shown.kind === "text" ? { ...row, text: shown.text } : withContent(row, shown.content);
  });
  const storedIds = new Set(stored.map((row) => row.id));
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  unsaved.forEach((entry, index) => {
    if (entry.kind !== "content" || !entry.filing || storedIds.has(entry.id)) return;
    const { id, content, filing } = entry;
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
