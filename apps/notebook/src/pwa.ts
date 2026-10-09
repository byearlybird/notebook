import { atom } from "nanostores";
import { registerSW } from "virtual:pwa-register";

/** Set once a new version is waiting; calling it reloads into that version. */
export const $pendingUpdate = atom<(() => Promise<void>) | null>(null);

// Registers the service worker (offline support); UpdatePrompt asks before
// switching to a new version
const updateSW = registerSW({
  onNeedRefresh() {
    $pendingUpdate.set(() => updateSW(true));
  },
});
