import { ScrollArea, ScrollAreaViewport } from "@byearlybird/ui";
import type { ScrollAreaViewportProps } from "@byearlybird/ui";
import { cx } from "class-variance-authority";

export function ScrollPane({ className, ...props }: ScrollAreaViewportProps) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg [anchor-name:--notes-column] max-lg:order-last lg:h-full">
      {/* Lands a stuck day header level with the sidebar headings. Padding on the
          scroller can't: it's inside the scrollport a sticky header pins to. */}
      <div className="h-4 shrink-0 max-lg:hidden" aria-hidden="true" />
      <ScrollArea className="flex-1">
        <ScrollAreaViewport
          {...props}
          className={cx("overscroll-contain max-md:pb-(--tab-bar-clearance)", className)}
        />
      </ScrollArea>
    </div>
  );
}
