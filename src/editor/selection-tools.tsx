import { useStore } from "@nanostores/react";
import {
  CalendarBlankIcon,
  CheckIcon,
  CheckSquareIcon,
  CopyIcon,
  PushPinIcon,
  PushPinSlashIcon,
  SquareIcon,
  TextIndentIcon,
  TextOutdentIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@byearlybird/ui";
import { useEffect, useEffectEvent, useState } from "react";
import type { EntryNode } from "../libs/entries/entry-model";
import { copiedRows } from "../libs/entries/entry-copy";
import { historyCommandFor, selectionCommandFor } from "../libs/entries/entry-keys";
import type { SelectionKeyResult } from "../libs/entries/entry-keys";
import { useLastRead } from "../shared/use-last-read";
import { copyText } from "../utils/copy-text";
import { plural } from "../utils/plural";
import { absurd } from "../utils/result";
import { MoveToDatePicker } from "./move-to-date-picker";
import { ToolBar, ToolDivider, ToolGroup } from "./tool-bar";
import { ToolButton } from "./tool-button";
import type { EntryEditor } from "./use-entry-editor";

const COPIED_FEEDBACK_MS = 1500;

export function SelectionTools({
  editor,
  nodes,
  today,
}: {
  editor: EntryEditor;
  nodes: EntryNode[];
  today: Date;
}) {
  const { dispatch } = editor;
  const selection = useStore(editor.selection);
  const prompt = selection?.prompt ?? null;

  const copy = () => copyText(copiedRows(nodes, selection?.ids ?? new Set()));
  const cancelPrompt = () => dispatch({ kind: "cancelPrompt" });

  useSelectionKeys(editor, (result) => {
    if (prompt) return false;
    switch (result.kind) {
      case "native":
        return false;
      case "command":
        dispatch(result.command);
        showSelectionHead(editor);
        return true;
      case "copy":
        void copy();
        return true;
      case "cut":
        // Deleted only once they are on the clipboard, there being no undo to bring them back.
        void copy().then((copied) => {
          if (copied) dispatch({ kind: "deleteSelected" });
        });
        return true;
      default:
        return absurd(result);
    }
  });

  const movingDayKey = prompt?.kind === "date" ? selection?.dayKey : null;
  const datePick = movingDayKey
    ? {
        dayKey: movingDayKey,
        moveTo: (date: Date) => dispatch({ kind: "moveSelectedToDay", date }),
        cancel: cancelPrompt,
      }
    : null;

  return (
    <>
      {selection ? (
        <ToolBar label="Selection tools" align="center">
          <ToolGroup>
            <ToolButton
              tool="outdent"
              label="Outdent"
              onClick={
                selection.canOutdent
                  ? () => dispatch({ kind: "nestSelected", direction: "out" })
                  : undefined
              }
            >
              <TextOutdentIcon />
            </ToolButton>
            <ToolButton
              tool="indent"
              label="Indent"
              onClick={
                selection.canIndent
                  ? () => dispatch({ kind: "nestSelected", direction: "in" })
                  : undefined
              }
            >
              <TextIndentIcon />
            </ToolButton>
            <ToolButton
              tool="complete"
              label={selection.nextStatus === "incomplete" ? "Reopen" : "Complete"}
              onClick={selection.nextStatus ? () => dispatch({ kind: "tickSelected" }) : undefined}
            >
              {selection.nextStatus === "incomplete" ? <SquareIcon /> : <CheckSquareIcon />}
            </ToolButton>
            <ToolButton
              tool="pin"
              label={selection.nextPinned === false ? "Unpin" : "Pin"}
              onClick={
                selection.nextPinned === null ? undefined : () => dispatch({ kind: "pinSelected" })
              }
            >
              {selection.nextPinned === false ? <PushPinSlashIcon /> : <PushPinIcon />}
            </ToolButton>
            <ToolButton
              tool="moveToDate"
              label="Move to date"
              onClick={selection.dayKey ? () => dispatch({ kind: "askDate" }) : undefined}
            >
              <CalendarBlankIcon />
            </ToolButton>
            <CopyButton onCopy={copy} />
            <ToolButton
              tool="delete"
              label="Delete"
              onClick={() => dispatch({ kind: "askDelete" })}
            >
              <TrashIcon />
            </ToolButton>
            <ToolDivider />
            <Button intent="ghost" size="sm" onClick={() => dispatch({ kind: "clearSelection" })}>
              Done
            </Button>
          </ToolGroup>
        </ToolBar>
      ) : null}
      <MoveToDatePicker datePick={datePick} today={today} />
      <DeleteDialog
        count={prompt?.kind === "delete" ? selection?.ids.size : undefined}
        onCancel={cancelPrompt}
        onDelete={() => dispatch({ kind: "deleteSelected" })}
      />
    </>
  );
}

function useSelectionKeys(editor: EntryEditor, run: (result: SelectionKeyResult) => boolean): void {
  const runKey = useEffectEvent(run);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const { mode } = editor.state.get();
      // The press that selected the rows from inside a row was that row's, and reaches here after it.
      if (mode === "editing" || event.defaultPrevented) return;
      const focused = document.activeElement;
      if (focused && focused !== document.body && !focused.closest("[data-entry-page]")) return;
      const historyCommand = historyCommandFor(event);
      const result: SelectionKeyResult = historyCommand
        ? { kind: "command", command: historyCommand }
        : selectionCommandFor(event);
      if (mode === "idle" && !historyCommand) return;
      if (runKey(result)) event.preventDefault();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [editor]);
}

function showSelectionHead(editor: EntryEditor): void {
  const state = editor.state.get();
  if (state.mode !== "selecting") return;
  const head = document.querySelector(`li[data-entry-row][data-id="${CSS.escape(state.headId)}"]`);
  head?.scrollIntoView({ block: "nearest" });
}

function DeleteDialog({
  count,
  onCancel,
  onDelete,
}: {
  count: number | undefined;
  onCancel: () => void;
  onDelete: () => void;
}) {
  // Kept after it closes, so the title doesn't change as the dialog animates away.
  const shownCount = useLastRead(count) ?? 0;
  return (
    <Dialog
      open={count !== undefined}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onCancel();
      }}
    >
      <DialogPopup>
        <DialogTitle>Delete {plural(shownCount, "entry", "entries")}?</DialogTitle>
        <DialogDescription>
          This includes anything nested under them. It can't be undone.
        </DialogDescription>
        <DialogActions>
          <DialogCancel />
          <Button intent="danger" onClick={onDelete}>
            Delete
          </Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}

function CopyButton({ onCopy }: { onCopy: () => Promise<boolean> }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <ToolButton
      tool="copy"
      label={copied ? "Copied" : "Copy text"}
      onClick={() => void onCopy().then(setCopied)}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </ToolButton>
  );
}
