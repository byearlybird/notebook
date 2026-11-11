import { absurd, localDayKey } from "@studio/utils";
import type { EntryActions, MoveTarget, SplitPart } from "../entries/entry-actions";
import { compareEntries, contentOfKind, emptyContent, withKind } from "../entries/entry-model";
import type { Content, SiblingPosition } from "../entries/entry-model";
import type { Entry, EntryID, EntryKind, TaskStatus } from "../entries/entry-schema";
import type { UnsavedEntry, UnsavedMove } from "../entries/unsaved-entries";

/**
 * The entry being edited: its text as typed, and where its caret goes when the
 * row opens. Its kind, status and placement stay with the stored row, which may
 * still be on its way to storage, so a change made to them elsewhere shows
 * while the row is open and isn't written back over.
 */
export type Editing = { id: EntryID; text: string; caretOffset: number };

export type EditorState = {
  editing: Editing | null;
  /** A new entry opens as the kind last chosen, so a run of tasks stays tasks. */
  lastKind: EntryKind;
};

export const INITIAL_EDITOR_STATE: EditorState = { editing: null, lastKind: "note" };

/** Writes that leave the open row as it is. Each is a command too, passed straight to storage. */
type PlacementWrite =
  /** orderedIds is the target list as it reads after the drop, including the moving entry. */
  | { kind: "move"; entryId: EntryID; target: MoveTarget; orderedIds: EntryID[] }
  | { kind: "indent"; id: EntryID }
  | { kind: "outdent"; id: EntryID }
  | { kind: "setCollapsed"; id: EntryID; collapsed: boolean }
  | { kind: "setPinned"; id: EntryID; pinned: boolean }
  /** Files a top-level entry, and its tree, last on date's day. */
  | { kind: "moveToDay"; id: EntryID; date: Date };

/** A change to an entry's content beyond its text. */
type ContentChange =
  | { kind: "setKind"; entryKind: EntryKind }
  /** Leaves a note, which has no status, as it is. */
  | { kind: "setStatus"; status: TaskStatus };

/** One transaction against the stored entries, as data; `runWrite` runs it. */
export type EntryWrite =
  | PlacementWrite
  | {
      kind: "create";
      id: EntryID;
      date: Date;
      content: Content;
      parentId: EntryID | null;
      position: SiblingPosition;
      pinned: boolean;
    }
  /**
   * `text`, when given, replaces the stored text, and `change` then applies to
   * the content as stored at the time, so neither overwrites a field it
   * doesn't name.
   */
  | { kind: "update"; id: EntryID; text: string | null; change: ContentChange | null }
  | { kind: "split"; id: EntryID; keepText: string; parts: SplitPart[]; pinned: boolean }
  | { kind: "merge"; id: EntryID; intoId: EntryID; text: string }
  | { kind: "deleteEmpty"; id: EntryID }
  | { kind: "deleteEntry"; id: EntryID };

/**
 * An edit, from a key, the toolbar, a drag or a view's own controls. A command
 * names its entry by id, and one whose entry the editor isn't showing does
 * nothing.
 */
export type EntryCommand =
  | PlacementWrite
  | { kind: "open"; id: EntryID; caretOffset: number }
  | { kind: "type"; text: string }
  /** Where id's caret was when its row unmounted, for the row that replaces it. */
  | { kind: "keepCaret"; id: EntryID; caretOffset: number }
  /** Closes whichever row is open, keeping what was typed. */
  | { kind: "commit" }
  /** id's input lost focus. A blur can arrive after editing has moved on, and then closes nothing. */
  | { kind: "blur"; id: EntryID }
  /** A new, empty entry, opened for typing. */
  | {
      kind: "add";
      date: Date;
      parentId: EntryID | null;
      /** `lastChosen` is the kind last converted to, for a row added by Pinned's add button. */
      entryKind: EntryKind | "lastChosen";
      position: SiblingPosition;
    }
  /**
   * Cuts the edited entry: it keeps keepText, and each of partTexts becomes an
   * entry of its kind below it, in order. The last takes over editing, its
   * caret at caretOffset.
   */
  | { kind: "split"; id: EntryID; keepText: string; partTexts: string[]; caretOffset: number }
  /** Joins the edited entry, id, onto the end of intoId, the row above it. */
  | { kind: "merge"; id: EntryID; intoId: EntryID }
  /** Converts the edited entry; `text` replaces its text in the same edit, for a conversion typed as a prefix. */
  | { kind: "setKind"; id: EntryID; entryKind: EntryKind; text?: string }
  | { kind: "setStatus"; id: EntryID; status: TaskStatus }
  /** Deletes the edited entry, id. */
  | { kind: "delete"; id: EntryID };

/** What a command asks of the world outside the editor's state, in the order to do it. */
export type Effect =
  /** Saves text typed into id once typing pauses. */
  | { kind: "saveTextSoon"; id: EntryID; text: string }
  | { kind: "cancelPendingSave" }
  | { kind: "flushPendingSave" }
  /** Runs write, with `shown` laid over the stored rows until it reads back. */
  | { kind: "write"; write: EntryWrite; shown: UnsavedEntry[] }
  /** Nests id or lifts it out, shown in its new place until the write reads back. */
  | { kind: "move"; write: "indent" | "outdent"; shown: UnsavedMove }
  /** Stops showing id's unsaved row, for an entry gone before it may have read back as stored. */
  | { kind: "discardUnsaved"; id: EntryID };

