import type { Platform } from "./platform";

// A wrapper, since a browser's `fetch` refuses to be called as a method of another object.
// Same-origin (worker/index.ts), so no CORS or cookie trouble.
const syncFetch: typeof fetch = (input, init) => fetch(input, init);

export const platform: Platform = {
  server: { url: new URL("/api/", window.location.origin).href, fetch: syncFetch },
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
  openFailedHint: "This browser may be blocking storage for this site.",
};
