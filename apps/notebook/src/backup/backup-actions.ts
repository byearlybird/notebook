import { orThrow } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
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
      entries: (await tx.query("entries")).data,
      habits: (await tx.query("habits")).data,
      habitCompletions: (await tx.query("habitCompletions")).data,
      recaps: (await tx.query("recaps")).data,
    }),
  );
}

/**
 * The ID an import adds a record under. Starling refuses an ID that was ever
 * deleted, and a deleted record reads the same as one never stored, so an
 * import can't add a record under its own ID without failing on anything
 * deleted here since the export. Deriving the new ID from the old one, rather
 * than drawing a random one, lets an import find what an earlier import of the
 * same file added.
 */
const importID = (id: string): string => `${id}~imported`;

/**
 * Where each record lands: under its own ID when that is already here, else
 * under its import ID, and listed as added unless an earlier import of the
 * same file already added it.
 */
async function placeImported<ID extends string, R extends { readonly id: ID }>(
  records: readonly R[],
  parseID: (value: unknown) => Result<ID, ParseError>,
  isStored: (id: ID) => Promise<boolean>,
  what: string,
): Promise<{ ids: Map<ID, ID>; added: R[] }> {
  const ids = new Map<ID, ID>();
  const added: R[] = [];
  for (const record of records) {
    if (await isStored(record.id)) {
      ids.set(record.id, record.id);
      continue;
    }
    const id = orThrow(parseID(importID(record.id)), what);
    ids.set(record.id, id);
    if (!(await isStored(id))) added.push({ ...record, id });
  }
  return { ids, added };
}

/**
 * Adds a backup's records to the notebook, all in one transaction. A record
 * already here, under its own ID or the one an import gives it, is left as it
 * is, since this device's copy may hold newer edits: importing a file twice, or
 * a notebook's own export, adds nothing.
 */
export function importNotebook(
  space: NotebookSpace,
  backup: NotebookBackup,
): Promise<ImportCounts> {
  return space.transaction(async (tx) => {
    // Where each of the file's entries and habits is here, so the ones added
    // point at their parents and habits wherever those are.
    const entries = await placeImported(
      backup.entries,
      parseEntryID,
      async (id) => !!(await tx.get("entries", id)),
      "Imported entry ID",
    );
    const habits = await placeImported(
      backup.habits,
      parseHabitID,
      async (id) => !!(await tx.get("habits", id)),
      "Imported habit ID",
    );

    for (const entry of entries.added) {
      const parentId =
        entry.parentId === null ? null : (entries.ids.get(entry.parentId) ?? entry.parentId);
      await tx.insert("entries", { ...entry, parentId });
    }
    for (const habit of habits.added) await tx.insert("habits", habit);
    let habitCompletions = 0;
    for (const completion of backup.habitCompletions) {
      const id = importID(completion.id);
      if (await tx.get("habitCompletions", completion.id)) continue;
      if (await tx.get("habitCompletions", id)) continue;
      const habitId = habits.ids.get(completion.habitId) ?? completion.habitId;
      await tx.insert("habitCompletions", { id, habitId, date: completion.date });
      habitCompletions += 1;
    }

    // A week recapped both here and in the file keeps both, and the newer shows.
    const recaps = await placeImported(
      backup.recaps,
      parseRecapID,
      async (id) => !!(await tx.get("recaps", id)),
      "Imported recap ID",
    );
    for (const recap of recaps.added) await tx.insert("recaps", recap);

    return {
      entries: entries.added.length,
      habits: habits.added.length,
      habitCompletions,
      recaps: recaps.added.length,
    };
  });
}
