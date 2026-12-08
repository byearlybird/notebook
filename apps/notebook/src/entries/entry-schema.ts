import { parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

/** An entry's ID, made by the device that created the entry. */
export type EntryID = Branded<string, "EntryID">;

/** Also called by the editor, which shows a new entry under its ID before it is stored. */
export const newEntryID = (): EntryID => crypto.randomUUID() as EntryID;

export const ENTRY_KINDS = ["note", "task"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
/** A cancelled task stays where it was filed, like a completed one, but marked as not to be done. */
export const TASK_STATUSES = ["incomplete", "complete", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Where an entry sits: its identity, filing and rank, apart from what it says. */
export type Placement = {
  id: EntryID;
  createdAt: string;
  /** The local day the entry is filed under. */
  date: DayKey;
  sortKey: string;
  /** Null at the top level of its day. */
  parentId: EntryID | null;
  /** Also listed under Pinned, whatever its day; only a root is pinned. */
  pinned: boolean;
};

/** How an entry is shown, kept on the entry so it syncs. Only an entry with children folds. */
export type Display = { collapsed: boolean };

type Common = Placement & Display & { text: string };

/**
 * The one entry shape shared by the app and its stored collection. StarlingDB checks no record
 * against it: every entry is made by `makeEntry` (`entry-actions.ts`) or parsed from a backup.
 */
export type Entry =
  | (Common & { kind: "note"; status: null })
  | (Common & { kind: "task"; status: TaskStatus });

export function parseEntryID(value: unknown): Result<EntryID, ParseError> {
  return parseID<EntryID>(value, "entry ID");
}