export type EditorContext = {
  /** Pinned's editor pins a row added at its top level, so what's typed there stays there. */
  pinsNewRoots: boolean;
  newId: () => EntryID;
  /** The entries the editor's lists show, unsaved rows among them, by id. */
  entries: ReadonlyMap<EntryID, Entry>;
};

type Step = { state: EditorState; effects: Effect[] };

function write(entryWrite: EntryWrite, shown: UnsavedEntry[] = []): Effect {
  return { kind: "write", write: entryWrite, shown };
}

function changed(content: Content, change: ContentChange): Content {
  switch (change.kind) {
    case "setKind":
      return withKind(content, change.entryKind);
    case "setStatus":
      return content.kind === "task" ? { ...content, status: change.status } : content;
    default:
      return absurd(change);
  }
}

/**
 * Where nesting entry puts it: last under the sibling above it, as
 * `indentEntry` will. Undefined when the editor shows no such sibling, and the
 * write is then left to decide.
 */
function nestedPlace(entries: ReadonlyMap<EntryID, Entry>, entry: Entry): UnsavedMove | undefined {
  const siblings = [...entries.values()]
    .filter((other) => other.parentId === entry.parentId && other.date === entry.date)
    .sort(compareEntries);
  const above = siblings[siblings.indexOf(entry) - 1];
  return above && { id: entry.id, parentId: above.id, position: { kind: "end" } };
}

/** Where lifting entry out puts it: right after its parent, as `outdentEntry` will. */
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

/**
 * Closes the open row. A row left with text keeps it, trimmed; one opened and
 * left empty is deleted again, possibly before it ever reads back as stored,
 * so the row standing in for it goes too.
 */
function commit(state: EditorState): Step {
  const { editing } = state;
  if (!editing) return { state, effects: [] };
  const { id } = editing;
  const text = editing.text.trim();
  const closed = { ...state, editing: null };
  if (!text) {
    return {
      state: closed,
      effects: [
        { kind: "cancelPendingSave" },
        { kind: "discardUnsaved", id },
        write({ kind: "deleteEmpty", id }),
      ],
    };
  }
  return {
    state: closed,
    effects: [
      { kind: "cancelPendingSave" },
      write({ kind: "update", id, text, change: null }, [{ kind: "text", id, text }]),
    ],
  };
}

/**
 * Stores a new, empty entry and opens it. It is written at once, like any
 * edit, and leaving it empty deletes it again.
 */
function add(
  state: EditorState,
  context: EditorContext,
  date: Date,
  parentId: EntryID | null,
  entryKind: EntryKind,
  position: SiblingPosition,
): Step {
  const committed = commit(state);
  const id = context.newId();
  const content = emptyContent(entryKind);
  const pinned = context.pinsNewRoots;
  const filing = { date: localDayKey(date), parentId, pinned, position };
  return {
    state: { ...committed.state, editing: { id, text: "", caretOffset: 0 } },
    effects: [
      ...committed.effects,
      write({ kind: "create", id, date, content, parentId, position, pinned }, [
        { kind: "content", id, content, filing },
      ]),
    ],
  };
}

/**
 * Changes entry's content at once. The edited entry's text as typed rides
 * along, so the change can't undo what was typed since the last save.
 */
function changeContent(state: EditorState, entry: Entry, change: ContentChange): Step {
  const { id } = entry;
  if (state.editing?.id !== id) {
    return {
      state,
      effects: [
        write({ kind: "update", id, text: null, change }, [
          { kind: "content", id, content: changed(entry, change) },
        ]),
      ],
    };
  }
  const { text } = state.editing;
  return {
    state,
    effects: [
      { kind: "cancelPendingSave" },
      write({ kind: "update", id, text, change }, [
        { kind: "content", id, content: changed({ ...entry, text }, change) },
      ]),
    ],
  };
}

function split(
  state: EditorState,
  context: EditorContext,
  entry: Entry,
  keepText: string,
  partTexts: string[],
  caretOffset: number,
): Step {
  if (state.editing?.id !== entry.id) return { state, effects: [] };
  const parts = partTexts.map((text) => ({
    id: context.newId(),
    content: contentOfKind(entry.kind, text),
  }));
  const last = parts.at(-1);
  if (!last) return { state, effects: [] };
  const { date, parentId } = entry;
  const pinned = context.pinsNewRoots;
  const shown: UnsavedEntry[] = [{ kind: "text", id: entry.id, text: keepText }];
  let previousId = entry.id;
  for (const part of parts) {
    const position = { kind: "after", entryId: previousId } as const;
    shown.push({ kind: "content", ...part, filing: { date, parentId, pinned, position } });
    previousId = part.id;
  }
  return {
    state: { ...state, editing: { id: last.id, text: last.content.text, caretOffset } },
    effects: [
      // A pending save still holds the whole text, which would undo the cut.
      { kind: "cancelPendingSave" },
      write({ kind: "split", id: entry.id, keepText, parts, pinned }, shown),
    ],
  };
}

