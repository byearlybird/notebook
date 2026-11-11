import {
  $create,
  $createLineBreakNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $getState,
  $isRangeSelection,
  $isTextNode,
  $setState,
  createState,
  ParagraphNode,
  setDOMUnmanaged,
} from "lexical";
import type { ElementDOMSlot, LexicalNode, RangeSelection, StateConfig } from "lexical";
import type { DayKey } from "@studio/utils";
import { cva } from "class-variance-authority";
import { contentOfKind, KIND_LABEL } from "@studio/notebook-core/entries/entry-model";
import type { Content } from "@studio/notebook-core/entries/entry-model";
import type { OutlineRow } from "@studio/notebook-core/entries/entry-outline";
import { newEntryID } from "@studio/notebook-core/entries/entry-schema";
import type { EntryID, EntryKind, TaskStatus } from "@studio/notebook-core/entries/entry-schema";

// A node's state is copied as it is from one version of the node to the next,
// so none of these parse: nothing but this file writes them.
const asStored =
  <Value>(fallback: Value) =>
  (value: unknown): Value =>
    value === undefined ? fallback : (value as Value);

const idState = createState("entryId", { parse: asStored<EntryID | null>(null) });
const depthState = createState("entryDepth", { parse: asStored(0) });
const dateState = createState("entryDate", { parse: asStored<DayKey | null>(null) });
const kindState = createState("entryKind", { parse: asStored<EntryKind>("note") });
const statusState = createState("entryStatus", { parse: asStored<TaskStatus | null>(null) });
const collapsedState = createState("entryCollapsed", { parse: asStored(false) });

/** How far each level of nesting sets a row in, matching the glyph's width and gap. */
export const INDENT_REM = 2;

/**
 * One entry as a block of an editor's document. Its text is the block's
 * content; where it is nested is its depth, as in `OutlineRow`. The glyph and
 * the drag handle that lead a row are React's, rendered into `data-entry-lead`
 * (`EntryEditor`), so Lexical is told to leave that element's contents alone.
 */
export class EntryNode extends ParagraphNode {
  override $config() {
    return this.config("entry", { extends: ParagraphNode });
  }

  override createDOM(): HTMLElement {
    const row = document.createElement("div");
    row.dataset.entryRow = "";
    // `drag-chosen` is on the row from the moment a drag lifts it.
    row.className =
      "group relative -mx-2 mt-1 flex items-start gap-2 rounded-detail pl-2 transition-colors first:mt-0 motion-reduce:transition-none [&.drag-chosen]:bg-surface-hover";
    const lead = document.createElement("span");
    lead.dataset.entryLead = "";
    lead.contentEditable = "false";
    lead.className = "flex shrink-0 select-none";
    setDOMUnmanaged(lead);
    const text = document.createElement("div");
    text.dataset.entryText = "";
    row.append(lead, text);
    this.updateRow(row);
    return row;
  }

  override updateDOM(_previous: this, row: HTMLElement): boolean {
    this.updateRow(row);
    return false;
  }

  override getDOMSlot(row: HTMLElement): ElementDOMSlot<HTMLElement> {
    const text = row.querySelector<HTMLElement>("[data-entry-text]");
    return text ? super.getDOMSlot(row).withElement(text) : super.getDOMSlot(row);
  }

  private updateRow(row: HTMLElement): void {
    const { id, depth, content, collapsed } = $entryRow(this);
    row.dataset.id = id ?? "";
    row.dataset.depth = String(depth);
    // Read back by dragging, which can't land an entry among children it can't see.
    if (collapsed) row.dataset.folded = "";
    else delete row.dataset.folded;
    row.style.marginInlineStart = `${depth * INDENT_REM}rem`;
    const text = row.querySelector<HTMLElement>("[data-entry-text]");
    if (!text) return;
    text.dataset.placeholder = KIND_LABEL[content.kind];
    text.className = entryText({ status: content.status ?? "incomplete" });
  }

  /**
   * Enter: the row below starts as this row's kind and on its day. It goes in
   * as this row's first child when children show beneath it, as in any
   * outliner, and otherwise as its next sibling.
   */
  override insertNewAfter(_selection: RangeSelection, restoreSelection = true): EntryNode {
    const next = $createEntryNodeLike(this);
    if ($hasChildRows(this)) $setState(next, depthState, $getState(this, depthState) + 1);
    this.insertAfter(next, restoreSelection);
    return next;
  }

