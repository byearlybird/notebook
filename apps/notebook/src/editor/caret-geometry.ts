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
 * Where the caret would sit at each offset, relative to the textarea's border
 * box. A textarea exposes no caret geometry, so this lays its text out again
 * in a hidden copy and measures a marker placed at each offset. The marker
 * holds the rest of the text, so the copy wraps exactly as the textarea does.
 * One point per offset, in order, so callers can destructure them.
 */
function caretPoints<const Offsets extends readonly number[]>(
  textarea: HTMLTextAreaElement,
  offsets: Offsets,
): { [I in keyof Offsets]: CaretPoint } {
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
  const points = offsets.map((offset) => {
    // A marker past the last character would be empty and have no box, which
    // misplaces it after a trailing line break.
    marker.textContent = text.slice(offset) || ".";
    mirror.replaceChildren(text.slice(0, offset), marker);
    return { topPx: marker.offsetTop, leftPx: marker.offsetLeft };
  });
  mirror.remove();
  // map keeps the length, which its array return type can't say
  return points as { [I in keyof Offsets]: CaretPoint };
}

export function measureCaretLine(textarea: HTMLTextAreaElement): CaretLine {
  const [first, start, end, last] = caretPoints(textarea, [
    0,
    textarea.selectionStart,
    textarea.selectionEnd,
    textarea.value.length,
  ]);
  return { first: start.topPx === first.topPx, last: end.topPx === last.topPx };
}

/** The caret's horizontal position on screen, for keeping its column on another row. */
export function caretLeftPx(textarea: HTMLTextAreaElement): number {
  const [caret] = caretPoints(textarea, [textarea.selectionStart]);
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
 * The offset in a displayed row's text closest to leftPx on its last line
 * (`edge: "last"`) or its first (`edge: "first"`), as a caret moving up into or
 * down into the row would land. Null when the row has no text or that line is
 * off screen, where nothing can be measured.
 */
export function offsetOnEdgeLine(
  text: HTMLElement,
  edge: "first" | "last",
  leftPx: number,
): number | null {
  const textNode = text.firstChild;
  if (!(textNode instanceof Text)) return null;
  const range = document.createRange();
  range.selectNodeContents(textNode);
  const lines = range.getClientRects();
  const line = edge === "first" ? lines[0] : lines[lines.length - 1];
  if (!line) return null;
  return offsetAtPoint(leftPx, line.top + line.height / 2, textNode);
}
