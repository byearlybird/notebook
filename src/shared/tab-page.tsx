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

function PageCover({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <>
      <div className="sticky top-0 z-20 flex h-[calc(var(--safe-top)+3rem)] shrink-0 items-end justify-end gap-1 vellum-flush px-4 pt-(--safe-top) edge-on-scroll lg:px-6">
        <p
          aria-hidden
          className="mr-auto h-10 min-w-0 flex-1 truncate text-subhead leading-10 appear-on-scroll"
        >
          {title}
        </p>
        {actions}
      </div>
      <div className="flex w-full items-center gap-6 px-4 pt-1 pb-4 lg:px-6">
        <h1 className="page-title">{title}</h1>
      </div>
    </>
  );
}
