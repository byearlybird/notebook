//! SQLite files in one directory, each with one connection that runs one
//! transaction at a time. The page drives a transaction statement by statement,
//! so it is open between calls; `tauri-plugin-sqlite` holds a `Store` behind a
//! mutex and forwards the page's commands to it.

use std::collections::HashMap;
use std::fmt;
use std::path::{Path, PathBuf};

use rusqlite::limits::Limit;
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{Connection, params_from_iter};
use serde::Serialize;
use serde_json::{Number, Value};

/// Why a call failed, as a message for the page.
#[derive(Debug)]
pub struct Error(String);

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Error {}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Error(error.to_string())
    }
}

type Result<T> = std::result::Result<T, Error>;

/// A statement's rows as arrays, with the column names once.
#[derive(Debug, Serialize)]
pub struct Rows {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<Value>>,
}

/// Names a transaction to the page, so that statements from a page since
/// reloaded cannot join a transaction of the page that replaced it.
pub type TransactionId = u64;

struct Database {
    connection: Connection,
    open_transaction: Option<TransactionId>,
}

pub struct Store {
    directory: PathBuf,
    databases: HashMap<String, Database>,
    next_transaction: TransactionId,
}

// The largest integer a JavaScript number holds exactly, 2^53 - 1.
const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

// Without this, the statements after an error SQLite rolled back for, such as `INSERT OR ROLLBACK`'s,
// would each commit on their own.
fn ended_transaction() -> Error {
    Error(
        "This SQLite transaction already ended, rolled back after an error or ended by one of its own statements, so this was not run"
            .into(),
    )
}

fn no_such_transaction() -> Error {
    Error("No such SQLite transaction is open".into())
}

impl Store {
    /// A store of the databases in `directory`, which is created when the first one opens.
    pub fn new(directory: PathBuf) -> Self {
        Store {
            directory,
            databases: HashMap::new(),
            next_transaction: 1,
        }
    }

    /// Opens `name`, creating its file if there is none, and rolls back a
    /// transaction left open, as a page leaves one when it reloads midway.
    pub fn open(&mut self, name: &str) -> Result<()> {
        let database = self.database(name)?;
        if database.open_transaction.take().is_some() {
            rollback_if_open(&database.connection)?;
        }
        Ok(())
    }

    pub fn begin(&mut self, name: &str) -> Result<TransactionId> {
        let id = self.next_transaction;
        let database = self.database(name)?;
        if database.open_transaction.is_some() {
            return Err(Error(
                "A SQLite transaction is already open on this database; they run one at a time"
                    .into(),
            ));
        }
        database.connection.execute_batch("BEGIN")?;
        database.open_transaction = Some(id);
        self.next_transaction += 1;
        Ok(id)
    }

    /// Runs one statement of `transaction`. SQL holding several statements is refused.
    pub fn exec(
        &mut self,
        name: &str,
        transaction: TransactionId,
        sql: &str,
        params: &[Value],
    ) -> Result<Rows> {
        let database = self.database(name)?;
        if database.open_transaction != Some(transaction) {
            return Err(no_such_transaction());
        }
        let connection = &database.connection;
        if connection.is_autocommit() {
            return Err(ended_transaction());
        }
        let params = params
            .iter()
            .map(to_sql_value)
            .collect::<Result<Vec<_>>>()?;

        let mut statement = connection.prepare_cached(sql)?;
        let columns: Vec<String> = statement
            .column_names()
            .into_iter()
            .map(String::from)
            .collect();
        let mut rows = Vec::new();
        let mut cursor = statement.query(params_from_iter(params))?;
        while let Some(row) = cursor.next()? {
            let mut values = Vec::with_capacity(columns.len());
            for index in 0..columns.len() {
                values.push(to_json_value(row.get_ref(index)?)?);
            }
            rows.push(values);
        }
        Ok(Rows { columns, rows })
    }

    pub fn commit(&mut self, name: &str, transaction: TransactionId) -> Result<()> {
        let connection = self.end(name, transaction)?;
        if connection.is_autocommit() {
            return Err(ended_transaction());
        }
        if let Err(error) = connection.execute_batch("COMMIT") {
            // A commit that fails, as on a full disk, may leave the transaction open.
            rollback_if_open(connection)?;
            return Err(error.into());
        }
        Ok(())
    }

    pub fn rollback(&mut self, name: &str, transaction: TransactionId) -> Result<()> {
        rollback_if_open(self.end(name, transaction)?)
    }

