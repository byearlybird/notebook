import { absurd, localDayFromKey, localDayKey } from "@studio/utils";
import type { EntryActions, MoveTarget, SplitKeep, SplitPart } from "../entries/entry-actions";
import { compareEntries, contentOfKind, edited } from "../entries/entry-model";
import type { Content, ContentEdit, SiblingPosition } from "../entries/entry-model";
import type { Entry, EntryID, EntryKind, TaskStatus } from "../entries/entry-schema";
import type { UnsavedEntry, UnsavedMove } from "../entries/unsaved-entries";
import type { SplitRow } from "./entry-paste";
import {
  canDelete,
  canFold,
  canLift,
  canNest,
  canPin,
  isLeaf,
  neighbour,
  rowsBetween,
} from "./visible-rows";
import type { VisibleRow } from "./visible-rows";

/**
 * A `column` is for a caret arriving from another row: only the row can turn leftPx into an offset,
 * once its text is laid out.
 */
export type Caret =
  | { kind: "range"; start: number; end: number }
  | { kind: "column"; leftPx: number; line: "first" | "last" };

function caretAt(offset: number): Caret {
  return { kind: "range", start: offset, end: offset };
}

/**
 * An edited row carries only its text. Its kind, status and placement stay with the stored row, so
 * a change made to them elsewhere shows while the row is open and isn't written back over.
 */
export type EditorState =
  | { mode: "idle" }
  | { mode: "editing"; id: EntryID; text: string; caret: Caret }
  | { mode: "selecting"; anchorId: EntryID; headId: EntryID };

export type Editing = Extract<EditorState, { mode: "editing" }>;

export const IDLE: EditorState = { mode: "idle" };

type PlacementWrite =
  | { kind: "move"; entryId: EntryID; target: MoveTarget; orderedIds: EntryID[] }
  | { kind: "indent"; id: EntryID }
  | { kind: "outdent"; id: EntryID }
  | { kind: "setCollapsed"; id: EntryID; collapsed: boolean }
  | { kind: "setPinned"; id: EntryID; pinned: boolean }
  | { kind: "moveToDay"; id: EntryID; date: Date };

type ContentChange = Extract<ContentEdit, { kind: "setKind" | "setStatus" }>;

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
  | { kind: "update"; id: EntryID; text: string | null; change: ContentChange | null }
  | { kind: "split"; id: EntryID; keep: SplitKeep; parts: SplitPart[] }
  | { kind: "merge"; id: EntryID; intoId: EntryID; text: string }
  | { kind: "mergeNext"; id: EntryID; nextId: EntryID; text: string }
  | { kind: "deleteEmpty"; id: EntryID }
  | { kind: "deleteEntry"; id: EntryID }
  | { kind: "deleteEntries"; ids: EntryID[] };

export type EntryCommand =
  | PlacementWrite
  | { kind: "open"; id: EntryID; caret: Caret }
  | { kind: "type"; text: string }
  | { kind: "retype"; text: string; caretOffset: number }
  | { kind: "keepCaret"; id: EntryID; caretOffset: number }
  | { kind: "commit" }
  /** A blur can arrive after editing has moved on, and then closes nothing. */
  | { kind: "blur"; id: EntryID }
  | {
      kind: "add";
      date: Date;
      parentId: EntryID | null;
      entryKind: EntryKind;
      position: SiblingPosition;
    }
  | { kind: "addBeside"; id: EntryID; side: "above" | "below" }
  /** Files the event's title at the end of the day, with an empty note under it to write in. */
  | { kind: "addEventNote"; date: Date; title: string }
  | {
      kind: "split";
      id: EntryID;
      keepText: string;
      keepTask: TaskStatus | null;
      rows: SplitRow[];
      caretOffset: number;
    }
  | { kind: "mergePrevious"; id: EntryID }
  | { kind: "mergeNext"; id: EntryID }
  | { kind: "step"; id: EntryID; direction: 1 | -1; leftPx: number }
  | { kind: "stepOver"; id: EntryID; direction: 1 | -1 }
  | { kind: "setKind"; id: EntryID; entryKind: EntryKind }
  | { kind: "setStatus"; id: EntryID; status: TaskStatus }
  | { kind: "delete"; id: EntryID }
  | { kind: "selectFrom"; id: EntryID; toward: -1 | 0 | 1 }
  | { kind: "selectDay" }
  | { kind: "moveSelection"; direction: 1 | -1; extend: boolean }
  | { kind: "openSelected" }
  | { kind: "clearSelection" }
  | { kind: "deleteSelected" }
  | { kind: "nestSelected"; direction: "in" | "out" };

