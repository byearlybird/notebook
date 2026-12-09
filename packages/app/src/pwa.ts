import { registerSW } from "virtual:pwa-register";
import { $pendingUpdate } from "./pending-update";

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Registers the service worker, which keeps the page for offline use; call once from main.tsx.
 * `UpdatePrompt` asks before switching to a new version.
 *
 * Its own entry, `@studio/app/pwa`, because `virtual:pwa-register` exists only in an app's Vite
 * build: tests that import the package's index run without it.
 */
export function registerServiceWorker(): void {
  const updateSW = registerSW({
    onNeedRefresh() {
      $pendingUpdate.set(() => updateSW(true));
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // The browser only looks for a new service worker on navigation, and an installed app can stay
      // open for days without one, so also look when it comes back to the foreground and hourly
      const checkForUpdate = () => {
        if (document.visibilityState !== "visible" || !navigator.onLine) return;
        registration.update().catch((error: unknown) => {
          console.warn("Could not check for a new version", error);
        });
      };
      document.addEventListener("visibilitychange", checkForUpdate);
      setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
    },
  });
}
