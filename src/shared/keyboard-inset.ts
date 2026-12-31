import { atom, onMount } from "nanostores";

function measureKeyboardInsetPx(): number {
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
 * `position: fixed; bottom: 0` is laid out against the layout viewport, which iOS Safari (and
 * Chrome, by default) leaves full height while the keyboard covers its lower part; only the visual
 * viewport shrinks.
 */
export const $keyboardInsetPx = atom(0);

onMount($keyboardInsetPx, () => {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const measure = () => $keyboardInsetPx.set(measureKeyboardInsetPx());
  measure();
  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
  window.addEventListener("scroll", measure);
  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    window.removeEventListener("scroll", measure);
  };
});

/** Runs for as long as the page does. */
export function startKeyboardAvoidance(): void {
  let frame = 0;
  $keyboardInsetPx.subscribe((keyboardInsetPx) => {
    document.documentElement.style.setProperty("--keyboard-inset", `${keyboardInsetPx}px`);
    cancelAnimationFrame(frame);
    if (keyboardInsetPx === 0) return;
    // A frame late, so the shrunken app is laid out before the scroll.
    frame = requestAnimationFrame(() => {
      const field = document.activeElement;
      if (!(field instanceof HTMLElement)) return;
      if (field.isContentEditable || field instanceof HTMLInputElement) {
        field.scrollIntoView({ block: "nearest" });
      }
    });
  });
}
