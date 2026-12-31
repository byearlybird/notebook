import { absurd } from "../../utils/result";
import { localDayFromKey, localDayKey } from "../../utils/date";
import type { DayKey } from "../../utils/date";
import type { SplitPart } from "./entry-actions";
import type { EntryChange, EntryFields } from "./entry-changes";
import { contentOfKind, edited, tickedStatus } from "./entry-model";
import type { Content, SiblingPosition } from "./entry-model";
import { indentedPlace, outdentedPlace, siblingAbove } from "./entry-nesting";
import type { EntryReader } from "./entry-nesting";
import type { Entry, EntryID, EntryKind, TaskStatus } from "./entry-schema";
import type { UnsavedEntry, UnsavedMove } from "./entry-unsaved";
import type { SplitRow, SplitText } from "./entry-paste";
import type { ContentChange, EntryWrite, PlacementWrite } from "./entry-writes";
import { joinText, NO_TEXT, restyledRange, sameText, textOf, trimText } from "./rich-text";
import type { RichText } from "./rich-text";
import { canFold, canLift, canNest, canPin, isLeaf, neighbour, rowsBetween } from "./visible-rows";
import type { VisibleRow } from "./visible-rows";

type CaretRange = { kind: "range"; start: number; end: number };

/**
 * A `column` is for a caret arriving from another row: only the row can turn leftPx into an offset,
 * once its text is laid out.
 */
export type Caret = CaretRange | { kind: "column"; leftPx: number; line: "first" | "last" };

function caretAt(offset: number): Caret {
  return { kind: "range", start: offset, end: offset };
}

/**
 * An edited row carries only its text. Its kind, status and placement stay with the stored row, so
 * a change made to them elsewhere shows while the row is open and isn't written back over. Its text
 * and caret are what the row holds at every moment, so a row mounted anew picks up where it was.
 */
export type EditorState =
  | { mode: "idle" }
  /** Idle, having just deleted rows, which can be undone until something else is done. */
  | { mode: "deleted"; count: number }
  | ({ mode: "editing"; id: EntryID; caret: Caret } & RichText)
  /**
   * `ids` always holds everything under a row it holds, so what happens to a row happens to its
   * children too. The arrows and a Shift-click select from `anchorId` to `headId`.
   */
  | {
      mode: "selecting";
      ids: ReadonlySet<EntryID>;
      anchorId: EntryID;
      headId: EntryID;
      prompt: SelectionPrompt | null;
    };

/** Asks for the day to move the selected rows to. Cancelling leads back to `cancelsTo`. */
export type SelectionPrompt = { cancelsTo: "typing" | "selection" };

export type Editing = Extract<EditorState, { mode: "editing" }>;

export const IDLE = { mode: "idle" } as const satisfies EditorState;

/** What the open row's text field says has happened in it. */
type FieldReport =
  | ({ kind: "type"; id: EntryID; caret: CaretRange } & RichText)
  | { kind: "moveCaret"; id: EntryID; caret: CaretRange }
  | { kind: "blur"; id: EntryID };

