#[cfg(target_os = "macos")]
use tauri::{
    menu::{Menu, MenuItem},
    Manager,
};

#[cfg(target_os = "macos")]
const QUIT_MENU_ID: &str = "quit";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        // Taps under the finger on iOS; a no-op on the desktop, so the page
        // calls it without asking which platform it runs on.
        .plugin(tauri_plugin_haptics::init())
        // The notebook's records, in a SQLite file in the app's data directory.
        .plugin(tauri_plugin_sqlite::init());

    // The device's calendars, for the days' events (plugins/tauri-plugin-calendar).
    #[cfg(any(target_os = "ios", target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_calendar::init());

    // Pins the webview against the software keyboard; the page avoids it
    // itself (plugins/tauri-plugin-keyboard).
    #[cfg(target_os = "ios")]
    let builder = builder.plugin(tauri_plugin_keyboard::init());

    // The window starts hidden (`visible` in tauri.conf.json) and shows once
    // the page has loaded, so it never opens on the webview's blank white.
    // iOS has no window to hide: its launch screen covers the wait.
    #[cfg(desktop)]
    let builder = builder.on_page_load(|webview, payload| {
        if !matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
            return;
        }
        if let Err(error) = webview.window().show() {
            log::error!("Could not show the window: {error}");
        }
    });

    // macOS's own Quit item ends the app without telling it, so the row being typed in would
    // be lost. This one closes the window instead: the page saves first (src/main.tsx), and
    // the app exits once its last window is gone. Quitting from the Dock, or logging out,
    // still ends the app unasked.
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(|app| {
            let menu = Menu::default(app)?;
            // The app's own menu comes first and ends with Quit (tauri's `Menu::default`).
            let submenus = menu.items()?;
            if let Some(app_menu) = submenus.first().and_then(|item| item.as_submenu()) {
                let quit_position = app_menu.items()?.len().saturating_sub(1);
                app_menu.remove_at(quit_position)?;
                app_menu.append(&MenuItem::with_id(
                    app,
                    QUIT_MENU_ID,
                    format!("Quit {}", app.package_info().name),
                    true,
                    Some("CmdOrCtrl+Q"),
                )?)?;
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            if event.id() != QUIT_MENU_ID {
                return;
            }
            let windows = app.webview_windows();
            if windows.is_empty() {
                app.exit(0);
            }
            for window in windows.values() {
                // A window that can't be asked to close is destroyed, so Quit always quits.
                if window.close().is_err() {
                    let _ = window.destroy();
                }
            }
        });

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
