# tauri-plugin-sqlite

SQLite files in the app's data directory, for the page of a studio Tauri app
to run statements on ([tauri-apps](../../docs/decisions/tauri-apps.md)). The
page's half is `tauriStorage` in `@byearlybird/starling-client`, which gives
Starling's database the same `Database` it has in tests.

An app depends on this crate, registers `tauri_plugin_sqlite::init()`, and
allows `sqlite:default` in its capability (see `apps/plates/src-tauri` and
`apps/notebook/src-tauri`).

## Commands

Each takes `name`, a file name ending `.sqlite3` without directories, such as
`plates-records.sqlite3`; the file is opened on first use and stays open for
the app's life. No statement attaches another file, so the page reaches only
the databases in the app's data directory. A failure rejects with its message.

| Command    | Takes                          | Does                                                                                            |
| ---------- | ------------------------------ | ----------------------------------------------------------------------------------------------- |
| `open`     |                                | Opens the file, creating it if there is none, and rolls back a transaction left open            |
| `begin`    |                                | Begins a transaction and returns its ID; refused while another is open                          |
| `exec`     | `transaction`, `sql`, `params` | Runs one statement of that transaction and returns `{ columns, rows }`, each row an array       |
| `commit`   | `transaction`                  | Commits it                                                                                      |
| `rollback` | `transaction`                  | Rolls it back                                                                                   |
| `delete`   |                                | Closes and deletes the file, and its write-ahead log; the next command starts an empty database |

## Requirements

- A transaction's statements arrive one command at a time, so it stays open
  between them, and the page decides what to run next from what it read
- One transaction is open at a time; the page queues its own
- A page that reloads midway leaves its transaction open: `open` rolls it
  back, and the old page's statements cannot join the next transaction, whose
  ID differs
- SQL holding several statements is refused rather than run in part
- A failing statement rejects and leaves the transaction to the page; once
  SQLite itself rolled the transaction back for an error (`INSERT OR ROLLBACK`,
  a full disk), its later statements and its commit are refused
- Values are text, numbers and null, as JSON carries them. Booleans, arrays
  and objects are refused as parameters; a BLOB, or an integer beyond
  `Number.MAX_SAFE_INTEGER`, is refused as a result rather than changed on the
  way. Starling stores neither
- Every database is in WAL mode with `synchronous = NORMAL`: commits survive
  the app crashing, the latest may be lost on power loss, and neither corrupts
- SQLite is compiled in (`rusqlite`'s `bundled`), so each platform runs the
  same version, with its JSON functions

## Where things live

| Path           | Contents                                                                              |
| -------------- | ------------------------------------------------------------------------------------- |
| `store/`       | `sqlite-store`: the files, connections and transactions, with no Tauri in it          |
| `src/lib.rs`   | The commands, each forwarding to one `Store` behind a mutex, off the main thread      |
| `permissions/` | `default.toml`, which allows every command; the build writes the rest from `build.rs` |

## Testing

```sh
cd plugins/tauri-plugin-sqlite/store && cargo test
```

CI runs this too. The commands themselves are thin and only compile with
Tauri, on a Mac or on Linux with [Tauri's
libraries](https://v2.tauri.app/start/prerequisites/#linux): `cargo check` in
this directory. `tauriStorage` is tested in `starling-client`, against a
stand-in for these commands.