export type EntryCommand =
  | PlacementWrite
  | FieldReport
  | { kind: "open"; id: EntryID; caret: Caret }
  | { kind: "commit" }
  /** An empty note at the end of the day. */
  | { kind: "add"; date: Date }
  /**
   * Adds a note unless a blank one is open there, or only leaves the selection, so ending one never
   * adds a stray note.
   */
  | { kind: "pressBlank"; date: Date }
  | { kind: "addBeside"; id: EntryID; side: "above" | "below" }
  /** Files the event's title at the end of the day, with an empty note under it to write in. */
  | { kind: "addEventNote"; date: Date; title: string }
  | {
      kind: "split";
      id: EntryID;
      keep: SplitText;
      rows: SplitRow[];
      caretOffset: number;
    }
  | { kind: "mergePrevious"; id: EntryID }
  | { kind: "mergeNext"; id: EntryID }
  | { kind: "step"; id: EntryID; direction: 1 | -1; leftPx: number }
  | { kind: "stepOver"; id: EntryID; direction: 1 | -1 }
  | { kind: "setKind"; id: EntryID; entryKind: EntryKind }
  | { kind: "toggleStatus"; id: EntryID }
  /** Starts a selection with the row, or adds it to one or takes it out. */
  | { kind: "toggleSelected"; id: EntryID }
  /** Selects from the open row or the selection's anchor to this one. */
  | { kind: "selectTo"; id: EntryID }
  | { kind: "selectFrom"; id: EntryID; toward: -1 | 0 | 1 }
  | { kind: "selectDay" }
  | { kind: "moveSelection"; direction: 1 | -1; extend: boolean }
  | { kind: "openSelected" }
  | { kind: "clearSelection" }
  | { kind: "deleteSelected" }
  | { kind: "forgetDeleted" }
  | { kind: "tickSelected" }
  | { kind: "pinSelected" }
  | { kind: "togglePinned"; id: EntryID }
  | { kind: "moveSelectedToDay"; date: Date }
  | { kind: "askDate" }
  /** The same of the open row, as a selection of one, which takes the rows under it. */
  | { kind: "askRowDate"; id: EntryID }
  | { kind: "deleteRow"; id: EntryID }
  | { kind: "cancelPrompt" }
  | { kind: "nestSelected"; direction: "in" | "out" }
  | { kind: "undo" }
  | { kind: "redo" }
  /**
   * Follows an undo or redo, once it is in, to where it changed something. `openId` is the row open
   * when it was asked for: one it deletes can leave the page, and so close, before this comes.
   */
  | { kind: "showRestored"; openId: EntryID | null; changes: readonly EntryChange[] };

export type Effect =
  | { kind: "saveTextSoon"; id: EntryID; text: RichText }
  | { kind: "cancelPendingSave" }
  /** `shown` is laid over the stored rows until the write reads back. */
  | { kind: "write"; write: EntryWrite; shown: UnsavedEntry[] }
  | { kind: "move"; write: "indent" | "outdent"; shown: UnsavedMove }
  | { kind: "discardUnsaved"; id: EntryID }
  /** Saves what is still to be saved first, as that is what was done last. */
  | { kind: "undo" | "redo"; openId: EntryID | null };

export type EditorContext = {
  newId: () => EntryID;
  entries: ReadonlyMap<EntryID, Entry>;
  rows: readonly VisibleRow[];
};

type Step = { state: EditorState; effects: Effect[] };

type RowsShown = Pick<EditorContext, "entries" | "rows">;

function withDescendants(
  entries: ReadonlyMap<EntryID, Entry>,
  ids: Iterable<EntryID>,
): Set<EntryID> {
  const childrenByParent = Map.groupBy(entries.values(), (entry) => entry.parentId);
  const all = new Set<EntryID>();
  const visit = (id: EntryID) => {
    if (all.has(id)) return;
    all.add(id);
    for (const child of childrenByParent.get(id) ?? []) visit(child.id);
  };
  for (const id of ids) visit(id);
  return all;
}

function selectBetween(
  { entries, rows }: RowsShown,
  anchorId: EntryID,
  headId: EntryID,
): EditorState {
  const between = rowsBetween(rows, anchorId, headId).map((row) => row.id);
  const ids = withDescendants(entries, between);
  return { mode: "selecting", ids, anchorId, headId, prompt: null };
}

function toggled(
  ids: ReadonlySet<EntryID>,
  entries: ReadonlyMap<EntryID, Entry>,
  id: EntryID,
): Set<EntryID> {
  const branch = withDescendants(entries, [id]);
  if (!ids.has(id)) return new Set([...ids, ...branch]);
  const left = new Set([...ids].filter((selected) => !branch.has(selected)));
  // A row can't stay selected without everything under it.
  let parentId = entries.get(id)?.parentId ?? null;
  while (parentId !== null && left.delete(parentId)) {
    parentId = entries.get(parentId)?.parentId ?? null;
  }
  return left;
}

