import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

// The fill's spring: about a 0.26s period with a little overshoot. It moves
// the fill in JS rather than with a CSS transition because a drag would
// restart a transition on every pointer move, which stutters, where a spring
// just takes a new target and keeps its velocity, so a release carries the
// drag's speed into the snap.
const SPRING_STIFFNESS_PER_S2 = 576;
const SPRING_DAMPING_PER_S = 33.6;

interface Spring {
  valuePx: number;
  targetPx: number;
  velocityPxPerS: number;
}

/** The fill's position as a spring per axis, and the frame stepping them. */
interface FillMotion {
  x: Spring;
  y: Spring;
  lastFrameMs: number;
  frameId: number | null;
}

export interface SelectorFill {
  /** For the positioned element the items sit in; offsets count from it. */
  containerRef: RefObject<HTMLElement | null>;
  /** For the `SelectorFillMark` rendered inside the container. */
  fillRef: RefObject<HTMLSpanElement | null>;
  /** Springs the fill onto `item`, sized to it, but at `xPx` across the container. */
  moveTo(item: HTMLElement, xPx: number): void;
  /** Stops renders and resizes from settling the fill while the caller places it. */
  hold(): void;
  /** Lets them settle it again, and settles it on the current item now. */
  release(): void;
}

/**
 * A selector fill that slides between a container's items: it sits on the
 * item matching `currentSelector` and springs to it whenever that changes.
 * The current item is read from the DOM, so items stay plain links or radios,
 * and a route change or a checked radio is all it takes.
 */
export function useSelectorFill(currentSelector = '[aria-current="page"]'): SelectorFill {
  const containerRef = useRef<HTMLElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const held = useRef(false);
  const motion = useRef<FillMotion>({
    x: { valuePx: 0, targetPx: 0, velocityPxPerS: 0 },
    y: { valuePx: 0, targetPx: 0, velocityPxPerS: 0 },
    lastFrameMs: 0,
    frameId: null,
  });

  // Runs after every render rather than on a dependency: a route change
  // re-renders the nav, and the current item is read from the DOM.
  useLayoutEffect(() => {
    if (!held.current) {
      settleOnCurrent(containerRef.current, fillRef.current, motion.current, currentSelector);
    }
  });

  useEffect(() => {
    const container = containerRef.current;
    const fillMotion = motion.current;
    if (!container) return;
    const resizes = new ResizeObserver(() => {
      if (!held.current)
        settleOnCurrent(container, fillRef.current, fillMotion, currentSelector, false);
    });
    resizes.observe(container);
    // An item can become current without the container rendering, as when a
    // radio group checks a segment from the keyboard.
    const marks = new MutationObserver(() => {
      if (!held.current) settleOnCurrent(container, fillRef.current, fillMotion, currentSelector);
    });
    marks.observe(container, {
      subtree: true,
      attributeFilter: ["aria-current", "aria-checked", "data-checked"],
    });
    return () => {
      resizes.disconnect();
      marks.disconnect();
      if (fillMotion.frameId !== null) cancelAnimationFrame(fillMotion.frameId);
    };
  }, [currentSelector]);

  return {
    containerRef,
    fillRef,
    moveTo(item, xPx) {
      if (fillRef.current) moveFill(fillRef.current, motion.current, item, xPx, true);
    },
    hold() {
      held.current = true;
    },
    release() {
      held.current = false;
      settleOnCurrent(containerRef.current, fillRef.current, motion.current, currentSelector);
    },
  };
}

/**
 * Moves the fill onto the current item, or hides it when no item is current.
 * It jumps instead of sliding when it wasn't showing yet, so it doesn't fly
 * in from the container's corner on mount.
 */
function settleOnCurrent(
  container: HTMLElement | null,
  fill: HTMLElement | null,
  motion: FillMotion,
  currentSelector: string,
  animate = true,
) {
  if (!container || !fill) return;
  const current = container.querySelector<HTMLElement>(currentSelector);
  if (!current) {
    fill.hidden = true;
    return;
  }
  const wasShowing = !fill.hidden;
  fill.hidden = false;
  moveFill(fill, motion, current, current.offsetLeft, animate && wasShowing);
}

/** Springs the fill to `item` at `xPx`, or jumps there when `animate` is off. */
function moveFill(
  fill: HTMLElement,
  motion: FillMotion,
  item: HTMLElement,
  xPx: number,
  animate: boolean,
) {
  fill.style.width = `${item.offsetWidth}px`;
  fill.style.height = `${item.offsetHeight}px`;
  motion.x.targetPx = xPx;
  motion.y.targetPx = item.offsetTop;
  if (motion.frameId !== null) return;
  const moving = !isAtRest(motion.x) || !isAtRest(motion.y);
  if (moving && animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    motion.lastFrameMs = performance.now();
    motion.frameId = requestAnimationFrame((nowMs) => stepFill(fill, motion, nowMs));
    return;
  }
  jumpToTarget(motion.x);
  jumpToTarget(motion.y);
  writePosition(fill, motion);
}

function stepFill(fill: HTMLElement, motion: FillMotion, nowMs: number) {
  // Capped so a frame after the page was hidden doesn't fling the fill.
  const elapsedS = Math.min((nowMs - motion.lastFrameMs) / 1000, 1 / 30);
  motion.lastFrameMs = nowMs;
  stepSpring(motion.x, elapsedS);
  stepSpring(motion.y, elapsedS);
  writePosition(fill, motion);
  const atRest = isAtRest(motion.x) && isAtRest(motion.y);
  motion.frameId = atRest ? null : requestAnimationFrame((next) => stepFill(fill, motion, next));
}

/** Advances `spring` by `elapsedS`, landing it on its target once it's close and slow. */
function stepSpring(spring: Spring, elapsedS: number) {
  const offsetPx = spring.valuePx - spring.targetPx;
  const accelerationPxPerS2 =
    -SPRING_STIFFNESS_PER_S2 * offsetPx - SPRING_DAMPING_PER_S * spring.velocityPxPerS;
  spring.velocityPxPerS += accelerationPxPerS2 * elapsedS;
  spring.valuePx += spring.velocityPxPerS * elapsedS;
  if (Math.abs(offsetPx) < 0.5 && Math.abs(spring.velocityPxPerS) < 5) jumpToTarget(spring);
}

function isAtRest(spring: Spring): boolean {
  return spring.valuePx === spring.targetPx && spring.velocityPxPerS === 0;
}

function jumpToTarget(spring: Spring) {
  spring.valuePx = spring.targetPx;
  spring.velocityPxPerS = 0;
}

function writePosition(fill: HTMLElement, motion: FillMotion) {
  fill.style.translate = `${motion.x.valuePx}px ${motion.y.valuePx}px`;
}
