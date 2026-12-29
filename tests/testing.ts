import { createStarlingClient } from "@byearlybird/starling-client";
import { memoryWorker } from "@byearlybird/starling-client/worker/memory";
import { memory, open } from "@byearlybird/starling-db";
import type { NotAsync, Query } from "@byearlybird/starling-db";
import { DayKeySchema } from "../src/utils/date";
import type { DayKey } from "../src/utils/date";
import { databases } from "../src/db";
import type { NotebookDb } from "../src/db";
import { recordsIn } from "../src/libs/collections";
import type { RecordOf } from "../src/libs/collections";
import type { CollectionName, NotebookSchema, NotebookTx } from "../src/records";
import type { Entry, EntryID } from "../src/libs/entries/entry-schema";

const { insert, rows } = recordsIn<NotebookSchema>();

/** A device of its own, with its files in memory. */
export function createTestClient() {
  const saved = new Map<string, string>();
  return createStarlingClient(databases, {
    url: "https://starling.test",
    worker: () => memoryWorker(databases),
    open: { home: () => "home", notebook: (id: string) => id },
    storage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => void saved.set(key, value),
    },
  });
}

export const dayKey = (value: string): DayKey => DayKeySchema.parse(value);

export type TestNotebook = {
  query<C extends CollectionName>(
    collection: C,
    query?: Query<NotebookSchema[C]>,
  ): Promise<RecordOf<NotebookSchema[C]>[]>;
  get<C extends CollectionName>(
    collection: C,
    id: string,
  ): Promise<RecordOf<NotebookSchema[C]> | undefined>;
  insert<C extends CollectionName>(
    collection: C,
    record: RecordOf<NotebookSchema[C]>,
  ): Promise<void>;
  update<C extends CollectionName>(
    collection: C,
    id: string,
    values: Partial<NotebookSchema[C]>,
  ): Promise<void>;
  delete(collection: CollectionName, id: string): Promise<void>;
  transaction<T>(run: (tx: NotebookTx) => NotAsync<T>): Promise<T>;
  close(): Promise<void>;
};

export async function openTestNotebook(): Promise<TestNotebook> {
  const db = await open<NotebookSchema>("test", { adapter: memory() });
  return {
    query: (collection, query) =>
      db.use((held) => held.transaction((tx) => rows(tx, collection, query))),
    get: async (collection, id) => {
      const found = await db.use((held) => ({ values: held.get(collection, id) }));
      return (
        found.values && ({ ...found.values, id } as RecordOf<NotebookSchema[typeof collection]>)
      );
    },
    insert: (collection, record) =>
      db.use((held) => held.transaction((tx) => insert(tx, collection, record))),
    update: (collection, id, values) => db.use((held) => held.update(collection, id, values)),
    delete: (collection, id) => db.use((held) => held.delete(collection, id)),
    transaction: async (run) => {
      const { result } = await db.use((held) => ({ result: held.transaction(run) }));
      return result;
    },
    close: () => db.close(),
  };
}

const { mutators } = databases.notebook;
type Mutators = typeof mutators;

/**
 * Arguments are copied as a message to the database's worker copies them, so one that can't cross
 * to it fails here too.
 */
export function notebookActions(space: TestNotebook): NotebookDb["mutate"] {
  const run = (name: keyof Mutators, args: unknown[]) =>
    space.transaction((tx) => {
      const mutator = mutators[name] as (tx: NotebookTx, ...args: unknown[]) => unknown;
      return mutator(tx, ...structuredClone(args));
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

export function nextEntryID(): EntryID {
  entriesMade += 1;
  return `00000000-0000-4000-8000-${String(entriesMade).padStart(12, "0")}`;
}

type Placement = Omit<Entry, "kind" | "text" | "status">;

export function placement(overrides: Partial<Placement> = {}): Placement {
  return {
    id: nextEntryID(),
    createdAt: "2026-09-01T10:00:00.000Z",
    date: dayKey("2026-09-01"),
    sortKey: "a0",
    parentId: null,
    pinned: false,
    collapsed: false,
    ...overrides,
  };
}

export async function insertAll(space: TestNotebook, entries: Entry[]): Promise<void> {
  await space.transaction((tx) => {
    for (const entry of entries) insert(tx, "entries", entry);
  });
}
