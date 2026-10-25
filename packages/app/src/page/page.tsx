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
 */
export function Page({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div
        className={cx(
          "mx-auto flex min-h-full max-w-3xl flex-col gap-5 px-4 pb-[calc(var(--bottom-bar-height)+1.5rem)] lg:px-6 lg:pb-6",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
