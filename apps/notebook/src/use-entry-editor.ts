import { debounce, localDayKey } from "@studio/utils";
import { useEffect, useState } from "react";
import type { EntryAreaActions } from "./entry-area.tsx";
import { planDate } from "./entries/entry-actions.ts";
import { emptyContent, toggleStatus, withContent, withKind } from "./entries/entry-model.ts";
import type { Content, Draft } from "./entries/entry-model.ts";
import { newEntryID } from "./entries/entry-schema.ts";
import type { Entry, EntryID, EntryKind, EntryPeriod } from "./entries/entry-schema.ts";
import { showUntilSaved } from "./entries/unsaved-entries.ts";
import { useEntryActions, useNotebookSpace } from "./entries/use-notebook.ts";

const SAVE_DELAY_MS = 300;

type EntryEditor = {
  actions: EntryAreaActions;
  draft: Draft | null;
  editing: Entry | null;
};

/** Shared editing behavior for an entry area filed under either a day or a week. */
export function useEntryEditor(period: EntryPeriod): EntryEditor {
  const space = useNotebookSpace();
  const {
    createEntry,
    deleteEntry,
    indentEntry,
    moveEntry,
    outdentEntry,
    reorderSiblings,
    saveEntry,
    updateEntry,
  } = useEntryActions();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [lastKind, setLastKind] = useState<EntryKind>("note");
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
      showUntilSaved({ id: entry.id, content: transform(entry) }, updateEntry(entry.id, transform));
      return;
    }
    const next = withContent(editing, transform(editing));
    save.cancel();
    setEditing(next);
    void saveEntry(next);
  };

  const commitEntry = () => {
    if (!editing) return;
    save.cancel();
    const text = editing.text.trim();
    if (text) {
      const next = { ...editing, text };
      showUntilSaved({ id: editing.id, content: next }, saveEntry(next));
    } else void deleteEntry(editing.id);
    setEditing(null);
  };

  const settleDraft = () => {
    if (!draft) return;
    const text = draft.content.text.trim();
    const { date, parentId } = draft;
    setDraft(null);
    if (!text) return;
    const id = newEntryID();
    const content = { ...draft.content, text };
    showUntilSaved(
      { id, content, filing: { date: localDayKey(planDate(date, period)), period, parentId } },
      createEntry({ date, content, parentId, period, id }),
    );
  };

  const startDraft = (date: Date, parentId: EntryID | null = null, kind: EntryKind = lastKind) => {
    settleDraft();
    commitEntry();
    setDraft({ date, parentId, content: emptyContent(kind) });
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

  const setDraftKind = (kind: EntryKind, text?: string) => {
    setLastKind(kind);
    updateDraft((current) => {
      const content = text === undefined ? current.content : { ...current.content, text };
      return { ...current, content: withKind(content, kind) };
    });
  };

  const actions: EntryAreaActions = {
    editText,
    editNow,
    commitEntry,
    startEdit,
    // Keyboard navigation knows only the row it landed on, so the entry behind
    // that id is read back rather than threaded through the tree.
    startEditById: (id) => {
      space.get("entries", id).then(
        (entry) => {
          if (entry) startEdit(entry);
        },
        (error: unknown) => console.error("Failed to read entry", error),
      );
    },
    startDraft,
    settleDraft,
    cancelDraft: () => setDraft(null),
    changeDraftText: (text) => {
      updateDraft((current) => ({ ...current, content: { ...current.content, text } }));
    },
    setDraftKind,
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
