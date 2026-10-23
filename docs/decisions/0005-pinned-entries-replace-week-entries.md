# Pinned entries replace week entries

2026-10-23

Notebook entries used to be filed under a day or a week (`period`), and Home's sidebar showed the selected week's entries. Week entries are gone. Every entry is filed under a day, and a top-level entry can be pinned (`pinned`). Pinned, in the sidebar, lists every pinned entry in the notebook, whichever day is on screen, and each one stays on its own day too.

## Why

- **What people kept in a week was meant to stay in view.** A week's entries disappeared from the sidebar once you scrolled into the next week. A pin lasts until you take it off.
- **One filing.** Every query, move and sort key compared `period` as well as `date`. With days alone, an entry's place is its day, its parent and its rank.

## How existing week entries move

Each week entry is pinned on the local day its tree's root was created. Its children move to the same day, unpinned, because a child must be filed with its root.

Starling's `upgrade` can't make this change, because it sees one record at a time and a child can't see its root's creation time. Instead, `pinWeekEntries` runs once each time the app opens, before the first render. It is an ordinary write, which syncs to other devices. Starling can only change fields, not remove them, so the converted rows get `period: "day"`. That stops a later run from re-pinning an entry unpinned since. Rows written from now on have no `period`. Version 1 backup files go through the same conversion when they're imported (`pinnedWeekPlacements`), and exports are now version 2.

## Costs

- Versions of the app from before this change read only rows with `period: "day"`, so they don't show entries written since. They show them again once they take the update prompt.
- The leftover `period` field stays on converted rows. Only the stored type (`StoredEntry` in `db.ts`) names it.
