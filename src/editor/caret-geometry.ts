import type { CaretLine } from "../libs/entries/entry-keys";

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
 * A textarea exposes no caret geometry, so this lays its text out again in a hidden copy. The
 * marker holds the rest of the text, so the copy wraps exactly as the textarea does.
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

/** Offsets that pass must all come after those that don't. */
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

export function caretLeftPx(textarea: HTMLTextAreaElement): number {
  const caret = withCaretPoints(textarea, (pointAt) => pointAt(textarea.selectionStart));
  return textarea.getBoundingClientRect().left + caret.leftPx;
}

function offsetIn(container: HTMLElement, node: Node, offset: number): number | null {
  if (!container.contains(node)) return null;
  const before = document.createRange();
  before.setStart(container, 0);
  before.setEnd(node, offset);
  return before.toString().length;
}

export function offsetUnderPoint(text: HTMLElement, xPx: number, yPx: number): number | null {
  // Some WebKit browsers have only caretRangeFromPoint. The DOM types declare both everywhere, so
  // only a runtime check can tell.
  if (typeof document.caretPositionFromPoint === "function") {
    const position = document.caretPositionFromPoint(xPx, yPx);
    return position && offsetIn(text, position.offsetNode, position.offset);
  }
  const range = document.caretRangeFromPoint(xPx, yPx);
  return range && offsetIn(text, range.startContainer, range.startOffset);
}

export function selectedOffsets(text: HTMLElement): { start: number; end: number } | null {
  const selection = window.getSelection();
  if (!selection?.anchorNode || !selection.focusNode || selection.isCollapsed) return null;
  const anchor = offsetIn(text, selection.anchorNode, selection.anchorOffset);
  const focus = offsetIn(text, selection.focusNode, selection.focusOffset);
  if (anchor === null || focus === null) return null;
  return { start: Math.min(anchor, focus), end: Math.max(anchor, focus) };
}
