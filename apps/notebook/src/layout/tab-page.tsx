import { PageCover } from "@studio/app";
import { ScrollArea, ScrollAreaViewport } from "@studio/ui";
import { cx } from "class-variance-authority";
import type { ReactNode } from "react";

/**
 * A tab other than Home: its title and actions, then its content across the
 * pane, scrolling clear of the tab bar. A narrow screen has `PageCover`'s large
 * title under a bar of actions; a wide one, a row above the content.
 * `className` styles the content, for its gaps and width.
 */
export function TabPage({
  title,
  actions,
  className,
  children,
}: {
  title: string;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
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
          <div className="flex w-full grow flex-col px-4 pb-10 max-lg:pt-5 max-lg:pb-(--tab-bar-clearance) lg:px-6">
            <header className="mb-2 flex min-h-10 items-center gap-2 max-lg:hidden">
              <h1 className="flex-1 text-title">{title}</h1>
              {actions}
            </header>
            <div className={cx("flex grow flex-col", className)}>{children}</div>
          </div>
        </ScrollAreaViewport>
      </ScrollArea>
    </div>
  );
}
