const COMMANDS: &[&str] = &["open", "begin", "exec", "commit", "rollback", "delete"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
