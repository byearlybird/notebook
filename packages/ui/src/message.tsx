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
  tone: "danger" | "muted";
  className?: string;
  children: ReactNode;
}

/** Read out when it appears, so text that is always on screen is a plain `<p>` instead. */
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
