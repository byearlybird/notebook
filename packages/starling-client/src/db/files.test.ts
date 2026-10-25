import * as ids from "@byearlybird/starling-protocol/test-utils";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { testRelayURL } from "@byearlybird/starling-server/test-utils";
import {
  chunkCount,
  createFileRef,
  encryptedSize,
  fileCipher,
  FileIntegrityError,
  isFileRef,
  sealedChunkLength,
} from "./encryption";
import type { FileRef } from "./encryption";
import { collection, type } from "./database";
import { httpRelay } from "./relay-http";
import type { Relay } from "./relay-http";
import { openSpace } from "./space";
import { FileNotAvailableError, FileRefusedError } from "./files";
import type { FileStatus } from "./files";
import type { Space } from "./space";
import { PART_BYTES } from "@byearlybird/starling-protocol/files";
import { COLLECT_AFTER_MS, DISCARD_AFTER_MS } from "./files";
import type { FileTransport } from "./files";
import { createMemoryStorage } from "./storage-memory";
import { createIndexedDBBlobs } from "./blobs-indexeddb";
import { memoryBlobs } from "./blobs-memory";
import { testAccountKey } from "./test-utils";

const accountKey = await testAccountKey();

const bytes = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 31 + 7) & 0xff);
const read = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
async function readStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return read(await new Response(stream).blob());
}

describe("file encryption", () => {
  const sealAll = async (ref: FileRef, data: Uint8Array<ArrayBuffer>) => {
    const cipher = await fileCipher(ref);
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    for (let i = 0; i < chunkCount(ref); i++)
      chunks.push(await cipher.encrypt(i, data.slice(i * ref.chunkSize, (i + 1) * ref.chunkSize)));
    return { cipher, chunks };
  };

  test("files encrypt chunk by chunk, each under the file's own key", async () => {
    const ref = createFileRef(250, "text/plain", 100);
    expect(isFileRef(JSON.parse(JSON.stringify(ref)))).toBe(true);
    expect([chunkCount(ref), encryptedSize(ref)]).toEqual([3, 250 + 3 * 16]);
    const data = bytes(250);
    const { cipher, chunks } = await sealAll(ref, data);
    expect(chunks.map((chunk) => chunk.byteLength)).toEqual([116, 116, 66]);
    const opened = await Promise.all(chunks.map((chunk, index) => cipher.decrypt(index, chunk)));
    expect(Uint8Array.from(opened.flatMap((chunk) => [...chunk]))).toEqual(data);
    // Encryption is deterministic for a file, so a part uploaded again is identical.
    expect((await sealAll(ref, data)).chunks).toEqual(chunks);
    // Another file's key opens nothing.
    const other = await fileCipher({ ...createFileRef(250, "", 100) });
    await expect(other.decrypt(0, chunks[0]!)).rejects.toBeInstanceOf(FileIntegrityError);
  });

  test("altered, reordered or truncated chunks fail to decrypt", async () => {
    const ref = createFileRef(300, "", 100);
    const { cipher, chunks } = await sealAll(ref, bytes(300));
    const altered = chunks[1]!.slice();
    altered[5]! ^= 1;
    await expect(cipher.decrypt(1, altered)).rejects.toBeInstanceOf(FileIntegrityError);
    await expect(cipher.decrypt(1, chunks[0]!)).rejects.toBeInstanceOf(FileIntegrityError);
    // A file cut after its second chunk: that chunk was not sealed as the last.
    const cut = await fileCipher({ ...ref, size: 200 });
    await expect(cut.decrypt(1, chunks[1]!)).rejects.toBeInstanceOf(FileIntegrityError);
    await expect(cipher.decrypt(2, chunks[2]!.subarray(0, 50))).rejects.toBeInstanceOf(
      FileIntegrityError,
    );
  });

  test("an empty file is one sealed chunk", async () => {
    const ref = createFileRef(0, "");
    const { cipher, chunks } = await sealAll(ref, new Uint8Array(0));
    expect([chunks.length, sealedChunkLength(ref, 0)]).toEqual([1, 16]);
    expect(await cipher.decrypt(0, chunks[0]!)).toEqual(new Uint8Array(0));
  });

  test("references are checked", () => {
    const ref = createFileRef(1, "");
    for (const bad of [
      { ...ref, "~file": 2 },
      { ...ref, blobID: "x" },
      { ...ref, key: "short" },
      { ...ref, size: -1 },
      { ...ref, chunkSize: 0 },
      null,
      "ref",
    ]) {
      expect(isFileRef(bad)).toBe(false);
    }
  });
});

