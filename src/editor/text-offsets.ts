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
