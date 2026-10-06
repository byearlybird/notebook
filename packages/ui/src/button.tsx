import { Button as BaseButton } from "@base-ui/react/button";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 focus-within:outline rounded-control whitespace-nowrap transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:text-text-disabled motion-reduce:transition-none motion-reduce:active:scale-100 [&>svg]:size-4",
  {
    variants: {
      intent: {
        danger:
          "bg-danger text-on-fill hover:bg-danger-hover disabled:bg-fill-disabled disabled:hover:bg-fill-disabled",
        ghost:
          "text-text-muted hover:bg-surface-hover hover:text-text disabled:hover:bg-transparent disabled:hover:text-text-disabled",
        "ghost-danger":
          "text-text-disabled hover:bg-surface-hover hover:text-danger disabled:hover:bg-transparent disabled:hover:text-text-disabled",
        primary:
          "bg-action text-on-fill hover:bg-action-hover disabled:bg-fill-disabled disabled:hover:bg-fill-disabled",
        secondary:
          "border border-border bg-surface text-text hover:border-border-strong hover:bg-surface-hover disabled:bg-fill-disabled disabled:hover:border-border disabled:hover:bg-fill-disabled",
      },
      size: {
        default: "px-6 py-2.5 text-control",
        icon: "size-10 shrink-0 p-0",
        "icon-sm": "size-8 shrink-0 p-0 [&>svg]:size-3.5",
        sm: "px-4 py-2 text-label",
      },
    },
    defaultVariants: {
      intent: "primary",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends Omit<BaseButton.Props, "size">, VariantProps<typeof buttonVariants> {}

export function Button({ className, intent, ref, size, type = "button", ...props }: ButtonProps) {
  return (
    <BaseButton
      {...props}
      ref={ref}
      type={type}
      className={(state) =>
        buttonVariants({
          intent,
          size,
          className: typeof className === "function" ? className(state) : className,
        })
      }
    />
  );
}
