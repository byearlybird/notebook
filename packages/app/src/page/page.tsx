import { cx } from "class-variance-authority";
import type { ReactNode } from "react";

/**
 * A screen, or on desktop one column of it. The document never scrolls (see
 * @studio/ui's theme), so each page owns its scrolling: the outer element
 * scrolls, keeping its scrollbar at the edge, while the content inside keeps a
 * readable width. `className` styles that content column.
 *
 * On phones the content clears `--bottom-bar-height`, which each app declares
 * as its tallest bottom bar plus the safe area, so no page has to pad for its
 * own bar. On desktop there's no bottom bar to clear.
 *
 * A top-level screen passes a `PageCover` as `cover`, its header in the
 * app's colour, which fades into the page as the content scrolls.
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
          "mx-auto flex w-full max-w-3xl grow flex-col gap-5 px-4 pb-[calc(var(--bottom-bar-height)+1.5rem)] lg:px-6 lg:pb-6",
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
 * on card stock in the app's colour until the page scrolls.
 */
export function PageCover({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <>
      <div className="sticky top-0 z-20 flex h-[calc(var(--safe-top)+3rem)] items-end justify-end gap-1 border-b border-(--cover-edge) px-4 pt-(--safe-top) backdrop-blur-lg on-cover uncover-on-scroll lg:px-6">
        {/* The h1 below names the page for assistive tech; this is its echo */}
        <p
          aria-hidden
          className="mr-auto h-10 min-w-0 flex-1 truncate font-display text-subhead leading-10 appear-on-scroll"
        >
          {title}
        </p>
        {actions}
      </div>
      <div className="px-4 pt-1 pb-6 on-cover uncover-on-scroll lg:px-6">
        <h1 className="mx-auto max-w-3xl font-display text-title font-extrabold">{title}</h1>
      </div>
    </>
  );
}
