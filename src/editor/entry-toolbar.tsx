import { useStore } from "@nanostores/react";
import { CheckSquareIcon, NoteIcon, TextIndentIcon, TextOutdentIcon } from "@phosphor-icons/react";
import { isCoarsePointer, ToggleGroup, ToggleGroupItem } from "@byearlybird/ui";
import type { ReactNode } from "react";
import type { EntryKind } from "../libs/entries/entry-schema";
import { $keyboardInsetPx } from "../shared/keyboard-inset";
import { ToolBar, ToolDivider } from "./tool-bar";
import { ToolButton, ToolTooltip } from "./tool-button";

export function EntryToolbar({
  kind,
  onSetKind,
  onIndent,
  onOutdent,
  menu,
}: {
  kind: EntryKind;
  onSetKind: (kind: EntryKind) => void;
  onIndent?: () => void;
  onOutdent?: () => void;
  menu: ReactNode;
}) {
  const keyboardInsetPx = useStore($keyboardInsetPx);
  const docked = isCoarsePointer();
  return (
    <ToolBar
      label="Entry tools"
      placement={docked ? "docked" : "floating"}
      style={docked ? { bottom: keyboardInsetPx } : undefined}
    >
      <ToggleGroup<EntryKind>
        aria-label="Entry type"
        value={[kind]}
        onValueChange={([nextKind]) => {
          if (nextKind) onSetKind(nextKind);
        }}
      >
        <ToolTooltip tool="note" label="Note">
          <ToggleGroupItem aria-label="Note" value="note">
            <NoteIcon />
          </ToggleGroupItem>
        </ToolTooltip>
        <ToolTooltip tool="task" label="Task">
          <ToggleGroupItem aria-label="Task" value="task">
            <CheckSquareIcon />
          </ToggleGroupItem>
        </ToolTooltip>
      </ToggleGroup>
      <ToolDivider />
      <ToolButton tool="outdent" label="Outdent" onClick={onOutdent}>
        <TextOutdentIcon />
      </ToolButton>
      <ToolButton tool="indent" label="Indent" onClick={onIndent}>
        <TextIndentIcon />
      </ToolButton>
      <ToolDivider />
      {menu}
    </ToolBar>
  );
}