/**
 * The editor's rules: what a command makes of the editor's state, and the
 * writes and saves it asks for. Pure, so the rules are tested without a page;
 * `useEntryEditor` holds the state and carries the effects out.
 */
export function applyCommand(
  state: EditorState,
  command: EntryCommand,
  context: EditorContext,
): Step {
  const { editing } = state;
  const unchanged: Step = { state, effects: [] };
  switch (command.kind) {
    case "open": {
      const entry = context.entries.get(command.id);
      if (!entry) return unchanged;
      const committed = commit(state);
      const { caretOffset } = command;
      return {
        state: { ...committed.state, editing: { id: entry.id, text: entry.text, caretOffset } },
        effects: committed.effects,
      };
    }
    case "type": {
      if (!editing) return unchanged;
      const { text } = command;
      return {
        state: { ...state, editing: { ...editing, text } },
        effects: [{ kind: "saveTextSoon", id: editing.id, text }],
      };
    }
    case "keepCaret": {
      if (editing?.id !== command.id) return unchanged;
      const { caretOffset } = command;
      return { state: { ...state, editing: { ...editing, caretOffset } }, effects: [] };
    }
    case "commit":
      return commit(state);
    case "blur":
      return editing?.id === command.id ? commit(state) : unchanged;
    case "add": {
      const { date, parentId, position } = command;
      const entryKind = command.entryKind === "lastChosen" ? state.lastKind : command.entryKind;
      return add(state, context, date, parentId, entryKind, position);
    }
    case "split": {
      const entry = context.entries.get(command.id);
      if (!entry) return unchanged;
      const { keepText, partTexts, caretOffset } = command;
      return split(state, context, entry, keepText, partTexts, caretOffset);
    }
    case "merge": {
      const into = context.entries.get(command.intoId);
      if (editing?.id !== command.id || !into) return unchanged;
      const { id, text } = editing;
      const joined = into.text + text;
      return {
        // The caret goes where the two texts meet.
        state: { ...state, editing: { id: into.id, text: joined, caretOffset: into.text.length } },
        effects: [
          // The merge is handed the text as typed, which a pending save would only repeat.
          { kind: "cancelPendingSave" },
          // The merged row may not read back as stored yet, so the row standing in for it goes now.
          { kind: "discardUnsaved", id },
          write({ kind: "merge", id, intoId: into.id, text }, [
            { kind: "text", id: into.id, text: joined },
          ]),
        ],
      };
    }
    case "setKind": {
      const entry = context.entries.get(command.id);
      if (editing?.id !== command.id || !entry) return unchanged;
      const { entryKind } = command;
      const text = command.text ?? editing.text;
      const typed = { ...state, lastKind: entryKind, editing: { ...editing, text } };
      return changeContent(typed, entry, { kind: "setKind", entryKind });
    }
    case "setStatus": {
      const entry = context.entries.get(command.id);
      if (!entry) return unchanged;
      return changeContent(state, entry, { kind: "setStatus", status: command.status });
    }
    case "delete": {
      if (editing?.id !== command.id) return unchanged;
      const { id } = command;
      return {
        state: { ...state, editing: null },
        effects: [
          // Flushed rather than cancelled: if the delete is refused, the text as typed stays.
          { kind: "flushPendingSave" },
          { kind: "discardUnsaved", id },
          write({ kind: "deleteEntry", id }),
        ],
      };
    }
    case "indent":
    case "outdent": {
      const entry = context.entries.get(command.id);
      const place = command.kind === "indent" ? nestedPlace : liftedPlace;
      const shown = entry && place(context.entries, entry);
      if (!shown) return { state, effects: [write(command)] };
      return { state, effects: [{ kind: "move", write: command.kind, shown }] };
    }
    case "move":
    case "setCollapsed":
    case "setPinned":
    case "moveToDay":
      return { state, effects: [write(command)] };
    default:
      return absurd(command);
  }
}

/** Runs write as the one transaction of `actions` it names. */
export function runWrite(actions: EntryActions, entryWrite: EntryWrite): Promise<unknown> {
  switch (entryWrite.kind) {
    case "create":
      return actions.createEntry(entryWrite);
    case "update": {
      const { text, change } = entryWrite;
      return actions.updateEntry(entryWrite.id, (stored) => {
        const content = text === null ? stored : { ...stored, text };
        return change ? changed(content, change) : content;
      });
    }
    case "split": {
      const { id, keepText, parts, pinned } = entryWrite;
      return actions.splitEntry(id, keepText, parts, pinned);
    }
    case "merge":
      return actions.mergeEntry(entryWrite.id, entryWrite.intoId, entryWrite.text);
    case "deleteEmpty":
      return actions.deleteEmptyEntry(entryWrite.id);
    case "deleteEntry":
      return actions.deleteEntry(entryWrite.id);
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
