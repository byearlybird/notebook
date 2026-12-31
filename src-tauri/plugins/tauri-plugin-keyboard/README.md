# tauri-plugin-keyboard

Keyboard tuning for the app's iOS webview that Tauri has no setting for
([tauri#9907](https://github.com/tauri-apps/tauri/issues/9907)). All of it
is native (`ios/Sources/KeyboardPlugin.swift`); nothing crosses the bridge, so
there are no commands, permissions or TypeScript binding:

- pins the webview's scroll view, so the keyboard can't shove the page up,
- lets a programmatic `focus()` raise the keyboard.

With the page pinned, keeping the focused field above the keyboard is the page's
job, through `visualViewport`.
