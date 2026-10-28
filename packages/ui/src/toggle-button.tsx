import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

const toggleButtonVariants = cva(
  "inline-flex size-10 shrink-0 items-center justify-center rounded-control border text-text transition-colors duration-150 outline-none select-none hover:not-data-pressed:not-data-disabled:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-fill-disabled data-disabled:text-text-disabled motion-reduce:transition-none [&>svg]:size-4.5",
  {
    variants: {
      intent: {
        neutral: "border-border-strong data-pressed:border-text data-pressed:bg-surface-hover",
        primary:
          "border-border-strong data-pressed:border-action data-pressed:bg-action data-pressed:text-on-fill",
        accent:
          "border-border-strong data-pressed:border-accent-fill data-pressed:bg-accent-fill data-pressed:text-on-fill",
        // Borderless until pressed, for a toggle among ghost buttons.
        ghost: "border-transparent data-pressed:border-border-strong data-pressed:bg-surface-hover",
      },
    },
    defaultVariants: {
      intent: "neutral",
    },
  },
);

export interface ToggleButtonProps
  extends Omit<BaseToggle.Props, "className">, VariantProps<typeof toggleButtonVariants> {
  className?: string;
}

/**
 * A circular icon button that stays pressed -- favourite, pin, mute. The icon
 * is its only content, so it needs an `aria-label`; the pressed state is
 * announced from `aria-pressed`, so the label names the thing, not the state.
 */
export function ToggleButton({ className, intent, ...props }: ToggleButtonProps) {
  return <BaseToggle {...props} className={toggleButtonVariants({ intent, className })} />;
}
