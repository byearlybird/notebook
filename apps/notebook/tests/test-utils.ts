import { orThrow } from "@studio/utils";
import { parseEntryID, type EntryID } from "../src/entries/entry-schema.ts";

/** An entry ID for tests, parsed as the app parses one, so tests never cast. */
export const entryID = (value: string): EntryID => orThrow(parseEntryID(value), "Test entry ID");
