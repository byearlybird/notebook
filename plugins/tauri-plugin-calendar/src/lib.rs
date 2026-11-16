//! The device's calendars through EventKit. On iOS the commands are Swift's
//! (`ios/Sources/CalendarPlugin.swift`), which Tauri calls for any command
//! the Rust side doesn't handle; on macOS they are `macos.rs`. Both give the
//! same replies (README.md). Other platforms have no calendars to read, and
//! the plugin is only registered on these two.
#![cfg(any(target_os = "ios", target_os = "macos"))]

use tauri::{
    Runtime,
    plugin::{Builder, TauriPlugin},
};

#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_calendar);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let builder = Builder::new("calendar");

    #[cfg(target_os = "ios")]
    let builder = builder.setup(|_app, api| {
        api.register_ios_plugin(init_plugin_calendar)?;
        Ok(())
    });

    #[cfg(target_os = "macos")]
    let builder = builder
        .invoke_handler(tauri::generate_handler![
            macos::access,
            macos::request_access,
            macos::calendars,
            macos::events,
            macos::event_details,
            macos::watch
        ])
        .setup(|app, _api| {
            use tauri::Manager;
            app.manage(macos::Watcher::default());
            Ok(())
        });

    builder.build()
}
