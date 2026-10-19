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

/**
 * The notebook's collections. Entries are stored whole, keyed by their
 * client-generated id. The indexes let a view or an edit read only the rows it
 * shows or places among: a node's children by parentId, and a filing's rows by
 * period and date. Habit completions are read by the days on screen, and by
 * habit when one is removed.
 */
export const collections = {
  entries: collection({
    schema: type<Entry>(),
    key: "id",
    indexes: ["parentId", ["period", "date"]],
    // Starling applies this to every read, never to writes or sync, so old
    // records are read in today's shape without being rewritten. Entries stored
    // before folding existed have no flag; they read as unfolded.
    upgrade: (stored) => ({ collapsed: false, ...stored }) as Entry,
  }),
  habits: collection({ schema: type<Habit>(), key: "id" }),
  habitCompletions: collection({
    schema: type<HabitCompletion>(),
    key: "id",
    indexes: ["date", "habitId"],
  }),
};

/**
 * A query's rows as whole entries. Starling types query rows as a Pick of the
 * record type, which merges Entry's note and task variants; a query without
 * `fields` returns whole records, so the variants still hold.
 */
export function wholeEntries({ data }: QueryResult<Pick<Entry, keyof Entry>>): Entry[] {
  return data as Entry[];
}

export type NotebookSpace = Space<typeof collections>;
export type NotebookStarling = Starling<typeof collections>;

export const NOTEBOOK_APP: AppIdentity = { name: "Notebook", data: "notes" };

/** Opens the notebook's local data, which syncs once the user signs in and unlocks it. */
export function openNotebook(): Promise<NotebookStarling> {
  return openStarling({ name: "notebook", collections });
}
