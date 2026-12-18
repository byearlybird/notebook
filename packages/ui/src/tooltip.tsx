import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import type { ReactElement } from "react";

export const TooltipProvider = BaseTooltip.Provider;

export interface TooltipProps {
  children: ReactElement;
  label: string;
  shortcut?: string;
}

/** Touch doesn't open it, so nothing may rely on it. */
export function Tooltip({ children, label, shortcut }: TooltipProps) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side="top" sideOffset={8} className="z-70">
          <BaseTooltip.Popup className="flex origin-(--transform-origin) items-center gap-2 rounded-detail border border-vellum-edge vellum px-2 py-1 text-caption text-text shadow-float transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-97 data-ending-style:opacity-0 data-instant:transition-none data-starting-style:scale-97 data-starting-style:opacity-0 motion-reduce:transition-none">
            {label}
            {shortcut ? <kbd className="font-sans text-text-muted">{shortcut}</kbd> : null}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
