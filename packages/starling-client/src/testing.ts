// In-memory parts for testing a Starling app without a browser's storage or a server: pass them to `openClient`.
// `openSpace` opens a space with no session at all, for tests of an app's data and views; apps themselves use `openClient`.
export { memoryDeviceKeys } from "./keys";
export { memoryStorage } from "./db/storage-memory";
export { openTestSpace as openSpace, type TestSpace } from "./db/space";

import type { SyncTransport } from "./db/sync-client";

/** A relay for spaces that never start syncing. */
export const unusedRelay: SyncTransport = {
  push: () => Promise.reject(new Error("This test does not sync")),
  pull: () => Promise.reject(new Error("This test does not sync")),
};
