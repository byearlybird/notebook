import { defineDatabase } from "@byearlybird/starling-client/worker";
import type { Handle } from "@byearlybird/starling-client/worker";
import type { DaySpan } from "@studio/utils";
import { backUpNotebook, deleteAllData, restoreNotebook } from "./backup/backup-actions";
import { calendarAccountMutators } from "./libs/calendar/calendar-account-actions";
import { entryMutators } from "./libs/entries/entry-actions";
import { readEarliestEntryDay, readHomeRows } from "./libs/entries/entry-queries";
import { habitMutators } from "./libs/habits/habit-actions";
import { readHabitRows, readHabits } from "./libs/habits/habit-queries";
import { recapMutators } from "./libs/recaps/recap-actions";
import { recordsIn } from "./libs/collections";
import { encryptedDatabase } from "./libs/encryption";
import { COLLECTIONS, PRIVATE_FIELDS } from "./records";
import type { CollectionName, NotebookRead, NotebookSchema, NotebookTx } from "./records";
import { Home, HOME_PRIVATE_FIELDS } from "./notebooks/notebook-list";
import { readSearchableEntries } from "./libs/entries/entry-search";
import { readListedTasks } from "./libs/entries/task-queries";

const { rows } = recordsIn<NotebookSchema>();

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
  const deleted = new Set(tx.deletedIds(collection));
  for (const { id, values } of records) {
    if (!deleted.has(id) && !tx.get(collection, id)) tx.insert(collection, id, values);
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

/** Signed out there is no key, so a device's own databases are kept as they are. */
export const databases = {
  home: Home,
  notebook: Notebook,
  accountHome: encryptedDatabase(Home, HOME_PRIVATE_FIELDS),
  accountNotebook: encryptedDatabase(Notebook, PRIVATE_FIELDS),
};

export type NotebookDb = Pick<NotebookHandle, "query" | "mutate">;

export type NotebookHandle = Handle<typeof Notebook>;