export type Effect =
  | { kind: "saveTextSoon"; id: EntryID; text: string }
  | { kind: "cancelPendingSave" }
  | { kind: "flushPendingSave" }
  /** `shown` is laid over the stored rows until the write reads back. */
  | { kind: "write"; write: EntryWrite; shown: UnsavedEntry[] }
  | { kind: "move"; write: "indent" | "outdent"; shown: UnsavedMove }
  | { kind: "discardUnsaved"; id: EntryID };

export type EditorContext = {
  newId: () => EntryID;
  entries: ReadonlyMap<EntryID, Entry>;
  rows: readonly VisibleRow[];
};

type Step = { state: EditorState; effects: Effect[] };

export function selectedIds(state: EditorState, rows: readonly VisibleRow[]): EntryID[] {
  if (state.mode !== "selecting") return [];
  return rowsBetween(rows, state.anchorId, state.headId).map((row) => row.id);
}

function write(entryWrite: EntryWrite, shown: UnsavedEntry[] = []): Effect {
  return { kind: "write", write: entryWrite, shown };
}

function siblingAbove(entries: ReadonlyMap<EntryID, Entry>, entry: Entry): Entry | undefined {
  const siblings = [...entries.values()]
    .filter((other) => other.parentId === entry.parentId && other.date === entry.date)
    .sort(compareEntries);
  return siblings[siblings.indexOf(entry) - 1];
}

function nestedPlace(entries: ReadonlyMap<EntryID, Entry>, entry: Entry): UnsavedMove | undefined {
  const above = siblingAbove(entries, entry);
  return above && { id: entry.id, parentId: above.id, position: { kind: "end" } };
}

function liftedPlace(entries: ReadonlyMap<EntryID, Entry>, entry: Entry): UnsavedMove | undefined {
  const parent = entry.parentId === null ? undefined : entries.get(entry.parentId);
  return (
    parent && {
      id: entry.id,
      parentId: parent.parentId,
      position: { kind: "after", entryId: parent.id },
    }
  );
}

function commit(state: EditorState): Step {
  if (state.mode !== "editing") return { state: IDLE, effects: [] };
  const { id } = state;
  const text = state.text.trim();
  if (!text) {
    return {
      state: IDLE,
      effects: [
        { kind: "cancelPendingSave" },
        { kind: "discardUnsaved", id },
        write({ kind: "deleteEmpty", id }),
      ],
    };
  }
  return {
    state: IDLE,
    effects: [
      { kind: "cancelPendingSave" },
      write({ kind: "update", id, text, change: null }, [{ kind: "text", id, text }]),
    ],
  };
}

function open(state: EditorState, entry: Entry, caret: Caret): Step {
  return {
    state: { mode: "editing", id: entry.id, text: entry.text, caret },
    effects: commit(state).effects,
  };
}

function add(
  state: EditorState,
  context: EditorContext,
  date: Date,
  parentId: EntryID | null,
  entryKind: EntryKind,
  position: SiblingPosition,
): Step {
  const id = context.newId();
  return {
    state: { mode: "editing", id, text: "", caret: caretAt(0) },
    effects: [
      ...commit(state).effects,
      create(id, date, contentOfKind(entryKind, ""), parentId, position),
    ],
  };
}

function create(
  id: EntryID,
  date: Date,
  content: Content,
  parentId: EntryID | null,
  position: SiblingPosition,
): Effect {
  const filing = { date: localDayKey(date), parentId, position };
  return write({ kind: "create", id, date, content, parentId, position }, [
    { kind: "content", id, content, filing },
  ]);
}

function addEventNote(state: EditorState, context: EditorContext, date: Date, title: string): Step {
  const eventId = context.newId();
  const noteId = context.newId();
  const end: SiblingPosition = { kind: "end" };
  return {
    state: { mode: "editing", id: noteId, text: "", caret: caretAt(0) },
    effects: [
      ...commit(state).effects,
      create(eventId, date, contentOfKind("note", title), null, end),
      create(noteId, date, contentOfKind("note", ""), eventId, end),
    ],
  };
}

/**
 * The edited entry's text as typed rides along, so the change can't undo what was typed since the
 * last save.
 */
function changeContent(state: EditorState, entry: Entry, change: ContentChange): Step {
  const { id } = entry;
  if (state.mode !== "editing" || state.id !== id) {
    return {
      state,
      effects: [
        write({ kind: "update", id, text: null, change }, [
          { kind: "content", id, content: edited(entry, change) },
        ]),
      ],
    };
  }
  const { text } = state;
  return {
    state,
    effects: [
      { kind: "cancelPendingSave" },
      write({ kind: "update", id, text, change }, [
        { kind: "content", id, content: edited({ ...entry, text }, change) },
      ]),
    ],
  };
}