    /// Deletes `name`'s file. Whoever has it open sees an empty database, and
    /// a transaction open on it is gone.
    pub fn delete(&mut self, name: &str) -> Result<()> {
        let path = self.path(name)?;
        // Closes the connection, which folds the write-ahead log into the file.
        self.databases.remove(name);
        for suffix in ["", "-wal", "-shm"] {
            let mut file = path.clone().into_os_string();
            file.push(suffix);
            match std::fs::remove_file(&file) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => {
                    return Err(Error(format!(
                        "The SQLite database could not be deleted: {error}"
                    )));
                }
            }
        }
        Ok(())
    }

    /// The connection of `transaction`, which is no longer open on it: whatever
    /// comes of ending it, the next transaction can begin.
    fn end(&mut self, name: &str, transaction: TransactionId) -> Result<&Connection> {
        let database = self.database(name)?;
        if database.open_transaction != Some(transaction) {
            return Err(no_such_transaction());
        }
        database.open_transaction = None;
        Ok(&database.connection)
    }

    fn path(&self, name: &str) -> Result<PathBuf> {
        // The suffix keeps `delete` to databases, whatever else the directory holds.
        if !name.ends_with(".sqlite3") || name.contains(['/', '\\']) {
            return Err(Error(format!(
                "A SQLite database file is named <name>.sqlite3, without directories: {name:?}"
            )));
        }
        Ok(self.directory.join(name))
    }

    fn database(&mut self, name: &str) -> Result<&mut Database> {
        if !self.databases.contains_key(name) {
            let connection = open_connection(&self.directory, &self.path(name)?)?;
            let database = Database {
                connection,
                open_transaction: None,
            };
            self.databases.insert(name.to_owned(), database);
        }
        Ok(self
            .databases
            .get_mut(name)
            .expect("the database was just opened"))
    }
}

fn open_connection(directory: &Path, path: &Path) -> Result<Connection> {
    let failed = |cause: &dyn fmt::Display| {
        Error(format!("The SQLite database could not be opened: {cause}"))
    };
    std::fs::create_dir_all(directory).map_err(|error| failed(&error))?;
    let connection = Connection::open(path).map_err(|error| failed(&error))?;
    // WAL commits faster than a rollback journal. NORMAL may lose the latest
    // commits on power loss but never corrupts the database.
    connection
        .pragma_update(None, "journal_mode", "WAL")
        .and_then(|()| connection.pragma_update(None, "synchronous", "NORMAL"))
        .map_err(|error| failed(&error))?;
    // Starling compiles each kind of read and write to its own statement; the
    // default of 16 would prepare most of them again on every use.
    connection.set_prepared_statement_cache_capacity(128);
    // The page runs any statement, but only on this file: none attaches another by its path.
    connection
        .set_limit(Limit::SQLITE_LIMIT_ATTACHED, 0)
        .map_err(|error| failed(&error))?;
    Ok(connection)
}

/// Rolls back the open transaction, if SQLite has not already rolled it back after an error.
fn rollback_if_open(connection: &Connection) -> Result<()> {
    if !connection.is_autocommit() {
        connection.execute_batch("ROLLBACK")?;
    }
    Ok(())
}

fn to_sql_value(value: &Value) -> Result<SqlValue> {
    match value {
        Value::Null => Ok(SqlValue::Null),
        Value::String(text) => Ok(SqlValue::Text(text.clone())),
        Value::Number(number) => match (number.as_i64(), number.as_f64()) {
            (Some(integer), _) => Ok(SqlValue::Integer(integer)),
            (None, Some(real)) => Ok(SqlValue::Real(real)),
            (None, None) => Err(Error(format!("SQLite cannot hold the number {number}"))),
        },
        Value::Bool(_) | Value::Array(_) | Value::Object(_) => Err(Error(
            "SQL parameters must be strings, numbers or nulls".into(),
        )),
    }
}

