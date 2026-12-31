import { TooltipProvider } from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { CSSProperties, MouseEvent, ReactNode } from "react";

/**
 * Docked, it sits on a touch keyboard. The vellum carries on below the strip (`after:`), under the
 * see-through bar Safari puts on the keyboard in a browser tab, where the page would otherwise show
 * through. Floating, it is anchored to `--notes-column` (`ScrollPane`), or centred in the window
 * where anchoring isn't supported.
 */
const toolBar = cva("z-40 flex items-center border-vellum-edge vellum shadow-float", {
  variants: {
    placement: {
      docked:
        "fixed inset-x-0 gap-1 rounded-t-overlay border-t px-2 pt-2 pb-1 after:absolute after:inset-x-0 after:top-full after:h-30 after:bg-vellum after:content-['']",
      floating:
        "fixed bottom-6 left-1/2 w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 gap-1 rounded-control border p-1 [position-anchor:--notes-column] max-md:bottom-(--tab-bar-clearance) md:left-[anchor(center)] pointer-coarse:gap-0",
    },
  },
});

type Placement = NonNullable<VariantProps<typeof toolBar>["placement"]>;

/**
 * Leaving the textarea commits the row, and a focused button would take the keys meant for selected
 * rows, so a press on the bar must not move focus. Set once on the bar: mousedown bubbles from every
 * button, and the browser moves focus only after the whole dispatch.
 */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

export function ToolBar({
  label,
  placement,
  style,
  children,
}: {
  label: string;
  placement: Placement;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <TooltipProvider>
      <div
        role="toolbar"
        aria-label={label}
        className={toolBar({ placement })}
        style={style}
        onMouseDown={keepFocus}
      >
        {children}
      </div>
    </TooltipProvider>
  );
}

export function ToolDivider() {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      className="mx-1 h-5 w-px shrink-0 bg-border pointer-coarse:mx-0"
    />
  );
}
