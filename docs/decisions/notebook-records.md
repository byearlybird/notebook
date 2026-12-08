# Notebook entries are records

2026-11-11

Each notebook entry is its own record: an id, a day, a parent, a rank, a kind and a status, kept in StarlingDB ([notebook-starlingdb](notebook-starlingdb.md)). Only the row being edited is an input; every other row is plain text. This makes some text-editor behavior take work to get right, such as arrow keys inside wrapped rows, Enter and Backspace at the edges of a row, and pasting several lines.

## Why records

- **The features are built on records.** Tasks with a status, folding, dragging an entry to another day, and queries by parent and by day all read and write entries as rows. In a document editor each day would be a document, and entries would have to be found inside it or kept in step with a copy.
- **One sync system.** Yjs would sit beside Starling or replace it for entries only, and its updates would have to be encrypted end to end, so the server couldn't compact them.
- **Moving entries stays one write.** Dragging an entry to another day changes its parent and rank. Between per-day documents it would be a delete in one and an insert in another, keeping the entry's identity across the two.
- **The category works this way.** Notion, Roam, Logseq and Workflowy edit one block at a time too.

## Why an input per row, not a document over the records

On 2026-11-10 each day, and Pinned, became one Lexical document over its records, for selection across rows and undo across a day. A day later it went back to an input per row:

- **The document and the records had to be kept in step.** The app owned a diff from the document to its rows and a rule for when stored rows could replace the document's. A mistake there is the document and storage disagreeing; a mistake in a row's keys is one key misbehaving at a row's edge.
- **What a text field does by itself had to be rebuilt.** On a phone the page no longer scrolled to keep the caret in view while typing, and each such behavior would have been the app's to restore.
- **It saved no code.** About as much editor code was added as was removed.
- **Undo was weaker than it looked.** Its history was dropped whenever stored rows from elsewhere replaced the document's, and an undone delete came back as a new entry.
- **The notebook is an outliner.** A day is a list of bullets and tasks, not prose, so text flowing across rows is not what it is for.

The cost is no selecting text across rows and no undo beyond one row's text. Both are to be built on the records. Rows are selected whole past the ends of a row's text (2026-11-16, the `selecting` mode of `EditorState`); undo, as a stack of record writes, is not built.

Reconsider when entries need rich text inside them (even then, try a rich-text editor inside each row first), or when several people edit the same entry at once.

## Entries are filed under a day; pins keep them in view

Entries used to be filed under a day or a week (`period`). Every entry is now filed under a day, and a top-level entry can be pinned. Pinned, in the nav sidebar, lists every pinned entry as a link to its day.

- **What people kept in a week was meant to stay in view.** A week's entries disappeared from the sidebar once you scrolled into the next week; a pin lasts until you take it off.
- **One filing.** Every query, move and sort key compared `period` as well as `date`. With days alone, an entry's place is its day, its parent and its rank.
- **Cost:** converting old week entries needs each child's root, which a function over one record can't see. The app converted stored ones on opening until a change of sync format started every device empty; now only a version 1 backup holds them, and importing it pins them.

## Recaps are their own records

A weekly recap is a record in a `recaps` collection, not an entry. As entries, recaps would show in Pinned, could be dragged, nested and moved, and would be sent to the model in the next recap of the same week. As their own records they need no special case in the editor, and a richer recap later changes one record type, not the text of bullets. Recaps use random IDs rather than the week as the key, because Starling never lets a deleted ID be inserted again; two devices recapping the same week before syncing leave two, and Home shows the newer.

The slot sits between a week's Sunday and the Monday after it, and clicking it picks the week, so there is no week picker for a choice that is nearly always last week. The text goes to the [ai Worker](ai-worker.md).
