import { debounce } from "@studio/utils";
import { useEffect, useState } from "react";
import type { EntryAreaActions } from "./entry-area.tsx";
import { emptyContent, entryActions, toggleStatus, withContent, withType } from "./entries.ts";
import { entriesCollection } from "./entries/entry-collection.ts";
import type { Content, Draft, Entry, EntryPeriod, EntryType } from "./entries.ts";

const SAVE_DELAY_MS = 300;

type EntryEditor = {
  actions: EntryAreaActions;
  draft: Draft | null;
  editing: Entry | null;
};

/** Shared editing behavior for an entry area filed under either a day or a week. */
export function useEntryEditor(period: EntryPeriod): EntryEditor {
  const {
    createEntry,
    deleteEntry,
    indentEntry,
    moveEntry,
    outdentEntry,
    reorderSiblings,
    saveEntry,
    updateEntry,
  } = entryActions;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [lastType, setLastType] = useState<EntryType>("note");
  const [save] = useState(() => debounce(saveEntry, SAVE_DELAY_MS));

  useEffect(() => () => save.flush(), [save]);

  const editText = (text: string) => {
    if (!editing) return;
    const next = { ...editing, text };
    setEditing(next);
    save.call(next);
  };

  const editNow = (entry: Entry, transform: (content: Content) => Content) => {
    if (editing?.id !== entry.id) {
      updateEntry(entry.id, transform);
      return;
    }
    const next = withContent(editing, transform(editing));
    save.cancel();
    setEditing(next);
    saveEntry(next);
  };

  const commitEntry = () => {
    if (!editing) return;
    save.cancel();
    const text = editing.text.trim();
    if (text) saveEntry({ ...editing, text });
    else deleteEntry(editing.id);
    setEditing(null);
  };

  const settleDraft = () => {
    if (!draft) return;
    const text = draft.content.text.trim();
    const { date, parentId } = draft;
    setDraft(null);
    if (!text) return;
    createEntry(date, { ...draft.content, text }, parentId, period);
  };

  const startDraft = (date: Date, parentId: string | null = null, type: EntryType = lastType) => {
    settleDraft();
    commitEntry();
    setDraft({ date, parentId, content: emptyContent(type) });
  };

  const startEdit = (entry: Entry) => {
    settleDraft();
    commitEntry();
    setEditing(entry);
  };

  /** Every draft edit is a no-op when there is no draft open, so that is enforced once here. */
  const updateDraft = (update: (draft: Draft) => Draft) => {
    setDraft((current) => (current ? update(current) : current));
  };

  const setDraftType = (type: EntryType) => {
    setLastType(type);
    updateDraft((current) => ({ ...current, content: withType(current.content, type) }));
  };

  const actions: EntryAreaActions = {
    editText,
    editNow,
    commitEntry,
    startEdit,
    // Keyboard navigation knows only the row it landed on, so the entry behind
    // that id is resolved here rather than threaded through the tree.
    startEditById: (id) => {
      const entry = entriesCollection.get(id);
      if (entry) startEdit(entry);
    },
    startDraft,
    settleDraft,
    cancelDraft: () => setDraft(null),
    changeDraftText: (text) => {
      updateDraft((current) => ({ ...current, content: { ...current.content, text } }));
    },
    setDraftType,
    placeDraft: (date, parentId) => {
      updateDraft((current) => ({ ...current, date, parentId }));
    },
    toggleDraftStatus: () => {
      updateDraft((current) => ({ ...current, content: toggleStatus(current.content) }));
    },
    // Deliberately not scoped to this editor's period: the drop's target list
    // decides where the entry is filed.
    moveEntry,
    indentEntry,
    outdentEntry,
    reorderSiblings,
  };

  return { actions, draft, editing };
}
