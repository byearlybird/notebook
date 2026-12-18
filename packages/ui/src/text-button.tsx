import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

const textButtonVariants = cva(
  "rounded-detail underline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none",
  {
    variants: {
      tone: {
        info: "text-info hover:underline",
        // Always underlined: without a color of its own, and with no hover on
        // a phone, the underline is all that says it can be pressed.
        muted: "text-text-muted underline hover:text-text",
      },
    },
    defaultVariants: { tone: "info" },
  },
);

export interface TextButtonProps
  extends
    Omit<ComponentPropsWithRef<"button">, "className">,
    VariantProps<typeof textButtonVariants> {
  className?: string;
}

export function TextButton({ className, tone, type = "button", ...props }: TextButtonProps) {
  return <button {...props} type={type} className={textButtonVariants({ tone, className })} />;
}
