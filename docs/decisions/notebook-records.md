# Notebook entries are records

2026-10-23

Each notebook entry is its own record: an id, a day, a parent, a rank, a kind and a status, synced through Starling. Only the row being edited is an input; every other row is plain text. This makes some text-editor behavior take work to get right, such as arrow keys inside wrapped rows, Enter and Backspace at the edges of a row, and pasting several lines. We considered moving to a document editor (Lexical with custom nodes, synced with Yjs) and decided to stay, and to build those behaviors on the records instead.

## Why records

- **The features are built on records.** Tasks with a status, folding, extraction, dragging an entry to another day, and queries by parent and by day all read and write entries as rows. In a document editor each day would be a document, and entries would have to be found inside it or kept in step with a copy.
- **One sync system.** Yjs would sit beside Starling or replace it for entries only, and its updates would have to be encrypted end to end, so the relay couldn't compact them.
- **Moving entries stays one write.** Dragging an entry to another day changes its parent and rank. Between per-day documents it would be a delete in one and an insert in another, keeping the entry's identity across the two.
- **A document editor wouldn't give bulk actions for free.** A text selection still has to be mapped back to entries before they can be completed, moved or deleted.
- **The category works this way.** Notion, Roam, Logseq and Workflowy edit one block at a time too.

Reconsider when entries need rich text inside them (even then, try a rich-text editor inside each row first), when several people edit the same entry at once, or when selecting text across entries becomes a main way of working.

## Entries are filed under a day; pins keep them in view

Entries used to be filed under a day or a week (`period`). Every entry is now filed under a day, and a top-level entry can be pinned. Pinned, in the sidebar, lists every pinned entry whichever day is on screen.

- **What people kept in a week was meant to stay in view.** A week's entries disappeared from the sidebar once you scrolled into the next week; a pin lasts until you take it off.
- **One filing.** Every query, move and sort key compared `period` as well as `date`. With days alone, an entry's place is its day, its parent and its rank.
- **Cost:** converting old week entries needs each child's root, which a function over one record can't see. The app converted stored ones on opening until the move to the record store started every device empty ([record-store](record-store.md)); now only a version 1 backup holds them, and importing it pins them.

## Recaps are their own records

A weekly recap is a record in a `recaps` collection, not an entry. As entries, recaps would show in Pinned, could be dragged, nested and moved, and would be sent to the model in the next recap of the same week. As their own records they need no special case in the editor, and a richer recap later changes one record type, not the text of bullets. Recaps use random IDs rather than the week as the key, because Starling never lets a deleted ID be inserted again; two devices recapping the same week before syncing leave two, and Home shows the newer.

The slot sits between a week's Sunday and the Monday after it, and clicking it picks the week, so there is no week picker for a choice that is nearly always last week. The text goes to the [ai Worker](ai-worker.md).
