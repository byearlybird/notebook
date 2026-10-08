import { cx } from "class-variance-authority";
import type { ComponentProps } from "react";

/** A screen. The document never scrolls (see @studio/ui's theme), so each page owns its scrolling. */
export function Page({ className, ...props }: ComponentProps<"main">) {
  return (
    <main
      {...props}
      className={cx(
        "flex h-full flex-col gap-5 overflow-y-auto overscroll-contain px-4 pb-[calc(var(--bottom-bar-height)+1.5rem)]",
        className,
      )}
    />
  );
}
