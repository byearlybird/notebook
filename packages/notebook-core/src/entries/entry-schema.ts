import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseID } from "@studio/utils";
import type { Branded, DayKey, ParseError, Result } from "@studio/utils";

/** An entry's ID, made by the device that created the entry. */
export type EntryID = Branded<string, "EntryID">;

/** Also called by the editor, which shows a new entry under its ID before it is stored. */
export const newEntryID = (): EntryID => crypto.randomUUID() as EntryID;

export const ENTRY_KINDS = ["note", "task", "mood"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
/** A cancelled task stays where it was filed, like a completed one, but marked as not to be done. */
export const TASK_STATUSES = ["incomplete", "complete", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Where an entry sits: its identity, filing and rank, apart from what it says. */
const placement = s.object({
  id: s.default(s.string<EntryID>(), newEntryID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  /** The local day the entry is filed under. */
  date: s.string<DayKey>(),
  sortKey: s.string(),
  /** A new entry starts at the top level of its day. */
  parentId: s.default(s.nullable(s.string<EntryID>()), () => null),
  /** Also listed under Pinned, whatever its day; only a root is pinned. */
  pinned: s.default(s.boolean(), () => false),
});
export type Placement = Infer<typeof placement>;

/** How an entry is shown, kept on the entry so it syncs. Only an entry with children folds. */
const display = s.object({ collapsed: s.default(s.boolean(), () => false) });
export type Display = Infer<typeof display>;

const common = {
  ...placement.fields,
  ...display.fields,
  text: s.default(s.string(), () => ""),
};

/** The one entry shape shared by the app and its stored collection; Starling checks every local write against it, and forms can too. */
export const entrySchema = s.union("kind", {
  note: s.object({ ...common, status: s.default(s.null(), () => null) }),
  task: s.object({
    ...common,
    status: s.default(s.enum(TASK_STATUSES), (): TaskStatus => "incomplete"),
  }),
  mood: s.object({ ...common, status: s.default(s.null(), () => null) }),
});
export type Entry = Infer<typeof entrySchema>;

export function parseEntryID(value: unknown): Result<EntryID, ParseError> {
  return parseID<EntryID>(value, "entry ID");
}
