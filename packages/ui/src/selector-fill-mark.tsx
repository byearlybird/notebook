import { cx } from "class-variance-authority";
import type { Ref } from "react";

export interface SelectorFillMarkProps {
  ref: Ref<HTMLSpanElement>;
  className?: string;
}

/**
 * The fill itself, in the quiet active style. Render it as the container's
 * first child and give the items `relative` so they paint above it.
 */
export function SelectorFillMark({ ref, className }: SelectorFillMarkProps) {
  return (
    <span
      ref={ref}
      aria-hidden
      // Hidden until the first placement, so it never shows at the container's corner.
      hidden
      className={cx(
        "pointer-events-none absolute top-0 left-0 rounded-control bg-surface-hover ring-1 ring-border-strong",
        className,
      )}
    />
  );
}
