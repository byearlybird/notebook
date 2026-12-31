import { registerServiceWorker } from "../app/service-worker";
import type { Platform } from "./platform";

export const platform: Platform = {
  server: {
    url: new URL("/api/", window.location.origin).href,
    // Wrapped, as the browser's own refuses to run as another object's method.
    fetch: ((input, init) => fetch(input, init)) satisfies typeof fetch,
  },
  openURL(url) {
    window.open(url, "_blank", "noopener");
  },
  async saveTextFile({ name, text, type }) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type }));
    link.download = name;
    link.click();
    // Safari starts the download after the click returns, so the URL outlives it a moment.
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },
  startUpdates() {
    if (process.env.NODE_ENV === "production") void registerServiceWorker();
  },
};
