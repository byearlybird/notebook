# Weekly recaps are their own records, written off-device

2026-10-23

The notebook can recap a week: a short summary of what was written from Monday to Sunday. It shows in Home, between the week's Sunday and the Monday after it.

## Design

- **Recaps are a `recaps` collection, not entries.** A recap has a `weekStart` (the Monday, as a `localDayKey`), a `summary` and a `generatedAt`. As entries, recaps would show in Pinned and could be dragged, nested and moved. They would also be sent back to the model in the next recap of the same week. As their own records they need no special case in the editor, and a later recap with more fields (highlights, tasks done) changes one record type, not the text of bullets.
- **One recap per week.** Recapping a week again overwrites its recap. Two devices recapping the same week before syncing leave two; Home shows the newer, and deleting removes both. Recaps use random IDs rather than the week as the key, because Starling never lets a deleted ID be inserted again.
- **The slot sits between Sunday and Monday.** Clicking it picks the week, so there is no week picker. The slot appears only once the week's Sunday has come and something was written that week.
- **The week leaves the device the way a note does for extraction (decision 0002).** The outline of the days as Home shows them goes to `POST /recap` on the ai Worker, without credentials, and the summary comes back to be checked and saved by the client through the encrypted path.
- **Backups carry recaps.** Exports are now version 3; a version 1 or 2 file imports with no recaps.

## What this changes from decision 0002

0002 sends one note at a time. A recap sends a whole week of plaintext in one request, up to 24,000 characters. It is the same anonymous, stateless service with the same retention terms, but more of the notebook leaves the device at once.

## Not adopted

| Tried                                       | Why not                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Recaps as entries, filed on a day           | They mixed with written entries, showed in Tasks and Pinned, and fed into the next recap of the same week     |
| A button that opens a week picker           | A dialog for a choice that is nearly always last week; the slot between weeks picks the week where it's shown |
| Filing on the day generated, or next Monday | Separates the recap from the days it covers; jumping to the week from the calendar would miss it              |
