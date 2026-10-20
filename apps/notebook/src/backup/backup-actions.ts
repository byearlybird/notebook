import { orThrow } from "@studio/utils";
import { wholeEntries, type NotebookSpace } from "../db.ts";
import { parseEntryID, type EntryID } from "../entries/entry-schema.ts";
import { parseHabitID, type HabitID } from "../habits/habit-schema.ts";
import type { NotebookBackup } from "./backup-schema.ts";

/** How many records an import added; records already in the notebook aren't counted. */
export type ImportCounts = {
  readonly entries: number;
  readonly habits: number;
  readonly habitCompletions: number;
};

/** Every entry, habit and completion, read from one consistent snapshot. */
export function exportNotebook(space: NotebookSpace): Promise<NotebookBackup> {
  return space.read(async (tx) => ({
    format: "notebook",
    version: 1,
    entries: wholeEntries(await tx.query("entries")),
    habits: (await tx.query("habits")).data,
    habitCompletions: (await tx.query("habitCompletions")).data,
  }));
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
    const entryIDs = new Map<EntryID, EntryID>();
    const addedEntries = [];
    for (const entry of backup.entries) {
      if (await tx.get("entries", entry.id)) {
        entryIDs.set(entry.id, entry.id);
        continue;
      }
      const id = orThrow(parseEntryID(importID(entry.id)), "Imported entry ID");
      entryIDs.set(entry.id, id);
      if (!(await tx.get("entries", id))) addedEntries.push({ ...entry, id });
    }
    const habitIDs = new Map<HabitID, HabitID>();
    const addedHabits = [];
    for (const habit of backup.habits) {
      if (await tx.get("habits", habit.id)) {
        habitIDs.set(habit.id, habit.id);
        continue;
      }
      const id = orThrow(parseHabitID(importID(habit.id)), "Imported habit ID");
      habitIDs.set(habit.id, id);
      if (!(await tx.get("habits", id))) addedHabits.push({ ...habit, id });
    }

    for (const entry of addedEntries) {
      const parentId =
        entry.parentId === null ? null : (entryIDs.get(entry.parentId) ?? entry.parentId);
      await tx.insert("entries", { ...entry, parentId });
    }
    for (const habit of addedHabits) await tx.insert("habits", habit);
    let habitCompletions = 0;
    for (const completion of backup.habitCompletions) {
      const id = importID(completion.id);
      if (await tx.get("habitCompletions", completion.id)) continue;
      if (await tx.get("habitCompletions", id)) continue;
      const habitId = habitIDs.get(completion.habitId) ?? completion.habitId;
      await tx.insert("habitCompletions", { id, habitId, date: completion.date });
      habitCompletions += 1;
    }

    return { entries: addedEntries.length, habits: addedHabits.length, habitCompletions };
  });
}
