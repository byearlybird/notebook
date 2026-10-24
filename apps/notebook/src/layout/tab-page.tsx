import { ScrollArea, ScrollAreaViewport } from "@studio/ui";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";
import { PageTopBar } from "./page-top-bar";

const column = cva(
  "mx-auto flex min-h-full w-full flex-col px-3 pb-10 max-sm:pointer-coarse:px-5 max-lg:pb-(--tab-bar-clearance) sm:px-6",
  {
    variants: {
      width: { wide: "max-w-3xl", narrow: "max-w-xl" },
    },
    defaultVariants: { width: "wide" },
  },
);

/**
 * A tab other than Home: its title bar on a narrow screen, then its content in
 * a column that scrolls clear of the tab bar. `className` styles the column,
 * for its gaps.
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
      <PageTopBar title={<span className="px-2">{title}</span>} actions={actions} />
      {/* The same band as Home's, so a heading lands level with the sidebar's; WeekView says why. */}
      <div className="h-4 shrink-0 max-lg:hidden" aria-hidden="true" />
      <ScrollArea className="flex-1">
        <ScrollAreaViewport className="overscroll-contain">
          <div className={column({ width, className })}>{children}</div>
        </ScrollAreaViewport>
      </ScrollArea>
    </div>
  );
}
