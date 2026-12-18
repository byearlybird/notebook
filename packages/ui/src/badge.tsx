import { useRender } from "@base-ui/react/use-render";
import { cx } from "class-variance-authority";

export interface BadgeProps extends Omit<useRender.ComponentProps<"span">, "className"> {
  className?: string;
}

export function Badge({ className, ref, render, ...props }: BadgeProps) {
  return useRender({
    defaultTagName: "span",
    ref,
    render,
    props: {
      ...props,
      className: cx(
        "inline-block max-w-full truncate rounded-control bg-surface-hover px-3 py-1 text-caption text-text-muted",
        className,
      ),
    },
  });
}
