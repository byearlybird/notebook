import { useRender } from "@base-ui/react/use-render";
import { cx } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";
import { SelectorFillMark } from "./selector-fill-mark";
import { useFillDrag } from "./use-fill-drag";
import { useSelectorFill } from "./use-selector-fill";

export type TabBarProps = ComponentPropsWithRef<"nav">;

/**
 * The app's top-level navigation: a floating pill along the bottom of the
 * screen, as wide as its container, its destinations sharing that width
 * evenly. Put it in a container that shrinks to it for a pill only as wide as
 * its destinations need, each as wide as the widest. To
 * switch views within a page, reach for `SegmentedControl` instead. It is a
 * `nav`, so give it an `aria-label` when the page has more than one.
 *
 * One selector fill sits behind the tabs and springs to the current one. A
 * press picks the fill up onto the pressed tab; sliding sideways has it follow
 * the pointer. On release it settles on the nearest tab and clicks it, so a
 * link navigates as it would on a tap.
 */
export function TabBar({ className, children, ref, ...props }: TabBarProps) {
  const { containerRef, fillRef, ...fill } = useSelectorFill();
  const dragHandlers = useFillDrag(fill, {
    itemSlot: "tab-bar-item",
    isCurrent: (tab) => tab.getAttribute("aria-current") === "page",
  });

  return useRender({
    defaultTagName: "nav",
    ref: ref ? [ref, containerRef] : containerRef,
    props: {
      "aria-label": "Primary",
      ...props,
      ...dragHandlers,
      className: cx(
        "relative grid auto-cols-fr grid-flow-col touch-none gap-1 [-webkit-touch-callout:none] rounded-control border border-vellum-edge vellum p-1 shadow-float",
        className,
      ),
      children: (
        <>
          <SelectorFillMark
            ref={fillRef}
            tone="accent"
            className="transition-[scale] duration-150 ease-out in-data-held:shadow-lifted motion-safe:in-data-held:scale-110"
          />
          {children}
        </>
      ),
    },
  });
}

export interface TabBarItemProps extends Omit<useRender.ComponentProps<"a">, "className"> {
  /** The current page: marked `aria-current="page"` and highlighted. */
  active?: boolean;
  className?: string;
}

/**
 * One destination, its icon set over its label. It renders an anchor; hand a
 * link that navigates in-app to `render` (`render={<a href="/history" onClick={…} />}`). The icon goes in as a child `svg`.
 */
export function TabBarItem({ active = false, className, ref, render, ...props }: TabBarItemProps) {
  return useRender({
    defaultTagName: "a",
    ref,
    render,
    props: {
      ...props,
      "aria-current": active ? "page" : undefined,
      "data-slot": "tab-bar-item",
      // The fill behind the bar marks the current tab; while it's held, the tab
      // under it (`data-targeted`) takes the current tab's text colour instead.
      className: cx(
        "relative flex min-w-15 flex-col items-center justify-center gap-0.5 rounded-control px-2.5 py-1.5 text-caption font-medium whitespace-nowrap text-text-muted no-underline transition-colors duration-150 outline-none select-none not-in-data-held:hover:not-aria-current:bg-surface-hover not-in-data-held:hover:not-aria-current:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring not-in-data-held:aria-current:text-accent data-targeted:text-accent motion-reduce:transition-none [&>svg]:size-5",
        className,
      ),
    },
  });
}
