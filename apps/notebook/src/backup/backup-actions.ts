import { COLLECTIONS, insert, rows } from "../records";
import type { NotebookRead, NotebookTx } from "../records";
import { newEntryID } from "../entries/entry-schema";
import { newHabitID } from "../habits/habit-schema";
import { newRecapID } from "../recaps/recap-schema";
import { backupFromStored } from "./backup-schema";
import type { NotebookBackup, SkippedRecord } from "./backup-schema";

export function backUpNotebook(tx: NotebookRead): {
  backup: NotebookBackup;
  skipped: SkippedRecord[];
} {
  return backupFromStored({
    entries: rows(tx, "entries"),
    habits: rows(tx, "habits"),
    habitCompletions: rows(tx, "habitCompletions"),
    recaps: rows(tx, "recaps"),
  });
}

/** The calendar account stays: no backup holds one. */
const BACKED_UP = ["entries", "habits", "habitCompletions", "recaps"] as const;

/**
 * Replaces what the notebook holds with what the backup holds. StarlingDB refuses an ID that was
 * ever deleted, and a restore deletes what is here, so every record comes back under a new ID.
 */
export function restoreNotebook(tx: NotebookTx, backup: NotebookBackup): void {
  for (const collection of BACKED_UP) {
    for (const { id } of tx.query(collection)) tx.delete(collection, id);
  }

  const entryIDs = new Map(backup.entries.map((entry) => [entry.id, newEntryID()]));
  for (const entry of backup.entries) {
    const id = entryIDs.get(entry.id);
    if (id === undefined) continue;
    // An entry whose parent the backup lacks shows at the top level, as the app shows one already.
    const parentId = entry.parentId === null ? null : (entryIDs.get(entry.parentId) ?? null);
    insert(tx, "entries", { ...entry, id, parentId });
  }

  const habitIDs = new Map(backup.habits.map((habit) => [habit.id, newHabitID()]));
  for (const habit of backup.habits) {
    const id = habitIDs.get(habit.id);
    if (id !== undefined) insert(tx, "habits", { ...habit, id });
  }
  for (const completion of backup.habitCompletions) {
    const habitId = habitIDs.get(completion.habitId);
    if (habitId === undefined) continue;
    insert(tx, "habitCompletions", { id: crypto.randomUUID(), habitId, date: completion.date });
  }

  for (const recap of backup.recaps) insert(tx, "recaps", { ...recap, id: newRecapID() });
}

/** Ordinary deletes, so they sync to the account's other devices. */
export function deleteAllData(tx: NotebookTx): void {
  for (const collection of COLLECTIONS) {
    for (const { id } of tx.query(collection)) tx.delete(collection, id);
  }
}
