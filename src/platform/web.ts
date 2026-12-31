import { registerServiceWorker } from "../app/service-worker";
import type { Platform } from "./platform";
import { sameOriginServer } from "./same-origin-server";

export const webPlatform: Platform = {
  server: sameOriginServer,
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
  tapFeedback() {},
  startUpdates() {
    if (process.env.NODE_ENV === "production") void registerServiceWorker();
  },
};
