import { atom } from "nanostores";
import { registerSW } from "virtual:pwa-register";

/** Set once a new version is waiting; calling it reloads into that version. */
export const $pendingUpdate = atom<(() => Promise<void>) | null>(null);

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

// Registers the service worker (offline support); UpdatePrompt asks before
// switching to a new version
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
