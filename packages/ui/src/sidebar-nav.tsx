import { useRender } from "@base-ui/react/use-render";
import { cx } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";
import { SelectorFillMark } from "./selector-fill-mark";
import { useSelectorFill } from "./use-selector-fill";

export type SidebarNavProps = ComponentPropsWithRef<"nav">;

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
  active?: boolean;
  className?: string;
}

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
        "relative flex h-10 w-full items-center gap-3 rounded-control px-3 text-control text-text-muted no-underline transition-colors duration-150 outline-none hover:not-aria-current:bg-surface-hover hover:not-aria-current:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-current:text-text motion-reduce:transition-none [&>svg]:size-5",
        className,
      ),
    },
  });
}
