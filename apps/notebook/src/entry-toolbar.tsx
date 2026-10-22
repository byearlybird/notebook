import {
  CheckCircleIcon,
  CircleHalfIcon,
  NoteIcon,
  TextIndentIcon,
  TextOutdentIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { Button, ToggleGroup, ToggleGroupItem } from "@studio/ui";
import { cva } from "class-variance-authority";
import type { MouseEvent, ReactNode } from "react";
import type { EntryKind } from "./entries/entry-schema.ts";
import { useKeyboardInsetPx } from "./use-keyboard-inset.ts";

/** The toolbar floats clear of the keyboard rather than docking to it. */
const FLOAT_GAP_PX = 8;

/**
 * A touch keyboard can't send the row's shortcuts and covers the bottom of the
 * screen, so there the toolbar spans the width just above it. Elsewhere it
 * floats under the row being edited, as wide as its buttons.
 */
const toolbar = cva(
  "z-40 flex items-center gap-1 rounded-control border border-border bg-surface p-1 shadow-xl",
  {
    variants: {
      placement: {
        aboveKeyboard: "fixed inset-x-2",
        belowRow: "absolute top-full left-4 mt-1 w-max",
      },
    },
  },
);

/** Read once, like Sortable's setup: a device doesn't swap its primary pointer mid-session. */
const IS_COARSE_POINTER = window.matchMedia("(pointer: coarse)").matches;

/** Leaving the textarea commits the row, so a press here must not take focus from it. */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

/** The row's keyboard shortcuts -- Tab, Shift+Tab, ⌘⇧L -- as buttons, plus delete. */
export function EntryToolbar({
  kind,
  onIndent,
  onOutdent,
  onDelete,
  onSetKind,
  extra,
}: {
  kind: EntryKind;
  onIndent?: () => void;
  onOutdent?: () => void;
  onDelete?: () => void;
  onSetKind: (kind: EntryKind) => void;
  /** A tool only some rows offer, shown at the end. */
  extra?: ReactNode;
}) {
  const keyboardInsetPx = useKeyboardInsetPx();

  return (
    <div
      role="toolbar"
      aria-label="Entry tools"
      className={toolbar({ placement: IS_COARSE_POINTER ? "aboveKeyboard" : "belowRow" })}
      style={IS_COARSE_POINTER ? { bottom: keyboardInsetPx + FLOAT_GAP_PX } : undefined}
    >
      <ToggleGroup<EntryKind>
        aria-label="Entry type"
        value={[kind]}
        onValueChange={([nextKind]) => {
          // Pressing the pressed kind again empties the group; a row always has a kind.
          if (nextKind) onSetKind(nextKind);
        }}
      >
        <ToggleGroupItem aria-label="Note" value="note" onMouseDown={keepFocus}>
          <NoteIcon />
        </ToggleGroupItem>
        <ToggleGroupItem aria-label="Task" value="task" onMouseDown={keepFocus}>
          <CheckCircleIcon />
        </ToggleGroupItem>
        <ToggleGroupItem aria-label="Mood" value="mood" onMouseDown={keepFocus}>
          <CircleHalfIcon className="rotate-90" />
        </ToggleGroupItem>
      </ToggleGroup>
      <div role="separator" aria-orientation="vertical" className="mx-1 h-5 w-px bg-border" />
      <Button
        intent="ghost"
        size="icon"
        aria-label="Outdent"
        disabled={!onOutdent}
        onMouseDown={keepFocus}
        onClick={onOutdent}
      >
        <TextOutdentIcon />
      </Button>
      <Button
        intent="ghost"
        size="icon"
        aria-label="Indent"
        disabled={!onIndent}
        onMouseDown={keepFocus}
        onClick={onIndent}
      >
        <TextIndentIcon />
      </Button>
      <Button
        intent="ghost"
        size="icon"
        aria-label="Delete"
        disabled={!onDelete}
        onMouseDown={keepFocus}
        onClick={onDelete}
      >
        <TrashIcon />
      </Button>
      <span className="flex-1" />
      {extra}
    </div>
  );
}
