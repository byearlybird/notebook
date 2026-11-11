import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { nestEntries, topLevelEntries } from "../entries/entry-model";
import type { EntryNode } from "../entries/entry-model";
import type { Entry, EntryID } from "../entries/entry-schema";

/** Where a former week entry is filed now. */
type PinnedPlacement = { date: DayKey; pinned: boolean };

/**
 * Where each of a version 1 backup's week entries goes now that weeks are gone:
 * on the local day its tree's root was created, the root pinned. A child is filed with
 * its root, so the whole tree moves to that day together, and only the root is
 * pinned. Roots are the rows `topLevelEntries` shows at the top level, so an
 * entry whose parent is gone roots its own tree here too.
 */
export function pinnedWeekPlacements(weekRows: Entry[]): Map<EntryID, PinnedPlacement> {
  const placements = new Map<EntryID, PinnedPlacement>();
  const place = (node: EntryNode, root: EntryNode) => {
    placements.set(node.id, { date: createdDay(root), pinned: node === root });
    for (const child of node.children) place(child, root);
  };
  for (const root of nestEntries(weekRows, topLevelEntries(weekRows))) place(root, root);
  return placements;
}

/** The local day row was created; a row whose creation time doesn't parse keeps its day. */
function createdDay(row: Entry): DayKey {
  const createdAt = new Date(row.createdAt);
  return Number.isNaN(createdAt.getTime()) ? row.date : localDayKey(createdAt);
}
