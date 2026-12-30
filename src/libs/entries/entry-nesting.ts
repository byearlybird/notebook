import type { DayKey } from "../../utils/date";
import { compareEntries } from "./entry-model";
import type { Entry, EntryID } from "./entry-schema";

/** The rows to work a place out from: those on the page, or those stored. */
export type EntryReader = {
  entry: (id: EntryID) => Entry | undefined;
  /** The children of a parent, or a day's top level. In any order. */
  siblings: (parentId: EntryID | null, date: DayKey) => Entry[];
};

export type NestingPlace = {
  parentId: EntryID | null;
  position: { kind: "end" } | { kind: "after"; entryId: EntryID };
};

/**
 * Where indenting or outdenting puts an entry, or `undefined` if it can't move.
 *
 * The page works it out to show the move at once, and the write works it out again from the stored
 * rows, which an earlier move may have changed since.
 */
export type FindPlace = (reader: EntryReader, id: EntryID) => NestingPlace | undefined;

/** Last under the sibling above. */
export const indentedPlace: FindPlace = (reader, id) => {
  const entry = reader.entry(id);
  const above = entry && siblingAbove(reader, entry);
  return above && { parentId: above.id, position: { kind: "end" } };
};

/** Right after its parent. */
export const outdentedPlace: FindPlace = (reader, id) => {
  const entry = reader.entry(id);
  if (!entry || entry.parentId === null) return undefined;
  const parent = reader.entry(entry.parentId);
  if (!parent) return undefined;
  // Synced edits can leave an entry on another day than its parent, which then isn't beside it.
  const beside = reader.siblings(parent.parentId, entry.date);
  if (!beside.some((sibling) => sibling.id === parent.id)) return undefined;
  return { parentId: parent.parentId, position: { kind: "after", entryId: parent.id } };
};

export function siblingAbove(reader: EntryReader, entry: Entry): Entry | undefined {
  const siblings = reader.siblings(entry.parentId, entry.date).toSorted(compareEntries);
  return siblings[siblings.findIndex((sibling) => sibling.id === entry.id) - 1];
}
