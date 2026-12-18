import { save } from "@studio/app";
import { absurd } from "@studio/utils";
import { atom } from "nanostores";
import type { DayKey } from "@studio/utils";
import { compareEntries, withContent } from "./entry-model";
import type { Content, SiblingPosition } from "./entry-model";
import type { Entry, EntryID } from "./entry-schema";

/**
 * Live queries re-read only after a write commits, so views lay these over what is stored, and a
 * new row or a committed edit never blinks out. Typed text is laid over as text alone, so a task
 * ticked elsewhere while its row is open keeps showing ticked.
 */
export type UnsavedEntry =
  | { kind: "content"; id: EntryID; content: Content; filing?: Filing }
  | { kind: "text"; id: EntryID; text: string };

type Filing = {
  date: DayKey;
  parentId: EntryID | null;
  position: SiblingPosition;
};

/** Without it, a key pressed before the write reads back would act on the row's old place. */
export type UnsavedMove = {
  id: EntryID;
  parentId: EntryID | null;
  position: { kind: "end" } | { kind: "after"; entryId: EntryID };
};

export const $unsavedEntries = atom<UnsavedEntry[]>([]);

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
 * `write` resolves to whether the entry moved: one that didn't makes no query re-read, so its move
 * is dropped at once.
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

function dropUnsaved(isDone: (entry: UnsavedEntry) => boolean): void {
  const unsaved = $unsavedEntries.get();
  if (unsaved.some(isDone)) $unsavedEntries.set(unsaved.filter((entry) => !isDone(entry)));
}

/**
 * An edit made before a new row reads back keeps that row's filing, so it doesn't hide the row
 * meanwhile.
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

export function discardUnsaved(id: EntryID): void {
  dropUnsaved((entry) => entry.id === id);
  dropMoves((move) => move.id === id);
}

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

export function confirmUnsaved(stored: Entry[]): void {
  if ($unsavedEntries.get().length === 0 && $unsavedMoves.get().length === 0) return;
  const byId = new Map(stored.map((row) => [row.id, row]));
  dropUnsaved((entry) => {
    const row = byId.get(entry.id);
    return row !== undefined && (committed.has(entry) || shows(row, entry));
  });
  dropMoves((move) => {
    const row = byId.get(move.id);
    return row !== undefined && (committed.has(move) || row.parentId === move.parentId);
  });
}

type UnsavedPlace = { position: SiblingPosition; lastKey: string };

/**
 * A new or moved row's real rank is picked only when its write lands, so until then it takes a key
 * that sorts where the write will put it. Appending the lowest character to a sibling's key ranks
 * above that sibling and below any key that follows it; the empty key ranks below every other.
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
    const { position: _, ...placement } = filing;
    rows.push(
      withContent(
        {
          id,
          createdAt: "",
          sortKey: sortKeyOf(id) ?? "",
          collapsed: false,
          pinned: false,
          ...placement,
        },
        content,
      ),
    );
  }

  const movesById = new Map(moves.map((move) => [move.id, move]));
  const unfolded = new Set(
    moves.filter((move) => move.position.kind === "end").map((move) => move.parentId),
  );
  const placed = rows.map((row) => {
    const move = movesById.get(row.id);
    if (!move) return unfolded.has(row.id) && row.collapsed ? { ...row, collapsed: false } : row;
    const moved = { parentId: move.parentId, sortKey: sortKeyOf(row.id) ?? row.sortKey };
    return { ...row, ...moved, pinned: false };
  });
  // Nesting keeps children in the order given, and new rows pushed last would
  // show below every sibling, not behind their anchor.
  return placed.sort(compareEntries);
}
