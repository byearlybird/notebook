//! Forwards the page's commands to a `sqlite_store::Store` of the files in
//! the app's data directory. The page's half is `tauriStorage` in
//! `@byearlybird/starling-client`.

use std::sync::Mutex;

use serde_json::Value;
use sqlite_store::{Rows, Store, TransactionId};
use tauri::{
    Manager, Runtime, State,
    plugin::{Builder, TauriPlugin},
};

// Every command is `async`, which runs it off the main thread: each reads or
// writes a file. They are short, and SQLite runs one at a time on a
// connection anyway, so one lock serves every database.
type Shared<'a> = State<'a, Mutex<Store>>;

fn with_store<T>(
    store: Shared<'_>,
    run: impl FnOnce(&mut Store) -> Result<T, sqlite_store::Error>,
) -> Result<T, String> {
    // A panic while the lock was held poisons it; the store's own state is
    // still sound, since each command checks the connection before using it.
    let mut store = store.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    run(&mut store).map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn open(store: Shared<'_>, name: String) -> Result<(), String> {
    with_store(store, |store| store.open(&name))
}

#[tauri::command(async)]
fn begin(store: Shared<'_>, name: String) -> Result<TransactionId, String> {
    with_store(store, |store| store.begin(&name))
}

#[tauri::command(async)]
fn exec(
    store: Shared<'_>,
    name: String,
    transaction: TransactionId,
    sql: String,
    params: Vec<Value>,
) -> Result<Rows, String> {
    with_store(store, |store| store.exec(&name, transaction, &sql, &params))
}

#[tauri::command(async)]
fn commit(store: Shared<'_>, name: String, transaction: TransactionId) -> Result<(), String> {
    with_store(store, |store| store.commit(&name, transaction))
}

#[tauri::command(async)]
fn rollback(store: Shared<'_>, name: String, transaction: TransactionId) -> Result<(), String> {
    with_store(store, |store| store.rollback(&name, transaction))
}

#[tauri::command(async)]
fn delete(store: Shared<'_>, name: String) -> Result<(), String> {
    with_store(store, |store| store.delete(&name))
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("sqlite")
        .invoke_handler(tauri::generate_handler![
            open, begin, exec, commit, rollback, delete
        ])
        .setup(|app, _api| {
            app.manage(Mutex::new(Store::new(app.path().app_data_dir()?)));
            Ok(())
        })
        .build()
}