/** What can be done with the selected rows, each `null` or `false` where it can't. */
export type Selection = {
  ids: ReadonlySet<EntryID>;
  /** The selected rows whose parent isn't selected, down the page. The rest move with them. */
  outermost: VisibleRow[];
  canIndent: boolean;
  canOutdent: boolean;
  /** What ticking sets: every task is completed, or reopened once they all are. */
  nextStatus: TaskStatus | null;
  nextPinned: boolean | null;
  /** The first row's day, if they can all move to another. */
  dayKey: DayKey | null;
  prompt: SelectionPrompt | null;
};

function nextStatusOf(entries: Entry[]): TaskStatus | null {
  const tasks = entries.filter((entry) => entry.kind === "task");
  if (tasks.length === 0) return null;
  return tasks.some((task) => task.status === "incomplete") ? "complete" : "incomplete";
}

function entriesOf(entries: ReadonlyMap<EntryID, Entry>, ids: Iterable<EntryID>): Entry[] {
  return [...ids].flatMap((id) => entries.get(id) ?? []);
}

export function selectionOf(state: EditorState, { entries, rows }: RowsShown): Selection | null {
  if (state.mode !== "selecting") return null;
  // Read from the rows on the page, as one can be deleted elsewhere or folded away while selected.
  const outermost = rows.filter((row) => {
    const parentId = entries.get(row.id)?.parentId ?? null;
    return state.ids.has(row.id) && (parentId === null || !state.ids.has(parentId));
  });
  const [first] = outermost;
  if (!first) return null;
  const ids = withDescendants(
    entries,
    outermost.map((row) => row.id),
  );
  const atTopLevel = outermost.every(canPin);
  const allPinned = outermost.every((row) => entries.get(row.id)?.pinned);
  return {
    ids,
    outermost,
    // All of them or none: moving some would pull the selection apart.
    canIndent: outermost.every(canNest),
    canOutdent: outermost.every(canLift),
    nextStatus: nextStatusOf(entriesOf(entries, ids)),
    nextPinned: atTopLevel ? !allPinned : null,
    dayKey: atTopLevel ? first.dayKey : null,
    prompt: state.prompt,
  };
}

function write(entryWrite: EntryWrite, shown: UnsavedEntry[] = []): Effect {
  return { kind: "write", write: entryWrite, shown };
}

function readerOf(entries: ReadonlyMap<EntryID, Entry>): EntryReader {
  return {
    entry: (id) => entries.get(id),
    siblings: (parentId, date) =>
      [...entries.values()].filter(
        (entry) => entry.parentId === parentId && (parentId !== null || entry.date === date),
      ),
  };
}

function isBlank(editing: Editing): boolean {
  return editing.text.trim() === "";
}

function commit(state: EditorState): Step {
  if (state.mode !== "editing") return { state: IDLE, effects: [] };
  const { id } = state;
  const text = trimText(state);
  if (!text.text) {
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
      write({ kind: "update", id, text, change: null }, [{ kind: "text", id, ...text }]),
    ],
  };
}

