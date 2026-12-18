import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

const chipVariants = cva(
  "inline-flex shrink-0 items-center gap-1 rounded-control border px-2 py-0.5 text-caption font-semibold whitespace-nowrap tabular-nums [&>svg]:size-3",
  {
    variants: {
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

export function Chip({ className, tone, ...props }: ChipProps) {
  return <span {...props} className={chipVariants({ tone, className })} />;
}
