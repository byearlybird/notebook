import type { BlobStore, BlobStoreDescriptor, LocalFile, PendingUpload } from "./files";

const copyUpload = (upload: PendingUpload): PendingUpload =>
  upload.kind === "multipart" ? { ...upload, parts: [...upload.parts] } : upload;
const copy = (file: LocalFile): LocalFile => ({
  ...file,
  ref: { ...file.ref },
  ...(file.upload && { upload: copyUpload(file.upload) }),
});

/** Files kept in memory: each open is a new, empty store, and an upload unfinished when it closes is lost. */
export function memoryBlobs(): BlobStoreDescriptor {
  return { open: async () => createMemoryBlobs() };
}

export function createMemoryBlobs(): BlobStore {
  const files = new Map<string, LocalFile>();
  return {
    async get(blobID) {
      const file = files.get(blobID);
      return file && copy(file);
    },
    async put(file) {
      files.set(file.ref.blobID, copy(file));
    },
    async delete(blobID) {
      files.delete(blobID);
    },
    async list() {
      return [...files.values()].map(copy);
    },
    async close() {
      files.clear();
    },
  };
}
