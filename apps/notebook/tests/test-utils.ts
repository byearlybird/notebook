import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { orThrow } from "@studio/utils";
import { collections } from "../src/db";
import type { NotebookSpace } from "../src/db";
import { parseEntryID } from "../src/entries/entry-schema";
import type { EntryID } from "../src/entries/entry-schema";

/** An entry ID for tests, parsed as the app parses one, so tests never cast. */
export const entryID = (value: string): EntryID => orThrow(parseEntryID(value), "Test entry ID");

/** A fresh notebook in memory that never syncs. */
export function openTestNotebook(): Promise<NotebookSpace> {
  return openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });
}
