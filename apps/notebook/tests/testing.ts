import { openInMemory } from "@starlingdb/core";
import type { NotAsync, Query } from "@starlingdb/core";
import { orThrow, parseDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { databases } from "../src/db";
import type { NotebookDb } from "../src/db";
import { insert, rows } from "../src/records";
import type { CollectionName, NotebookSchema, NotebookTx, Records } from "../src/records";
import { parseEntryID } from "../src/entries/entry-schema";
import type { Entry, EntryID } from "../src/entries/entry-schema";

/** An entry ID for tests, parsed as the app parses one, so tests never cast. */
export const entryID = (value: string): EntryID => orThrow(parseEntryID(value), "Test entry ID");

/** A day key for tests, parsed as a backup's is. */
export const dayKey = (value: string): DayKey => orThrow(parseDayKey(value, "day"), "Test day key");

/**
 * A notebook's database, with its records read and written directly, for a test to set rows up
 * and to look at what a mutator left. `transaction` takes what a mutator or a query takes.
 */
export type TestNotebook = {
  query<C extends CollectionName>(
    collection: C,
    query?: Query<NotebookSchema[C]>,
  ): Promise<Records[C][]>;
  get<C extends CollectionName>(
    collection: C,
    id: Records[C]["id"],
  ): Promise<Records[C] | undefined>;
  insert<C extends CollectionName>(collection: C, record: Records[C]): Promise<void>;
  update<C extends CollectionName>(
    collection: C,
    id: Records[C]["id"],
    values: Partial<NotebookSchema[C]>,
  ): Promise<void>;
  delete(collection: CollectionName, id: string): Promise<void>;
  transaction<T>(run: (tx: NotebookTx) => NotAsync<T>): Promise<T>;
  close(): Promise<void>;
};

/** A fresh notebook in memory that never syncs. */
export async function openTestNotebook(): Promise<TestNotebook> {
  const db = await openInMemory<NotebookSchema>({ device: "test" });
  return {
    query: (collection, query) => db.transaction((tx) => rows(tx, collection, query)),
    get: async (collection, id) => {
      const values = await db.get(collection, id);
      return values && ({ ...values, id } as Records[typeof collection]);
    },
    insert: (collection, record) => db.transaction((tx) => insert(tx, collection, record)),
    update: (collection, id, values) => db.update(collection, id, values),
    delete: (collection, id) => db.delete(collection, id),
    transaction: (run) => db.transaction(run),
    close: () => db.close(),
  };
}

const { mutators } = databases.notebook;
type Mutators = typeof mutators;

/**
 * The notebook's mutators as the page calls them, each one transaction on space. Arguments are
 * copied as a message to the database's worker copies them, so one that can't cross to it
 * fails here too.
 */
export function notebookActions(space: TestNotebook): NotebookDb["mutate"] {
  const run = (name: keyof Mutators, args: unknown[]) =>
    space.transaction((tx) => {
      const mutator = mutators[name] as (tx: NotebookTx, ...args: unknown[]) => unknown;
      return mutator(tx, ...structuredClone(args)) as NotAsync<unknown>;
    });
  const calls = Object.fromEntries(
    Object.keys(mutators).map((name) => [
      name,
      (...args: unknown[]) => run(name as keyof Mutators, args),
    ]),
  );
  return calls as NotebookDb["mutate"];
}

let entriesMade = 0;

/** A fresh entry ID each call, in the order made, so a test's entries read back predictably. */
export function nextEntryID(): EntryID {
  entriesMade += 1;
  return entryID(`00000000-0000-4000-8000-${String(entriesMade).padStart(12, "0")}`);
}

/** Stores entries in one transaction, as rows already in the notebook. */
export async function insertAll(space: TestNotebook, entries: Entry[]): Promise<void> {
  await space.transaction((tx) => {
    for (const entry of entries) insert(tx, "entries", entry);
  });
}