function rowContent(row: { text: string; task: TaskStatus | null }, entry: Entry): Content {
  return row.task === null
    ? contentOfKind(entry.kind, row.text)
    : { kind: "task", text: row.text, status: row.task };
}

function split(
  state: Editing,
  context: EditorContext,
  entry: Entry,
  keep: SplitKeep,
  rows: SplitRow[],
  caretOffset: number,
): Step {
  const { date } = entry;
  const kept = rowContent(keep, entry);
  const shown: UnsavedEntry[] = [
    keep.task === null
      ? { kind: "text", id: entry.id, text: keep.text }
      : { kind: "content", id: entry.id, content: kept },
  ];
  const parts: SplitPart[] = [];
  // The latest row at each depth, the entry itself standing at depth 0 until a sibling follows it.
  let lineage = [entry.id];
  const lastUnder = new Map<EntryID | null, EntryID>([[entry.parentId, entry.id]]);
  for (const row of rows) {
    const id = context.newId();
    const depth = Math.min(row.depth, lineage.length);
    const nestedUnder = depth === 0 ? null : lineage[depth - 1]!;
    const parentId = nestedUnder ?? entry.parentId;
    const before = lastUnder.get(parentId);
    const position: SiblingPosition = before
      ? { kind: "after", entryId: before }
      : { kind: "start" };
    const content = rowContent(row, entry);
    parts.push({ id, content, parentId: nestedUnder });
    shown.push({ kind: "content", id, content, filing: { date, parentId, position } });
    lastUnder.set(parentId, id);
    lineage = [...lineage.slice(0, depth), id];
  }
  const last = parts.at(-1);
  if (!last) return { state, effects: [] };
  return {
    state: { mode: "editing", id: last.id, text: last.content.text, caret: caretAt(caretOffset) },
    effects: [
      // A pending save still holds the whole text, which would undo the cut.
      { kind: "cancelPendingSave" },
      write({ kind: "split", id: entry.id, keep, parts }, shown),
    ],
  };
}

function outermost(context: EditorContext, ids: EntryID[]): VisibleRow[] {
  const selected = new Set(ids);
  return context.rows.filter((row) => {
    const parentId = context.entries.get(row.id)?.parentId ?? null;
    return selected.has(row.id) && (parentId === null || !selected.has(parentId));
  });
}

/**
 * Pure: `useEntryEditor` holds the state and carries the effects out. A command that changes
 * nothing returns the state it was given.
 */
