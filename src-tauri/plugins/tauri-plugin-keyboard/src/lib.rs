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
