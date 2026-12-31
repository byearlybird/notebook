import { useStore } from "@nanostores/react";
import { atom, computed } from "nanostores";
import type { ReadableAtom } from "nanostores";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { save } from "../shared/save";
import { useDebouncedSave } from "../shared/use-debounced-save";
import { absurd } from "../utils/result";
import type { Debounced } from "../utils/timing";
import type { EntryActions } from "../libs/entries/entry-actions";
import type { EntryNode } from "../libs/entries/entry-model";
import type { Entry, EntryID } from "../libs/entries/entry-schema";
import { discardUnsaved, showMoveUntilSaved, showUntilSaved } from "../entries/unsaved-entries";
import { useEntryActions } from "../use-notebook";
import { applyCommand, IDLE, runWrite, selectionOf } from "../libs/entries/entry-commands";
import type {
  Editing,
  EditorState,
  Effect,
  EntryCommand,
  Selection,
} from "../libs/entries/entry-commands";
import type { RichText } from "../libs/entries/rich-text";
import { visibleRows } from "../libs/entries/visible-rows";
import type { VisibleRow } from "../libs/entries/visible-rows";

const SAVE_DELAY_MS = 300;

export type EntryEditor = {
  /**
   * Returns whether the command changed anything, so a key that did nothing can be left to the
   * browser.
   */
  dispatch: (command: EntryCommand) => boolean;
  state: ReadableAtom<EditorState>;
  selection: ReadableAtom<Selection | null>;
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

function perform(
  effect: Effect,
  actions: EntryActions,
  saveSoon: Debounced<[EntryID, RichText]>,
): void {
  switch (effect.kind) {
    case "saveTextSoon":
      return saveSoon.call(effect.id, effect.text);
    case "cancelPendingSave":
      return saveSoon.cancel();
    case "write": {
      const written = runWrite(actions, effect.write);
      if (effect.shown.length === 0) return save(written);
      for (const unsaved of effect.shown) showUntilSaved(unsaved, written);
      return;
    }
    case "move": {
      const { id } = effect.shown;
      const moved = effect.write === "indent" ? actions.indentEntry(id) : actions.outdentEntry(id);
      return showMoveUntilSaved(effect.shown, moved);
    }
    case "discardUnsaved":
      return discardUnsaved(effect.id);
    default:
      return absurd(effect);
  }
}

export function useEntryEditor(nodes: EntryNode[]): EntryEditor {
  const actions = useEntryActions();
  // Held outside React's state so that typing re-renders the row typed in and
  // nothing above it. A command also steps the latest state this way, not the
  // one its caller rendered with, as when a row reports its caret while it unmounts.
  const [state] = useState(() => atom(IDLE));
  const saveSoon = useDebouncedSave(
    (id: EntryID, text: RichText) =>
      save(runWrite(actions, { kind: "update", id, text, change: null })),
    SAVE_DELAY_MS,
  );
  const [shown] = useState(() => atom(rowsShown(nodes)));
  useLayoutEffect(() => shown.set(rowsShown(nodes)), [nodes, shown]);
  const [selection] = useState(() => computed([state, shown], selectionOf));

  const dispatch = useCallback(
    (command: EntryCommand) => {
      const before = state.get();
      const step = applyCommand(before, command, {
        newId: () => crypto.randomUUID(),
        ...shown.get(),
      });
      state.set(step.state);
      for (const effect of step.effects) perform(effect, actions, saveSoon);
      return step.state !== before || step.effects.length > 0;
    },
    [actions, saveSoon, state, shown],
  );

  return useMemo(() => ({ dispatch, state, selection }), [dispatch, state, selection]);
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
