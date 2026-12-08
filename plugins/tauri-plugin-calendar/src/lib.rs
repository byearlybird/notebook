//! The device's calendars through EventKit. The commands are Swift's
//! (`ios/Sources/CalendarPlugin.swift`), which Tauri calls for any command
//! the Rust side doesn't handle (README.md). The plugin is iOS's alone.
#![cfg(target_os = "ios")]

use tauri::{
    Runtime,
    plugin::{Builder, TauriPlugin},
};

tauri::ios_plugin_binding!(init_plugin_calendar);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("calendar")
        .setup(|_app, api| {
            api.register_ios_plugin(init_plugin_calendar)?;
            Ok(())
        })
        .build()
}
