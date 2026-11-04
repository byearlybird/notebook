import { cx } from "class-variance-authority";
import type { ReactNode } from "react";

/**
 * A screen, or on desktop one column of it. The document never scrolls (see
 * @studio/ui's theme), so each page owns its scrolling: the outer element
 * scrolls, keeping its scrollbar at the edge. The content fills the width and
 * starts at the same left edge on every page; `className` styles it, and a page
 * of long lines or form fields caps its own width there.
 *
 * On phones the content clears `--bottom-bar-height`, which each app declares
 * as its tallest bottom bar plus the safe area, so no page has to pad for its
 * own bar. On desktop there's no bottom bar to clear.
 *
 * A top-level screen passes a `PageCover` as `cover`, its header with a large
 * title.
 */
export function Page({
  className,
  cover,
  children,
}: {
  className?: string;
  cover?: ReactNode;
  children: ReactNode;
}) {
  return (
    // A column so the content fills only what the cover leaves: at full
    // height under it, an empty page would scroll by the cover's height.
    <div className="flex h-full flex-col overflow-y-auto overscroll-contain">
      {cover}
      <div
        className={cx(
          "flex w-full grow flex-col gap-5 px-4 pb-[calc(var(--bottom-bar-height)+1.5rem)] lg:px-6 lg:pb-6",
          cover !== undefined && "pt-5",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The header of a top-level screen: a sticky bar of actions and a large title,
 * on the page itself. As the title scrolls under the bar, the bar draws its
 * edge and echoes the title, as `PageHeader` does.
 */
export function PageCover({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <>
      <div className="sticky top-0 z-20 flex h-[calc(var(--safe-top)+3rem)] items-end justify-end gap-1 vellum-flush px-4 pt-(--safe-top) edge-on-scroll lg:px-6">
        {/* The h1 below names the page for assistive tech; this is its echo */}
        <p
          aria-hidden
          className="mr-auto h-10 min-w-0 flex-1 truncate text-subhead leading-10 appear-on-scroll"
        >
          {title}
        </p>
        {actions}
      </div>
      <div className="px-4 pt-1 pb-6 lg:px-6">
        <h1 className="text-title">{title}</h1>
      </div>
    </>
  );
}
