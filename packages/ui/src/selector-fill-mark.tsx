import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { Ref } from "react";

const selectorFillMarkVariants = cva("pointer-events-none absolute top-0 left-0 rounded-control", {
  variants: {
    tone: {
      quiet: "bg-surface-hover ring-1 ring-border-strong",
      accent: "bg-accent-fill/15",
      action: "bg-action",
    },
  },
  defaultVariants: { tone: "quiet" },
});

export interface SelectorFillMarkProps extends VariantProps<typeof selectorFillMarkVariants> {
  ref: Ref<HTMLSpanElement>;
  className?: string;
}

/**
 * Render it as the container's first child and give the items `relative` so they paint above it.
 */
export function SelectorFillMark({ ref, tone, className }: SelectorFillMarkProps) {
  return (
    <span ref={ref} aria-hidden hidden className={selectorFillMarkVariants({ tone, className })} />
  );
}
