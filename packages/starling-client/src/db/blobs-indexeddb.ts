import { openDB } from "idb";
import type { DBSchema } from "idb";
import type { BlobStore, BlobStoreDescriptor, LocalFile } from "./files";

interface BlobSchema extends DBSchema {
  files: { key: string; value: LocalFile };
}

/**
 * Files in the browser's IndexedDB database `name`, which tabs on one origin
 * share. Browsers keep the blobs as files on disk, so listing them reads no bytes.
 * Delete the database with the space's own, such as on signing out.
 */
export function indexedDBBlobs({ name }: { name: string }): BlobStoreDescriptor {
  if (typeof name !== "string" || !name)
    throw new TypeError("IndexedDB blob storage needs a database name");
  return { open: () => createIndexedDBBlobs({ name }) };
}

export async function createIndexedDBBlobs({ name }: { name: string }): Promise<BlobStore> {
  const db = await openDB<BlobSchema>(name, 1, {
    upgrade(db) {
      db.createObjectStore("files");
    },
    blocking() {
      db.close();
    },
  });
  return {
    sharedName: `indexeddb:${name}`,
    get: (blobID) => db.get("files", blobID),
    async put(file) {
      await db.put("files", file, file.ref.blobID);
    },
    delete: (blobID) => db.delete("files", blobID),
    list: () => db.getAll("files"),
    async close() {
      db.close();
    },
  };
}
