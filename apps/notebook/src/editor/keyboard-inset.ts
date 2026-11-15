import { atom, onMount } from "nanostores";
import { useEffect } from "react";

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
 * How far an on-screen keyboard reaches up from the bottom of the window, in
 * CSS pixels. `position: fixed; bottom: 0` is laid out against the layout
 * viewport, which iOS Safari (and Chrome, by default) leaves full height while
 * the keyboard covers its lower part -- only the visual viewport shrinks.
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

/**
 * Keeps the field being typed in above the keyboard. The iOS app pins its
 * webview (plugins/tauri-plugin-keyboard), so WebKit no longer scrolls the
 * page to reveal the caret: instead the app ends at the keyboard's top, via
 * `--keyboard-inset`, and the focused field scrolls into what's left. Its
 * `scroll-margin-bottom` keeps it clear of the entry toolbar.
 */
export function useKeyboardAvoidance(): void {
  useEffect(() => {
    let frame = 0;
    const unsubscribe = $keyboardInsetPx.subscribe((keyboardInsetPx) => {
      document.documentElement.style.setProperty("--keyboard-inset", `${keyboardInsetPx}px`);
      cancelAnimationFrame(frame);
      if (keyboardInsetPx === 0) return;
      // A frame late, so the shrunken app is laid out before the scroll.
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
          field.scrollIntoView({ block: "nearest" });
        }
      });
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, []);
}
