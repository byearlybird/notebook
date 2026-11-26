import { tauriStorage } from "@byearlybird/starling-client";
import { Channel, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { save as chooseSavePath } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { impactFeedback } from "@tauri-apps/plugin-haptics";
import { fetch as shellFetch } from "@tauri-apps/plugin-http";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { Platform } from "./platform";

/** earlybird-sync on its own dev server in development (`pnpm dev:sync`). */
const SERVER_URL = import.meta.env.DEV
  ? "http://localhost:8788/api/"
  : "https://sync.byearlybird.com/api/";

export const platform: Platform = {
  // `notebook-records.sqlite3` in the app's data directory (docs/decisions/tauri-apps.md).
  storage: tauriStorage({ name: "notebook-records", invoke }),
  // Tauri's fetch runs in Rust: the webview's own would be a cross-origin request, which WebKit
  // sends without the session cookie (docs/decisions/tauri-apps.md).
  server: { url: SERVER_URL, fetch: shellFetch },
  // Closing the window waits for the row being typed in to save; Tauri closes it once this
  // settles. The Quit menu item closes the window, so it waits too (src-tauri/src/lib.rs).
  onLeave(flush) {
    void getCurrentWindow().onCloseRequested(flush);
  },
  openUrl,
  /**
   * A webview ignores a download link, so the user picks where the file goes, and the path chosen
   * in the dialog is what lets the page write there (src-tauri/capabilities/default.json).
   */
  async saveTextFile(name, text) {
    const path = await chooseSavePath({
      defaultPath: name,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (path === null) return false;
    await writeTextFile(path, text);
    return true;
  },
  tapFeedback() {
    void impactFeedback("light");
  },
  calendar: {
    invoke,
    async watch(onChange) {
      const channel = new Channel<unknown>();
      channel.onmessage = onChange;
      await invoke("plugin:calendar|watch", { onChange: channel });
    },
  },
};
