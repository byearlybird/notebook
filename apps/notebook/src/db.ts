import { defineDatabase } from "@starlingdb/worker";
import type { Handle } from "@starlingdb/worker";
import type { DaySpan } from "@studio/utils";
import { deleteAllData, exportNotebook, importNotebook } from "./backup/backup-actions";
import { calendarAccountMutators } from "./calendar/calendar-account-actions";
import { entryMutators } from "./entries/entry-actions";
import { readEarliestEntryDay, readHomeRows } from "./entries/entry-queries";
import { habitMutators } from "./habits/habit-actions";
import { readAllHabitRows, readHabitRows, readHabits } from "./habits/habit-queries";
import { recapMutators } from "./recaps/recap-actions";
import { COLLECTIONS, rows } from "./records";
import type { CollectionName, NotebookRead, NotebookSchema, NotebookTx } from "./records";
import { readSearchableEntries } from "./search/entry-search";
import { readListedTasks } from "./tasks/task-queries";

/** Every record as it is stored, for `joining` to move into another file. */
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

/** Adds each record under its own ID, unless that ID holds or ever held one here. */
function addMissing(tx: NotebookTx, records: ReturnType<typeof everyRecord>): void {
  addAbsent(tx, "entries", records.entries);
  addAbsent(tx, "habits", records.habits);
  addAbsent(tx, "habitCompletions", records.habitCompletions);
  addAbsent(tx, "recaps", records.recaps);
  addAbsent(tx, "calendarAccounts", records.calendarAccounts);
}

/**
 * The notebook's one database (docs/decisions/notebook-starlingdb.md). This file is the page's
 * and the worker's (`db.worker.ts`), so it and what it imports use nothing of React, Tauri or
 * the platform. Queries and mutators run in the worker, each mutator as one transaction, so a
 * second keystroke never computes its placement from rows the first is changing.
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
    allHabitRows: readAllHabitRows,
    /** The recaps of the weeks that begin on the days of span, oldest week first. */
    weekRecaps: (tx, span: DaySpan) =>
      rows(tx, "recaps", {
        where: { weekStart: { gte: span.first, lte: span.last } },
        orderBy: { weekStart: "asc" },
      }),
    exportNotebook,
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
    importNotebook,
    deleteAllData,
    addMissing,
  },
});

export const databases = { notebook: Notebook };

/** The database as the page calls it: `client.ts` opens it, and tests open one in memory. */
export type NotebookDb = Pick<NotebookHandle, "query" | "mutate">;

/** An open database, with its sync and closing too. */
export type NotebookHandle = Handle<typeof Notebook>;

/**
 * What `accountData` asks of the notebook's files, to move what a device wrote signed out into
 * the account's file on signing in. Records move as they are stored, each under its own ID,
 * so one is added once however often this runs, and what the account holds stays as it is. Two
 * habits this leaves under one name merge when the notebook opens, as two synced in would.
 */
export const joining = {
  isEmpty: (db: NotebookDb) => db.query.isEmpty(),
  copy: async (from: NotebookDb, to: NotebookDb): Promise<void> => {
    await to.mutate.addMissing(await from.query.everyRecord());
  },
};
