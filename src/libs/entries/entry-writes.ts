import type { Tx } from "@byearlybird/starling-db";
import { absurd } from "../../utils/result";
import type { Actions } from "../actions";
import { entryMutators } from "./entry-actions";
import type { MoveTarget, SplitPart } from "./entry-actions";
import { applyChanges, recordChanges } from "./entry-changes";
import type { EntryChange } from "./entry-changes";
import type { Content, ContentEdit, SiblingPosition } from "./entry-model";
import type { EntryCollections, EntryID, TaskStatus } from "./entry-schema";
import type { SplitText } from "./entry-paste";
import type { RichText } from "./rich-text";

type EntryTx = Tx<EntryCollections>;

export type PlacementWrite =
  | { kind: "move"; entryId: EntryID; target: MoveTarget; orderedIds: EntryID[] }
  | { kind: "reorder"; id: EntryID; direction: 1 | -1 }
  | { kind: "indent"; id: EntryID }
  | { kind: "outdent"; id: EntryID }
  | { kind: "setCollapsed"; id: EntryID; collapsed: boolean };

export type ContentChange = Extract<ContentEdit, { kind: "setKind" | "setStatus" }>;

export type EntryWrite =
  | PlacementWrite
  | {
      kind: "create";
      id: EntryID;
      date: Date;
      content: Content;
      parentId: EntryID | null;
      position: SiblingPosition;
    }
  /**
   * `change` applies to the content as stored at the time, so neither overwrites a field it doesn't
   * name.
   */
  | { kind: "update"; id: EntryID; text: RichText | null; change: ContentChange | null }
  | { kind: "split"; id: EntryID; keep: SplitText; parts: SplitPart[] }
  | { kind: "merge"; id: EntryID; intoId: EntryID; text: RichText }
  | { kind: "mergeNext"; id: EntryID; nextId: EntryID; text: RichText }
  | { kind: "deleteEmpty"; id: EntryID }
  | { kind: "setPinned"; ids: EntryID[]; pinned: boolean }
  | { kind: "setStatuses"; ids: EntryID[]; status: TaskStatus }
  | { kind: "nest"; ids: EntryID[]; direction: "in" | "out" }
  | { kind: "moveToDay"; ids: EntryID[]; date: Date }
  | { kind: "deleteEntries"; ids: EntryID[] };

function runWrite(tx: EntryTx, write: EntryWrite): unknown {
  switch (write.kind) {
    case "create":
      return entryMutators.createEntry(tx, write);
    case "update": {
      const { id, text, change } = write;
      const edits: ContentEdit[] = [];
      if (text !== null) edits.push({ kind: "setText", ...text });
      if (change) edits.push(change);
      return entryMutators.updateEntry(tx, id, edits);
    }
    case "split":
      return entryMutators.splitEntry(tx, write.id, write.keep, write.parts);
    case "merge":
      return entryMutators.mergeEntry(tx, write.id, write.intoId, write.text);
    case "mergeNext":
      return entryMutators.mergeNextEntry(tx, write.id, write.nextId, write.text);
    case "deleteEmpty":
      return entryMutators.deleteEmptyEntry(tx, write.id);
    case "deleteEntries":
      return entryMutators.deleteEntries(tx, write.ids);
    case "moveToDay":
      return entryMutators.moveEntriesToDay(tx, write.ids, write.date);
    case "move":
      return entryMutators.moveEntry(tx, write.entryId, write.target, write.orderedIds);
    case "reorder":
      return entryMutators.reorderEntry(tx, write.id, write.direction);
    case "indent":
      return entryMutators.indentEntry(tx, write.id);
    case "outdent":
      return entryMutators.outdentEntry(tx, write.id);
    case "setCollapsed":
      return entryMutators.setCollapsed(tx, write.id, write.collapsed);
    case "setPinned":
      return entryMutators.setPinned(tx, write.ids, write.pinned);
    case "setStatuses":
      return entryMutators.setStatuses(tx, write.ids, write.status);
    case "nest":
      return entryMutators.nestEntries(tx, write.ids, write.direction);
    default:
      return absurd(write);
  }
}

/** The editor's writes, which return what they changed so that it can be undone. */
export const entryWriteMutators = {
  writeEntries: (tx: EntryTx, write: EntryWrite): EntryChange[] =>
    recordChanges(tx, (recorded) => runWrite(recorded, write)),

  applyEntryChanges: (tx: EntryTx, changes: readonly EntryChange[]): EntryChange[] =>
    recordChanges(tx, (recorded) => applyChanges(recorded, changes)),
};

export type EntryWriteActions = Actions<typeof entryWriteMutators>;
