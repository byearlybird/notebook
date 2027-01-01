import { ListIndentIncreaseIcon, ListIndentDecreaseIcon } from "lucide-react";
import { isCoarsePointer, ToggleGroup, ToggleGroupItem } from "@byearlybird/ui";
import type { ReactNode } from "react";
import type { EntryKind } from "../libs/entries/entry-schema";
import { NoteDot, TaskStatusIcon } from "./entry-glyph";
import { ToolBar, ToolDivider, ToolGroup } from "./tool-bar";
import { ToolButton, ToolTooltip } from "./tool-button";

export function EntryToolbar({
  kind,
  onSetKind,
  onIndent,
  onOutdent,
  styleTools,
  menu,
}: {
  kind: EntryKind;
  onSetKind: (kind: EntryKind) => void;
  onIndent?: () => void;
  onOutdent?: () => void;
  styleTools: ReactNode;
  menu: ReactNode;
}) {
  return (
    <ToolBar label="Entry tools" align={isCoarsePointer() ? "spread" : "center"}>
      <ToolGroup>
        <ToggleGroup<EntryKind>
          aria-label="Entry type"
          value={[kind]}
          onValueChange={([nextKind]) => {
            if (nextKind) onSetKind(nextKind);
          }}
        >
          <ToolTooltip tool="note" label="Note">
            <ToggleGroupItem aria-label="Note" value="note">
              <NoteDot />
            </ToggleGroupItem>
          </ToolTooltip>
          <ToolTooltip tool="task" label="Task">
            <ToggleGroupItem aria-label="Task" value="task">
              <TaskStatusIcon status="incomplete" />
            </ToggleGroupItem>
          </ToolTooltip>
        </ToggleGroup>
      </ToolGroup>
      <ToolGroup>
        {styleTools}
        <ToolDivider />
        <ToolButton tool="outdent" label="Outdent" onClick={onOutdent}>
          <ListIndentDecreaseIcon />
        </ToolButton>
        <ToolButton tool="indent" label="Indent" onClick={onIndent}>
          <ListIndentIncreaseIcon />
        </ToolButton>
        <ToolDivider />
        {menu}
      </ToolGroup>
    </ToolBar>
  );
}
