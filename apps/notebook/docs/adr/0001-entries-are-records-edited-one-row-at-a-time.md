# 0001. Entries are records, edited one row at a time

- **Status:** Accepted
- **Date:** 2026-11-11

## Context

The notebook is an outliner: a day is a list of bullets and tasks, not prose. Tasks with a status, folding, dragging an entry to another day and queries by parent and by day all read and write entries as rows. People still expect the rows to behave like lines in a text editor, with arrow keys through wrapped rows, Enter and Backspace at a row's edges, and pasting several lines.

## Decision

We will keep each entry as its own record, with an id, a day, a parent, a rank, a kind and a status. Only the row being edited is an input; every other row is plain text.

## Alternatives

- **A document per day, synced with Yjs.** Entries would have to be found inside a document or kept in step with a copy. Yjs would sit beside record sync, and its updates would have to be sealed end to end, so the server couldn't compact them. Moving an entry to another day would be a delete in one document and an insert in another, rather than one write.
- **One Lexical document per day over the records.** Tried for a day, for selection across rows and undo across a day. The app owned a diff from the document to its rows and a rule for when stored rows replace the document's, where a mistake leaves the two disagreeing. What a text field does by itself had to be rebuilt, such as scrolling to keep the caret in view on a phone. It saved no code, and its undo history was dropped whenever rows arrived from elsewhere.

## Consequences

- Moving an entry is one write that changes its parent and rank, and there is one sync system.
- This is how Notion, Roam, Logseq and Workflowy work, which edit one block at a time.
- A mistake in a row's key handling is one key misbehaving at a row's edge, not storage and screen disagreeing.
- Text-editor behaviour between rows is the app's to build, key by key.
- Text can't be selected across rows. Past the ends of a row's text, rows are selected whole.
- Undo reaches no further than one row's text. Undo as a stack of record writes is not built.

## Revisit when

- Entries need rich text inside them. Even then, try a rich-text editor inside each row first.
- Several people edit the same entry at once.