function open(state: EditorState, entry: Entry, caret: Caret): Step {
  return {
    state: { mode: "editing", id: entry.id, ...textOf(entry), caret },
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
    state: { mode: "editing", id, ...NO_TEXT, caret: caretAt(0) },
    effects: [
      ...commit(state).effects,
      create(id, date, contentOfKind(entryKind, NO_TEXT), parentId, position),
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
    state: { mode: "editing", id: noteId, ...NO_TEXT, caret: caretAt(0) },
    effects: [
      ...commit(state).effects,
      create(eventId, date, contentOfKind("note", { text: title }), null, end),
      create(noteId, date, contentOfKind("note", NO_TEXT), eventId, end),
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
  const text = textOf(state);
  return {
    state,
    effects: [
      { kind: "cancelPendingSave" },
      write({ kind: "update", id, text, change }, [
        { kind: "content", id, content: edited({ ...entry, ...text }, change) },
      ]),
    ],
  };
}

function rowContent(row: SplitText, entry: Entry): Content {
  return row.task === null
    ? contentOfKind(entry.kind, row)
    : { kind: "task", ...textOf(row), status: row.task };
}

function split(
  state: Editing,
  context: EditorContext,
  entry: Entry,
  keep: SplitText,
  rows: SplitRow[],
  caretOffset: number,
): Step {
  const { date } = entry;
  const kept = rowContent(keep, entry);
  const shown: UnsavedEntry[] = [
    keep.task === null
      ? { kind: "text", id: entry.id, ...textOf(keep) }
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
    state: { mode: "editing", id: last.id, ...textOf(last.content), caret: caretAt(caretOffset) },
    effects: [
      // A pending save still holds the whole text, which would undo the cut.
      { kind: "cancelPendingSave" },
      write({ kind: "split", id: entry.id, keep, parts }, shown),
    ],
  };
}

/** Taking in the row `toward` it, if any. A blank row isn't selected itself, and only closes. */
function selectFrom(editing: Editing, context: EditorContext, toward: -1 | 0 | 1): Step {
  const other = toward === 0 ? undefined : neighbour(context.rows, editing.id, toward, "page")?.id;
  const anchorId = isBlank(editing) ? other : editing.id;
  const headId = other ?? anchorId;
  if (anchorId === undefined || headId === undefined) {
    return toward === 0 ? commit(editing) : { state: editing, effects: [] };
  }
  return { state: selectBetween(context, anchorId, headId), effects: commit(editing).effects };
}

function openSelected(state: EditorState, entries: ReadonlyMap<EntryID, Entry>): Step {
  if (state.mode !== "selecting") return { state, effects: [] };
  const entry = entries.get(state.headId);
  return entry ? open(state, entry, caretAt(entry.text.length)) : { state: IDLE, effects: [] };
}

function deleteSelected(selection: Selection): Step {
  const ids = [...selection.ids];
  return {
    state: { mode: "deleted", count: ids.length },
    effects: [
      ...ids.map((id): Effect => ({ kind: "discardUnsaved", id })),
      write({ kind: "deleteEntries", ids }),
    ],
  };
}

function askDate(
  state: EditorState,
  context: EditorContext,
  cancelsTo: SelectionPrompt["cancelsTo"],
): Step {
  const selection = selectionOf(state, context);
  const canMove = selection !== null && selection.dayKey !== null;
  if (state.mode !== "selecting" || !canMove) return { state, effects: [] };
  return { state: { ...state, prompt: { cancelsTo } }, effects: [] };
}

function richTextOf(fields: EntryFields | null): RichText | null {
  if (fields?.text === undefined) return null;
  return textOf({ text: fields.text, pieces: fields.pieces });
}

/** Where the texts stop being the same, from the start or, for `end`, from the end. */
function differenceIn(before: string, after: string, edge: "start" | "end"): number {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  if (edge === "start") return start;
  let same = 0;
  while (same < shorter - start && before.at(-1 - same) === after.at(-1 - same)) same += 1;
  return after.length - same;
}

/** The row an undo or redo leaves the caret in, if it changed any row's text. */
function restoredRow(changes: readonly EntryChange[], isOpenGone: boolean): Editing | null {
  const added = changes.find(({ before }) => before === null);
  const addedText = added && richTextOf(added.after);
  if (addedText) return { mode: "editing", id: added.id, ...addedText, caret: caretAt(0) };
  for (const { id, before, after } of changes.toReversed()) {
    const old = richTextOf(before);
    const text = richTextOf(after);
    if (!old || !text) continue;
    if (sameText(old, text) && !isOpenGone) continue;
    const isOnlyRestyled = old.text === text.text && !isOpenGone;
    if (isOnlyRestyled) {
      return {
        mode: "editing",
        id,
        ...text,
        caret: { kind: "range", ...restyledRange(old, text) },
      };
    }
    // Text that comes back from a row that goes is put after the caret, where that row was split off.
    const caret = caretAt(differenceIn(old.text, text.text, isOpenGone ? "start" : "end"));
    return { mode: "editing", id, ...text, caret };
  }
  return null;
}

function showRestored(
  state: EditorState,
  openId: EntryID | null,
  changes: readonly EntryChange[],
): Step {
  const effects = changes.map(({ id }): Effect => ({ kind: "discardUnsaved", id }));
  const isOpenGone = changes.some(({ id, after }) => id === openId && after === null);
  if (state.mode === "idle" && isOpenGone) {
    return { state: restoredRow(changes, isOpenGone) ?? IDLE, effects };
  }
  if (state.mode !== "editing") return { state, effects };
  const own = changes.find(({ id }) => id === state.id);
  const isRowGone = own?.after === null;
  const replaced = richTextOf(own?.before ?? null);
  // Typed in since the undo was asked for, so the row keeps what it holds.
  if (replaced && !sameText(trimText(replaced), trimText(state))) return { state, effects };
  const row = restoredRow(changes, isRowGone);
  if (!row) return { state: isRowGone ? IDLE : state, effects };
  return { state: row, effects: own ? effects : [...commit(state).effects, ...effects] };
}

/** A row can still report once the editor has moved on, as one deleted while open does. */
function applyReport(state: EditorState, report: FieldReport): Step {
  if (state.mode !== "editing" || state.id !== report.id) return { state, effects: [] };
  switch (report.kind) {
    case "type": {
      const text = textOf(report);
      return {
        state: { ...state, ...text, caret: report.caret },
        effects: [{ kind: "saveTextSoon", id: state.id, text }],
      };
    }
    case "moveCaret":
      return { state: { ...state, caret: report.caret }, effects: [] };
    case "blur":
      return commit(state);
    default:
      return absurd(report);
  }
}

/**
 * Pure: `useEntryEditor` holds the state and carries the effects out. A command that changes
 * nothing returns the state it was given.
 */
export function applyCommand(
  previous: EditorState,
  command: EntryCommand,
  context: EditorContext,
): Step {
  if (command.kind === "type" || command.kind === "moveCaret" || command.kind === "blur") {
    return applyReport(previous, command);
  }
  const state = previous.mode === "deleted" ? IDLE : previous;
  const unchanged: Step = { state, effects: [] };
  const { entries, rows } = context;
  const editingOf = (id: EntryID): Editing | null =>
    state.mode === "editing" && state.id === id ? state : null;
  const rowOf = (id: EntryID) => rows.find((row) => row.id === id);
  const selection = selectionOf(state, context);

  switch (command.kind) {
    case "open": {
      const entry = entries.get(command.id);
      return entry ? open(state, entry, command.caret) : unchanged;
    }
    case "commit":
      return state.mode === "idle" ? unchanged : commit(state);
    case "add":
      return add(state, context, command.date, null, "note", { kind: "end" });
    case "pressBlank": {
      if (selection) return { state: IDLE, effects: [] };
      const last = rows.findLast((row) => row.dayKey === localDayKey(command.date));
      const editing = last ? editingOf(last.id) : null;
      const isTopLevelNote = last?.depth === 0 && entries.get(last.id)?.kind === "note";
      const isBlankNoteOpen = isTopLevelNote && editing !== null && isBlank(editing);
      // Another in its place would show both until the delete reads back.
      if (isBlankNoteOpen) return unchanged;
      return add(state, context, command.date, null, "note", { kind: "end" });
    }
    case "addEventNote":
      return addEventNote(state, context, command.date, command.title);
    case "addBeside": {
      const entry = entries.get(command.id);
      if (!entry) return unchanged;
      const above = command.side === "above" ? siblingAbove(readerOf(entries), entry) : entry;
      const position: SiblingPosition = above
        ? { kind: "after", entryId: above.id }
        : { kind: "start" };
      return add(state, context, localDayFromKey(entry.date), entry.parentId, entry.kind, position);
    }
    case "split": {
      const entry = entries.get(command.id);
      const editing = editingOf(command.id);
      if (!entry || !editing) return unchanged;
      return split(editing, context, entry, command.keep, command.rows, command.caretOffset);
    }
    case "mergePrevious": {
      const editing = editingOf(command.id);
      const above = neighbour(rows, command.id, -1, "day");
      const into = above && entries.get(above.id);
      const row = rowOf(command.id);
      if (!editing || !into || !row || !isLeaf(row)) return unchanged;
      const { id } = editing;
      const joined = joinText(into, editing);
      return {
        state: { mode: "editing", id: into.id, ...joined, caret: caretAt(into.text.length) },
        effects: [
          { kind: "cancelPendingSave" },
          // The merged row may not read back as stored yet, so the row standing in for it goes now.
          { kind: "discardUnsaved", id },
          write({ kind: "merge", id, intoId: into.id, text: textOf(editing) }, [
            { kind: "text", id: into.id, ...joined },
          ]),
        ],
      };
    }
    case "mergeNext": {
      const editing = editingOf(command.id);
      const below = neighbour(rows, command.id, 1, "day");
      const next = below && entries.get(below.id);
      if (!editing || !below || !next || !isLeaf(below)) return unchanged;
      const { id } = editing;
      const joined = joinText(editing, next);
      return {
        state: { ...editing, ...joined, caret: caretAt(editing.text.length) },
        effects: [
          { kind: "cancelPendingSave" },
          { kind: "discardUnsaved", id: next.id },
          write({ kind: "mergeNext", id, nextId: next.id, text: textOf(editing) }, [
            { kind: "text", id, ...joined },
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
    case "toggleStatus": {
      const entry = entries.get(command.id);
      if (entry?.kind !== "task") return unchanged;
      return changeContent(state, entry, {
        kind: "setStatus",
        status: tickedStatus(entry.status),
      });
    }
    case "selectFrom": {
      const editing = editingOf(command.id);
      return editing ? selectFrom(editing, context, command.toward) : unchanged;
    }
    case "toggleSelected": {
      const { id } = command;
      if (!entries.has(id)) return unchanged;
      if (state.mode !== "selecting") {
        return { state: selectBetween(context, id, id), effects: commit(state).effects };
      }
      const ids = toggled(state.ids, entries, id);
      const next: EditorState =
        ids.size === 0 ? IDLE : { mode: "selecting", ids, anchorId: id, headId: id, prompt: null };
      return { state: next, effects: [] };
    }
    case "selectTo": {
      const { id } = command;
      if (!rowOf(id)) return unchanged;
      let anchorId = id;
      if (state.mode === "editing" && !isBlank(state)) anchorId = state.id;
      if (state.mode === "selecting" && rowOf(state.anchorId)) anchorId = state.anchorId;
      return { state: selectBetween(context, anchorId, id), effects: commit(state).effects };
    }
    case "selectDay": {
      if (state.mode === "idle") return unchanged;
      const row = rowOf(state.mode === "editing" ? state.id : state.headId);
      if (!row) return unchanged;
      const blank = state.mode === "editing" && isBlank(state);
      const day = rows.filter(
        (other) => other.dayKey === row.dayKey && !(blank && other.id === row.id),
      );
      const first = day[0];
      const last = day.at(-1);
      if (!first || !last) return unchanged;
      return { state: selectBetween(context, first.id, last.id), effects: commit(state).effects };
    }
    case "moveSelection": {
      if (state.mode !== "selecting") return unchanged;
      if (!rowOf(state.headId)) return { state: IDLE, effects: [] };
      const target = neighbour(rows, state.headId, command.direction, "page");
      if (!target) return unchanged;
      const keepsAnchor = command.extend && rowOf(state.anchorId) !== undefined;
      const anchorId = keepsAnchor ? state.anchorId : target.id;
      return { state: selectBetween(context, anchorId, target.id), effects: [] };
    }
    case "openSelected":
      return openSelected(state, entries);
    case "clearSelection":
      return state.mode === "selecting" ? { state: IDLE, effects: [] } : unchanged;
    case "forgetDeleted":
      // Any command but a field's report has already left "deleted" by here.
      return unchanged;
    case "deleteSelected":
      return selection ? deleteSelected(selection) : unchanged;
    case "tickSelected": {
      if (!selection || selection.nextStatus === null) return unchanged;
      const status = selection.nextStatus;
      const changing = entriesOf(entries, selection.ids).filter(
        (entry) => entry.kind === "task" && entry.status !== status,
      );
      const ids = changing.map((entry) => entry.id);
      const shown = changing.map((entry): UnsavedEntry => ({
        kind: "content",
        id: entry.id,
        content: edited(entry, { kind: "setStatus", status }),
      }));
      return { state, effects: [write({ kind: "setStatuses", ids, status }, shown)] };
    }
    case "pinSelected": {
      if (!selection || selection.nextPinned === null) return unchanged;
      const pinned = selection.nextPinned;
      const ids = selection.outermost.map((row) => row.id);
      return { state, effects: [write({ kind: "setPinned", ids, pinned })] };
    }
    case "togglePinned": {
      const { id } = command;
      const entry = entries.get(id);
      const row = rowOf(id);
      if (!entry || !row || !canPin(row)) return unchanged;
      return { state, effects: [write({ kind: "setPinned", ids: [id], pinned: !entry.pinned })] };
    }
    case "moveSelectedToDay": {
      if (!selection || selection.dayKey === null) return unchanged;
      const ids = selection.outermost.map((row) => row.id);
      return { state: IDLE, effects: [write({ kind: "moveToDay", ids, date: command.date })] };
    }
    case "nestSelected": {
      const nesting = command.direction === "in";
      if (!selection || !(nesting ? selection.canIndent : selection.canOutdent)) return unchanged;
      // Each row lifted out lands right after its parent, so the last goes first to keep their order.
      const ordered = nesting ? selection.outermost : selection.outermost.toReversed();
      const ids = ordered.map((row) => row.id);
      // Written without the place each is shown in meanwhile, which is worked
      // out from rows as they were before the others moved.
      return { state, effects: [write({ kind: "nest", ids, direction: command.direction })] };
    }
    case "askDate":
      return askDate(state, context, "selection");
    case "askRowDate": {
      const editing = editingOf(command.id);
      const row = rowOf(command.id);
      if (!editing || !row || !canPin(row)) return unchanged;
      const selected = selectFrom(editing, context, 0);
      const asked = askDate(selected.state, context, "typing");
      return { state: asked.state, effects: [...selected.effects, ...asked.effects] };
    }
    case "deleteRow": {
      const editing = editingOf(command.id);
      if (!editing) return unchanged;
      const selected = selectFrom(editing, context, 0);
      const row = selectionOf(selected.state, context);
      if (!row) return selected;
      const deleted = deleteSelected(row);
      return { state: deleted.state, effects: [...selected.effects, ...deleted.effects] };
    }
    case "cancelPrompt":
      if (state.mode !== "selecting" || !state.prompt) return unchanged;
      if (state.prompt.cancelsTo === "typing") return openSelected(state, entries);
      return { state: { ...state, prompt: null }, effects: [] };
    case "indent":
    case "outdent": {
      const { id } = command;
      const row = rowOf(id);
      // A row on the page that can't move stays, as its toolbar button says; one off it is left to the write.
      if (command.kind === "indent" && row && !canNest(row)) return unchanged;
      if (command.kind === "outdent" && row && !canLift(row)) return unchanged;
      const findPlace = command.kind === "indent" ? indentedPlace : outdentedPlace;
      const place = findPlace(readerOf(entries), id);
      if (!place) return { state, effects: [write(command)] };
      return { state, effects: [{ kind: "move", write: command.kind, shown: { id, ...place } }] };
    }
    case "setCollapsed": {
      const entry = entries.get(command.id);
      const row = rowOf(command.id);
      if (row && !canFold(row)) return unchanged;
      if (entry && entry.collapsed === command.collapsed) return unchanged;
      return { state, effects: [write(command)] };
    }
    case "move":
    case "reorder":
      return { state, effects: [write(command)] };
    case "undo":
    case "redo":
      return {
        state,
        effects: [{ kind: command.kind, openId: state.mode === "editing" ? state.id : null }],
      };
    case "showRestored":
      return showRestored(state, command.openId, command.changes);
    default:
      return absurd(command);
  }
}
