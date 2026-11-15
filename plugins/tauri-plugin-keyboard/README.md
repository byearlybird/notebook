# tauri-plugin-keyboard

Keyboard tuning for the iOS webview of the studio's Tauri apps. Tauri has no
iOS keyboard handling of its own ([tauri#9907](https://github.com/tauri-apps/tauri/issues/9907)).
All of it is native (`ios/Sources/KeyboardPlugin.swift`); nothing crosses the
bridge, so there are no commands, permissions or TypeScript binding:

- pins the webview's scroll view, so the keyboard can't shove the page up,
- removes the form-assistant bar (‹ › Done) above the keyboard,
- lets a programmatic `focus()` raise the keyboard.

With the page pinned, keyboard avoidance is the page's job: drawers in
`@studio/ui` wrap their content in Base UI's `Drawer.VirtualKeyboardProvider`,
which scrolls the focused field above the keyboard via `visualViewport` while
the drawer itself stays put.

An app uses it by depending on this crate for iOS only and registering it
under `#[cfg(target_os = "ios")]` (see `apps/plates/src-tauri` and `apps/notebook/src-tauri`).
