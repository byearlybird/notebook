import { useEffect, useEffectEvent } from "react";
import { absurd } from "../utils/result";
import { copyText } from "../utils/copy-text";
import type { EntryNode } from "../libs/entries/entry-model";
import { copiedRows } from "../libs/entries/entry-copy";
import { selectionCommandFor } from "../libs/entries/entry-keys";
import type { SelectionKeyResult } from "../libs/entries/entry-keys";
import type { EntryEditor } from "./use-entry-editor";

function showSelectionHead(editor: EntryEditor): void {
  const state = editor.state.get();
  if (state.mode !== "selecting") return;
  const head = document.querySelector(`li[data-entry-row][data-id="${CSS.escape(state.headId)}"]`);
  head?.scrollIntoView({ block: "nearest" });
}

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
      const focused = document.activeElement;
      if (focused && focused !== document.body && !focused.closest("[data-entry-page]")) return;
      if (run(selectionCommandFor(event))) event.preventDefault();
    }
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
