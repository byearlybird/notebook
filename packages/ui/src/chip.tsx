import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

const chipVariants = cva(
  "inline-flex shrink-0 items-center gap-1 rounded-control border px-2 py-0.5 text-caption font-semibold whitespace-nowrap tabular-nums [&>svg]:size-3",
  {
    variants: {
      // Only the tone carries meaning, so each is a status: on target, short of it, past it
      tone: {
        neutral: "border-border bg-surface-hover text-text-muted",
        success: "border-success-border text-success",
        info: "border-info-border text-info",
        danger: "border-danger-border text-danger",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export interface ChipProps
  extends Omit<ComponentPropsWithRef<"span">, "className">, VariantProps<typeof chipVariants> {
  className?: string;
}

/**
 * A short reading, such as a score with its icon, toned by how it stands:
 * `success` on target, `info` short of it, `danger` past it. Where `Badge`
 * names something, a chip reports on it. Give it a `title` or nearby text that
 * says what the number is, since the icon alone doesn't.
 */
export function Chip({ className, tone, ...props }: ChipProps) {
  return <span {...props} className={chipVariants({ tone, className })} />;
}
