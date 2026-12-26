import { Workbox } from "workbox-window";
import { $pendingUpdate } from "./pending-update";

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** Registers the `/sw.js` an app's build makes, so call it only in a built page. */
export async function registerServiceWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;

  const workbox = new Workbox("/sw.js");
  // A new version waits until the person accepts it, as taking over reloads the page
  workbox.addEventListener("waiting", () => {
    $pendingUpdate.set(() => workbox.messageSkipWaiting());
  });
  workbox.addEventListener("controlling", ({ isUpdate }) => {
    if (isUpdate) window.location.reload();
  });

  try {
    await workbox.register();
    checkForUpdates(workbox);
  } catch (error) {
    // The page works without one, except offline
    console.warn("Could not register the service worker", error);
  }
}

/**
 * The browser only looks for a new service worker on navigation, and an installed app can stay open
 * for days without one, so this also looks when it comes back to the foreground and hourly.
 */
function checkForUpdates(workbox: Workbox): void {
  const checkForUpdate = () => {
    if (document.visibilityState !== "visible" || !navigator.onLine) return;
    workbox.update().catch((error: unknown) => {
      console.warn("Could not check for a new version", error);
    });
  };
  document.addEventListener("visibilitychange", checkForUpdate);
  setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
}
