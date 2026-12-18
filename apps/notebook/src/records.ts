import type { Query, Tx } from "@starlingdb/core";
import type { ReadTx } from "@starlingdb/worker";
import type { CalendarAccount } from "./calendar/calendar-account";
import type { Entry } from "./entries/entry-schema";
import type { Habit, HabitCompletion } from "./habits/habit-schema";
import type { Recap } from "./recaps/recap-schema";

// Queries and mutators run in the database's worker, so this file and what uses it import nothing
// of React or the page.

export type Records = {
  entries: Entry;
  habits: Habit;
  habitCompletions: HabitCompletion;
  recaps: Recap;
  calendarAccounts: CalendarAccount;
};
export type CollectionName = keyof Records;

export const COLLECTIONS = [
  "entries",
  "habits",
  "habitCompletions",
  "recaps",
  "calendarAccounts",
] as const satisfies readonly CollectionName[];

// `Omit` alone would fold an entry's two kinds into one shape.
type WithoutID<R> = R extends unknown ? Omit<R, "id"> : never;

export type NotebookSchema = { [C in CollectionName]: WithoutID<Records[C]> };

export type NotebookRead = ReadTx<NotebookSchema>;
export type NotebookTx = Tx<NotebookSchema>;

/** In ID order unless the query orders them. */
export function rows<C extends CollectionName>(
  tx: NotebookRead,
  collection: C,
  query?: Query<NotebookSchema[C]>,
): Records[C][] {
  // StarlingDB checks no record against a type, and an ID is whatever a mutator here stored it
  // under: a record is trusted to be what its collection's mutators write.
  return tx.query(collection, query).map(({ id, values }) => ({ ...values, id }) as Records[C]);
}

export function row<C extends CollectionName>(
  tx: NotebookRead,
  collection: C,
  id: Records[C]["id"],
): Records[C] | undefined {
  const values = tx.get(collection, id);
  return values && ({ ...values, id } as Records[C]);
}

export function insert<C extends CollectionName>(
  tx: NotebookTx,
  collection: C,
  record: Records[C],
): void {
  const { id, ...values } = record;
  tx.insert(collection, id, values as NotebookSchema[C]);
}
