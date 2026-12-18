import { cx } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

export function QuietButton({
  className,
  type = "button",
  ...props
}: ComponentPropsWithRef<"button">) {
  return (
    <button
      {...props}
      type={type}
      className={cx(
        "rounded-detail px-2 py-1 text-start transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-popup-open:bg-surface-hover motion-reduce:transition-none",
        className,
      )}
    />
  );
}
