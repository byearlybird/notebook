import {
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  mergeRegister,
  RootNode,
  SKIP_DOM_SELECTION_TAG,
  SKIP_SCROLL_INTO_VIEW_TAG,
} from "lexical";
import type { LexicalEditor } from "lexical";
import { debounce } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { outlineChange } from "@studio/notebook-core/entries/entry-outline";
import type { OutlineChange, OutlineRow } from "@studio/notebook-core/entries/entry-outline";
import type { EntryID } from "@studio/notebook-core/entries/entry-schema";
import { STORED_TAG } from "./entry-commands";
import { $applyRows, $normalizeRows, $readRows } from "./entry-node";

const SAVE_DELAY_MS = 300;

export type OutlineSync = {
  /**
   * Offers the stored rows, read at readTick. They replace the document's
   * unless the document holds an edit that isn't stored yet, or the read was
   * made before this document's last write and so doesn't show it.
   */
  offer: (rows: OutlineRow[], readTick: number) => void;
  /** Saves any edit not yet saved, and resolves once it is stored or has failed. */
  flush: () => Promise<void>;
  /** Saves any edit not yet saved and stops following the document. */
  stop: () => void;
};

type OutlineSyncOptions = {
  /**
   * Stores a change and resolves to the tick of that write, taken in the same
   * storage transaction: reads and writes run one at a time there, so a read
   * with a later tick shows the write.
   */
  write: (change: OutlineChange) => Promise<number>;
  /** The day a top-level row is filed under, given the top-level row above it and its own, if any. */
  rootDate: (previous: DayKey | null, own: DayKey | null) => DayKey;
  /** Told of a write that failed; the edit stays in the document and is saved with the next. */
  onWriteFailed: (error: unknown) => void;
  /**
   * Empties the editor's undo history, after stored rows replace the
   * document's. Undo restores whole documents, so undoing past that point
   * would write another device's change away.
   */
  forgetUndo: () => void;
};

function sameRow(left: OutlineRow, right: OutlineRow): boolean {
  return (
    left.id === right.id &&
    left.depth === right.depth &&
    left.date === right.date &&
    left.collapsed === right.collapsed &&
    left.content.kind === right.content.kind &&
    left.content.status === right.content.status &&
    left.content.text === right.content.text
  );
}

function sameRows(left: readonly OutlineRow[], right: readonly OutlineRow[]): boolean {
  return left.length === right.length && left.every((row, index) => sameRow(row, right[index]!));
}

/**
 * Keeps an editor's document and the stored entries in step. The entries are
 * the truth: an edit is saved as the difference from the rows the document
 * last agreed with storage on (`base`), a moment after typing stops, and
 * stored rows from this device or another replace the document's whenever it
 * has no edit of its own waiting.
 */
export function syncOutline(editor: LexicalEditor, options: OutlineSyncOptions): OutlineSync {
  const readDocument = () => editor.getEditorState().read($readRows);
  let base = readDocument();
  let stopped = false;
  /** Saves queued or running; they run one at a time, each against the base the last left. */
  let saving = 0;
  let queue: Promise<void> = Promise.resolve();
  let writeTick = 0;
  let offered: { rows: OutlineRow[]; readTick: number } | null = null;
  // An entry this document deleted can't be stored again under its ID, so a
  // row undo brings back is given a new one.
  const retired = new Set<EntryID>();
  const $normalize = () => $normalizeRows(options.rootDate, (id) => !retired.has(id));

  function applyOffered(): void {
    if (stopped || saving > 0) return;
    if (!offered || offered.readTick <= writeTick) return;
    // An edit not stored yet, waiting on the save delay or on a write that
    // failed. Read from the document rather than noted as it changes: Lexical
    // reports changes that alter no row, such as the one that sets an editor up.
    if (outlineChange(base, readDocument())) return;
    const { rows } = offered;
    offered = null;
    // Storage keeps a removed entry that still has children, so an ID it offers back wasn't retired.
    for (const row of rows) retired.delete(row.id);
    if (sameRows(rows, base)) return;
    const focused = editor.getRootElement()?.contains(document.activeElement) ?? false;
    editor.update(() => $applyRows(rows), {
      discrete: true,
      // Not an edit to undo on its own, and no reason to scroll to or take the caret.
      tag: [
        STORED_TAG,
        HISTORY_MERGE_TAG,
        SKIP_SCROLL_INTO_VIEW_TAG,
        ...(focused ? [] : [SKIP_DOM_SELECTION_TAG]),
      ],
    });
    base = readDocument();
    options.forgetUndo();
  }

  async function save(): Promise<void> {
    let rows = readDocument();
    // Undo restores a document as it was, without running the transform that renews IDs.
    if (rows.some((row) => retired.has(row.id))) {
      editor.update($normalize, { discrete: true, tag: HISTORY_MERGE_TAG });
      rows = readDocument();
    }
    const change = outlineChange(base, rows);
    if (change) {
      try {
        writeTick = await options.write(change);
        base = rows;
        for (const id of change.removed) retired.add(id);
      } catch (error) {
        options.onWriteFailed(error);
      }
    }
    saving -= 1;
    applyOffered();
  }

  function flush(): Promise<void> {
    saveSoon.cancel();
    saving += 1;
    queue = queue.then(save);
    return queue;
  }

  const saveSoon = debounce(() => void flush(), SAVE_DELAY_MS);

  const unregister = mergeRegister(
    editor.registerNodeTransform(RootNode, $normalize),
    editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, tags }) => {
      if (tags.has(STORED_TAG)) return;
      // Moving the caret changes no node. Undo and redo swap the whole document and mark none.
      const changed = dirtyElements.size > 0 || dirtyLeaves.size > 0 || tags.has(HISTORIC_TAG);
      if (changed) saveSoon.call();
    }),
  );

  return {
    offer: (rows, readTick) => {
      offered = { rows, readTick };
      applyOffered();
    },
    flush,
    stop: () => {
      void flush();
      stopped = true;
      unregister();
    },
  };
}
