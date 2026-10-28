// In-memory parts for testing a Starling app without a browser's storage or a server: pass them to `openClient`.
// `openSpace` opens a space with no session at all, for tests of an app's data and views; apps themselves use `openClient`.
export { memorySessionCache } from "./accounts";
export { memoryDeviceKeys } from "./keys";
export { memoryStorage } from "./db/storage-memory";
export { memoryBlobs } from "./db/blobs-memory";
export { createAccountKey } from "./db/encryption";
export { openTestSpace as openSpace, type TestSpace } from "./db/space";
export type { Mutation } from "./db/state";
