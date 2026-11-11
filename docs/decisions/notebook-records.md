# Notebook entries are records, edited as a document

2026-11-10

Each notebook entry is its own record: an id, a day, a parent, a rank, a kind and a status, synced through Starling. Until 2026-11-10 each row was also its own input, and only the row being edited was one. Text-editor behavior then had to be built row by row: arrow keys inside wrapped rows, Enter and Backspace at the edges of a row, pasting several lines, and there was no selecting across rows and no undo beyond one row's text.

## Decision

- **Entries stay records.** Tasks with a status, folding, extraction, dragging an entry to another day, and queries by parent and by day all read and write entries as rows. Sync, backup, the Tasks tab and recaps are untouched by how a day is edited.
- **A day is edited as one Lexical document over its records.** Each day, and Pinned, is an editor whose blocks are the entries it shows, flat, each with its entry's ID and a depth. The caret, selection, undo, and moving between rows are the editor's.
- **The records are the truth, and the document is a view that can run ahead.** An edit is saved as the difference between the document and the rows it last agreed with storage on, a moment after typing stops. Stored rows replace the document's whenever it has no edit of its own waiting. Nothing but entries is stored: no document, no editor state.
- **No Yjs, and no second sync system.** Conflicts resolve as before: per field, later write wins. Two devices typing into the same entry's text offline keep one of the two texts, which one person's devices rarely do.
- **Text is plain.** The editor could hold bold or links; an entry's `text` field can't, and nothing asks for them yet.

## Why not a document per day, synced with Yjs

- **Its updates would have to be encrypted end to end,** so the relay couldn't compact them, the problem the [record store](record-store.md) removed.
- **Entries would have to be found inside documents,** or kept in step with a copy, for every feature built on rows.
- **Moving an entry between days** would be a delete in one document and an insert in another, keeping the entry's identity across the two; as a record it is one write.
- **Character-level merging solves a problem this notebook doesn't have:** several people typing in the same text at once.

## Consequences

- The app owns a diff between a document and its records (`outlineChange`, `writeOutline`), and the rule for when stored rows may replace the document's (`syncOutline`). Both are tested without a browser.
- An entry is in two editors at once when it is pinned on a day on screen. They meet through storage, a save apart.
- Undo is the editor's, and restores whole documents, so its history is dropped whenever stored rows from elsewhere replace the document's: undoing past that would write the other change away. Deleting retires an entry's ID, so a row brought back by undo is a new entry.
- A foreign change waits while a document has an unsaved edit, at most as long as typing continues.
- Pinned's top level mixes days and leaves out unpinned roots, so a row typed there is ranked against its own day's rows, right after the row above it.
- Lexical is a dependency of the notebook app: `lexical`, `@lexical/rich-text` for its keys and selection, `@lexical/history` for undo.

Reconsider Yjs if several people come to edit the same entry at once. Rich text inside an entry needs a field that can hold it, not a different editor.

## Entries are filed under a day; pins keep them in view

Entries used to be filed under a day or a week (`period`). Every entry is now filed under a day, and a top-level entry can be pinned. Pinned, in the sidebar, lists every pinned entry whichever day is on screen.

- **What people kept in a week was meant to stay in view.** A week's entries disappeared from the sidebar once you scrolled into the next week; a pin lasts until you take it off.
- **One filing.** Every query, move and sort key compared `period` as well as `date`. With days alone, an entry's place is its day, its parent and its rank.
- **Cost:** converting old week entries needs each child's root, which a function over one record can't see. The app converted stored ones on opening until the move to the record store started every device empty ([record-store](record-store.md)); now only a version 1 backup holds them, and importing it pins them.

## Recaps are their own records

A weekly recap is a record in a `recaps` collection, not an entry. As entries, recaps would show in Pinned, could be dragged, nested and moved, and would be sent to the model in the next recap of the same week. As their own records they need no special case in the editor, and a richer recap later changes one record type, not the text of bullets. Recaps use random IDs rather than the week as the key, because Starling never lets a deleted ID be inserted again; two devices recapping the same week before syncing leave two, and Home shows the newer.

The slot sits between a week's Sunday and the Monday after it, and clicking it picks the week, so there is no week picker for a choice that is nearly always last week. The text goes to the [ai Worker](ai-worker.md).
