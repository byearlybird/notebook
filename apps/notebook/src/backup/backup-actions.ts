import type * as z from "zod/mini";
import { EntrySchema } from "../libs/entries/entry-schema";
import { HabitCompletionSchema, HabitSchema } from "../libs/habits/habit-schema";
import { RecapSchema } from "../libs/recaps/recap-schema";
import { recordsIn } from "../libs/collections";
import { COLLECTIONS } from "../records";
import type { NotebookRead, NotebookSchema, NotebookTx } from "../records";
import { BACKUP_VERSION } from "./backup-schema";
import type { NotebookBackup } from "./backup-schema";

const { insert, rows } = recordsIn<NotebookSchema>();

/** The calendar account stays: no backup holds one. */
const BACKED_UP = ["entries", "habits", "habitCompletions", "recaps"] as const;

type SkippedRecord = {
  readonly collection: (typeof BACKED_UP)[number];
  readonly id: string;
  /** Zod's list of issues, as JSON. */
  readonly error: string;
};

function keepParsed<T>(
  tx: NotebookRead,
  collection: SkippedRecord["collection"],
  schema: z.ZodMiniType<T>,
): { kept: T[]; skipped: SkippedRecord[] } {
  const kept: T[] = [];
  const skipped: SkippedRecord[] = [];
  for (const row of rows(tx, collection)) {
    const parsed = schema.safeParse(row);
    if (parsed.success) kept.push(parsed.data);
    else skipped.push({ collection, id: row.id, error: parsed.error.message });
  }
  return { kept, skipped };
}

/** Each row is parsed as a restore will read it, so no backup is one its own restore refuses. */
export function backUpNotebook(tx: NotebookRead): {
  backup: NotebookBackup;
  skipped: SkippedRecord[];
} {
  const entries = keepParsed(tx, "entries", EntrySchema);
  const habits = keepParsed(tx, "habits", HabitSchema);
  const habitCompletions = keepParsed(tx, "habitCompletions", HabitCompletionSchema);
  const recaps = keepParsed(tx, "recaps", RecapSchema);
  return {
    backup: {
      format: "notebook",
      version: BACKUP_VERSION,
      entries: entries.kept,
      habits: habits.kept,
      habitCompletions: habitCompletions.kept,
      recaps: recaps.kept,
    },
    skipped: [
      ...entries.skipped,
      ...habits.skipped,
      ...habitCompletions.skipped,
      ...recaps.skipped,
    ],
  };
}

/**
 * Replaces what the notebook holds with what the backup holds. StarlingDB refuses an ID that was
 * ever deleted, and a restore deletes what is here, so every record comes back under a new ID.
 */
export function restoreNotebook(tx: NotebookTx, backup: NotebookBackup): void {
  for (const collection of BACKED_UP) {
    for (const { id } of tx.query(collection)) tx.delete(collection, id);
  }

  const entryIDs = new Map(backup.entries.map((entry) => [entry.id, crypto.randomUUID()]));
  for (const entry of backup.entries) {
    const id = entryIDs.get(entry.id);
    if (id === undefined) continue;
    // An entry whose parent the backup lacks shows at the top level, as the app shows one already.
    const parentId = entry.parentId === null ? null : (entryIDs.get(entry.parentId) ?? null);
    insert(tx, "entries", { ...entry, id, parentId });
  }

  const habitIDs = new Map(backup.habits.map((habit) => [habit.id, crypto.randomUUID()]));
  for (const habit of backup.habits) {
    const id = habitIDs.get(habit.id);
    if (id !== undefined) insert(tx, "habits", { ...habit, id });
  }
  for (const completion of backup.habitCompletions) {
    const habitId = habitIDs.get(completion.habitId);
    if (habitId === undefined) continue;
    insert(tx, "habitCompletions", { id: crypto.randomUUID(), habitId, date: completion.date });
  }

  for (const recap of backup.recaps) insert(tx, "recaps", { ...recap, id: crypto.randomUUID() });
}

/** Ordinary deletes, so they sync to the account's other devices. */
export function deleteAllData(tx: NotebookTx): void {
  for (const collection of COLLECTIONS) {
    for (const { id } of tx.query(collection)) tx.delete(collection, id);
  }
}
