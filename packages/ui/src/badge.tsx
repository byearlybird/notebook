import { useRender } from "@base-ui/react/use-render";
import { cx } from "class-variance-authority";

export interface BadgeProps extends Omit<useRender.ComponentProps<"span">, "className"> {
  className?: string;
}

/**
 * A short label that does nothing when pressed, such as a tag. It stays on one
 * line and truncates. In a list, `render` it as the item (`render={<li />}`).
 */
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
