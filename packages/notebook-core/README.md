# @studio/notebook-core

The notebook's data and the rules that read and write it, apart from any page, so the
[notebook app](../../apps/notebook/README.md) and code outside the browser share them: the
collections, their schemas, the writes, the reads behind each view, and backups. The ai service's
features (recaps, extraction) are the web app's own and stay there; only the recap record, which
syncs and backs up, is here.

Nothing here imports React, `@studio/app` or `@studio/ui`, which lint enforces, or touches browser
APIs. The caller opens a space with the storage of its runtime and passes it in.

```ts
import { collections } from "@studio/notebook-core/db";
import { createEntryActions } from "@studio/notebook-core/entries/entry-actions";
import { readListedTasks } from "@studio/notebook-core/tasks/task-queries";
```

Every module is its own export, `@studio/notebook-core/<path>` for `src/<path>.ts`; there is no
index.

| Path                         | Contents                                                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `src/db.ts`                  | `collections`, and the `NotebookSpace` and `NotebookClient` types                                                           |
| `src/entries/`               | Entry schema, trees and ranks (`entry-model`), an editor's rows and what it changed (`entry-outline`), writes, Home's reads |
| `src/habits/`                | Habit schema, writes, lanes, and the reads behind each day's habits                                                         |
| `src/recaps/recap-schema.ts` | The recap record                                                                                                            |
| `src/calendars/`             | The calendar record, whose iCal link syncs but isn't backed up, and parsers                                                 |
| `src/tasks/task-queries.ts`  | The Tasks tab's read and its sections                                                                                       |
| `src/search/entry-search.ts` | Search's read and its match                                                                                                 |
| `src/backup/`                | The export file's format, parsed at the boundary, and import                                                                |
| `src/testing.ts`             | A notebook in memory and ID helpers, for this package's and the app's tests                                                 |

## Testing

`pnpm --filter @studio/notebook-core test` runs `tests/` on Node, with each notebook in SQLite in
memory.
