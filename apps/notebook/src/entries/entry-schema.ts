import { parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

export type EntryID = Branded<string, "EntryID">;

export const newEntryID = (): EntryID => crypto.randomUUID() as EntryID;

export const ENTRY_KINDS = ["note", "task"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
export const TASK_STATUSES = ["incomplete", "complete"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type Placement = {
  id: EntryID;
  createdAt: string;
  date: DayKey;
  sortKey: string;
  parentId: EntryID | null;
  pinned: boolean;
};

export type Display = { collapsed: boolean };

type Common = Placement & Display & { text: string };

export type Entry =
  | (Common & { kind: "note"; status: null })
  | (Common & { kind: "task"; status: TaskStatus });

export function parseEntryID(value: unknown): Result<EntryID, ParseError> {
  return parseID<EntryID>(value, "entry ID");
}
