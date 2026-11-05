import type { ReadTransaction } from "@byearlybird/starling-client";
import type { collections, NotebookSpace } from "../db";
import type { EntryID } from "./entry-schema";

/**
 * Turns the moods stored by earlier versions into notes, in one transaction,
 * keeping their text and place. It runs on every open, so it looks with a read
 * first and takes a write transaction only when there's something to convert.
 */
export async function moodsToNotes(space: NotebookSpace): Promise<void> {
  const moodIds = await space.read((tx) => readMoodIds(tx));
  if (moodIds.length === 0) return;
  await space.transaction(async (tx) => {
    // Read again inside the write, which another tab or sync may have beaten here.
    for (const id of await readMoodIds(tx)) await tx.update("entries", id, { kind: "note" });
  });
}

/** Typed as a string, since the schema's kinds no longer include it. */
const MOOD_KIND: string = "mood";

/**
 * The schema no longer has a mood kind to query by, so the query narrows to the
 * rows without a status, which leaves out tasks, and the moods are picked from
 * those. A row of any other kind, such as one a later version adds, is left alone.
 * So every open reads and parses every note to find moods that are almost always
 * gone. That cost is accepted: the query has no `ne`, and a cast to query
 * `kind: "mood"` would hide from the schema a kind it no longer has.
 */
async function readMoodIds(tx: ReadTransaction<typeof collections>): Promise<EntryID[]> {
  const rows = await tx.query("entries", { where: { status: null } });
  return rows.filter((row) => row.kind === MOOD_KIND).map((row) => row.id);
}
