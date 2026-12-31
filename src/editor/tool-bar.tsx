import { TooltipProvider } from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { MouseEvent, ReactNode } from "react";

/**
 * Presses between its groups reach the page. Centred, it is anchored to `--notes-column`
 * (`ScrollPane`), or centred in the window where anchoring isn't supported.
 */
const toolBar = cva(
  "pointer-events-none fixed bottom-[max(var(--resting-bottom),calc(var(--keyboard-inset,0px)+0.5rem))] z-40 flex items-center gap-2 **:disabled:pointer-events-none [--resting-bottom:1.5rem] max-md:[--resting-bottom:var(--tab-bar-clearance)]",
  {
    variants: {
      align: {
        center:
          "left-1/2 w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 [position-anchor:--notes-column] md:left-[anchor(center)]",
        spread: "inset-x-2 justify-between",
        /**
         * The bottom margin keeps it clear of the entry's own tools, flipping it over the link if
         * need be. Without anchoring it is hidden: links still open from a row not being edited.
         */
        link: "top-0 mt-1 mb-14 w-max not-supports-[position-area:bottom]:hidden [position-anchor:--caret-link] [position-area:bottom_span-right] [position-try-fallbacks:flip-block]",
      },
    },
  },
);

type ToolBarAlign = NonNullable<VariantProps<typeof toolBar>["align"]>;

/**
 * Leaving the text commits the row, and a focused button would take the keys meant for selected
 * rows, so a press on the bar must not move focus. Set once on the bar: mousedown bubbles from every
 * button, and the browser moves focus only after the whole dispatch. A disabled button swallows its
 * mousedown, so `toolBar` lets presses fall through it to the bar.
 */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

export function ToolBar({
  label,
  align,
  children,
}: {
  label: string;
  align: ToolBarAlign;
  children: ReactNode;
}) {
  return (
    <TooltipProvider>
      <div role="toolbar" aria-label={label} className={toolBar({ align })} onMouseDown={keepFocus}>
        {children}
      </div>
    </TooltipProvider>
  );
}

export function ToolGroup({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-control border border-vellum-edge p-1 vellum shadow-float pointer-coarse:gap-0">
      {children}
    </div>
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
