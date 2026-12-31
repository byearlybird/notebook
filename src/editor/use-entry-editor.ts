import { useStore } from "@nanostores/react";
import { atom, computed } from "nanostores";
import type { ReadableAtom } from "nanostores";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { save } from "../shared/save";
import { useDebouncedSave } from "../shared/use-debounced-save";
import { absurd } from "../utils/result";
import type { Debounced } from "../utils/timing";
import type { EntryChange } from "../libs/entries/entry-changes";
import { createEntryHistory } from "../libs/entries/entry-history";
import type { EntryHistory } from "../libs/entries/entry-history";
import type { EntryWrite } from "../libs/entries/entry-writes";
import type { EntryNode } from "../libs/entries/entry-model";
import type { Entry, EntryID } from "../libs/entries/entry-schema";
import { discardUnsaved, showMoveUntilSaved, showUntilSaved } from "../entries/unsaved-entries";
import { useEntryWriteActions } from "../use-notebook";
import { applyCommand, IDLE, selectionOf } from "../libs/entries/entry-commands";
import type {
  Editing,
  EditorState,
  Effect,
  EntryCommand,
  Selection,
} from "../libs/entries/entry-commands";
import type { RichText } from "../libs/entries/rich-text";
import type { FieldEditor } from "./entry-field";
import { MAX_NESTING_DEPTH, visibleRows } from "../libs/entries/visible-rows";
import type { VisibleRow } from "../libs/entries/visible-rows";

const SAVE_DELAY_MS = 300;

export type EntryEditor = FieldEditor & {
  selection: ReadableAtom<Selection | null>;
  /** How many rows the last command deleted. */
  deletedCount: ReadableAtom<number>;
};

function entriesById(nodes: EntryNode[]): Map<EntryID, Entry> {
  const entries = new Map<EntryID, Entry>();
  const visit = (node: EntryNode) => {
    entries.set(node.id, node);
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return entries;
}

type RowsShown = { entries: Map<EntryID, Entry>; rows: VisibleRow[] };

function rowsShown(nodes: EntryNode[]): RowsShown {
  return { entries: entriesById(nodes), rows: visibleRows(nodes) };
}

type Writer = {
  write: (write: EntryWrite) => Promise<readonly EntryChange[]>;
  saveSoon: Debounced<[EntryID, RichText]>;
  history: EntryHistory;
  dispatch: (command: EntryCommand) => void;
};

function perform(effect: Effect, { write, saveSoon, history, dispatch }: Writer): void {
  switch (effect.kind) {
    case "saveTextSoon":
      return saveSoon.call(effect.id, effect.text);
    case "cancelPendingSave":
      return saveSoon.cancel();
    case "write": {
      const written = write(effect.write);
      if (effect.shown.length === 0) return save(written);
      for (const unsaved of effect.shown) showUntilSaved(unsaved, written);
      return;
    }
    case "move": {
      const moved = write({ kind: effect.write, id: effect.shown.id });
      return showMoveUntilSaved(
        effect.shown,
        moved.then((changes) => changes.length > 0),
      );
    }
    case "discardUnsaved":
      return discardUnsaved(effect.id);
    case "undo":
    case "redo":
      saveSoon.flush();
      return save(
        history[effect.kind]().then((changes) =>
          dispatch({ kind: "showRestored", openId: effect.openId, changes }),
        ),
      );
    default:
      return absurd(effect);
  }
}

export function useEntryEditor(nodes: EntryNode[]): EntryEditor {
  const { writeEntries, applyEntryChanges } = useEntryWriteActions();
  const [history] = useState(() =>
    createEntryHistory(
      (changes) => applyEntryChanges(changes),
      () => crypto.randomUUID(),
    ),
  );
  const write = useCallback(
    (entryWrite: EntryWrite) => {
      const written = writeEntries(entryWrite);
      // Folding changes what is shown, not what was written.
      if (entryWrite.kind !== "setCollapsed") history.record(written);
      return written;
    },
    [writeEntries, history],
  );
  // Held outside React's state so that typing re-renders the row typed in and
  // nothing above it, and so the text field can follow it without React.
  const [state] = useState(() => atom<EditorState>(IDLE));
  const saveSoon = useDebouncedSave(
    (id: EntryID, text: RichText) => save(write({ kind: "update", id, text, change: null })),
    SAVE_DELAY_MS,
  );
  const [shown] = useState(() => atom(rowsShown(nodes)));
  useLayoutEffect(() => shown.set(rowsShown(nodes)), [nodes, shown]);
  // Its own atom, so that typing doesn't re-render what shows it.
  const [deletedCount] = useState(() =>
    computed(state, (current) => (current.mode === "deleted" ? current.count : 0)),
  );
  const [selection] = useState(() => computed([state, shown], selectionOf));

  const dispatch = useCallback(
    function dispatchCommand(command: EntryCommand): boolean {
      const before = state.get();
      const step = applyCommand(before, command, {
        newId: () => crypto.randomUUID(),
        ...shown.get(),
      });
      state.set(step.state);
      for (const effect of step.effects) {
        perform(effect, { write, saveSoon, history, dispatch: dispatchCommand });
      }
      return step.state !== before || step.effects.length > 0;
    },
    [write, saveSoon, history, state, shown],
  );

  const rowOf = useCallback(
    (id: EntryID) => {
      const { entries, rows } = shown.get();
      const entry = entries.get(id);
      const row = rows.find((other) => other.id === id);
      return entry && row
        ? { id, kind: entry.kind, nestRoom: MAX_NESTING_DEPTH - 1 - row.depth }
        : null;
    },
    [shown],
  );

  return useMemo(
    () => ({ dispatch, state, selection, deletedCount, rowOf }),
    [dispatch, state, selection, deletedCount, rowOf],
  );
}

export function useSelectedOf(editor: EntryEditor, id: EntryID): boolean {
  const $selected = useMemo(
    () => computed(editor.selection, (selection) => selection?.ids.has(id) ?? false),
    [editor, id],
  );
  return useStore($selected);
}

export function useEditingOf(editor: EntryEditor, id: EntryID): Editing | null {
  const $editing = useMemo(
    () =>
      computed(editor.state, (state) =>
        state.mode === "editing" && state.id === id ? state : null,
      ),
    [editor, id],
  );
  return useStore($editing);
}

export function useIsSelecting(editor: EntryEditor): boolean {
  const [$selecting] = useState(() =>
    computed(editor.selection, (selection) => selection !== null),
  );
  return useStore($selecting);
}
