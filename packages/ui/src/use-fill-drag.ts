import { useRef } from "react";
import type { DragEvent, MouseEvent, PointerEvent, TouchEvent } from "react";
import type { SelectorFill } from "./use-selector-fill";

/** What the drag needs of a fill: moving it, not the refs it renders with. */
type FillControls = Pick<SelectorFill, "moveTo" | "hold" | "release">;

/** How far a press travels before the fill leaves its item to follow it. */
const DRAG_THRESHOLD_PX = 8;

// While a pointer is down the container owns it: "pressed" holds the fill on
// the pressed item, "dragging" has it following the pointer.
type Drag =
  | { kind: "idle" }
  | { kind: "pressed"; pointerId: number; startXPx: number }
  | { kind: "dragging"; pointerId: number }
  // The press has ended and the container clicked the item itself; the click
  // the browser may still send for the press is swallowed.
  | { kind: "released" };

export interface FillDragOptions {
  /** The `data-slot` of the items the fill moves between. */
  itemSlot: string;
  /** Whether `item` is already the chosen one, so releasing on it clicks nothing. */
  isCurrent: (item: HTMLElement) => boolean;
}

/**
 * Lets a press pick up a container's selector fill and slide it along a row
 * of items: the fill jumps to the pressed item and, once the pointer moves
 * sideways, follows it. On release it settles on the nearest item and clicks
 * it, so a link navigates and a radio checks as they would on a tap. Spread
 * the returned handlers onto the container, which is marked `data-held` while
 * a press is down; the item under the held fill is marked `data-targeted`.
 */
export function useFillDrag(fill: FillControls, { itemSlot, isCurrent }: FillDragOptions) {
  const drag = useRef<Drag>({ kind: "idle" });
  // Disabled items are passed over, so the fill can't come to rest on one
  // that ignores the click.
  const itemsOf = (container: HTMLElement) =>
    Array.from(
      container.querySelectorAll<HTMLElement>(
        `:scope > [data-slot="${itemSlot}"]:not([data-disabled], [aria-disabled="true"])`,
      ),
    );

  function letGo(container: HTMLElement, items: HTMLElement[]) {
    fill.release();
    delete container.dataset.held;
    markTarget(items, null);
  }

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button !== 0) return;
      // A modified click (open in a new tab, say) stays the browser's own.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const container = event.currentTarget;
      const items = itemsOf(container);
      if (items.length === 0) return;
      container.setPointerCapture(event.pointerId);
      fill.hold();
      container.dataset.held = "";
      drag.current = { kind: "pressed", pointerId: event.pointerId, startXPx: event.clientX };
      const pressed = nearestItem(items, pointerXPx(container, event));
      fill.moveTo(pressed, pressed.offsetLeft);
      markTarget(items, pressed);
    },

    onPointerMove(event: PointerEvent<HTMLElement>) {
      const state = drag.current;
      const container = event.currentTarget;
      if (!isHeld(state) || event.pointerId !== state.pointerId) return;
      if (state.kind === "pressed") {
        // Below the threshold the fill stays put on its item, so a tap that
        // wobbles doesn't nudge it off-centre.
        if (Math.abs(event.clientX - state.startXPx) < DRAG_THRESHOLD_PX) return;
        drag.current = { kind: "dragging", pointerId: event.pointerId };
      }

      const items = itemsOf(container);
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return;
      const xPx = pointerXPx(container, event);
      const target = nearestItem(items, xPx);
      const leftPx = Math.min(
        Math.max(xPx - target.offsetWidth / 2, first.offsetLeft),
        last.offsetLeft + last.offsetWidth - target.offsetWidth,
      );
      fill.moveTo(target, leftPx);
      markTarget(items, target);
    },

    onPointerUp(event: PointerEvent<HTMLElement>) {
      const state = drag.current;
      if (!isHeld(state) || event.pointerId !== state.pointerId) return;

      const container = event.currentTarget;
      drag.current = { kind: "released" };
      const items = itemsOf(container);
      letGo(container, items);
      const target = nearestItem(items, pointerXPx(container, event));
      // Lands the fill now rather than after the click re-renders the container.
      fill.moveTo(target, target.offsetLeft);
      if (!isCurrent(target)) target.click();
    },

    onPointerCancel(event: PointerEvent<HTMLElement>) {
      if (isHeld(drag.current)) letGo(event.currentTarget, itemsOf(event.currentTarget));
      drag.current = { kind: "idle" };
    },

    onClickCapture(event: MouseEvent<HTMLElement>) {
      // Our own `click()` is untrusted; the browser's click for the press is not.
      if (drag.current.kind !== "released" || !event.isTrusted) return;
      drag.current = { kind: "idle" };
      event.preventDefault();
      event.stopPropagation();
    },

    // A tap's click is aimed at whatever is under the finger once the press
    // ends -- after our own `click()` has re-rendered. If that moved the
    // layout (a bottom sheet shrinking, say), it can land outside the
    // container, where `onClickCapture` can't swallow it and a drawer reads it
    // as a press outside and closes. Cancelling the touchend stops that click,
    // so `onClickCapture` won't see one to swallow and the press ends here. A
    // touchend the browser won't let us cancel still sends its click, so the
    // drag stays released for `onClickCapture` to catch.
    onTouchEnd(event: TouchEvent<HTMLElement>) {
      if (drag.current.kind !== "released" || !event.cancelable) return;
      event.preventDefault();
      drag.current = { kind: "idle" };
    },

    // A keyboard click after a press the browser never clicked for is real.
    onKeyDown() {
      if (drag.current.kind === "released") drag.current = { kind: "idle" };
    },

    // Stops a mouse drag from dragging a link out of the page.
    onDragStart(event: DragEvent<HTMLElement>) {
      event.preventDefault();
    },
  };
}

/** The item under `xPx` (from the container's padding edge), or the closest end. */
function nearestItem(items: HTMLElement[], xPx: number): HTMLElement {
  const fallback = items.at(-1);
  if (!fallback) throw new Error("useFillDrag found no items to pick from");
  return items.find((item) => xPx < item.offsetLeft + item.offsetWidth) ?? fallback;
}

function isHeld(drag: Drag): drag is Extract<Drag, { kind: "pressed" | "dragging" }> {
  return drag.kind === "pressed" || drag.kind === "dragging";
}

/** The pointer's x from the container's padding edge, where items' `offsetLeft` counts from. */
function pointerXPx(container: HTMLElement, event: PointerEvent<HTMLElement>): number {
  return event.clientX - container.getBoundingClientRect().left - container.clientLeft;
}

/** Marks the item the held fill is over, or none. */
function markTarget(items: HTMLElement[], target: HTMLElement | null) {
  for (const item of items) item.toggleAttribute("data-targeted", item === target);
}