export function applyCommand(
  state: EditorState,
  command: EntryCommand,
  context: EditorContext,
): Step {
  const unchanged: Step = { state, effects: [] };
  const { entries, rows } = context;
  const editingOf = (id: EntryID): Editing | null =>
    state.mode === "editing" && state.id === id ? state : null;
  const rowOf = (id: EntryID) => rows.find((row) => row.id === id);

  switch (command.kind) {
    case "open": {
      const entry = entries.get(command.id);
      return entry ? open(state, entry, command.caret) : unchanged;
    }
    case "type": {
      if (state.mode !== "editing") return unchanged;
      const { text } = command;
      return {
        state: { ...state, text },
        effects: [{ kind: "saveTextSoon", id: state.id, text }],
      };
    }
    case "retype": {
      if (state.mode !== "editing") return unchanged;
      const { text } = command;
      return {
        state: { ...state, text, caret: caretAt(command.caretOffset) },
        effects: [{ kind: "saveTextSoon", id: state.id, text }],
      };
    }
    case "keepCaret": {
      const editing = editingOf(command.id);
      if (!editing) return unchanged;
      return { state: { ...editing, caret: caretAt(command.caretOffset) }, effects: [] };
    }
    case "commit":
      return state.mode === "idle" ? unchanged : commit(state);
    case "blur":
      return editingOf(command.id) ? commit(state) : unchanged;
    case "add": {
      const { date, parentId, entryKind, position } = command;
      return add(state, context, date, parentId, entryKind, position);
    }
    case "addEventNote":
      return addEventNote(state, context, command.date, command.title);
    case "addBeside": {
      const entry = entries.get(command.id);
      if (!entry) return unchanged;
      const above = command.side === "above" ? siblingAbove(entries, entry) : entry;
      const position: SiblingPosition = above
        ? { kind: "after", entryId: above.id }
        : { kind: "start" };
      return add(state, context, localDayFromKey(entry.date), entry.parentId, entry.kind, position);
    }
    case "split": {
      const entry = entries.get(command.id);
      const editing = editingOf(command.id);
      if (!entry || !editing) return unchanged;
      const keep = { text: command.keepText, task: command.keepTask };
      return split(editing, context, entry, keep, command.rows, command.caretOffset);
    }
    case "mergePrevious": {
      const editing = editingOf(command.id);
      const above = neighbour(rows, command.id, -1, "day");
      const into = above && entries.get(above.id);
      const row = rowOf(command.id);
      if (!editing || !into || !row || !isLeaf(row)) return unchanged;
      const { id, text } = editing;
      const joined = into.text + text;
      return {
        state: { mode: "editing", id: into.id, text: joined, caret: caretAt(into.text.length) },
        effects: [
          { kind: "cancelPendingSave" },
          // The merged row may not read back as stored yet, so the row standing in for it goes now.
          { kind: "discardUnsaved", id },
          write({ kind: "merge", id, intoId: into.id, text }, [
            { kind: "text", id: into.id, text: joined },
          ]),
        ],
      };
    }
    case "mergeNext": {
      const editing = editingOf(command.id);
      const below = neighbour(rows, command.id, 1, "day");
      const next = below && entries.get(below.id);
      if (!editing || !below || !next || !isLeaf(below)) return unchanged;
      const { id, text } = editing;
      const joined = text + next.text;
      return {
        state: { ...editing, text: joined, caret: caretAt(text.length) },
        effects: [
          { kind: "cancelPendingSave" },
          { kind: "discardUnsaved", id: next.id },
          write({ kind: "mergeNext", id, nextId: next.id, text }, [
            { kind: "text", id, text: joined },
          ]),
        ],
      };
    }
    case "step": {
      const target = neighbour(rows, command.id, command.direction, "page");
      const entry = target && entries.get(target.id);
      if (!editingOf(command.id) || !entry) return unchanged;
      const line = command.direction === -1 ? "last" : "first";
      return open(state, entry, { kind: "column", leftPx: command.leftPx, line });
    }
    case "stepOver": {
      const target = neighbour(rows, command.id, command.direction, "page");
      const entry = target && entries.get(target.id);
      if (!editingOf(command.id) || !entry) return unchanged;
      return open(state, entry, caretAt(command.direction === -1 ? entry.text.length : 0));
    }
    case "setKind": {
      const entry = entries.get(command.id);
      const editing = editingOf(command.id);
      if (!editing || !entry) return unchanged;
      return changeContent(editing, entry, { kind: "setKind", entryKind: command.entryKind });
    }
    case "setStatus": {
      const entry = entries.get(command.id);
      if (!entry) return unchanged;
      return changeContent(state, entry, { kind: "setStatus", status: command.status });
    }
    case "delete": {
      const row = rowOf(command.id);
      if (!editingOf(command.id) || (row && !canDelete(row))) return unchanged;
      const { id } = command;
      return {
        state: IDLE,
        effects: [
          // Flushed rather than cancelled: if the delete is refused, the text as typed stays.
          { kind: "flushPendingSave" },
          { kind: "discardUnsaved", id },
          write({ kind: "deleteEntry", id }),
        ],
      };
    }
    case "selectFrom": {
      const editing = editingOf(command.id);
      if (!editing) return unchanged;
      const blank = editing.text.trim() === "";
      const other =
        command.toward === 0 ? undefined : neighbour(rows, command.id, command.toward, "page")?.id;
      const anchorId = blank ? other : command.id;
      const headId = other ?? anchorId;
      if (anchorId === undefined || headId === undefined) {
        return command.toward === 0 ? commit(state) : unchanged;
      }
      return { state: { mode: "selecting", anchorId, headId }, effects: commit(state).effects };
    }
    case "selectDay": {
      if (state.mode === "idle") return unchanged;
      const row = rowOf(state.mode === "editing" ? state.id : state.headId);
      if (!row) return unchanged;
      const blank = state.mode === "editing" && state.text.trim() === "";
      const day = rows.filter(
        (other) => other.dayKey === row.dayKey && !(blank && other.id === row.id),
      );
      const first = day[0];
      const last = day.at(-1);
      if (!first || !last) return unchanged;
      return {
        state: { mode: "selecting", anchorId: first.id, headId: last.id },
        effects: commit(state).effects,
      };
    }
    case "moveSelection": {
      if (state.mode !== "selecting") return unchanged;
      if (!rowOf(state.headId)) return { state: IDLE, effects: [] };
      const target = neighbour(rows, state.headId, command.direction, "page");
      if (!target) return unchanged;
      const keepsAnchor = command.extend && rowOf(state.anchorId) !== undefined;
      return {
        state: {
          mode: "selecting",
          anchorId: keepsAnchor ? state.anchorId : target.id,
          headId: target.id,
        },
        effects: [],
      };
    }
    case "openSelected": {
      if (state.mode !== "selecting") return unchanged;
      const entry = entries.get(state.headId);
      return entry ? open(state, entry, caretAt(entry.text.length)) : { state: IDLE, effects: [] };
    }
    case "clearSelection":
      return state.mode === "selecting" ? { state: IDLE, effects: [] } : unchanged;
    case "deleteSelected": {
      if (state.mode !== "selecting") return unchanged;
      const ids = selectedIds(state, rows);
      return {
        state: IDLE,
        effects: [
          ...ids.map((id): Effect => ({ kind: "discardUnsaved", id })),
          write({ kind: "deleteEntries", ids }),
        ],
      };
    }
    case "nestSelected": {
      const moving = outermost(context, selectedIds(state, rows));
      const nesting = command.direction === "in";
      // All of them or none: moving some would pull the selection apart.
      const canMove = nesting ? moving.every(canNest) : moving.every(canLift);
      if (moving.length === 0 || !canMove) return unchanged;
      const kind = nesting ? "indent" : "outdent";
      // Each row lifted out lands right after its parent, so the last goes first to keep their order.
      const ordered = nesting ? moving : moving.toReversed();
      // Written without the place each is shown in meanwhile, which is worked
      // out from rows as they were before the others moved.
      return { state, effects: ordered.map((row) => write({ kind, id: row.id })) };
    }
    case "indent":
    case "outdent": {
      const entry = entries.get(command.id);
      const row = rowOf(command.id);
      // A row on the page that can't move stays, as its toolbar button says; one off it is left to the write.
      if (command.kind === "indent" && row && !canNest(row)) return unchanged;
      if (command.kind === "outdent" && row && !canLift(row)) return unchanged;
      const place = command.kind === "indent" ? nestedPlace : liftedPlace;
      const shown = entry && place(entries, entry);
      if (!shown) return { state, effects: [write(command)] };
      return { state, effects: [{ kind: "move", write: command.kind, shown }] };
    }
    case "setCollapsed": {
      const entry = entries.get(command.id);
      const row = rowOf(command.id);
      if (row && !canFold(row)) return unchanged;
      if (entry && entry.collapsed === command.collapsed) return unchanged;
      return { state, effects: [write(command)] };
    }
    case "setPinned": {
      const row = rowOf(command.id);
      if (row && !canPin(row)) return unchanged;
      return { state, effects: [write(command)] };
    }
    case "move":
    case "moveToDay":
      return { state, effects: [write(command)] };
    default:
      return absurd(command);
  }
}

