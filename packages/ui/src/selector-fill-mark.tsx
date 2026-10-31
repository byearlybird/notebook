import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { Ref } from "react";

const selectorFillMarkVariants = cva("pointer-events-none absolute top-0 left-0 rounded-control", {
  variants: {
    // `accent` tints the fill with the app's colour, for a bar that sits on vellum.
    tone: {
      quiet: "bg-surface-hover ring-1 ring-border-strong",
      accent: "bg-accent-fill/15",
      // A solid fill carrying `on-fill`, for a choice in a form.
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
 * The fill itself, in the quiet active style unless `tone` says otherwise.
 * Render it as the container's first child and give the items `relative` so
 * they paint above it.
 */
export function SelectorFillMark({ ref, tone, className }: SelectorFillMarkProps) {
  return (
    <span
      ref={ref}
      aria-hidden
      // Hidden until the first placement, so it never shows at the container's corner.
      hidden
      className={selectorFillMarkVariants({ tone, className })}
    />
  );
}
