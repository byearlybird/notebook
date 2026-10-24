import { Button, Tooltip } from "@studio/ui";
import type { ButtonProps } from "@studio/ui";
import type { ReactElement } from "react";
import { SHORTCUTS, shortcutLabel } from "./entry-keys";
import type { ToolName } from "./entry-keys";

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** A toolbar control's tooltip, with the shortcut that does the same. */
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
    <Tooltip label={label} shortcut={shortcutLabel(SHORTCUTS[tool], IS_MAC)}>
      {children}
    </Tooltip>
  );
}

/**
 * An icon button on the entry toolbar. Its label names it and titles its
 * tooltip; without `onClick` it is disabled, as the row doesn't offer it.
 */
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
