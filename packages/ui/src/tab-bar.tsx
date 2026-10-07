import { useRender } from "@base-ui/react/use-render";
import { cx } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

export type TabBarProps = ComponentPropsWithRef<"nav">;

/**
 * The app's top-level navigation: a floating pill along the bottom of the
 * screen, filling its width and sharing it equally between destinations. To
 * switch views within a page, reach for `SegmentedControl` instead. It is a
 * `nav`, so give it an `aria-label` when the page has more than one.
 */
export function TabBar({ className, ...props }: TabBarProps) {
  return (
    <nav
      aria-label="Primary"
      {...props}
      className={cx(
        "flex w-full gap-1 rounded-control border border-border bg-bg p-1 shadow-xl",
        className,
      )}
    />
  );
}

export interface TabBarItemProps extends Omit<useRender.ComponentProps<"a">, "className"> {
  /** The current page: marked `aria-current="page"` and filled. */
  active?: boolean;
  className?: string;
}

/**
 * One destination, its icon set over its label. It renders an anchor; hand a
 * router's link to `render` (`render={<Link to="/history" />}`) to navigate
 * in-app. The icon goes in as a child `svg`.
 */
export function TabBarItem({ active = false, className, ref, render, ...props }: TabBarItemProps) {
  return useRender({
    defaultTagName: "a",
    ref,
    render,
    state: { active },
    props: {
      ...props,
      "aria-current": active ? "page" : undefined,
      className: cx(
        "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-control px-2 py-1.5 font-display text-caption font-medium whitespace-nowrap text-text-muted no-underline transition-colors duration-150 outline-none select-none hover:not-data-active:bg-surface-hover hover:not-data-active:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-active:bg-action data-active:text-on-fill motion-reduce:transition-none [&>svg]:size-5",
        className,
      ),
    },
  });
}
