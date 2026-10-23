import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  viewport.addEventListener("resize", onChange);
  viewport.addEventListener("scroll", onChange);
  window.addEventListener("scroll", onChange);
  return () => {
    viewport.removeEventListener("resize", onChange);
    viewport.removeEventListener("scroll", onChange);
    window.removeEventListener("scroll", onChange);
  };
}

function keyboardInsetPx(): number {
  const viewport = window.visualViewport;
  if (!viewport) return 0;
  // Both viewports are measured in page coordinates. When the focused field
  // sits low, iOS scrolls the document itself despite `overflow: hidden`, and
  // then reports that scroll as `offsetTop` too, so `offsetTop` can't be trusted.
  const layoutBottomPx = window.scrollY + window.innerHeight;
  const visualBottomPx = viewport.pageTop + viewport.height;
  return Math.max(0, layoutBottomPx - visualBottomPx);
}

/**
 * How far an on-screen keyboard reaches up from the bottom of the window, in
 * CSS pixels. `position: fixed; bottom: 0` is laid out against the layout
 * viewport, which iOS Safari (and Chrome, by default) leaves full height while
 * the keyboard covers its lower part -- only the visual viewport shrinks.
 */
export function useKeyboardInsetPx(): number {
  return useSyncExternalStore(subscribe, keyboardInsetPx);
}
