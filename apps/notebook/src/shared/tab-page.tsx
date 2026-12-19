import { PageCover } from "@studio/app";
import { cx } from "class-variance-authority";
import type { ReactNode } from "react";
import { ScrollPane } from "./scroll-pane";

export function TabPage({
  title,
  actions,
  className,
  children,
}: {
  title: string;
  /** Controls at the end of the title's row, kept in view as the page scrolls on a phone */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <ScrollPane className="flex flex-col">
      {/* contents, so the cover's bar sticks to the viewport rather than this wrapper */}
      <div className="contents lg:hidden">
        <PageCover title={title} actions={actions} />
      </div>
      <div className="flex w-full grow flex-col px-4 pb-10 lg:px-6">
        <header className="mb-2 flex min-h-10 items-center gap-1 max-lg:hidden">
          <h1 className="me-auto page-title">{title}</h1>
          {actions}
        </header>
        <div className={cx("flex grow flex-col", className)}>{children}</div>
      </div>
    </ScrollPane>
  );
}