fn to_json_value(value: ValueRef<'_>) -> Result<Value> {
    match value {
        ValueRef::Null => Ok(Value::Null),
        ValueRef::Integer(integer) => {
            if integer.abs() > MAX_SAFE_INTEGER {
                // Rounding it into a JavaScript number would hand the page a different value.
                return Err(Error(format!(
                    "The integer {integer} is beyond what the page can hold exactly"
                )));
            }
            Ok(Value::Number(integer.into()))
        }
        ValueRef::Real(real) => Ok(Number::from_f64(real).map_or(Value::Null, Value::Number)),
        ValueRef::Text(text) => match std::str::from_utf8(text) {
            Ok(text) => Ok(Value::String(text.to_owned())),
            Err(error) => Err(Error(format!("A SQLite text value is not UTF-8: {error}"))),
        },
        ValueRef::Blob(_) => Err(Error(
            "BLOB values cannot be sent to the page; read them as text or numbers".into(),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A store in a directory of its own, removed when the test ends.
    struct TestStore {
        store: Store,
        directory: PathBuf,
    }

    impl TestStore {
        fn new(test: &str) -> Self {
            let directory =
                std::env::temp_dir().join(format!("sqlite-store-{}-{test}", std::process::id()));
            let _ = std::fs::remove_dir_all(&directory);
            let mut store = Store::new(directory.clone());
            store.open(DB).unwrap();
            run(
                &mut store,
                "CREATE TABLE notes (id TEXT PRIMARY KEY, value ANY)",
                &[],
            );
            TestStore { store, directory }
        }
    }

    impl Drop for TestStore {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.directory);
        }
    }

    const DB: &str = "test.sqlite3";

    /// Runs one statement in a transaction of its own.
    fn run(store: &mut Store, sql: &str, params: &[Value]) -> Vec<Vec<Value>> {
        let transaction = store.begin(DB).unwrap();
        let rows = store.exec(DB, transaction, sql, params).unwrap().rows;
        store.commit(DB, transaction).unwrap();
        rows
    }

    fn ids(store: &mut Store) -> Vec<Vec<Value>> {
        run(store, "SELECT id FROM notes ORDER BY id", &[])
    }

    #[test]
    fn a_transaction_commits_its_statements_together() {
        let mut test = TestStore::new("commit");
        let store = &mut test.store;
        let transaction = store.begin(DB).unwrap();
        for id in ["a", "b"] {
            store
                .exec(
                    DB,
                    transaction,
                    "INSERT INTO notes VALUES (?, 1)",
                    &[json!(id)],
                )
                .unwrap();
        }
        store.commit(DB, transaction).unwrap();
        assert_eq!(ids(store), vec![vec![json!("a")], vec![json!("b")]]);
    }

    #[test]
    fn a_rolled_back_transaction_changes_nothing() {
        let mut test = TestStore::new("rollback");
        let store = &mut test.store;
        let transaction = store.begin(DB).unwrap();
        store
            .exec(DB, transaction, "INSERT INTO notes VALUES ('a', 1)", &[])
            .unwrap();
        store.rollback(DB, transaction).unwrap();
        assert!(ids(store).is_empty());
    }

    #[test]
    fn rows_come_back_with_their_column_names() {
        let mut test = TestStore::new("columns");
        let store = &mut test.store;
        let transaction = store.begin(DB).unwrap();
        let rows = store
            .exec(DB, transaction, "SELECT 1 AS one, 'x' AS letter", &[])
            .unwrap();
        assert_eq!(rows.columns, ["one", "letter"]);
        assert_eq!(rows.rows, vec![vec![json!(1), json!("x")]]);
    }

    #[test]
    fn text_numbers_and_null_round_trip() {
        let mut test = TestStore::new("values");
        let store = &mut test.store;
        let stored = [
            ("integer", json!(MAX_SAFE_INTEGER)),
            ("null", json!(null)),
            ("real", json!(1.5)),
            ("text", json!("é😀")),
        ];
        for (id, value) in &stored {
            run(
                store,
                "INSERT INTO notes VALUES (?, ?)",
                &[json!(id), value.clone()],
            );
        }
        let rows = run(store, "SELECT id, value FROM notes ORDER BY id", &[]);
        let expected: Vec<Vec<Value>> = stored
            .iter()
            .map(|(id, value)| vec![json!(id), value.clone()])
            .collect();
        assert_eq!(rows, expected);
    }

    #[test]
    fn values_the_page_cannot_hold_are_refused() {
        let mut test = TestStore::new("refused");
        let store = &mut test.store;
        let transaction = store.begin(DB).unwrap();
        for sql in ["SELECT 9007199254740993", "SELECT x'00ff'"] {
            assert!(store.exec(DB, transaction, sql, &[]).is_err(), "{sql}");
        }
        for param in [json!(true), json!([1]), json!({})] {
            let result = store.exec(DB, transaction, "SELECT ?", &[param.clone()]);
            assert!(result.is_err(), "{param}");
        }
    }

    #[test]
    fn sql_holding_several_statements_is_refused() {
        let mut test = TestStore::new("several");
        let store = &mut test.store;
        let transaction = store.begin(DB).unwrap();
        let sql = "INSERT INTO notes VALUES ('a', 1); INSERT INTO notes VALUES ('b', 2)";
        assert!(store.exec(DB, transaction, sql, &[]).is_err());
        store.commit(DB, transaction).unwrap();
        assert!(ids(store).is_empty());
    }

    #[test]
    fn a_failing_statement_leaves_the_transaction_to_its_caller() {
        let mut test = TestStore::new("failing");
        let store = &mut test.store;
        let transaction = store.begin(DB).unwrap();
        store
            .exec(DB, transaction, "INSERT INTO notes VALUES ('a', 1)", &[])
            .unwrap();
        assert!(
            store
                .exec(DB, transaction, "INSERT INTO notes VALUES ('a', 2)", &[])
                .is_err()
        );
        store.commit(DB, transaction).unwrap();
        assert_eq!(ids(store), vec![vec![json!("a")]]);
    }

    #[test]
    fn statements_after_sqlite_rolled_the_transaction_back_are_refused() {
        let mut test = TestStore::new("ended");
        let store = &mut test.store;
        run(store, "INSERT INTO notes VALUES ('a', 1)", &[]);
        let transaction = store.begin(DB).unwrap();
        let conflict = "INSERT OR ROLLBACK INTO notes VALUES ('a', 2)";
        assert!(store.exec(DB, transaction, conflict, &[]).is_err());
        let later = "INSERT INTO notes VALUES ('b', 2)";
        assert!(store.exec(DB, transaction, later, &[]).is_err());
        assert!(store.commit(DB, transaction).is_err());
        assert_eq!(ids(store), vec![vec![json!("a")]]);
    }

    #[test]
    fn only_the_open_transaction_runs_statements() {
        let mut test = TestStore::new("one-at-a-time");
        let store = &mut test.store;
        let first = store.begin(DB).unwrap();
        assert!(store.begin(DB).is_err());
        store.commit(DB, first).unwrap();
        assert!(store.exec(DB, first, "SELECT 1", &[]).is_err());
        assert!(store.commit(DB, first).is_err());
        let second = store.begin(DB).unwrap();
        assert_ne!(first, second);
    }

    #[test]
    fn opening_again_rolls_back_what_a_reloaded_page_left_open() {
        let mut test = TestStore::new("reload");
        let store = &mut test.store;
        let stale = store.begin(DB).unwrap();
        store
            .exec(DB, stale, "INSERT INTO notes VALUES ('a', 1)", &[])
            .unwrap();
        store.open(DB).unwrap();
        // The page that replaced it begins its own, which the old page's statements cannot join.
        let fresh = store.begin(DB).unwrap();
        assert!(
            store
                .exec(DB, stale, "INSERT INTO notes VALUES ('b', 2)", &[])
                .is_err()
        );
        store.commit(DB, fresh).unwrap();
        assert!(ids(store).is_empty());
    }

    #[test]
    fn commits_are_in_the_file_for_the_next_launch() {
        let mut test = TestStore::new("persist");
        run(&mut test.store, "INSERT INTO notes VALUES ('a', 1)", &[]);
        let mut next_launch = Store::new(test.directory.clone());
        assert_eq!(ids(&mut next_launch), vec![vec![json!("a")]]);
    }

    #[test]
    fn delete_empties_the_database_and_removes_its_files() {
        let mut test = TestStore::new("delete");
        let store = &mut test.store;
        run(store, "INSERT INTO notes VALUES ('a', 1)", &[]);
        store.delete(DB).unwrap();
        assert_eq!(std::fs::read_dir(&test.directory).unwrap().count(), 0);
        let tables = run(store, "SELECT name FROM sqlite_schema", &[]);
        assert!(tables.is_empty());
    }

    #[test]
    fn a_name_with_directories_or_another_suffix_is_refused() {
        let mut test = TestStore::new("names");
        for name in [
            "",
            ".",
            "..",
            "../escape.sqlite3",
            "a/b.sqlite3",
            "a\\b.sqlite3",
            "cookies",
        ] {
            assert!(test.store.open(name).is_err(), "{name:?}");
            assert!(test.store.delete(name).is_err(), "{name:?}");
        }
    }

    #[test]
    fn a_statement_reaches_no_other_file() {
        let mut test = TestStore::new("attach");
        let other = test.directory.join("other.sqlite3");
        let transaction = test.store.begin(DB).unwrap();
        let sql = format!("ATTACH '{}' AS other", other.display());
        assert!(test.store.exec(DB, transaction, &sql, &[]).is_err());
        assert!(!other.exists());
    }

    // Starling reads records with these; the app runs this build of SQLite and
    // its tests run the one in Node, so a difference between them would
    // otherwise only show on a device.
    #[test]
    fn the_json_functions_starling_uses_are_built_in() {
        let mut test = TestStore::new("json");
        let rows = run(
            &mut test.store,
            "SELECT json_extract(?1, '$.title'), ?1 ->> '$.title', ?1 -> '$.tags', \
             json_type(?1, '$.done'), json_quote('a'), \
             (SELECT count(*) FROM json_each(?1, '$.tags'))",
            &[json!(r#"{"title":"Hello","done":false,"tags":["a","b"]}"#)],
        );
        let expected = [
            json!("Hello"),
            json!("Hello"),
            json!(r#"["a","b"]"#),
            json!("false"),
            json!(r#""a""#),
            json!(2),
        ];
        assert_eq!(rows, vec![expected.to_vec()]);
    }
}
