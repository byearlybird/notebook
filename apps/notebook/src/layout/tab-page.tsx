import { PageCover } from "@studio/app";
import { ScrollArea, ScrollAreaViewport } from "@studio/ui";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";

const column = cva(
  "mx-auto flex w-full grow flex-col px-3 pb-10 max-sm:pointer-coarse:px-5 max-lg:pt-5 max-lg:pb-(--tab-bar-clearance) sm:px-6",
  {
    variants: {
      width: { wide: "max-w-3xl", narrow: "max-w-xl" },
    },
    defaultVariants: { width: "wide" },
  },
);

/**
 * A tab other than Home: on a narrow screen its cover, the app's colour fading
 * into the page as it scrolls, then its content in a column that scrolls clear
 * of the tab bar. `className` styles the column, for its gaps.
 */
export function TabPage({
  title,
  actions,
  width,
  className,
  children,
}: {
  title: string;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
} & VariantProps<typeof column>) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg lg:h-full">
      {/* The same band as Home's, so a heading lands level with the sidebar's; WeekView says why. */}
      <div className="h-4 shrink-0 max-lg:hidden" aria-hidden="true" />
      <ScrollArea className="flex-1">
        {/* A column so the content fills only what the cover leaves, as in Page */}
        <ScrollAreaViewport className="flex flex-col overscroll-contain">
          {/* contents, so the cover's bar sticks to the viewport rather than this wrapper */}
          <div className="contents lg:hidden">
            <PageCover title={title} actions={actions} />
          </div>
          <div className={column({ width, className })}>{children}</div>
        </ScrollAreaViewport>
      </ScrollArea>
    </div>
  );
}