type Doc = { id: string; file: FileRef | null };
const collections = { docs: collection({ schema: type<Doc>(), key: "id" }) };
const spaces: Space<typeof collections>[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(spaces.splice(0).map((space) => space.close()));
});

/** The real relay over HTTP; `files` can wrap its file transport. */
function relayFor(wrap: (files: FileTransport) => FileTransport = (files) => files): Relay {
  const http = httpRelay({ url: testRelayURL(), syncFiles: true });
  return { ...http, files: wrap(http.files!) };
}

async function device(relay: Relay) {
  const space = await openSpace({
    storage: { open: createMemoryStorage },
    relay,
    collections,
    blobs: memoryBlobs(),
  });
  spaces.push(space);
  return space;
}

async function eventually<T>(
  read: () => T | Promise<T>,
  done: (value: T) => boolean = Boolean,
  timeoutMs = 20_000,
): Promise<T> {
  // Not Date, which tests fake to move time on.
  const until = performance.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (performance.now() > until)
      throw new Error(`Condition was not met; last value ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
const isState = (kind: FileStatus["kind"]) => (status: FileStatus) => status.kind === kind;

test("a file put offline uploads once sync starts, and another device downloads and decrypts it", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  // Uploads wait for the gate, so the record syncs before its file.
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const writer = await device(
    relayFor((files) => ({
      ...files,
      reserve: async (request, signal) => {
        await gate;
        return files.reserve(request, signal);
      },
    })),
  );
  const data = bytes(200_000);
  const ref = await writer.files.put(new Blob([data], { type: "image/png" }));
  await writer.insert("docs", { id: "a", file: ref });
  expect(ref).toMatchObject({ size: 200_000, type: "image/png" });
  expect(await writer.files.status(ref)).toEqual({
    kind: "uploading",
    uploaded: 0,
    total: encryptedSize(ref),
  });
  expect(await read(await writer.files.get(ref))).toEqual(data);

  const statuses: string[] = [];
  const stop = writer.files.watch(ref, (status) => statuses.push(status.kind));
  await writer.startSync(accountKey, spaceID);
  const reader = await device(relayFor());
  await reader.startSync(accountKey, spaceID);
  const synced = (await eventually(() => reader.get("docs", "a")))!;
  expect(await reader.files.status(synced.file!)).toEqual({ kind: "pending" });
  await expect(reader.files.get(synced.file!)).rejects.toBeInstanceOf(FileNotAvailableError);

  open();
  await eventually(() => writer.files.status(ref), isState("ready"));
  stop();
  expect(statuses).toEqual(["uploading", "ready"]);

  expect(await reader.files.status(synced.file!)).toEqual({ kind: "remote" });
  // A range downloads only the chunks it falls in, and keeps nothing.
  expect(
    await readStream(reader.files.stream(synced.file!, { start: 65_530, end: 131_080 })),
  ).toEqual(data.slice(65_530, 131_080));
  expect(await reader.files.status(synced.file!)).toEqual({ kind: "remote" });
  const downloaded = await reader.files.get(synced.file!);
  expect([await read(downloaded), downloaded.type]).toEqual([data, "image/png"]);
  expect(await reader.files.status(synced.file!)).toEqual({ kind: "ready" });
}, 30_000);

test("large files upload in parts and resume from the last part the relay acknowledged", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  let parts = 0;
  let failed = false;
  const writer = await device(
    relayFor((files) => ({
      ...files,
      async uploadPart(request, signal) {
        parts++;
        // The second part fails once, as a dropped connection would.
        if (request.partNumber === 2 && !failed) {
          failed = true;
          throw new TypeError("Network error");
        }
        return files.uploadPart(request, signal);
      },
    })),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const data = bytes(PART_BYTES + 1000);
  const ref = await writer.files.put(new Blob([data]));
  await writer.insert("docs", { id: "big", file: ref });
  await writer.startSync(accountKey, spaceID);
  const failing = await eventually(
    () => writer.files.status(ref),
    (status) => status.kind === "uploading" && status.error !== undefined,
  );
  expect(failing).toMatchObject({ uploaded: PART_BYTES });
  // The retry resumes after the first part.
  await eventually(() => writer.files.status(ref), isState("ready"), 30_000);
  expect(parts).toBe(3);

  const reader = await device(relayFor());
  await reader.startSync(accountKey, spaceID);
  const synced = (await eventually(() => reader.get("docs", "big")))!;
  // Element-wise equality takes most of a minute on 8 MiB, so compare as buffers.
  expect(Buffer.from(await read(await reader.files.get(synced.file!))).equals(data)).toBe(true);
  expect(
    await readStream(reader.files.stream(synced.file!, { start: data.length - 1500 })),
  ).toEqual(data.slice(data.length - 1500));
}, 60_000);

test("a file whose blob was altered fails to download", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const writer = await device(relayFor());
  const ref = await writer.files.put(new Blob([bytes(1000)]));
  await writer.insert("docs", { id: "a", file: ref });
  await writer.startSync(accountKey, spaceID);
  await eventually(() => writer.files.status(ref), isState("ready"));
  const reader = await device(
    relayFor((files) => ({
      ...files,
      async download(request, signal) {
        const body = await files.download(request, signal);
        const altered = new Uint8Array(await new Response(body).arrayBuffer());
        altered[10]! ^= 1;
        return new Blob([altered]).stream();
      },
    })),
  );
  await reader.startSync(accountKey, spaceID);
  await expect(reader.files.get(ref)).rejects.toBeInstanceOf(FileIntegrityError);
  await expect(readStream(reader.files.stream(ref, { start: 900 }))).rejects.toBeInstanceOf(
    FileIntegrityError,
  );
}, 30_000);

/** A relay whose clock reads `offset.ms` ahead in blob listings, as if that much time had passed there. */
function agedRelay(offset: { ms: number }) {
  return relayFor((files) => ({
    ...files,
    list: async (request, signal) => {
      const page = await files.list(request, signal);
      return { ...page, now: page.now + offset.ms };
    },
  }));
}
/** Moves this device's clock past the hour between collections. */
const nextCollection = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
};

test("blobs no record names are deleted once the relay says they are old, and downloaded copies at once", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const writer = await device(relayFor());
  const kept = await writer.files.put(new Blob([bytes(10)]));
  const dropped = await writer.files.put(new Blob([bytes(20)]));
  const orphan = await writer.files.put(new Blob([bytes(30)]));
  await writer.insert("docs", { id: "kept", file: kept });
  await writer.insert("docs", { id: "dropped", file: dropped });
  await writer.startSync(accountKey, spaceID);
  // Once uploaded, the writer keeps only files that records name.
  for (const ref of [kept, dropped])
    await eventually(() => writer.files.status(ref), isState("ready"));
  await eventually(() => writer.files.status(orphan), isState("remote"));

  const age = { ms: 0 };
  const reader = await device(agedRelay(age));
  await reader.startSync(accountKey, spaceID);
  await eventually(() => reader.get("docs", "dropped"));
  await reader.files.get(dropped);
  await writer.delete("docs", "dropped");
  await writer.syncNow();

  // A device whose own clock is far ahead deletes nothing young.
  nextCollection();
  vi.setSystemTime(Date.now() + COLLECT_AFTER_MS * 10);
  await reader.syncNow();
  await eventually(() => reader.files.status(dropped), isState("remote"));
  expect(await reader.files.status(orphan)).toEqual({ kind: "remote" });

  // A week later by the relay's clock, the next pass deletes what no record names.
  age.ms = COLLECT_AFTER_MS + 60_000;
  vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
  await reader.syncNow();
  for (const ref of [dropped, orphan])
    await eventually(() => reader.files.status(ref), isState("pending"));
  expect(await reader.files.status(kept)).toEqual({ kind: "remote" });
  expect(await read(await reader.files.get(kept))).toEqual(bytes(10));
}, 30_000);

test("a file a record names uploads again if the relay lost it", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const relay = relayFor();
  const writer = await device(relay);
  const ref = await writer.files.put(new Blob([bytes(100)]));
  await writer.insert("docs", { id: "a", file: ref });
  await writer.startSync(accountKey, spaceID);
  await eventually(() => writer.files.status(ref), isState("ready"));
  await relay.files!.remove({ spaceID, blobID: ref.blobID });

  nextCollection();
  await writer.syncNow();
  await eventually(() => relay.files!.exists({ spaceID, blobID: ref.blobID }));
  await eventually(() => writer.files.status(ref), isState("ready"));
}, 30_000);

test("a file the relay refuses for its size waits for sync to restart instead of retrying", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  let reservations = 0;
  const writer = await device(
    relayFor((files) => ({
      ...files,
      reserve: async () => {
        reservations++;
        return { kind: "refused", reason: "This would take your files past their limit" };
      },
    })),
  );
  const ref = await writer.files.put(new Blob([bytes(10)]));
  await writer.startSync(accountKey, spaceID);
  const refused = await eventually(
    () => writer.files.status(ref),
    (status) => status.kind === "uploading" && status.error !== undefined,
  );
  expect(refused).toMatchObject({ error: expect.any(FileRefusedError) });
  await writer.syncNow();
  await writer.syncNow();
  expect(reservations).toBe(1);
  writer.stopSync();
  await writer.startSync(accountKey, spaceID);
  await eventually(
    () => reservations,
    (count) => count === 2,
  );
});

test("a file waiting to upload counts as a pending change until the relay has it", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const writer = await device(relayFor());
  const ref = await writer.files.put(new Blob([bytes(10)]));
  await writer.insert("docs", { id: "a", file: ref });
  await writer.startSync(accountKey, spaceID);
  // The record syncs at once; the file still has to arrive.
  await eventually(() => writer.files.status(ref), isState("ready"));
  // The upload and the record's push run side by side, so either may finish first.
  await eventually(
    () => writer.hasPendingChanges(),
    (pending) => !pending,
  );

  // With every record synced, a file still on its way keeps local data from looking safe to delete.
  writer.stopSync();
  await writer.files.put(new Blob([bytes(5)]));
  expect(await writer.hasPendingChanges()).toBe(true);
});

test("without file sync, a file stays on this device and nothing tries to upload it", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const warn = vi.spyOn(console, "warn");
  const writer = await device(httpRelay({ url: testRelayURL() }));
  const ref = await writer.files.put(new Blob([bytes(10)]));
  await writer.insert("docs", { id: "a", file: ref });
  await writer.startSync(accountKey, spaceID);
  await eventually(() => writer.status.kind === "idle");
  expect(await writer.files.status(ref)).toEqual({ kind: "ready" });
  expect(warn).not.toHaveBeenCalled();
  // It exists nowhere else, so local data still doesn't look safe to delete.
  expect(await writer.hasPendingChanges()).toBe(true);
});

test("a queued file no record names a while after it was put is dropped unsent", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const reserved: string[] = [];
  const writer = await device(
    relayFor((files) => ({
      ...files,
      reserve: (request, signal) => {
        reserved.push(request.blobID);
        return files.reserve(request, signal);
      },
    })),
  );
  const replaced = await writer.files.put(new Blob([bytes(10)]));
  const named = await writer.files.put(new Blob([bytes(20)]));
  await writer.insert("docs", { id: "a", file: named });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + DISCARD_AFTER_MS + 1000);
  await writer.startSync(accountKey, spaceID);
  await eventually(() => writer.files.status(named), isState("ready"));
  expect(reserved).toEqual([named.blobID]);
  expect(await writer.files.status(replaced)).toEqual({ kind: "pending" });
  expect(await writer.hasPendingChanges()).toBe(false);
});

test("adding files needs a store the app chose", async () => {
  const space = await openSpace({
    storage: { open: createMemoryStorage },
    relay: relayFor(),
    collections,
  });
  spaces.push(space);
  await expect(space.files.put(new Blob([bytes(1)]))).rejects.toThrow("Pass `blobs` to openSpace");
});

test("files stay on this device in IndexedDB, as blobs", async () => {
  const store = await createIndexedDBBlobs({ name: `blobs-${crypto.randomUUID()}` });
  const ref = createFileRef(3, "text/plain");
  await store.put({
    ref,
    blob: new Blob([bytes(3)], { type: "text/plain" }),
    upload: { kind: "queued" },
    usedAt: 1,
  });
  const stored = await store.get(ref.blobID);
  expect(stored).toMatchObject({ ref, upload: { kind: "queued" }, usedAt: 1 });
  expect(await read(stored!.blob)).toEqual(bytes(3));
  expect((await store.list()).map((file) => file.ref.blobID)).toEqual([ref.blobID]);
  await store.delete(ref.blobID);
  expect(await store.get(ref.blobID)).toBeUndefined();
  await store.close();
});
