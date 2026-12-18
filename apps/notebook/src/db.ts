import { defineDatabase } from "@starlingdb/worker";
import type { Handle } from "@starlingdb/worker";
import type { DaySpan } from "@studio/utils";
import { backUpNotebook, deleteAllData, restoreNotebook } from "./backup/backup-actions";
import { calendarAccountMutators } from "./calendar/calendar-account-actions";
import { entryMutators } from "./entries/entry-actions";
import { readEarliestEntryDay, readHomeRows } from "./entries/entry-queries";
import { habitMutators } from "./habits/habit-actions";
import { readHabitRows, readHabits } from "./habits/habit-queries";
import { recapMutators } from "./recaps/recap-actions";
import { COLLECTIONS, rows } from "./records";
import type { CollectionName, NotebookRead, NotebookSchema, NotebookTx } from "./records";
import { Home } from "./notebooks/notebook-list";
import { readSearchableEntries } from "./search/entry-search";
import { readListedTasks } from "./tasks/task-queries";

function everyRecord(tx: NotebookRead) {
  return {
    entries: tx.query("entries"),
    habits: tx.query("habits"),
    habitCompletions: tx.query("habitCompletions"),
    recaps: tx.query("recaps"),
    calendarAccounts: tx.query("calendarAccounts"),
  };
}

function addAbsent<C extends CollectionName>(
  tx: NotebookTx,
  collection: C,
  records: readonly { id: string; values: NotebookSchema[C] }[],
): void {
  for (const { id, values } of records) {
    if (tx.state(collection, id).kind === "absent") tx.insert(collection, id, values);
  }
}

function addMissing(tx: NotebookTx, records: ReturnType<typeof everyRecord>): void {
  addAbsent(tx, "entries", records.entries);
  addAbsent(tx, "habits", records.habits);
  addAbsent(tx, "habitCompletions", records.habitCompletions);
  addAbsent(tx, "recaps", records.recaps);
  addAbsent(tx, "calendarAccounts", records.calendarAccounts);
}

/**
 * Both the page and the database's worker (`db.worker.ts`) load this file, so it and what it
 * imports use nothing of React or the page.
 */
const Notebook = defineDatabase<NotebookSchema>()({
  queries: {
    homeRows: readHomeRows,
    earliestEntryDay: readEarliestEntryDay,
    pinnedEntries: (tx) => rows(tx, "entries", { where: { pinned: true } }),
    listedTasks: readListedTasks,
    searchableEntries: readSearchableEntries,
    habits: readHabits,
    habitRows: readHabitRows,
    weekRecaps: (tx, span: DaySpan) =>
      rows(tx, "recaps", {
        where: { weekStart: { gte: span.first, lte: span.last } },
        orderBy: { weekStart: "asc" },
      }),
    backUpNotebook,
    markdownSource: (tx: NotebookRead) => ({
      entries: rows(tx, "entries"),
      habits: readHabits(tx),
      completions: rows(tx, "habitCompletions"),
    }),
    isEmpty: (tx: NotebookRead) =>
      COLLECTIONS.every((collection) => tx.query(collection, { limit: 1 }).length === 0),
    everyRecord,
    calendarAccounts: (tx: NotebookRead) => rows(tx, "calendarAccounts"),
  },
  mutators: {
    ...entryMutators,
    ...habitMutators,
    ...recapMutators,
    ...calendarAccountMutators,
    restoreNotebook,
    deleteAllData,
    addMissing,
  },
});

export const databases = { home: Home, notebook: Notebook };

export type NotebookDb = Pick<NotebookHandle, "query" | "mutate">;

export type NotebookHandle = Handle<typeof Notebook>;
