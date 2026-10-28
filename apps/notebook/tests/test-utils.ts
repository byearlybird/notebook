import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import type { TestSpace } from "@byearlybird/starling-client/testing";
import { orThrow, parseDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { collections } from "../src/db";
import type { NotebookSpace } from "../src/db";
import { parseEntryID } from "../src/entries/entry-schema";
import type { Entry, EntryID } from "../src/entries/entry-schema";

/** An entry ID for tests, parsed as the app parses one, so tests never cast. */
export const entryID = (value: string): EntryID => orThrow(parseEntryID(value), "Test entry ID");

/** A day key for tests, parsed as a backup's is. */
export const dayKey = (value: string): DayKey => orThrow(parseDayKey(value, "day"), "Test day key");

export type TestNotebook = TestSpace<typeof collections>;

/** A fresh notebook in memory that never syncs. */
export function openTestNotebook(): Promise<TestNotebook> {
  return openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });
}

let entriesMade = 0;

/** A fresh entry ID each call, in the order made, so a test's entries read back predictably. */
export function nextEntryID(): EntryID {
  entriesMade += 1;
  return entryID(`00000000-0000-4000-8000-${String(entriesMade).padStart(12, "0")}`);
}

/** Stores entries in one transaction, as rows already in the notebook. */
export async function insertAll(space: NotebookSpace, entries: Entry[]): Promise<void> {
  await space.transaction(async (tx) => {
    for (const row of entries) await tx.insert("entries", row);
  });
}
