import { cva } from "class-variance-authority";
import type { ReactNode } from "react";

const messageVariants = cva("text-caption", {
  variants: {
    tone: {
      danger: "text-danger",
      muted: "text-text-muted",
    },
  },
});

export interface MessageProps {
  /** `danger` for what went wrong, read out at once; `muted` for how something went, read out in turn. */
  tone: "danger" | "muted";
  className?: string;
  children: ReactNode;
}

/**
 * A line that appears to report on something the user did: an error under a
 * form, the outcome of an import. The tone sets its role, so it's read out
 * when it appears. Text that is always on screen is a plain `<p>`, and an
 * error inside a `Field` is a `FieldError`.
 */
export function Message({ tone, className, children }: MessageProps) {
  return (
    <p
      role={tone === "danger" ? "alert" : "status"}
      className={messageVariants({ tone, className })}
    >
      {children}
    </p>
  );
}
