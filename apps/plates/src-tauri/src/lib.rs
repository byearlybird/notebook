#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        // Saving an export where the user chooses (src/backup/backup-panel.tsx).
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        // Taps under the finger on iOS; a no-op on the desktop, so the page
        // calls it without asking which platform it runs on.
        .plugin(tauri_plugin_haptics::init())
        // The meals, in a SQLite file in the app's data directory.
        .plugin(tauri_plugin_sqlite::init());

    // Pins the webview against the software keyboard; drawers lift themselves
    // above it (plugins/tauri-plugin-keyboard).
    #[cfg(target_os = "ios")]
    let builder = builder.plugin(tauri_plugin_keyboard::init());

    builder
        .setup(|app| {
            // Kept out of `capabilities/`, whose files every build includes, so a release
            // build's page cannot ask for anything on localhost.
            #[cfg(debug_assertions)]
            {
                use tauri::Manager;
                app.add_capability(include_str!("../capabilities-dev/dev-server.json"))?;
            }
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
