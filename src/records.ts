import type { Tx } from "@byearlybird/starling-db";
import type { ReadTx } from "@byearlybird/starling-client/worker";
import type { CalendarAccount } from "./libs/calendar/calendar-account";
import type { Stored } from "./libs/collections";
import type { PrivateFields } from "./libs/encryption";
import type { Entry } from "./libs/entries/entry-schema";
import type { Habit, HabitCompletion } from "./libs/habits/habit-schema";
import type { Recap } from "./libs/recaps/recap-schema";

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

export type NotebookSchema = Stored<Records>;

/** The server can read the rest: dates, pins, how entries nest, and which are tasks or done. */
export const PRIVATE_FIELDS = {
  entries: ["text"],
  habits: ["name", "icon"],
  recaps: ["summary"],
  calendarAccounts: ["provider", "username", "appPassword", "addresses", "calendars"],
} as const satisfies PrivateFields<NotebookSchema>;

export type NotebookRead = ReadTx<NotebookSchema>;
export type NotebookTx = Tx<NotebookSchema>;
