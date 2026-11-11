import { save, useAtom } from "@studio/app";
import { absurd, atom } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { compareEntries, pinnedAt, withContent } from "./entry-model";
import type { Content, SiblingPosition } from "./entry-model";
import type { Entry, EntryID } from "./entry-schema";

/**
 * A write the live queries have not delivered yet: a new row, or new content
 * for a row already shown. Live queries re-read only after the write commits,
 * so views lay these over what is stored, and a new row or a committed edit
 * never blinks out or back to its stored state.
 *
 * Typing changes only a row's text, so it is laid over as text alone: a task
 * ticked elsewhere while its row is open keeps showing ticked.
 */
export type UnsavedEntry =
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

/**
 * A stored row's new place, shown from the moment it is nested or lifted out
 * until that write reads back. Without it the row would sit in its old place
 * for a moment, and a key pressed in that moment would act on the old place.
 */
export type UnsavedMove = {
  id: EntryID;
  parentId: EntryID | null;
  /** `end`: last among its new siblings. `after`: right behind the row entryId. */
  position: { kind: "end" } | { kind: "after"; entryId: EntryID };
};

// Shared by the day and Pinned editors and every view, so each view finds the
// unsaved rows it shows without the editors passing them down.
const $unsavedEntries = atom<UnsavedEntry[]>([]);

// Unsaved rows whose write has committed. Every query read after that shows the
// write or something newer, such as another device's edit. A write that changed
// nothing makes no query re-read at all, so these can't wait for matching content.
const committed = new WeakSet<UnsavedEntry | UnsavedMove>();

export const $unsavedMoves = atom<UnsavedMove[]>([]);

function dropMoves(isDone: (move: UnsavedMove) => boolean): void {
  const moves = $unsavedMoves.get();
  if (moves.some(isDone)) $unsavedMoves.set(moves.filter((move) => !isDone(move)));
}

/**
 * Shows move until a live query delivers it. `write` resolves to whether the
 * entry moved: one that didn't makes no query re-read, so its move is dropped
 * at once, as a failed write's is.
 */
export function showMoveUntilSaved(move: UnsavedMove, write: Promise<boolean>): void {
  $unsavedMoves.set([...$unsavedMoves.get().filter((earlier) => earlier.id !== move.id), move]);
  save(
    write.then(
      (moved) => {
        if (moved) committed.add(move);
        else dropMoves((candidate) => candidate === move);
      },
      (error: unknown) => {
        dropMoves((candidate) => candidate === move);
        throw error;
      },
    ),
  );
}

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
export function showUntilSaved(entry: UnsavedEntry, write: Promise<unknown>): void {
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
  dropMoves((move) => move.id === id);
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
  if ($unsavedEntries.get().length === 0 && $unsavedMoves.get().length === 0) return;
  const byId = new Map(stored.map((row) => [row.id, row]));
  dropUnsaved((entry) => {
    const row = byId.get(entry.id);
    return row !== undefined && (committed.has(entry) || shows(row, entry));
  });
  dropMoves((move) => {
    const row = byId.get(move.id);
    // A row not stored yet is still on its way, and its move with it.
    return row !== undefined && (committed.has(move) || row.parentId === move.parentId);
  });
}

/** A row whose place among its siblings isn't stored yet, and the key it takes if nothing anchors it. */
type UnsavedPlace = { position: SiblingPosition; lastKey: string };

/**
 * The key each row sorts by: its stored one, or for a new or moved row one
 * that sorts where its write will put it, since its real rank is picked only
 * when the write lands. A row placed after a sibling sorts just behind it:
 * appending the lowest character ranks above that sibling and below any key
 * that follows it. The sibling's own key may be one of these, as when a row is
 * added after one just nested. A row placed first takes the empty key, which
 * ranks below every other. Any other row trails its siblings.
 */
function shownSortKeys(
  stored: Entry[],
  places: ReadonlyMap<EntryID, UnsavedPlace>,
): (id: EntryID) => string | undefined {
  const storedKeys = new Map(stored.map((row) => [row.id, row.sortKey]));
  const keys = new Map<EntryID, string>();
  const keyOf = (id: EntryID): string | undefined => {
    const known = keys.get(id);
    if (known !== undefined) return known;
    const place = places.get(id);
    if (!place) return storedKeys.get(id);
    // Set first, so two rows each placed after the other can't recurse forever.
    keys.set(id, place.lastKey);
    const { position } = place;
    if (position.kind === "start") keys.set(id, "");
    if (position.kind === "after") {
      const anchorKey = keyOf(position.entryId);
      if (anchorKey !== undefined) keys.set(id, `${anchorKey}\u0000`);
    }
    return keys.get(id);
  };
  return keyOf;
}

/**
 * Stored rows with unsaved content and moves laid over them, and unsaved new
 * rows, in sibling order. A row with no move laid over it keeps its latest
 * stored placement.
 */
export function withUnsaved(
  stored: Entry[],
  unsaved: UnsavedEntry[],
  moves: UnsavedMove[] = [],
): Entry[] {
  if (unsaved.length === 0 && moves.length === 0) return stored;
  const storedIds = new Set(stored.map((row) => row.id));
  const byId = new Map(unsaved.map((entry) => [entry.id, entry]));
  const rows = stored.map((row) => {
    const shown = byId.get(row.id);
    if (!shown) return row;
    return shown.kind === "text" ? { ...row, text: shown.text } : withContent(row, shown.content);
  });

  // Rows with nothing to anchor them trail their siblings: new rows in the
  // order written, then moved rows in the order moved.
  const places = new Map<EntryID, UnsavedPlace>();
  unsaved.forEach((entry, index) => {
    if (entry.kind !== "content" || !entry.filing || storedIds.has(entry.id)) return;
    const lastKey = `\uffff${String(index).padStart(4, "0")}`;
    places.set(entry.id, { position: entry.filing.position, lastKey });
  });
  moves.forEach((move, index) => {
    const lastKey = `\uffff\uffff${String(index).padStart(4, "0")}`;
    places.set(move.id, { position: move.position, lastKey });
  });
  const sortKeyOf = shownSortKeys(stored, places);

  for (const entry of unsaved) {
    if (entry.kind !== "content" || !entry.filing || storedIds.has(entry.id)) continue;
    const { id, content, filing } = entry;
    const { position: _, pinned, ...placement } = filing;
    rows.push(
      withContent(
        {
          id,
          createdAt: "",
          sortKey: sortKeyOf(id) ?? "",
          collapsed: false,
          pinned: pinnedAt(placement.parentId, pinned),
          ...placement,
        },
        content,
      ),
    );
  }

  const movesById = new Map(moves.map((move) => [move.id, move]));
  // A row nested under a folded one unfolds it, so the row stays on screen.
  const unfolded = new Set(
    moves.filter((move) => move.position.kind === "end").map((move) => move.parentId),
  );
  const placed = rows.map((row) => {
    const move = movesById.get(row.id);
    if (!move) return unfolded.has(row.id) && row.collapsed ? { ...row, collapsed: false } : row;
    // Only a root is pinned, and a row lifted out comes out unpinned.
    const moved = { parentId: move.parentId, sortKey: sortKeyOf(row.id) ?? row.sortKey };
    return { ...row, ...moved, pinned: false };
  });
  // Nesting keeps children in the order given, and new rows pushed last would
  // show below every sibling, not behind their anchor.
  return placed.sort(compareEntries);
}
