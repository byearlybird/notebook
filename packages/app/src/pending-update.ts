import { atom } from "@studio/utils";

/** Set once a new version is waiting; calling it reloads into that version. */
export const $pendingUpdate = atom<(() => Promise<void>) | null>(null);
