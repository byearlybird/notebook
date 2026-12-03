import { browserStorage } from "@byearlybird/starling-client";
import type { Platform } from "./platform";

// A wrapper, since a browser's `fetch` refuses to be called as a method of another object.
// Same-origin (worker/index.ts), so no CORS or cookie trouble.
const syncFetch: typeof fetch = (input, init) => fetch(input, init);

export const platform: Platform = {
  storage: browserStorage({ name: "notebook-records.sqlite3" }),
  server: { url: new URL("/api/", window.location.origin).href, fetch: syncFetch },
  // A browser doesn't wait for a page that's closing, so the row being typed in saves when the
  // page is hidden, which comes before closing it or switching away.
  onLeave(flush) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void flush();
    });
  },
  async openUrl(url) {
    window.open(url, "_blank", "noopener");
  },
  async saveTextFile(name, text) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = name;
    link.click();
    // Safari starts the download after the click returns, so the URL outlives it a moment.
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return true;
  },
  tapFeedback() {},
  calendar: null,
};
