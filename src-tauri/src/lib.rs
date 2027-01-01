#[cfg(target_os = "macos")]
#[tauri::command]
fn restart(app: tauri::AppHandle) {
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_haptics::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(target_os = "ios")]
    let builder = builder.plugin(tauri_plugin_keyboard::init());

    #[cfg(target_os = "macos")]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![restart]);

    #[cfg(dev)]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("hot-reload-socket")
            .js_init_script(include_str!("hot-reload-socket.js"))
            .build(),
    );

    builder
        .run(tauri::generate_context!())
        .expect("failed to run the app");
}
