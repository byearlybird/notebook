import type { CaretLine } from "./entry-keys";

/** Everything that decides where a textarea's text wraps and how wide it sets. */
const MIRRORED_STYLES = [
  "boxSizing",
  "width",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "borderStyle",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "lineHeight",
  "letterSpacing",
  "wordSpacing",
  "textIndent",
  "textTransform",
  "tabSize",
  "overflowWrap",
  "wordBreak",
] as const satisfies (keyof CSSStyleDeclaration)[];

type CaretPoint = { topPx: number; leftPx: number };

/**
 * Measures where the caret would sit in a textarea, relative to its border
 * box. A textarea exposes no caret geometry, so this lays its text out again
 * in a hidden copy and hands `measure` a function that places a marker at an
 * offset and reads it. The marker holds the rest of the text, so the copy wraps
 * exactly as the textarea does. The copy is gone once `measure` returns.
 */
function withCaretPoints<Result>(
  textarea: HTMLTextAreaElement,
  measure: (pointAt: (offset: number) => CaretPoint) => Result,
): Result {
  const computed = getComputedStyle(textarea);
  const mirror = document.createElement("div");
  for (const property of MIRRORED_STYLES) mirror.style[property] = computed[property];
  mirror.style.position = "absolute";
  mirror.style.top = "0";
  mirror.style.left = "0";
  mirror.style.visibility = "hidden";
  mirror.style.whiteSpace = "pre-wrap";
  document.body.append(mirror);

  const text = textarea.value;
  const marker = document.createElement("span");
  try {
    return measure((offset) => {
      // A marker past the last character would be empty and have no box, which
      // misplaces it after a trailing line break.
      marker.textContent = text.slice(offset) || ".";
      mirror.replaceChildren(text.slice(0, offset), marker);
      return { topPx: marker.offsetTop, leftPx: marker.offsetLeft };
    });
  } finally {
    mirror.remove();
  }
}

/** The smallest offset from `from` to `to` that passes, or `to + 1` if none does. Offsets that pass must all come after those that don't. */
function firstOffset(from: number, to: number, passes: (offset: number) => boolean): number {
  let low = from;
  let high = to + 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (passes(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * The offset on a textarea's first or last line closest to leftPx across the
 * screen, where a caret moving down into or up into the row lands. Found by
 * halving, as a line's offsets run left to right and a text's lines top to
 * bottom, so a long row costs a handful of measurements, not one per character.
 */
export function offsetAtColumn(
  textarea: HTMLTextAreaElement,
  line: "first" | "last",
  leftPx: number,
): number {
  const { length } = textarea.value;
  const wantedLeftPx = leftPx - textarea.getBoundingClientRect().left;
  return withCaretPoints(textarea, (pointAt) => {
    const lineTopPx = pointAt(line === "first" ? 0 : length).topPx;
    const lineStart =
      line === "first" ? 0 : firstOffset(0, length, (offset) => pointAt(offset).topPx >= lineTopPx);
    const lineEnd =
      line === "last"
        ? length
        : firstOffset(0, length, (offset) => pointAt(offset).topPx > lineTopPx) - 1;
    const after = firstOffset(
      lineStart,
      lineEnd,
      (offset) => pointAt(offset).leftPx >= wantedLeftPx,
    );
    if (after > lineEnd) return lineEnd;
    if (after === lineStart) return lineStart;
    const before = after - 1;
    const nearerBefore =
      wantedLeftPx - pointAt(before).leftPx <= pointAt(after).leftPx - wantedLeftPx;
    return nearerBefore ? before : after;
  });
}

export function measureCaretLine(textarea: HTMLTextAreaElement): CaretLine {
  return withCaretPoints(textarea, (pointAt) => ({
    first: pointAt(textarea.selectionStart).topPx === pointAt(0).topPx,
    last: pointAt(textarea.selectionEnd).topPx === pointAt(textarea.value.length).topPx,
  }));
}

/** The caret's horizontal position on screen, for keeping its column on another row. */
export function caretLeftPx(textarea: HTMLTextAreaElement): number {
  const caret = withCaretPoints(textarea, (pointAt) => pointAt(textarea.selectionStart));
  return textarea.getBoundingClientRect().left + caret.leftPx;
}

function offsetAtPoint(xPx: number, yPx: number, textNode: Text): number | null {
  // caretPositionFromPoint is the standard; caretRangeFromPoint is the older
  // WebKit one, for browsers that don't have the standard yet.
  // The DOM types declare it everywhere, so only a runtime check can tell.
  if (typeof document.caretPositionFromPoint === "function") {
    const position = document.caretPositionFromPoint(xPx, yPx);
    return position?.offsetNode === textNode ? position.offset : null;
  }
  const range = document.caretRangeFromPoint(xPx, yPx);
  return range?.startContainer === textNode ? range.startOffset : null;
}

/** The offset in a displayed row's text under a point, where a click there would put the caret; null off its text. */
export function offsetUnderPoint(text: HTMLElement, xPx: number, yPx: number): number | null {
  const textNode = text.firstChild;
  return textNode instanceof Text ? offsetAtPoint(xPx, yPx, textNode) : null;
}

/**
 * The part of a displayed row's text the reader has selected, as a drag across
 * it leaves; null when nothing in it is, or the selection runs outside it.
 */
export function selectedOffsets(text: HTMLElement): { start: number; end: number } | null {
  const selection = window.getSelection();
  const textNode = text.firstChild;
  if (!selection || selection.isCollapsed || !(textNode instanceof Text)) return null;
  if (selection.anchorNode !== textNode || selection.focusNode !== textNode) return null;
  return {
    start: Math.min(selection.anchorOffset, selection.focusOffset),
    end: Math.max(selection.anchorOffset, selection.focusOffset),
  };
}
