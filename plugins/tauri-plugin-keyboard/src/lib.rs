//! Registers the Swift half (`ios/Sources/KeyboardPlugin.swift`). The apps
//! depend on this crate for iOS targets only, so there is no desktop or
//! Android side.
#![cfg(target_os = "ios")]

use tauri::{
    Runtime,
    plugin::{Builder, TauriPlugin},
};

tauri::ios_plugin_binding!(init_plugin_keyboard);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("keyboard")
        .setup(|_app, api| {
            api.register_ios_plugin(init_plugin_keyboard)?;
            Ok(())
        })
        .build()
}
