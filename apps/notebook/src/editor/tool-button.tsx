import { Button, Tooltip } from "@byearlybird/ui";
import type { ButtonProps } from "@byearlybird/ui";
import type { ReactElement } from "react";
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
  disabled = !onClick,
  ...props
}: Omit<ButtonProps, "intent" | "size" | "aria-label"> & { tool: ToolName; label: string }) {
  return (
    <ToolTooltip tool={tool} label={label}>
      <Button
        {...props}
        intent="ghost"
        size="icon"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      />
    </ToolTooltip>
  );
}
