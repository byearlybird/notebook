# The notebook stays a block editor

2026-10-20

Each notebook entry is its own record: an id, a filing (day or week), a parent, a rank, a kind and a status, synced through Starling. Only the row being edited is an input; every other row is plain text. This makes some text-editor behavior take work to get right, such as arrow keys inside wrapped rows, Enter and Backspace at the edges of a row, and pasting several lines. We considered moving to a document editor (Lexical with custom nodes, synced with Yjs) and decided to stay, and to build those behaviors on the records instead.

## Why

- **The features are built on records.** Tasks with a status, moods, folding, extraction, dragging an entry to another day, and queries by parent and by filing all read and write entries as rows. In a document editor each day would be a document, and entries would have to be found inside it or kept in step with a copy.
- **One sync system.** Yjs would sit beside Starling or replace it for entries only, and its updates would have to be encrypted end to end, so the relay couldn't compact them.
- **Moving entries stays one write.** Dragging an entry to another day changes its parent and rank. Between per-day documents it would be a delete in one and an insert in another, keeping the entry's identity across the two.
- **A document editor wouldn't give bulk actions for free.** A text selection still has to be mapped back to entries before they can be completed, moved or deleted.
- **The category works this way.** Notion, Roam, Logseq and Workflowy edit one block at a time too.

## How the editor works

Key presses are decided by a pure function, `commandFor` in `apps/notebook/src/editor/entry-keys.ts`, and pastes by `planPaste` in `entry-paste.ts`; both are unit tested. The DOM measuring they depend on (which visual line the caret is on, which column to land in) is in `caret-geometry.ts` and is checked by hand in a browser. Splits and merges are each one transaction (`splitEntry`, `mergeEntry`), so neither half of a cut is lost if the app closes between writes. A new row is stored the moment it opens and deleted if it is left empty, so every editing action works on a stored entry rather than having an unsaved twin; the cost is one more write per new row, and an empty row another device may see for a moment.

## When to reconsider

- Entries need rich text inside them: bold, links or mentions. Even then, put a rich-text editor inside each row before making the whole page one document.
- Several people edit the same entry at the same time.
- Selecting text across entries becomes a main way of working rather than an occasional copy.
