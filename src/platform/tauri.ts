import { save as chooseSavePath } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { impactFeedback } from "@tauri-apps/plugin-haptics";
import { fetch as shellFetch } from "@tauri-apps/plugin-http";
import { openUrl } from "@tauri-apps/plugin-opener";
import { startMacUpdates } from "./mac-updates";
import type { Platform } from "./platform";
import { sameOriginServer } from "./same-origin-server";

/** src-tauri/capabilities/default.json allows requests here and nowhere else. */
const HOSTED_API_URL = "https://notebook.byearlybird.com/api/";

export const tauriPlatform: Platform = {
  server:
    process.env.NODE_ENV === "production"
      ? // Sent from Rust: the page is at tauri://localhost, and the server answers no CORS and refuses
        // recaps to a cross-site page.
        { url: HOSTED_API_URL, fetch: shellFetch }
      : sameOriginServer,
  openURL(url) {
    openUrl(url).catch((error: unknown) => console.error("Couldn't open the link", error));
  },
  // A webview ignores a download link. Choosing the path is what lets the page write there.
  async saveTextFile({ name, text }) {
    const path = await chooseSavePath({ defaultPath: name });
    if (path !== null) await writeTextFile(path, text);
  },
  tapFeedback() {
    impactFeedback("light").catch((error: unknown) => console.warn("No haptics", error));
  },
  // The app carries its page, so only a new app brings a new version. iOS installs those itself.
  startUpdates() {
    if (process.env.NODE_ENV === "production" && process.env.TAURI_ENV_PLATFORM === "darwin") {
      void startMacUpdates();
    }
  },
};
