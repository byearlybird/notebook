import { save, useDebouncedSave } from "@studio/app";
import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useState } from "react";
import type { EntryAreaActions } from "./entry-area";
import { contentOfKind, emptyContent, withKind } from "@studio/notebook-core/entries/entry-model";
import type { Content, SiblingPosition } from "@studio/notebook-core/entries/entry-model";
import { newEntryID } from "@studio/notebook-core/entries/entry-schema";
import type { Entry, EntryID, EntryKind } from "@studio/notebook-core/entries/entry-schema";
import { discardUnsaved, showUntilSaved } from "../entries/unsaved-entries";
import { useEntryActions, useNotebookSpace } from "../entries/use-notebook";

const SAVE_DELAY_MS = 300;

/**
 * The entry being edited: its text as typed, and where its caret goes when the
 * row opens. Its kind, status and placement stay with the stored row, which may
 * still be on its way to storage, so a change made to them elsewhere shows
 * while the row is open and isn't written back over.
 */
export type Editing = { id: EntryID; text: string; caretOffset: number };

/** An entry waiting on the date picker. */
export type DatePick = {
  /** The day the entry is filed under. */
  dayKey: DayKey;
  moveTo: (date: Date) => void;
  cancel: () => void;
};

type EntryEditor = {
  actions: EntryAreaActions;
  editing: Editing | null;
  datePick: DatePick | null;
};

/** The entry lists an editor can own: the days, or Pinned. */
export type EntryList = "day" | "pinned";

/**
 * Shared editing behavior for the days or for Pinned. A row added at the top
 * level of Pinned is pinned, so what's typed there stays there.
 */