export function runWrite(actions: EntryActions, entryWrite: EntryWrite): Promise<unknown> {
  switch (entryWrite.kind) {
    case "create":
      return actions.createEntry(entryWrite);
    case "update": {
      const { text, change } = entryWrite;
      const edits: ContentEdit[] = [];
      if (text !== null) edits.push({ kind: "setText", text });
      if (change) edits.push(change);
      return actions.updateEntry(entryWrite.id, edits);
    }
    case "split": {
      const { id, keep, parts } = entryWrite;
      return actions.splitEntry(id, keep, parts);
    }
    case "merge":
      return actions.mergeEntry(entryWrite.id, entryWrite.intoId, entryWrite.text);
    case "mergeNext":
      return actions.mergeNextEntry(entryWrite.id, entryWrite.nextId, entryWrite.text);
    case "deleteEmpty":
      return actions.deleteEmptyEntry(entryWrite.id);
    case "deleteEntry":
      return actions.deleteEntry(entryWrite.id);
    case "deleteEntries":
      return actions.deleteEntries(entryWrite.ids);
    case "moveToDay":
      return actions.moveEntryToDay(entryWrite.id, entryWrite.date);
    case "move":
      return actions.moveEntry(entryWrite.entryId, entryWrite.target, entryWrite.orderedIds);
    case "indent":
      return actions.indentEntry(entryWrite.id);
    case "outdent":
      return actions.outdentEntry(entryWrite.id);
    case "setCollapsed":
      return actions.setCollapsed(entryWrite.id, entryWrite.collapsed);
    case "setPinned":
      return actions.setPinned(entryWrite.id, entryWrite.pinned);
    default:
      return absurd(entryWrite);
  }
}
