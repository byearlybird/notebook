import { CircleIcon, DotIcon, TextIndentIcon, TextOutdentIcon } from "@phosphor-icons/react";
import { Button, SegmentedControl, SegmentedControlItem } from "@studio/ui";
import type { MouseEvent } from "react";
import type { EntryKind } from "./entries/entry-schema.ts";
import { useKeyboardInsetPx } from "./use-keyboard-inset.ts";

/** The toolbar floats clear of the keyboard rather than docking to it. */
const FLOAT_GAP_PX = 8;

/** Leaving the textarea commits the row, so a press here must not take focus from it. */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

/**
 * The row's keyboard shortcuts -- Tab, Shift+Tab, ⌘⇧L -- as buttons, for a
 * touch keyboard that cannot send them. It floats just above that keyboard and
 * shows only where the primary pointer is coarse.
 */
export function EntryToolbar({
  kind,
  onIndent,
  onOutdent,
  onSetKind,
}: {
  kind: EntryKind;
  onIndent?: () => void;
  onOutdent?: () => void;
  onSetKind: (kind: EntryKind) => void;
}) {
  const keyboardInsetPx = useKeyboardInsetPx();

  return (
    <div
      role="toolbar"
      aria-label="Entry tools"
      className="fixed inset-x-2 z-40 hidden items-center gap-1 rounded-control border border-border bg-surface p-1 shadow-xl pointer-coarse:flex"
      style={{ bottom: keyboardInsetPx + FLOAT_GAP_PX }}
    >
      <SegmentedControl
        aria-label="Entry type"
        value={kind}
        onValueChange={(value: unknown) => {
          if (value === "note" || value === "task") onSetKind(value);
        }}
      >
        <SegmentedControlItem value="note" onMouseDown={keepFocus}>
          <DotIcon weight="bold" />
          Note
        </SegmentedControlItem>
        <SegmentedControlItem value="task" onMouseDown={keepFocus}>
          <CircleIcon />
          Task
        </SegmentedControlItem>
      </SegmentedControl>
      <span className="flex-1" />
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
    </div>
  );
}