  /**
   * A paragraph deletes itself here when it is empty and moves the caret to
   * the block below. A row joins the row above instead, which Lexical does
   * when this declines; `registerEntryEditing` handles Backspace before it.
   */
  override collapseAtStart(): boolean {
    return false;
  }
}

/**
 * Shared by every row so the text keeps its metrics whatever its status. The
 * placeholder shows while Lexical's own line break is the block's only child.
 */
const entryText = cva(
  "min-w-0 flex-1 px-1 py-1 text-body whitespace-pre-wrap wrap-anywhere outline-none pointer-coarse:scroll-mb-16 [&:has(>br:only-child)]:before:pointer-events-none [&:has(>br:only-child)]:before:absolute [&:has(>br:only-child)]:before:text-text-disabled [&:has(>br:only-child)]:before:content-[attr(data-placeholder)]",
  {
    variants: {
      status: {
        complete: "text-text-muted",
        cancelled: "text-text-muted line-through",
        incomplete: "",
      },
    },
  },
);

export function $isEntryNode(node: LexicalNode | null | undefined): node is EntryNode {
  return node instanceof EntryNode;
}

/** An empty row; with a day, one filed under it wherever it is put. */
export function $createEntryNode(content?: Content, date?: DayKey): EntryNode {
  const node = $create(EntryNode);
  if (content) $setContent(node, content);
  if (date) $setState(node, dateState, date);
  return node;
}

/** An empty row beside node: its kind, depth and day, and a task not yet done. */
export function $createEntryNodeLike(node: EntryNode): EntryNode {
  const next = $createEntryNode();
  $setState(next, depthState, $getState(node, depthState));
  $setState(next, dateState, $getState(node, dateState));
  $setContent(next, contentOfKind($getState(node, kindState), ""));
  return next;
}

/** Whether the next row is nested under node. Folded children aren't rows. */
export function $hasChildRows(node: EntryNode): boolean {
  const next = node.getNextSibling();
  return $isEntryNode(next) && $getState(next, depthState) > $getState(node, depthState);
}

/** node and the rows nested under it, which move with it. */
function $treeNodes(node: EntryNode): EntryNode[] {
  const depth = $getState(node, depthState);
  const tree = [node];
  let next = node.getNextSibling();
  while ($isEntryNode(next) && $getState(next, depthState) > depth) {
    tree.push(next);
    next = next.getNextSibling();
  }
  return tree;
}

function $shiftDepth(tree: EntryNode[], levels: number): void {
  for (const row of tree) $setState(row, depthState, $getState(row, depthState) + levels);
}

/**
 * Nests node, with the rows under it, one level deeper: last under the row
 * above it at its level. Without one, `$normalizeRows` puts it back.
 */
export function $indentRow(node: EntryNode): void {
  $shiftDepth($treeNodes(node), 1);
}

/**
 * Lifts node, with the rows under it, one level: to just after the row it
 * was nested under. Its siblings below stay with that row, so it moves past them.
 */
export function $outdentRow(node: EntryNode): void {
  const depth = $getState(node, depthState);
  if (depth === 0) return;
  const tree = $treeNodes(node);
  const last = tree.at(-1) ?? node;
  let above = last;
  let next = last.getNextSibling();
  while ($isEntryNode(next) && $getState(next, depthState) >= depth) {
    above = next;
    next = next.getNextSibling();
  }
  $shiftDepth(tree, -1);
  if (above.is(last)) return;
  for (const row of tree) {
    above.insertAfter(row);
    above = row;
  }
}

/** Sets a state only if it differs: setting one marks its node changed, whatever the value. */
function $setIfChanged<Value>(
  node: EntryNode,
  state: StateConfig<string, Value>,
  value: Value,
): void {
  if ($getState(node, state) !== value) $setState(node, state, value);
}

/** The row's kind and status; its text is its children's, and is left alone. */
export function $setContent(node: EntryNode, content: Pick<Content, "kind" | "status">): void {
  $setIfChanged(node, kindState, content.kind);
  $setIfChanged(node, statusState, content.status);
}

/** What a row holds, before it is known to have an ID and a day. */
type EntryRow = Omit<OutlineRow, "id" | "date"> & { id: EntryID | null; date: DayKey | null };

export function $entryRow(node: EntryNode): EntryRow {
  const kind = $getState(node, kindState);
  const text = node.getTextContent();
  return {
    id: $getState(node, idState),
    depth: $getState(node, depthState),
    date: $getState(node, dateState),
    // A task whose status was never set reads as not done.
    content:
      kind === "task"
        ? { kind, text, status: $getState(node, statusState) ?? "incomplete" }
        : { kind, text, status: null },
    collapsed: $getState(node, collapsedState),
  };
}

