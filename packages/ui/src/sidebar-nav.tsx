import { useRender } from "@base-ui/react/use-render";
import { cx } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";
import { SelectorFillMark } from "./selector-fill-mark";
import { useSelectorFill } from "./use-selector-fill";

export type SidebarNavProps = ComponentPropsWithRef<"nav">;

/**
 * The app's top-level navigation on a wide screen, in place of `TabBar`: a
 * column of destinations. One selector fill sits behind them and slides to
 * the current one. Items may sit in groups (a foot section, say); the fill
 * crosses between them. It is a `nav`, so give it an `aria-label` when the
 * page has more than one.
 */
export function SidebarNav({ className, children, ref, ...props }: SidebarNavProps) {
  const { containerRef, fillRef } = useSelectorFill();

  return useRender({
    defaultTagName: "nav",
    ref: ref ? [ref, containerRef] : containerRef,
    props: {
      "aria-label": "Primary",
      ...props,
      className: cx("relative flex flex-col", className),
      children: (
        <>
          <SelectorFillMark ref={fillRef} />
          {children}
        </>
      ),
    },
  });
}

export interface SidebarNavItemProps extends Omit<useRender.ComponentProps<"a">, "className"> {
  /** The current page: marked `aria-current="page"`, where the fill sits. */
  active?: boolean;
  className?: string;
}

/**
 * One destination, its icon beside its label. It renders an anchor; hand a
 * router's link to `render` (`render={<Link to="/history" />}`) to navigate
 * in-app. The icon goes in as a child `svg`.
 */
export function SidebarNavItem({
  active = false,
  className,
  ref,
  render,
  ...props
}: SidebarNavItemProps) {
  return useRender({
    defaultTagName: "a",
    ref,
    render,
    props: {
      ...props,
      "aria-current": active ? "page" : undefined,
      className: cx(
        "relative flex h-10 w-full items-center gap-3 rounded-control px-3 font-display text-control text-text-muted no-underline transition-colors duration-150 outline-none hover:not-aria-current:bg-surface-hover hover:not-aria-current:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-current:text-text motion-reduce:transition-none [&>svg]:size-5",
        className,
      ),
    },
  });
}
