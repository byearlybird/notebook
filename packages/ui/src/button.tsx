import { Button as BaseButton } from "@base-ui/react/button";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-control whitespace-nowrap select-none pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:text-text-disabled [&>svg]:size-4",
  {
    variants: {
      intent: {
        danger:
          "bg-danger text-on-fill hover:bg-danger-hover disabled:bg-fill-disabled disabled:hover:bg-fill-disabled",
        ghost:
          "text-text-muted hover:bg-surface-hover hover:text-text disabled:hover:bg-transparent disabled:hover:text-text-disabled",
        "outline-danger":
          "border border-danger-border text-danger hover:bg-surface-hover disabled:border-border disabled:hover:bg-transparent",
        primary:
          "bg-action text-on-fill hover:bg-action-hover disabled:bg-fill-disabled disabled:hover:bg-fill-disabled",
        secondary:
          "border border-border bg-surface text-text hover:border-border-strong hover:bg-surface-hover disabled:bg-fill-disabled disabled:hover:border-border disabled:hover:bg-fill-disabled",
      },
      size: {
        default: "px-6 py-2.5 text-control",
        fab: "size-15 shrink-0 p-0 shadow-float [&>svg]:size-6",
        icon: "size-10 shrink-0 p-0",
        "icon-sm": "size-8 shrink-0 p-0 [&>svg]:size-3.5",
        sm: "px-4 py-2 text-label",
        // As tall as a line of text, to sit in a header row without making it taller. Its press
        // area reaches past it on a touch screen.
        xs: "relative h-6 px-3 text-label pointer-coarse:before:absolute pointer-coarse:before:-inset-x-1 pointer-coarse:before:-inset-y-2.5",
      },
    },
    defaultVariants: {
      intent: "primary",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends Omit<BaseButton.Props, "className" | "size">, VariantProps<typeof buttonVariants> {
  className?: string;
}

export function Button({ className, intent, ref, size, type = "button", ...props }: ButtonProps) {
  return (
    <BaseButton
      {...props}
      ref={ref}
      type={type}
      className={buttonVariants({ intent, size, className })}
    />
  );
}
