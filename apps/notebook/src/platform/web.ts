import { browserStorage } from "@byearlybird/starling-client";
import type { Platform } from "./platform";

/**
 * The page's own fetch to earlybird-sync's routes on the page's origin, where the hosting Worker
 * (worker/index.ts) forwards them, or Vite's dev server does in development. Same-origin, so the
 * session cookie is first-party and the server's cross-site check passes, with no CORS. A wrapper,
 * since a browser's `fetch` refuses to be called as a method of another object, as `openClient`
 * calls `server.fetch`.
 */
const syncFetch: typeof fetch = (input, init) => fetch(input, init);

export const platform: Platform = {
  // A SQLite file in the origin's private file system, held by one tab at a time.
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
