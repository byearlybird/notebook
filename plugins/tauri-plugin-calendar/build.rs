const COMMANDS: &[&str] = &["access", "request_access", "calendars", "events", "event_details", "watch"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
}
