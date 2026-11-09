import { orThrow } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import type { Transaction } from "@byearlybird/starling-client";
import { collections } from "../db";
import type { NotebookSpace } from "../db";
import { parseEntryID } from "../entries/entry-schema";
import { parseHabitID } from "../habits/habit-schema";
import { parseRecapID } from "../recaps/recap-schema";
import { backupFromStored } from "./backup-schema";
import type { NotebookBackup, SkippedRecord } from "./backup-schema";

/** How many records an import added; records already in the notebook aren't counted. */
export type ImportCounts = {
  readonly entries: number;
  readonly habits: number;
  readonly habitCompletions: number;
  readonly recaps: number;
};

/**
 * Every entry, habit, completion and recap, read from one consistent snapshot, and
 * any stored record left out because a file couldn't hold it.
 */
export function exportNotebook(
  space: NotebookSpace,
): Promise<{ backup: NotebookBackup; skipped: SkippedRecord[] }> {
  return space.read(async (tx) =>
    backupFromStored({
      entries: await tx.query("entries"),
      habits: await tx.query("habits"),
      habitCompletions: await tx.query("habitCompletions"),
      recaps: await tx.query("recaps"),
    }),
  );
}

type NotebookTransaction = Transaction<typeof collections>;
type CollectionName = keyof typeof collections;

/**
 * The ID an import adds a record under. Starling refuses an ID that was ever
 * deleted, and a deleted record reads the same as one never stored, so an
 * import can't add a record under its own ID without failing on anything
 * deleted here since the export. Deriving the new ID from the old one, rather
 * than drawing a random one, lets an import find what an earlier import of the
 * same file added, and lets each batch place its records without the others.
 */
const importID = (id: string): string => `${id}~imported`;

/**
 * Starling refuses a transaction whose changes take more than 786,404 bytes,
 * so an import commits in batches of at most this many bytes of records. Each
 * record also counts `CHANGE_ALLOWANCE_BYTES` for what its change carries
 * besides the record: its kind, collection and ID.
 */
const BATCH_BYTES = 512 * 1024;
const CHANGE_ALLOWANCE_BYTES = 256;

const utf8 = new TextEncoder();

/** Splits records into runs that each fit in one transaction. */
function batches<R>(records: readonly R[]): R[][] {
  const runs: R[][] = [];
  let run: R[] = [];
  let runBytes = 0;
  for (const record of records) {
    const bytes = utf8.encode(JSON.stringify(record)).byteLength + CHANGE_ALLOWANCE_BYTES;
    if (run.length > 0 && runBytes + bytes > BATCH_BYTES) {
      runs.push(run);
      run = [];
      runBytes = 0;
    }
    run.push(record);
    runBytes += bytes;
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

/** Runs `add` on every record, a batch per transaction, and counts the records it added. */
async function addInBatches<R>(
  space: NotebookSpace,
  records: readonly R[],
  add: (tx: NotebookTransaction, record: R) => Promise<boolean>,
): Promise<number> {
  let added = 0;
  for (const batch of batches(records)) {
    added += await space.transaction(async (tx) => {
      let batchAdded = 0;
      for (const record of batch) if (await add(tx, record)) batchAdded += 1;
      return batchAdded;
    });
  }
  return added;
}

/**
 * Where a record from a file is here: under its own ID when that is live,
 * else under its import ID. Placing a parent or a habit this way finds it
 * whether an earlier batch added it, a later one will, or it was here already.
 */
async function placedID<ID extends string>(
  tx: NotebookTransaction,
  collection: CollectionName,
  id: ID,
  parseID: (value: unknown) => Result<ID, ParseError>,
): Promise<ID> {
  if ((await tx.state(collection, id)).kind === "live") return id;
  return orThrow(parseID(importID(id)), `Imported ${collection} ID`);
}

/** Whether an ID has never held a record, so an import can add one under it. */
async function isUnused(
  tx: NotebookTransaction,
  collection: CollectionName,
  id: string,
): Promise<boolean> {
  return (await tx.state(collection, id)).kind === "absent";
}

/**
 * Adds a backup's records to the notebook. A record already here, under its
 * own ID or the one an import gives it, is left as it is, since this device's
 * copy may hold newer edits: importing a file twice, or a notebook's own
 * export, adds nothing. A record deleted after an earlier import of the same
 * file stays deleted, since its import ID can't be used again.
 *
 * It commits in batches, so an import that fails partway keeps the batches
 * before it; importing the file again adds the rest.
 */
export async function importNotebook(
  space: NotebookSpace,
  backup: NotebookBackup,
): Promise<ImportCounts> {
  const entries = await addInBatches(space, backup.entries, async (tx, entry) => {
    const id = await placedID(tx, "entries", entry.id, parseEntryID);
    if (!(await isUnused(tx, "entries", id))) return false;
    const parentId =
      entry.parentId === null ? null : await placedID(tx, "entries", entry.parentId, parseEntryID);
    await tx.insert("entries", { ...entry, id, parentId });
    return true;
  });
  const habits = await addInBatches(space, backup.habits, async (tx, habit) => {
    const id = await placedID(tx, "habits", habit.id, parseHabitID);
    if (!(await isUnused(tx, "habits", id))) return false;
    await tx.insert("habits", { ...habit, id });
    return true;
  });
  // Completions have no ID parser, and always land under their import ID.
  const habitCompletions = await addInBatches(
    space,
    backup.habitCompletions,
    async (tx, completion) => {
      if ((await tx.state("habitCompletions", completion.id)).kind === "live") return false;
      const id = importID(completion.id);
      if (!(await isUnused(tx, "habitCompletions", id))) return false;
      const habitId = await placedID(tx, "habits", completion.habitId, parseHabitID);
      await tx.insert("habitCompletions", { id, habitId, date: completion.date });
      return true;
    },
  );
  // A week recapped both here and in the file keeps both, and the newer shows.
  const recaps = await addInBatches(space, backup.recaps, async (tx, recap) => {
    const id = await placedID(tx, "recaps", recap.id, parseRecapID);
    if (!(await isUnused(tx, "recaps", id))) return false;
    await tx.insert("recaps", { ...recap, id });
    return true;
  });

  return { entries, habits, habitCompletions, recaps };
}

/**
 * Deletes every record in the notebook as ordinary deletes, so they sync to
 * the account's other devices. The account and its passphrase are untouched.
 * One transaction, so a failure deletes nothing.
 */
export function deleteAllData(space: NotebookSpace): Promise<void> {
  // From the schema rather than a list here, so a collection added later can't be left behind.
  const names = Object.keys(collections) as CollectionName[];
  return space.transaction(async (tx) => {
    for (const collection of names) {
      for (const { id } of await tx.query(collection)) await tx.delete(collection, id);
    }
  });
}