/** The document's entry rows, in order. */
export function $entryNodes(): EntryNode[] {
  return $getRoot().getChildren().filter($isEntryNode);
}

/** The document as rows, for comparing with what is stored. */
export function $readRows(): OutlineRow[] {
  return $entryNodes().flatMap((node) => {
    const row = $entryRow(node);
    // `$normalizeRows` gives every row both; one without them isn't ready to store.
    return row.id && row.date ? [{ ...row, id: row.id, date: row.date }] : [];
  });
}

/**
 * Makes the document's rows valid after any edit: every row has an ID no other
 * row has, sits at most one level below the row above it, and is filed under
 * its root's day. `fresh` says whether an ID may be kept; a row brought back
 * by undo after its entry was deleted may not keep that entry's.
 */
export function $normalizeRows(
  rootDate: (previous: DayKey | null, own: DayKey | null) => DayKey,
  fresh: (id: EntryID) => boolean,
): void {
  const seen = new Set<EntryID>();
  let previousDepth = -1;
  let date: DayKey | null = null;
  // Runs on every edit, so it reads only the states it checks, not each row's text.
  for (const node of $entryNodes()) {
    let id = $getState(node, idState);
    if (!id || seen.has(id) || !fresh(id)) {
      id = newEntryID();
      $setState(node, idState, id);
    }
    seen.add(id);
    const depth = Math.min(Math.max($getState(node, depthState), 0), previousDepth + 1);
    $setIfChanged(node, depthState, depth);
    previousDepth = depth;
    if (depth === 0) date = rootDate(date, $getState(node, dateState));
    if (date) $setIfChanged(node, dateState, date);
  }
}

function $setText(node: EntryNode, text: string): void {
  node.clear();
  for (const [index, line] of text.split("\n").entries()) {
    if (index > 0) node.append($createLineBreakNode());
    if (line !== "") node.append($createTextNode(line));
  }
}

/** The text before the caret in node, or null unless the caret is collapsed in it. */
export function $textBeforeCaret(node: EntryNode): string | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return null;
  const { anchor } = selection;
  const anchorNode = anchor.getNode();
  if (!anchorNode.is(node) && !node.isParentOf(anchorNode)) return null;
  if (anchor.type === "element") {
    const before = node.getChildren().slice(0, anchor.offset);
    return before.map((child) => child.getTextContent()).join("");
  }
  const before = anchorNode.getPreviousSiblings().map((sibling) => sibling.getTextContent());
  return before.join("") + anchorNode.getTextContent().slice(0, anchor.offset);
}

/** Puts the caret offset characters into node's text, or at its end if the text is shorter. */
export function $selectOffset(node: EntryNode, offset: number): void {
  let remaining = offset;
  for (const child of node.getChildren()) {
    const size = child.getTextContentSize();
    if ($isTextNode(child) && remaining <= size) {
      child.select(remaining, remaining);
      return;
    }
    remaining -= size;
  }
  node.selectEnd();
}

/**
 * Brings the document in step with rows, the stored entries, changing only
 * what differs: a row that stays keeps its node, and so the caret in it.
 */
export function $applyRows(rows: readonly OutlineRow[]): void {
  const root = $getRoot();
  const existing = new Map<EntryID, EntryNode>();
  for (const node of $entryNodes()) {
    const id = $getState(node, idState);
    if (id) existing.set(id, node);
  }
  const wanted = new Set(rows.map((row) => row.id));
  for (const [id, node] of existing) if (!wanted.has(id)) node.remove();

  for (const [index, row] of rows.entries()) {
    let node = existing.get(row.id);
    if (!node) {
      node = $createEntryNode();
      $setState(node, idState, row.id);
    }
    $setIfChanged(node, depthState, row.depth);
    $setIfChanged(node, dateState, row.date);
    $setIfChanged(node, collapsedState, row.collapsed);
    $setContent(node, row.content);
    if (node.getTextContent() !== row.content.text) {
      const caretOffset = $textBeforeCaret(node)?.length ?? null;
      $setText(node, row.content.text);
      if (caretOffset !== null) $selectOffset(node, caretOffset);
    }
    const inPlace = root.getChildAtIndex(index);
    if (inPlace?.is(node)) continue;
    if (inPlace) inPlace.insertBefore(node, false);
    else root.append(node);
  }
}