export function useEntryEditor(list: EntryList): EntryEditor {
  const space = useNotebookSpace();
  const {
    appendChildren,
    createEntry,
    deleteEmptyEntry,
    deleteEntry,
    indentEntry,
    mergeEntry,
    moveEntry,
    moveEntryToDay,
    outdentEntry,
    setCollapsed,
    setPinned,
    splitEntry,
    updateEntry,
  } = useEntryActions();
  const pinsNewRoots = list === "pinned";
  const [editing, setEditing] = useState<Editing | null>(null);
  const [lastKind, setLastKind] = useState<EntryKind>("note");
  const [pickingDateFor, setPickingDateFor] = useState<Entry | null>(null);
  const saveSoon = useDebouncedSave(
    (id: EntryID, text: string) => save(updateEntry(id, (content) => ({ ...content, text }))),
    SAVE_DELAY_MS,
  );

  const editText = (text: string) => {
    if (!editing) return;
    setEditing({ ...editing, text });
    saveSoon.call(editing.id, text);
  };

  /**
   * Changes entry's content at once. The edited entry's text as typed rides
   * along, so the transform can't undo what was typed since the last save.
   */
  const editNow = (entry: Entry, transform: (content: Content) => Content) => {
    if (editing?.id !== entry.id) {
      showUntilSaved(
        { kind: "content", id: entry.id, content: transform(entry) },
        updateEntry(entry.id, transform),
      );
      return;
    }
    saveSoon.cancel();
    const { text } = editing;
    showUntilSaved(
      { kind: "content", id: entry.id, content: transform({ ...entry, text }) },
      updateEntry(entry.id, (content) => transform({ ...content, text })),
    );
  };

  /** A new entry opens as the kind last chosen, so a run of tasks stays tasks. */
  const setKind = (entry: Entry, kind: EntryKind, text?: string) => {
    if (editing?.id !== entry.id) return;
    setLastKind(kind);
    if (text !== undefined) setEditing({ ...editing, text });
    const typed = text ?? editing.text;
    saveSoon.cancel();
    showUntilSaved(
      { kind: "content", id: entry.id, content: withKind({ ...entry, text: typed }, kind) },
      updateEntry(entry.id, (content) => withKind({ ...content, text: typed }, kind)),
    );
  };

  const commitEntry = () => {
    if (!editing) return;
    saveSoon.cancel();
    const { id } = editing;
    const text = editing.text.trim();
    if (text) {
      showUntilSaved(
        { kind: "text", id, text },
        updateEntry(id, (content) => ({ ...content, text })),
      );
    } else {
      // A row opened and left empty goes again, possibly before it ever reads
      // back as stored, so the row standing in for it goes too.
      discardUnsaved(id);
      save(deleteEmptyEntry(id));
    }
    setEditing(null);
  };

  const deleteEdited = () => {
    if (!editing) return;
    // Flushed rather than cancelled: if the delete is refused, the text as typed stays.
    saveSoon.flush();
    discardUnsaved(editing.id);
    save(deleteEntry(editing.id));
    setEditing(null);
  };

  const startEdit = (entry: Entry, caretOffset: number) => {
    commitEntry();
    setEditing({ id: entry.id, text: entry.text, caretOffset });
  };

  /**
   * Stores a new, empty entry at position and opens it. It is written at once,
   * like any edit, and leaving it empty deletes it again.
   */
  const addEntry = (
    date: Date,
    parentId: EntryID | null,
    kind: EntryKind,
    position: SiblingPosition,
  ) => {
    commitEntry();
    const id = newEntryID();
    const content = emptyContent(kind);
    showUntilSaved(
      {
        kind: "content",
        id,
        content,
        filing: {
          date: localDayKey(date),
          parentId,
          pinned: pinsNewRoots,
          position,
        },
      },
      createEntry({ date, content, parentId, position, pinned: pinsNewRoots, id }),
    );
    setEditing({ id, text: "", caretOffset: 0 });
  };

  /**
   * Cuts the edited entry: it keeps keepText, and each of partTexts becomes an
   * entry of its kind below it, in order. The last takes over editing, its
   * caret at caretOffset.
   */
  const splitEdited = (
    entry: Entry,
    keepText: string,
    partTexts: string[],
    caretOffset: number,
  ) => {
    if (editing?.id !== entry.id) return;
    const { kind } = entry;
    const filed = partTexts.map((text) => ({
      id: newEntryID(),
      content: contentOfKind(kind, text),
    }));
    const last = filed.at(-1);
    if (!last) return;
    // A pending save still holds the whole text, which would undo the cut.
    saveSoon.cancel();
    const write = splitEntry(entry.id, keepText, filed, pinsNewRoots);
    showUntilSaved({ kind: "text", id: entry.id, text: keepText }, write);
    const { date, parentId } = entry;
    let previousId = entry.id;
    for (const part of filed) {
      const position = { kind: "after", entryId: previousId } as const;
      showUntilSaved(
        { kind: "content", ...part, filing: { date, parentId, pinned: pinsNewRoots, position } },
        write,
      );
      previousId = part.id;
    }
    setEditing({ id: last.id, text: last.content.text, caretOffset });
  };

  /** Joins the edited entry onto the end of intoId, the row above it, the caret where the two meet. */
  const mergeEdited = (intoId: EntryID) => {
    if (!editing) return;
    const { id, text } = editing;
    // The merge is handed the text as typed, which a pending save would only repeat.
    saveSoon.cancel();
    space.get("entries", intoId).then(
      (into) => {
        if (!into) return;
        const joined = into.text + text;
        // The merged row may not read back as stored yet, so the row standing in for it goes now.
        discardUnsaved(id);
        showUntilSaved({ kind: "text", id: into.id, text: joined }, mergeEntry(id, into.id, text));
        setEditing({ id: into.id, text: joined, caretOffset: into.text.length });
      },
      (error: unknown) => console.error("Failed to read entry", error),
    );
  };

  /**
   * Opening the picker takes focus from the row, which commits it and closes
   * the toolbar, so the row is committed here first and the picker is held by
   * the editor rather than the toolbar.
   */
  const pickDateFor = (entry: Entry) => {
    commitEntry();
    setPickingDateFor(entry);
  };

  const datePick: DatePick | null = pickingDateFor && {
    dayKey: pickingDateFor.date,
    moveTo: (date) => {
      setPickingDateFor(null);
      save(moveEntryToDay(pickingDateFor.id, date));
    },
    cancel: () => setPickingDateFor(null),
  };

  const actions: EntryAreaActions = {
    editText,
    editNow,
    setKind,
    commitEntry,
    deleteEdited,
    startEdit,
    // Keyboard navigation knows only the row it landed on, so the entry behind
    // that id is read back rather than threaded through the tree.
    startEditById: (id, caretOffset) => {
      space.get("entries", id).then(
        (entry) => {
          if (entry) startEdit(entry, caretOffset);
        },
        (error: unknown) => console.error("Failed to read entry", error),
      );
    },
    pickDateFor,
    addEntryAtEnd: (date) => addEntry(date, null, lastKind, { kind: "end" }),
    addEntry,
    splitEdited,
    mergeEdited,
    // Deliberately not scoped to this editor's list: the drop's target list
    // decides where the entry is filed.
    moveEntry,
    indentEntry,
    outdentEntry,
    // Read from the latest state: the row reports this as it unmounts, from an
    // older render, and only a row still being edited takes it.
    keepCaret: (id, caretOffset) => {
      setEditing((current) => (current?.id === id ? { ...current, caretOffset } : current));
    },
    setCollapsed,
    setPinned,
    appendChildren,
  };

  return { actions, editing, datePick };
}
