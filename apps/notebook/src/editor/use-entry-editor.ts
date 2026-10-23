import { debounce, localDayKey } from "@studio/utils";
import { useEffect, useState } from "react";
import type { EntryAreaActions } from "./entry-area.tsx";
import { contentOfKind, emptyContent, withKind } from "../entries/entry-model.ts";
import type { Content, SiblingPosition } from "../entries/entry-model.ts";
import { newEntryID } from "../entries/entry-schema.ts";
import type { Entry, EntryID, EntryKind } from "../entries/entry-schema.ts";
import { discardUnsaved, showUntilSaved } from "../entries/unsaved-entries.ts";
import { useEntryActions, useNotebookSpace } from "../entries/use-notebook.ts";

const SAVE_DELAY_MS = 300;

/**
 * The entry being edited: what it says as typed, and where its caret goes when
 * the row opens. Its placement stays with the stored row, which may still be
 * on its way to storage.
 */
export type Editing = { id: EntryID; content: Content; caretOffset: number };

/** An entry waiting on the date picker. */
export type DatePick = {
  /** The `localDayKey` the entry is filed under. */
  dayKey: string;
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
  const [save] = useState(() =>
    debounce((id: EntryID, content: Content) => updateEntry(id, () => content), SAVE_DELAY_MS),
  );

  // A home-screen app can be closed while hidden, so the last pause in typing can't wait.
  useEffect(() => {
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") save.flush();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      save.flush();
    };
  }, [save]);

  const editText = (text: string) => {
    if (!editing) return;
    const content = { ...editing.content, text };
    setEditing({ ...editing, content });
    save.call(editing.id, content);
  };

  /** Stores the edited entry's content at once, rather than after a pause in typing. */
  const saveEditedNow = (content: Content) => {
    if (!editing) return;
    save.cancel();
    setEditing({ ...editing, content });
    void updateEntry(editing.id, () => content);
  };

  const editNow = (entry: Entry, transform: (content: Content) => Content) => {
    if (editing?.id === entry.id) {
      saveEditedNow(transform(editing.content));
      return;
    }
    showUntilSaved({ id: entry.id, content: transform(entry) }, updateEntry(entry.id, transform));
  };

  /** A new entry opens as the kind last chosen, so a run of tasks stays tasks. */
  const setKind = (kind: EntryKind, text?: string) => {
    if (!editing) return;
    setLastKind(kind);
    const content = text === undefined ? editing.content : { ...editing.content, text };
    saveEditedNow(withKind(content, kind));
  };

  const commitEntry = () => {
    if (!editing) return;
    save.cancel();
    const { id, content } = editing;
    const text = content.text.trim();
    if (text) {
      const committed = { ...content, text };
      showUntilSaved(
        { id, content: committed },
        updateEntry(id, () => committed),
      );
    } else {
      // A row opened and left empty goes again, possibly before it ever reads
      // back as stored, so the row standing in for it goes too.
      discardUnsaved(id);
      void deleteEmptyEntry(id);
    }
    setEditing(null);
  };

  const deleteEdited = () => {
    if (!editing) return;
    // Flushed rather than cancelled: if the delete is refused, the text as typed stays.
    save.flush();
    discardUnsaved(editing.id);
    void deleteEntry(editing.id);
    setEditing(null);
  };

  const startEdit = (entry: Entry, caretOffset: number) => {
    commitEntry();
    setEditing({ id: entry.id, content: entry, caretOffset });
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
    setEditing({ id, content, caretOffset: 0 });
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
    const { kind } = editing.content;
    const filed = partTexts.map((text) => ({
      id: newEntryID(),
      content: contentOfKind(kind, text),
    }));
    const last = filed.at(-1);
    if (!last) return;
    // A pending save still holds the whole text, which would undo the cut.
    save.cancel();
    const write = splitEntry(entry.id, keepText, filed, pinsNewRoots);
    showUntilSaved({ id: entry.id, content: { ...editing.content, text: keepText } }, write);
    const { date, parentId } = entry;
    let previousId = entry.id;
    for (const part of filed) {
      const position = { kind: "after", entryId: previousId } as const;
      showUntilSaved(
        { ...part, filing: { date, parentId, pinned: pinsNewRoots, position } },
        write,
      );
      previousId = part.id;
    }
    setEditing({ ...last, caretOffset });
  };

  /** Joins the edited entry onto the end of intoId, the row above it, the caret where the two meet. */
  const mergeEdited = (intoId: EntryID) => {
    if (!editing) return;
    const { id, content } = editing;
    // The merge is handed the text as typed, which a pending save would only repeat.
    save.cancel();
    space.get("entries", intoId).then(
      (into) => {
        if (!into) return;
        const joined = { ...into, text: into.text + content.text };
        // The merged row may not read back as stored yet, so the row standing in for it goes now.
        discardUnsaved(id);
        showUntilSaved({ id: into.id, content: joined }, mergeEntry(id, into.id, content.text));
        setEditing({ id: into.id, content: joined, caretOffset: into.text.length });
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
      void moveEntryToDay(pickingDateFor.id, date);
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
