import { useRender } from "@base-ui/react/use-render";
import { cx } from "class-variance-authority";
import { useRef } from "react";
import type { ComponentPropsWithRef, DragEvent, MouseEvent, PointerEvent } from "react";
import { SelectorFillMark } from "./selector-fill-mark";
import { useSelectorFill } from "./use-selector-fill";

export type TabBarProps = ComponentPropsWithRef<"nav">;

/** How far a press travels before the fill leaves its tab to follow it. */
const DRAG_THRESHOLD_PX = 8;

// While a pointer is down the bar owns it: "pressed" holds the fill on the
// pressed tab, "dragging" has it following the pointer.
type Drag =
  | { kind: "idle" }
  | { kind: "pressed"; pointerId: number; startXPx: number }
  | { kind: "dragging"; pointerId: number }
  // The press has ended and the bar clicked the tab itself; the click the
  // browser may still send for the press is swallowed.
  | { kind: "released" };

/**
 * The app's top-level navigation: a floating pill along the bottom of the
 * screen, filling its width and sharing it equally between destinations. To
 * switch views within a page, reach for `SegmentedControl` instead. It is a
 * `nav`, so give it an `aria-label` when the page has more than one.
 *
 * One selector fill sits behind the tabs and springs to the current one. A
 * press picks the fill up onto the pressed tab; sliding sideways has it follow
 * the pointer. On release it settles on the nearest tab and clicks it, so a
 * router link navigates as it would on a tap.
 */
export function TabBar({ className, children, ref, ...props }: TabBarProps) {
  const { containerRef, fillRef, ...fill } = useSelectorFill();
  const drag = useRef<Drag>({ kind: "idle" });

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    // A modified click (open in a new tab, say) stays the browser's own.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const nav = event.currentTarget;
    nav.setPointerCapture(event.pointerId);
    fill.hold();
    nav.dataset.held = "";
    drag.current = { kind: "pressed", pointerId: event.pointerId, startXPx: event.clientX };
    const tabs = tabsOf(nav);
    const pressed = nearestTab(tabs, pointerXPx(nav, event));
    fill.moveTo(pressed, pressed.offsetLeft);
    markTarget(tabs, pressed);
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const state = drag.current;
    const nav = event.currentTarget;
    if (!isHeld(state)) return;
    if (event.pointerId !== state.pointerId) return;
    if (state.kind === "pressed") {
      // Below the threshold the fill stays put on its tab, so a tap that
      // wobbles doesn't nudge it off-centre.
      if (Math.abs(event.clientX - state.startXPx) < DRAG_THRESHOLD_PX) return;
      drag.current = { kind: "dragging", pointerId: event.pointerId };
    }

    const tabs = tabsOf(nav);
    const first = tabs[0];
    const last = tabs.at(-1);
    if (!first || !last) return;
    const xPx = pointerXPx(nav, event);
    const target = nearestTab(tabs, xPx);
    const leftPx = Math.min(
      Math.max(xPx - target.offsetWidth / 2, first.offsetLeft),
      last.offsetLeft + last.offsetWidth - target.offsetWidth,
    );
    fill.moveTo(target, leftPx);
    markTarget(tabs, target);
  }

  function onPointerUp(event: PointerEvent<HTMLElement>) {
    const state = drag.current;
    if (!isHeld(state) || event.pointerId !== state.pointerId) return;

    const nav = event.currentTarget;
    drag.current = { kind: "released" };
    const tabs = tabsOf(nav);
    letGo(nav, tabs);
    const target = nearestTab(tabs, pointerXPx(nav, event));
    // Lands the fill now rather than after the route change re-renders the bar.
    fill.moveTo(target, target.offsetLeft);
    if (target.getAttribute("aria-current") !== "page") target.click();
  }

  function onPointerCancel(event: PointerEvent<HTMLElement>) {
    if (isHeld(drag.current)) letGo(event.currentTarget, tabsOf(event.currentTarget));
    drag.current = { kind: "idle" };
  }

  function letGo(nav: HTMLElement, tabs: HTMLElement[]) {
    fill.release();
    delete nav.dataset.held;
    markTarget(tabs, null);
  }

  function onClickCapture(event: MouseEvent<HTMLElement>) {
    // Our own `click()` is untrusted; the browser's click for the press is not.
    if (drag.current.kind !== "released" || !event.isTrusted) return;
    drag.current = { kind: "idle" };
    event.preventDefault();
    event.stopPropagation();
  }

  return useRender({
    defaultTagName: "nav",
    ref: ref ? [ref, containerRef] : containerRef,
    props: {
      "aria-label": "Primary",
      ...props,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onClickCapture,
      // A keyboard click after a press the browser never clicked for is real.
      onKeyDown: () => {
        if (drag.current.kind === "released") drag.current = { kind: "idle" };
      },
      // Stops a mouse drag from dragging the link itself out of the page.
      onDragStart: (event: DragEvent<HTMLElement>) => event.preventDefault(),
      className: cx(
        "relative flex w-full touch-none gap-1 [-webkit-touch-callout:none] rounded-control border border-border bg-bg p-1 shadow-xl",
        className,
      ),
      children: (
        <>
          <SelectorFillMark
            ref={fillRef}
            className="transition-[scale] duration-150 ease-out in-data-held:shadow-lg motion-safe:in-data-held:scale-110"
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
 * router's link to `render` (`render={<Link to="/history" />}`) to navigate
 * in-app. The icon goes in as a child `svg`.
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
        "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-control px-2 py-1.5 font-display text-caption font-medium whitespace-nowrap text-text-muted no-underline transition-colors duration-150 outline-none select-none not-in-data-held:hover:not-aria-current:bg-surface-hover not-in-data-held:hover:not-aria-current:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring not-in-data-held:aria-current:text-text data-targeted:text-text motion-reduce:transition-none [&>svg]:size-5",
        className,
      ),
    },
  });
}

function tabsOf(nav: HTMLElement): HTMLElement[] {
  return Array.from(nav.querySelectorAll<HTMLElement>(':scope > [data-slot="tab-bar-item"]'));
}

/** The tab under `xPx` (from the bar's padding edge), or the closest end. */
function nearestTab(tabs: HTMLElement[], xPx: number): HTMLElement {
  const fallback = tabs.at(-1);
  if (!fallback) throw new Error("TabBar has no TabBarItem children to pick from");
  return tabs.find((tab) => xPx < tab.offsetLeft + tab.offsetWidth) ?? fallback;
}

function isHeld(drag: Drag): drag is Extract<Drag, { kind: "pressed" | "dragging" }> {
  return drag.kind === "pressed" || drag.kind === "dragging";
}

/** The pointer's x from the bar's padding edge, where tabs' `offsetLeft` counts from. */
function pointerXPx(nav: HTMLElement, event: PointerEvent<HTMLElement>): number {
  return event.clientX - nav.getBoundingClientRect().left - nav.clientLeft;
}

/** Marks the tab the held fill is over, or none. */
function markTarget(tabs: HTMLElement[], target: HTMLElement | null) {
  for (const tab of tabs) tab.toggleAttribute("data-targeted", tab === target);
}
