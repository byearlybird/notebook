import { defineDatabase } from "@byearlybird/starling-client/worker";
import type { Handle } from "@byearlybird/starling-client/worker";
import type { DaySpan } from "./utils/date";
import { backUpNotebook, restoreNotebook } from "./libs/backup/backup-actions";
import { calendarAccountMutators } from "./libs/calendar/calendar-account-actions";
import { entryMutators } from "./libs/entries/entry-actions";
import { entryWriteMutators } from "./libs/entries/entry-writes";
import { readEarliestEntryDay, readHomeRows } from "./libs/entries/entry-queries";
import { habitMutators } from "./libs/habits/habit-actions";
import { readHabitRows, readHabits } from "./libs/habits/habit-queries";
import { recapMutators } from "./libs/recaps/recap-actions";
import { recordsIn } from "./libs/collections";
import { COLLECTIONS, PRIVATE_FIELDS } from "./records";
import type { NotebookRead, NotebookSchema, NotebookTx } from "./records";
import { Home } from "./libs/notebooks/notebook-list";
import { readSearchableEntries } from "./libs/entries/entry-search";
import { readListedTasks } from "./libs/entries/task-queries";

const { rows } = recordsIn<NotebookSchema>();

/**
 * Both the page and the database's worker (`db.worker.ts`) load this file, so it and what it
 * imports use nothing of React or the page.
 */
const Notebook = defineDatabase<NotebookSchema>()({
  privateFields: PRIVATE_FIELDS,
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
    calendarAccounts: (tx: NotebookRead) => rows(tx, "calendarAccounts"),
  },
  mutators: {
    ...entryMutators,
    ...entryWriteMutators,
    ...habitMutators,
    ...recapMutators,
    ...calendarAccountMutators,
    restoreNotebook,
    /** Ordinary deletes, so they sync to the account's other devices. */
    deleteAllData: (tx: NotebookTx) => {
      for (const collection of COLLECTIONS) {
        for (const { id } of tx.query(collection)) tx.delete(collection, id);
      }
    },
  },
});

export const databases = { home: Home, notebook: Notebook };

export type NotebookDb = Pick<NotebookHandle, "query" | "mutate">;

export type NotebookHandle = Handle<typeof Notebook>;
