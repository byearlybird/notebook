#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        // Taps under the finger.
        .plugin(tauri_plugin_haptics::init());

    // The device's calendars, for the days' events (plugins/tauri-plugin-calendar), and the
    // webview pinned against the software keyboard, which the page avoids itself
    // (plugins/tauri-plugin-keyboard).
    #[cfg(target_os = "ios")]
    let builder = builder
        .plugin(tauri_plugin_calendar::init())
        .plugin(tauri_plugin_keyboard::init());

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
