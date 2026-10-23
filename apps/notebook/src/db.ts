import {
  collection,
  openStarling,
  type,
  type QueryResult,
  type Space,
  type Starling,
} from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import type { Entry } from "./entries/entry-schema.ts";
import type { Habit, HabitCompletion } from "./habits/habit-schema.ts";
import type { Recap } from "./recaps/recap-schema.ts";

/**
 * An entry as stored. Versions before pinning filed entries under a day or a
 * week in `period`; only `pinWeekEntries` reads it, to turn week entries into
 * pinned ones, and newer rows don't have it.
 */
export type StoredEntry = Entry & { readonly period?: "day" | "week" };

/**
 * The notebook's collections. Entries are stored whole, keyed by their
 * client-generated id. The indexes let a view or an edit read only the rows it
 * shows or places among: a node's children by parentId, a day's rows by date,
 * a day's top level by both, and the pinned rows. Starling uses an index only
 * when the filter fixes every one of its fields, and the one with the most
 * fields wins, so a day's top level needs its own. `period` is indexed so the
 * check for week entries left from before pinning reads nothing once they're
 * gone. Habit completions are read by the days on screen, and by habit when
 * one is removed. Recaps are read by the weeks on screen, and by week when one
 * is written or deleted.
 */
export const collections = {
  entries: collection({
    schema: type<StoredEntry>(),
    key: "id",
    indexes: ["parentId", "date", ["date", "parentId"], "pinned", "period"],
    // Starling applies this to every read, never to writes or sync, so old
    // records are read in today's shape without being rewritten. Entries stored
    // before folding or pinning existed have no flag; they read as unfolded and
    // unpinned.
    upgrade: (stored) => ({ collapsed: false, pinned: false, ...stored }) as StoredEntry,
  }),
  habits: collection({ schema: type<Habit>(), key: "id" }),
  habitCompletions: collection({
    schema: type<HabitCompletion>(),
    key: "id",
    indexes: ["date", "habitId"],
  }),
  recaps: collection({
    schema: type<Recap>(),
    key: "id",
    indexes: ["weekStart"],
  }),
};

/**
 * A query's rows as whole entries. Starling types query rows as a Pick of the
 * record type, which merges Entry's note and task variants; a query without
 * `fields` returns whole records, so the variants still hold.
 */
export function wholeEntries({ data }: QueryResult<Pick<StoredEntry, keyof StoredEntry>>): Entry[] {
  return data as Entry[];
}

export type NotebookSpace = Space<typeof collections>;
export type NotebookStarling = Starling<typeof collections>;

export const NOTEBOOK_APP: AppIdentity = { name: "Notebook", data: "notes" };

/** Opens the notebook's local data, which syncs once the user signs in and unlocks it. */
export function openNotebook(): Promise<NotebookStarling> {
  return openStarling({ name: "notebook", collections });
}
