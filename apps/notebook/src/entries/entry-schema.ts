import { Err, Ok, type Branded, type ParseError, type Result } from "@studio/utils";

/** An entry's ID, made by the device that created the entry. */
export type EntryID = Branded<string, "EntryID">;

export type EntryKind = "note" | "task" | "mood";
export type EntryPeriod = "day" | "week";
export type TaskStatus = "incomplete" | "complete";

/** Where an entry sits: its identity, filing and rank, apart from what it says. */
export type Placement = {
  readonly id: EntryID;
  readonly createdAt: string;
  /** The local day the entry is filed under, as a `localDayKey`; a week's entries use its first day. */
  readonly date: string;
  readonly period: EntryPeriod;
  readonly sortKey: string;
  readonly parentId: EntryID | null;
};

/**
 * How an entry is shown, kept on the entry so it syncs. Only a note with
 * children folds, but a task or mood keeps the flag, so converting it back to a
 * note folds it again.
 */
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
  return typeof value === "string" && value.length > 0 && value.length <= 128
    ? Ok(value as EntryID)
    : Err({ kind: "invalid", label: "entry ID" });
}

export const newEntryID = (): EntryID => crypto.randomUUID() as EntryID;
