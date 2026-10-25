import { parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

/** An entry's ID, made by the device that created the entry. */
export type EntryID = Branded<string, "EntryID">;

export const ENTRY_KINDS = ["note", "task", "mood"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
/** A cancelled task stays where it was filed, like a completed one, but marked as not to be done. */
export type TaskStatus = "incomplete" | "complete" | "cancelled";

/** Where an entry sits: its identity, filing and rank, apart from what it says. */
export type Placement = {
  readonly id: EntryID;
  readonly createdAt: string;
  /** The local day the entry is filed under. */
  readonly date: DayKey;
  readonly sortKey: string;
  readonly parentId: EntryID | null;
  /** Also listed under Pinned, whatever its day; only a root is pinned. */
  readonly pinned: boolean;
};

/** How an entry is shown, kept on the entry so it syncs. Only an entry with children folds. */
export type Display = {
  readonly collapsed: boolean;
};

/** The one entry shape shared by the app and its stored collection. */
export type Entry =
  | (Placement & Display & { readonly kind: "note"; readonly text: string; readonly status: null })
  | (Placement &
      Display & { readonly kind: "task"; readonly text: string; readonly status: TaskStatus })
  | (Placement & Display & { readonly kind: "mood"; readonly text: string; readonly status: null });

export function parseEntryID(value: unknown): Result<EntryID, ParseError> {
  return parseID<EntryID>(value, "entry ID");
}

export const newEntryID = (): EntryID => crypto.randomUUID() as EntryID;
