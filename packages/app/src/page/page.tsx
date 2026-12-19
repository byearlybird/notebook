import { cx } from "class-variance-authority";
import type { ReactNode } from "react";

/**
 * The document never scrolls (see @byearlybird/ui's theme), so each page owns its scrolling. Each app
 * declares `--bottom-bar-height` as its tallest bottom bar plus the safe area.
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
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function PageCover({
  title,
  actions,
  titleAccessory,
  className,
}: {
  title: string;
  actions?: ReactNode;
  /** A control at the end of the title's row; unlike `actions`, it scrolls away with the title */
  titleAccessory?: ReactNode;
  /** Styles the title's row: pass the content's width here too, so a `titleAccessory` ends where the content does */
  className?: string;
}) {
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
      <div className={cx("flex w-full items-center gap-6 px-4 pt-1 pb-4 lg:px-6", className)}>
        <h1 className="page-title">{title}</h1>
        {titleAccessory && <div className="ms-auto">{titleAccessory}</div>}
      </div>
    </>
  );
}
