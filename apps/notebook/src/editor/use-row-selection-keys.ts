import { absurd } from "@studio/utils";
import { useEffect, useEffectEvent } from "react";
import type { EntryNode } from "../entries/entry-model";
import { copiedRows, copyText } from "./entry-copy";
import { selectionCommandFor } from "./entry-keys";
import type { SelectionKeyResult } from "./entry-keys";
import type { EntryEditor } from "./use-entry-editor";

/** Keeps the row the arrows just moved to on screen, as a caret is kept. */
function showSelectionHead(editor: EntryEditor): void {
  const state = editor.state.get();
  if (state.mode !== "selecting") return;
  const head = document.querySelector(`li[data-entry-row][data-id="${CSS.escape(state.headId)}"]`);
  head?.scrollIntoView({ block: "nearest" });
}

/**
 * The keys of rows selected whole. No row is open then, so no input has the
 * keyboard, and the presses are read from the page. What they do is the
 * editor's to decide (`selectionCommandFor`); only the clipboard is handled here.
 */
export function useRowSelectionKeys(editor: EntryEditor, nodes: EntryNode[]): void {
  const run = useEffectEvent((result: SelectionKeyResult): boolean => {
    switch (result.kind) {
      case "native":
        return false;
      case "command":
        editor.dispatch(result.command);
        showSelectionHead(editor);
        return true;
      case "copy":
        void copyText(copiedRows(nodes, editor.selected.get()));
        return true;
      case "cut":
        // Deleted only once they are on the clipboard, there being no undo to bring them back.
        void copyText(copiedRows(nodes, editor.selected.get())).then((copied) => {
          if (copied) editor.dispatch({ kind: "deleteSelected" });
        });
        return true;
      default:
        return absurd(result);
    }
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // The press that selected the rows from inside a row was that row's, and reaches here after it.
      if (editor.state.get().mode !== "selecting" || event.defaultPrevented) return;
      // A dialog or a field elsewhere on the page has the keyboard, and its keys are its own.
      const focused = document.activeElement;
      if (focused && focused !== document.body && !focused.closest("[data-entry-page]")) return;
      if (run(selectionCommandFor(event))) event.preventDefault();
    }
    // A press anywhere drops the selection, as a click drops selected text; a press on a row then opens it.
    function onPointerDown() {
      editor.dispatch({ kind: "clearSelection" });
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [editor]);
}
