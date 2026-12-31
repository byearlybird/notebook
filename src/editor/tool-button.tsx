import { Button, Tooltip } from "@byearlybird/ui";
import type { ReactElement, ReactNode } from "react";
import { SHORTCUTS, shortcutLabel } from "../libs/entries/entry-keys";
import type { ToolName } from "../libs/entries/entry-keys";

export function ToolTooltip({
  tool,
  label,
  children,
}: {
  tool: ToolName;
  label: string;
  children: ReactElement;
}) {
  return (
    <Tooltip label={label} shortcut={shortcutLabel(SHORTCUTS[tool])}>
      {children}
    </Tooltip>
  );
}

export function ToolButton({
  tool,
  label,
  onClick,
  children,
}: {
  tool: ToolName;
  label: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <ToolTooltip tool={tool} label={label}>
      <Button intent="ghost" size="icon" aria-label={label} disabled={!onClick} onClick={onClick}>
        {children}
      </Button>
    </ToolTooltip>
  );
}
