import { useStore } from "@nanostores/react";
import { save, useDebouncedSave } from "@studio/app";
import { absurd } from "@studio/utils";
import type { Debounced } from "@studio/utils";
import { atom, computed } from "nanostores";
import type { WritableAtom } from "nanostores";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { EntryActions } from "../entries/entry-actions";
import type { EntryNode } from "../entries/entry-model";
import { newEntryID } from "../entries/entry-schema";
import type { Entry, EntryID } from "../entries/entry-schema";
import { discardUnsaved, showMoveUntilSaved, showUntilSaved } from "../entries/unsaved-entries";
import { useEntryActions } from "../entries/use-notebook";
import { applyCommand, INITIAL_EDITOR_STATE, runWrite } from "./entry-commands";
import type { Editing, EditorState, Effect, EntryCommand } from "./entry-commands";

const SAVE_DELAY_MS = 300;

/**
 * The days' editor. It is the same object for the life of
 * the view that made it, so passing it down re-renders nothing: a component
 * reads the part of its state it shows, with `useEditingOf`.
 */
export type EntryEditor = {
  dispatch: (command: EntryCommand) => void;
  state: WritableAtom<EditorState>;
};

/** Every entry in the trees, by id. */
function entriesById(nodes: EntryNode[]): Map<EntryID, Entry> {
  const entries = new Map<EntryID, Entry>();
  const visit = (node: EntryNode) => {
    entries.set(node.id, node);
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return entries;
}

function perform(
  effect: Effect,
  actions: EntryActions,
  saveSoon: Debounced<[EntryID, string]>,
): void {
  switch (effect.kind) {
    case "saveTextSoon":
      return saveSoon.call(effect.id, effect.text);
    case "cancelPendingSave":
      return saveSoon.cancel();
    case "flushPendingSave":
      return saveSoon.flush();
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

/**
 * The editor over the trees its lists show: it holds the state `applyCommand`
 * steps, and carries out the effects each step asks for.
 */
export function useEntryEditor(nodes: EntryNode[]): EntryEditor {
  const actions = useEntryActions();
  // Held outside React's state so that typing re-renders the row typed in and
  // nothing above it. A command also steps the latest state this way, not the
  // one its caller rendered with, as when a row reports its caret while it unmounts.
  const [state] = useState(() => atom(INITIAL_EDITOR_STATE));
  const saveSoon = useDebouncedSave(
    (id: EntryID, text: string) =>
      save(runWrite(actions, { kind: "update", id, text, change: null })),
    SAVE_DELAY_MS,
  );
  const entries = useMemo(() => entriesById(nodes), [nodes]);
  // Read when a command arrives, so new rows don't make a new `dispatch`.
  const latestEntries = useRef(entries);
  useLayoutEffect(() => {
    latestEntries.current = entries;
  }, [entries]);

  const dispatch = useCallback(
    (command: EntryCommand) => {
      const step = applyCommand(state.get(), command, {
        newId: newEntryID,
        entries: latestEntries.current,
      });
      state.set(step.state);
      for (const effect of step.effects) perform(effect, actions, saveSoon);
    },
    [actions, saveSoon, state],
  );

  return useMemo(() => ({ dispatch, state }), [dispatch, state]);
}

/** How id's row is being edited, or null while it isn't; only a change to that re-renders the caller. */
export function useEditingOf(editor: EntryEditor, id: EntryID): Editing | null {
  const $editing = useMemo(
    () => computed(editor.state, ({ editing }) => (editing?.id === id ? editing : null)),
    [editor, id],
  );
  return useStore($editing);
}
