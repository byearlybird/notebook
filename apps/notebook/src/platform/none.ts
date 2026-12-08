import type { Platform } from "./platform";

// What `#platform` is outside the two builds: for TypeScript, and in tests, which use only the
// pure code of modules that import it. Each member fails, so a test that comes to need the
// platform says so rather than running against a stand-in.
function absent(): never {
  throw new Error("No platform here: only the Tauri and web builds have one (vite.config.ts)");
}

export const platform: Platform = {
  server: { url: "http://platform.invalid/", fetch: absent },
  openUrl: absent,
  saveTextFile: absent,
  tapFeedback: absent,
  calendar: null,
  openFailedHint: null,
};
