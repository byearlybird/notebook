import { localDayKey } from "@studio/utils";
import type { ReadTransaction } from "@byearlybird/starling-client";
import { wholeEntries } from "../db";
import type { collections, NotebookSpace } from "../db";
import { nestEntries, topLevelEntries } from "./entry-model";
import type { EntryNode } from "./entry-model";
import type { Entry, EntryID } from "./entry-schema";

/** Where a former week entry is filed now. */
type PinnedPlacement = { date: string; pinned: boolean };

/**
 * Where each of a notebook's week entries goes now that weeks are gone: on the
 * local day its tree's root was created, the root pinned. A child is filed with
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
function createdDay(row: Entry): string {
  const createdAt = new Date(row.createdAt);
  return Number.isNaN(createdAt.getTime()) ? row.date : localDayKey(createdAt);
}

/**
 * Turns week entries stored by earlier versions into pinned entries, in one
 * transaction. Each converted row's `period` becomes "day", so a later run
 * doesn't find it again and re-pin an entry unpinned since; Starling can't
 * remove a field. Rows written since have no `period` at all. It runs on every
 * open, so it looks with a read first and takes a write transaction only when
 * there's something to convert.
 */
export async function pinWeekEntries(space: NotebookSpace): Promise<void> {
  const weekRows = await space.read((tx) => readWeekRows(tx));
  if (weekRows.length === 0) return;
  await space.transaction(async (tx) => {
    // Read again inside the write, which another tab or sync may have beaten here.
    for (const [id, { date, pinned }] of pinnedWeekPlacements(await readWeekRows(tx))) {
      await tx.update("entries", id, { date, pinned, period: "day" });
    }
  });
}

async function readWeekRows(tx: ReadTransaction<typeof collections>): Promise<Entry[]> {
  return wholeEntries(await tx.query("entries", { filter: (q) => q.eq("period", "week") }));
}
