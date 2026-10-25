import {
  chunkCount,
  chunkLength,
  chunkOffset,
  createFileRef,
  encryptedSize,
  fileCipher,
  FileIntegrityError,
  sealedChunkLength,
} from "./encryption";
import type { FileCipher, FileRef } from "./encryption";
import { abortable } from "./abortable";
import { retryDelayMs } from "./retry";
import type { SyncStatus } from "./sync-client";
import { MAX_PARTS, PART_BYTES } from "@byearlybird/starling-protocol/files";
import type { BlobPage, Reservation, UploadedPart } from "@byearlybird/starling-protocol/files";
import { parseBlobID } from "@byearlybird/starling-protocol/ids";
import type { BlobID, SpaceID } from "@byearlybird/starling-protocol/ids";
import { absurd } from "@studio/utils";

// Files in a space. `put` keeps a file on this device and queues its upload;
// the record that names it commits at once and syncs without waiting. The
// leading tab encrypts each queued file with its own key and uploads it to the
// relay, in parts when it is large, resuming where it stopped. `get` and
// `stream` read a file from this device, or download and decrypt it, keeping a
// bounded cache. Only clients can read which files records name, so the leader
// also deletes blobs that no record names, once they are old enough that no
// device can still be about to name them.

/**
 * A file's upload, until the relay holds it: `queued` before it reserves room,
 * or once its multipart upload is gone; `multipart` while a file sent in parts
 * has its upload, with the parts the relay acknowledged, to resume after.
 */
export type PendingUpload =
  | { readonly kind: "queued" }
  | { readonly kind: "multipart"; readonly uploadID: string; readonly parts: UploadedPart[] };
type MultipartUpload = Extract<PendingUpload, { kind: "multipart" }>;

/** A file on this device: its bytes, and while it waits for the relay, its upload. */
export type LocalFile = {
  ref: FileRef;
  blob: Blob;
  /** Present until the relay holds the file. */
  upload?: PendingUpload;
  /** When the file was last stored or read, for evicting downloaded files. */
  usedAt: number;
};

/** Where a space keeps files on this device. */
export interface BlobStore {
  get(blobID: BlobID): Promise<LocalFile | undefined>;
  put(file: LocalFile): Promise<void>;
  delete(blobID: BlobID): Promise<void>;
  /** Every file on this device. Implementations return blobs as handles, without reading their bytes. */
  list(): Promise<LocalFile[]>;
  close(): Promise<void>;
  /** Set when other handles, such as other browser tabs, can open the same files; it names them. */
  readonly sharedName?: string;
}
/** A blob store before it is opened. Creating one does no I/O. */
export type BlobStoreDescriptor = { open(): Promise<BlobStore> };

/** The relay will not store the blob, such as for its size or the space's quota; `reason` is its explanation, for the app to show. */
type BlobRefused = { readonly kind: "refused"; readonly reason: string };
/** What a reservation gave: room to upload, the blob already stored, or a refusal retrying cannot fix. */
export type Reserved = Reservation | BlobRefused;
/** `gone`: the relay has no such upload, because it expired, was aborted, or completed from another device. */
type PartUpload = { readonly kind: "uploaded"; readonly part: UploadedPart } | Gone;
type UploadCompletion = { readonly kind: "completed" } | Gone;
type Gone = { readonly kind: "gone" };
/** What one upload attempt did: the relay now has the file, or it refused to store it at all. */
type UploadAttempt = { readonly kind: "uploaded" } | BlobRefused;

/**
 * Moves encrypted blobs to and from the relay. Outcomes the uploader acts on
 * are values told apart by `kind`, so a transport need not be HTTP; anything
 * else, such as a network failure or a relay that makes no sense, rejects.
 */
export interface FileTransport {
  /** Reserves room for the blob, or refuses it for good: a file too large, or a space over its quota. */
  reserve(
    request: { spaceID: SpaceID; blobID: BlobID; size: number; multipart: boolean },
    signal?: AbortSignal,
  ): Promise<Reserved>;
  upload(
    request: { spaceID: SpaceID; blobID: BlobID; body: Uint8Array<ArrayBuffer> },
    signal?: AbortSignal,
  ): Promise<void>;
  /** One part of a multipart upload: the part as the relay acknowledged it, or `gone`, after which the blob is reserved again. */
  uploadPart(
    request: {
      spaceID: SpaceID;
      blobID: BlobID;
      uploadID: string;
      partNumber: number;
      body: Uint8Array<ArrayBuffer>;
    },
    signal?: AbortSignal,
  ): Promise<PartUpload>;
  /** Finishes a multipart upload, or reports it `gone` as `uploadPart` does. */
  complete(
    request: { spaceID: SpaceID; blobID: BlobID; uploadID: string; parts: UploadedPart[] },
    signal?: AbortSignal,
  ): Promise<UploadCompletion>;
  /** The blob's bytes, or those in `range`; null when the relay does not hold it. */
  download(
    request: { spaceID: SpaceID; blobID: BlobID; range?: { offset: number; length: number } },
    signal?: AbortSignal,
  ): Promise<ReadableStream<Uint8Array> | null>;
  exists(request: { spaceID: SpaceID; blobID: BlobID }, signal?: AbortSignal): Promise<boolean>;
  remove(request: { spaceID: SpaceID; blobID: BlobID }, signal?: AbortSignal): Promise<void>;
  list(
    request: { spaceID: SpaceID; after: BlobID | null },
    signal?: AbortSignal,
  ): Promise<BlobPage>;
}

/**
 * Where a file is.
 * - `uploading`: on this device, waiting for the relay; `error` is why the last attempt failed, in the tab that uploads.
 * - `ready`: on this device and the relay.
 * - `remote`: on the relay only; `get` downloads it.
 * - `pending`: on neither yet, such as while another device uploads it, or after it was deleted.
 * - `offline`: not on this device, and the relay cannot be asked, such as before the space first syncs.
 */
export type FileStatus =
  | {
      readonly kind: "uploading";
      readonly uploaded: number;
      readonly total: number;
      readonly error?: unknown;
    }
  | { readonly kind: "ready" }
  | { readonly kind: "remote" }
  | { readonly kind: "pending" }
  | { readonly kind: "offline" };

/** The file is on neither this device nor the relay, or the relay cannot be asked: see `FileStatus`. */
export class FileNotAvailableError extends Error {
  readonly blobID: BlobID;
  readonly kind: "pending" | "offline";

  constructor(blobID: BlobID, kind: "pending" | "offline") {
    super(
      kind === "pending"
        ? `File ${blobID} has not reached the relay`
        : `File ${blobID} is not on this device, and the relay cannot be asked yet`,
    );
    this.blobID = blobID;
    this.kind = kind;
    this.name = "FileNotAvailableError";
  }
}

/** The relay refused to store a file, such as for its size or the space's quota; it is not retried until sync restarts. */
export class FileRefusedError extends Error {
  readonly blobID: BlobID;

  constructor(blobID: BlobID, reason: string) {
    super(reason);
    this.blobID = blobID;
    this.name = "FileRefusedError";
  }
}

/** A space's files. */
export interface Files {
  /**
   * Keeps a file on this device and queues it to upload once sync runs, then
   * returns its reference to store in a record. Works offline and signed out.
   */
  put(data: Blob, options?: { type?: string }): Promise<FileRef>;
  /**
   * The file's contents, from this device or downloaded and decrypted, then
   * kept. Rejects with FileNotAvailableError when it is not on the relay yet,
   * and with FileIntegrityError when its blob was altered.
   */
  get(ref: FileRef): Promise<Blob>;
  /** Bytes `start` to `end` (exclusive) of the file, downloading only the chunks they fall in, such as for seeking in media. */
  stream(ref: FileRef, range?: { start?: number; end?: number }): ReadableStream<Uint8Array>;
  status(ref: FileRef): Promise<FileStatus>;
  /** Calls back with the file's status now and whenever it changes. Returns a function that stops. */
  watch(ref: FileRef, callback: (status: FileStatus) => void): () => void;
}

/** The sync a space runs, which uploads follow: only the leader uploads and collects. */
type FileSync = {
  readonly leader: boolean;
  readonly status: Pick<SyncStatus, "kind">;
  subscribe(callback: () => void): () => void;
};

export type FilesOptions = {
  store: BlobStore;
  transport?: FileTransport;
  /** The space this database syncs with, or null before it first syncs. */
  spaceID: () => Promise<SpaceID | null>;
  /** The blob IDs every visible record names, read when collecting. */
  referenced: () => Promise<Set<BlobID>>;
  /** Downloaded files stay on this device until they total this many bytes. */
  cacheBytes?: number;
  /** Whether `put` may queue uploads in `store`. Without a store the app chose, a closed tab would lose them. */
  writable?: boolean;
};

const DEFAULT_CACHE_BYTES = 256 << 20;
const RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 60_000;
const POLL_MS = 10_000;
/** How long a blob no record names stays, so a device that uploaded it but has not synced its record yet can. */
export const COLLECT_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const COLLECT_EVERY_MS = 60 * 60 * 1000;
/** How long a queued file may wait for a record to name it before it is dropped unsent, such as after the record was deleted or the file replaced. */
export const DISCARD_AFTER_MS = 10 * 60 * 1000;

/** Bytes arriving in pieces, taken out in exact lengths. */
class ByteQueue {
  private pieces: Uint8Array[] = [];
  length = 0;
  push(piece: Uint8Array) {
    if (!piece.byteLength) return;
    this.pieces.push(piece);
    this.length += piece.byteLength;
  }
  take(length: number): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(length);
    let filled = 0;
    while (filled < length) {
      const piece = this.pieces[0]!;
      const used = Math.min(piece.byteLength, length - filled);
      out.set(piece.subarray(0, used), filled);
      filled += used;
      if (used === piece.byteLength) this.pieces.shift();
      else this.pieces[0] = piece.subarray(used);
    }
    this.length -= length;
    return out;
  }
}

/** Decrypts chunks `first` to `last` from the ciphertext in `body`, which must hold exactly those chunks. */
async function* decryptChunks(
  ref: FileRef,
  cipher: FileCipher,
  body: ReadableStream<Uint8Array>,
  first: number,
  last: number,
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const reader = body.getReader();
  const queue = new ByteQueue();
  let done = false;
  try {
    for (let index = first; index <= last; index++) {
      const need = sealedChunkLength(ref, index);
      while (queue.length < need && !done) {
        const read = await reader.read();
        if (read.done) done = true;
        else queue.push(read.value);
      }
      if (queue.length < need) throw new FileIntegrityError(ref.blobID);
      yield await cipher.decrypt(index, queue.take(need));
    }
    // More bytes than the chunks hold means the blob is not this file's.
    while (!done && queue.length === 0) {
      const read = await reader.read();
      if (read.done) done = true;
      else queue.push(read.value);
    }
    if (queue.length) throw new FileIntegrityError(ref.blobID);
  } finally {
    reader.releaseLock();
    if (!done) await body.cancel().catch(() => {});
  }
}

/** Encrypts chunks `from` up to `to` of a file into one buffer, as they lie in its blob. */
async function encryptChunks(
  file: LocalFile,
  cipher: FileCipher,
  from: number,
  to: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const { ref, blob } = file;
  const start = chunkOffset(ref, from);
  const out = new Uint8Array(chunkOffset(ref, to - 1) + sealedChunkLength(ref, to - 1) - start);
  for (let index = from; index < to; index++) {
    const begin = index * ref.chunkSize;
    const plaintext = new Uint8Array(
      await blob.slice(begin, begin + chunkLength(ref, index)).arrayBuffer(),
    );
    out.set(await cipher.encrypt(index, plaintext), chunkOffset(ref, index) - start);
  }
  return out;
}

/** Encrypts bytes `start` up to `end` of a file's blob, sealing whole chunks and keeping the bytes in range. */
async function encryptBytes(
  file: LocalFile,
  cipher: FileCipher,
  start: number,
  end: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const sealedChunkBytes = chunkOffset(file.ref, 1);
  const from = Math.floor(start / sealedChunkBytes);
  const sealed = await encryptChunks(file, cipher, from, Math.ceil(end / sealedChunkBytes));
  const offset = chunkOffset(file.ref, from);
  return sealed.subarray(start - offset, end - offset);
}

function streamOf(iterate: () => AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  let iterator: AsyncGenerator<Uint8Array> | undefined;
  return new ReadableStream({
    async pull(controller) {
      iterator ??= iterate();
      const { value, done } = await iterator.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await iterator?.return(undefined);
    },
  });
}

/** The sync uploads follow, and how to stop hearing from it. */
type Attachment = { spaceID: SpaceID; sync: FileSync; unsubscribe: () => void };
/**
 * Whether files upload. `running`: `rerun` asks for another pass once this one
 * ends, since more files queued. `waiting-retry`: after `failures` failed runs
 * in a row; nothing runs until the timer fires.
 */
type Uploader =
  | { readonly kind: "detached" }
  | { readonly kind: "idle"; readonly attachment: Attachment }
  | {
      readonly kind: "running";
      readonly attachment: Attachment;
      readonly failures: number;
      readonly controller: AbortController;
      readonly rerun: boolean;
    }
  | {
      readonly kind: "waiting-retry";
      readonly attachment: Attachment;
      readonly failures: number;
      readonly timer: ReturnType<typeof setTimeout>;
    };
type RunOutcome =
  | { readonly kind: "drained"; readonly reupload: boolean }
  | { readonly kind: "failed"; readonly error: unknown };

/** A space's files, and the uploads and collection its sync drives. */
export function createFiles({
  store,
  transport,
  spaceID: spaceIDOf,
  referenced,
  cacheBytes = DEFAULT_CACHE_BYTES,
  writable = true,
}: FilesOptions) {
  const watchers = new Map<BlobID, Set<() => void>>();
  const errors = new Map<BlobID, unknown>();
  const downloads = new Map<BlobID, Promise<Blob>>();
  const channel =
    store.sharedName === undefined || typeof BroadcastChannel === "undefined"
      ? undefined
      : new BroadcastChannel(`files:${store.sharedName}`);
  /** Tells this tab's watchers of a file, and other tabs', that it changed. */
  const changed = (blobID: BlobID, local = false) => {
    for (const watcher of Array.from(watchers.get(blobID) ?? [])) watcher();
    if (!local) channel?.postMessage(blobID);
  };
  if (channel) {
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      const blobID = parseBlobID(data);
      if (blobID.ok) changed(blobID.value, true);
    };
  }

  const needTransport = (): FileTransport => {
    if (!transport) throw new Error("This relay does not store files");
    return transport;
  };
  async function needSpace(
    blobID: BlobID,
  ): Promise<{ transport: FileTransport; spaceID: SpaceID }> {
    const spaceID = await spaceIDOf();
    if (spaceID === null) throw new FileNotAvailableError(blobID, "offline");
    return { transport: needTransport(), spaceID };
  }

  /** Removes downloaded files, least recently used first, until they fit the cache; `keep` stays. */
  async function evict(keep: BlobID): Promise<void> {
    const cached = (await store.list())
      .filter((file) => !file.upload && file.ref.blobID !== keep)
      .sort((a, b) => a.usedAt - b.usedAt);
    let total =
      cached.reduce((sum, file) => sum + file.ref.size, 0) +
      ((await store.get(keep))?.ref.size ?? 0);
    for (const file of cached) {
      if (total <= cacheBytes) break;
      await store.delete(file.ref.blobID);
      total -= file.ref.size;
      changed(file.ref.blobID);
    }
  }

  async function download(ref: FileRef): Promise<Blob> {
    const { transport, spaceID } = await needSpace(ref.blobID);
    const body = await transport.download({ spaceID, blobID: ref.blobID });
    if (!body) throw new FileNotAvailableError(ref.blobID, "pending");
    const cipher = await fileCipher(ref);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for await (const part of decryptChunks(ref, cipher, body, 0, chunkCount(ref) - 1))
      parts.push(part);
    const blob = new Blob(parts, { type: ref.type });
    await store.put({ ref, blob, usedAt: Date.now() });
    changed(ref.blobID);
    await evict(ref.blobID);
    return blob;
  }

  async function* read(ref: FileRef, start: number, end: number): AsyncGenerator<Uint8Array> {
    if (start >= end) return;
    const local = await store.get(ref.blobID);
    if (local) {
      const reader = local.blob.slice(start, end).stream().getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    }
    const { transport, spaceID } = await needSpace(ref.blobID);
    const first = Math.floor(start / ref.chunkSize);
    const last = Math.floor((end - 1) / ref.chunkSize);
    const offset = chunkOffset(ref, first);
    const length = chunkOffset(ref, last) + sealedChunkLength(ref, last) - offset;
    const body = await transport.download({
      spaceID,
      blobID: ref.blobID,
      range: { offset, length },
    });
    if (!body) throw new FileNotAvailableError(ref.blobID, "pending");
    const cipher = await fileCipher(ref);
    let index = first;
    for await (const chunk of decryptChunks(ref, cipher, body, first, last)) {
      const chunkStart = index++ * ref.chunkSize;
      yield chunk.subarray(
        Math.max(0, start - chunkStart),
        Math.min(chunk.byteLength, end - chunkStart),
      );
    }
  }

  async function status(ref: FileRef): Promise<FileStatus> {
    const local = await store.get(ref.blobID);
    // Without a transport, files stay on this device, so none is uploading.
    if (local?.upload && transport) {
      const total = encryptedSize(ref);
      const partsSent = local.upload.kind === "multipart" ? local.upload.parts.length : 0;
      const uploaded = Math.min(total, partsSent * PART_BYTES);
      const error = errors.get(ref.blobID);
      return error === undefined
        ? { kind: "uploading", uploaded, total }
        : { kind: "uploading", uploaded, total, error };
    }
    if (local) return { kind: "ready" };
    const spaceID = await spaceIDOf();
    if (spaceID === null || !transport) return { kind: "offline" };
    try {
      return (await transport.exists({ spaceID, blobID: ref.blobID }))
        ? { kind: "remote" }
        : { kind: "pending" };
    } catch (error) {
      console.warn("Could not ask the relay whether it holds a file", error);
      return { kind: "offline" };
    }
  }

  const files: Files = {
    async put(data, { type = data.type } = {}) {
      if (!writable)
        throw new Error(
          "Pass `blobs` to openSpace to add files, such as indexedDBBlobs, so they outlast the page until they upload",
        );
      const ref = createFileRef(data.size, type);
      if (encryptedSize(ref) > PART_BYTES * MAX_PARTS)
        throw new RangeError("That file is too large to upload");
      await store.put({
        ref,
        blob: data.slice(0, data.size, ref.type),
        upload: { kind: "queued" },
        usedAt: Date.now(),
      });
      changed(ref.blobID);
      kick();
      return ref;
    },
    async get(ref) {
      const local = await store.get(ref.blobID);
      if (local) {
        if (!local.upload) await store.put({ ...local, usedAt: Date.now() });
        return local.blob;
      }
      let pending = downloads.get(ref.blobID);
      if (!pending) {
        pending = download(ref).finally(() => downloads.delete(ref.blobID));
        downloads.set(ref.blobID, pending);
      }
      return pending;
    },
    stream(ref, { start = 0, end = ref.size } = {}) {
      return streamOf(() => read(ref, Math.max(0, start), Math.min(ref.size, end)));
    },
    status,
    watch(ref, callback) {
      let stopped = false;
      let latest: FileStatus | undefined;
      let checking: Promise<void> | undefined;
      let again = false;
      const check = () => {
        if (checking) {
          again = true;
          return;
        }
        checking = status(ref)
          .then(
            (next) => {
              if (stopped) return;
              if (!latest || latest.kind !== next.kind || next.kind === "uploading") callback(next);
              latest = next;
            },
            (error) => console.warn("Could not read a file's status", error),
          )
          .finally(() => {
            checking = undefined;
            if (again && !stopped) {
              again = false;
              check();
            }
          });
      };
      const set = watchers.get(ref.blobID) ?? new Set();
      watchers.set(ref.blobID, set);
      set.add(check);
      // Another device's upload is invisible here, so a missing file is asked about again.
      const timer = setInterval(() => {
        if (latest?.kind === "pending" || latest?.kind === "offline") check();
      }, POLL_MS);
      check();
      return () => {
        stopped = true;
        clearInterval(timer);
        set.delete(check);
        if (!set.size) watchers.delete(ref.blobID);
      };
    },
  };

  // Uploads and collection, while attached to a sync; only a leader runs them.
  let uploader: Uploader = { kind: "detached" };
  // Runs still settling, including halted ones, which closing waits for.
  const settling = new Set<Promise<void>>();
  let lastCollectedAtMs = 0;
  // Files the relay refused for their size, skipped until sync restarts.
  const refused = new Set<BlobID>();

  /** Tries once to upload a queued file: whole when it fits one part, otherwise in parts. */
  async function uploadOne(
    blobID: BlobID,
    spaceID: SpaceID,
    signal: AbortSignal,
  ): Promise<UploadAttempt> {
    const file = await store.get(blobID);
    if (!file?.upload) return { kind: "uploaded" };
    const sent =
      encryptedSize(file.ref) <= PART_BYTES
        ? await sendWhole(file, spaceID, signal)
        : await sendInParts(file, file.upload, spaceID, signal);
    if (sent.kind === "refused") return sent;
    await store.put({ ref: file.ref, blob: file.blob, usedAt: Date.now() });
    errors.delete(blobID);
    changed(blobID);
    return { kind: "uploaded" };
  }

  /** Sends a file of at most one part in one request. */
  async function sendWhole(
    file: LocalFile,
    spaceID: SpaceID,
    signal: AbortSignal,
  ): Promise<UploadAttempt> {
    const { ref } = file;
    const { blobID } = ref;
    const transport = needTransport();
    const size = encryptedSize(ref);
    const reserved = await transport.reserve({ spaceID, blobID, size, multipart: false }, signal);
    switch (reserved.kind) {
      case "refused":
        return reserved;
      case "complete":
        return { kind: "uploaded" };
      case "reserved": {
        const body = await encryptChunks(file, await fileCipher(ref), 0, chunkCount(ref));
        await transport.upload({ spaceID, blobID, body }, signal);
        return { kind: "uploaded" };
      }
      case "multipart":
        throw new TypeError("The relay gave a multipart upload for a file sent whole");
      default:
        return absurd(reserved);
    }
  }

  async function saveUpload(file: LocalFile, upload: PendingUpload): Promise<void> {
    await store.put({ ...file, upload });
    changed(file.ref.blobID);
  }

  /** Reserves room for a file sent in parts, and saves the multipart upload the relay gives it. */
  async function reserveParts(
    file: LocalFile,
    spaceID: SpaceID,
    signal: AbortSignal,
  ): Promise<MultipartUpload | UploadAttempt> {
    const { blobID } = file.ref;
    const size = encryptedSize(file.ref);
    const reserved = await needTransport().reserve(
      { spaceID, blobID, size, multipart: true },
      signal,
    );
    switch (reserved.kind) {
      case "refused":
        return reserved;
      case "complete":
        return { kind: "uploaded" };
      case "reserved":
        throw new TypeError("The relay started no upload for a file sent in parts");
      case "multipart": {
        const upload: MultipartUpload = {
          kind: "multipart",
          uploadID: reserved.uploadID,
          parts: [],
        };
        await saveUpload(file, upload);
        return upload;
      }
      default:
        return absurd(reserved);
    }
  }

  /** Sends a file in parts, resuming after the parts its multipart upload has, or reserving one first. */
  async function sendInParts(
    file: LocalFile,
    upload: PendingUpload,
    spaceID: SpaceID,
    signal: AbortSignal,
  ): Promise<UploadAttempt> {
    const started =
      upload.kind === "multipart" ? upload : await reserveParts(file, spaceID, signal);
    if (started.kind !== "multipart") return started;
    const { ref } = file;
    const { blobID } = ref;
    const { uploadID } = started;
    let { parts } = started;
    const transport = needTransport();
    const size = encryptedSize(ref);
    const cipher = await fileCipher(ref);
    // An upload that expired or completed elsewhere starts again from its reservation, on the next attempt.
    const restart = async (): Promise<never> => {
      await saveUpload(file, { kind: "queued" });
      throw new Error(`The relay has no upload for ${blobID} any more`);
    };
    for (let number = parts.length + 1; (number - 1) * PART_BYTES < size; number++) {
      signal.throwIfAborted();
      const body = await encryptBytes(
        file,
        cipher,
        (number - 1) * PART_BYTES,
        Math.min(size, number * PART_BYTES),
      );
      const uploaded = await transport.uploadPart(
        { spaceID, blobID, uploadID, partNumber: number, body },
        signal,
      );
      switch (uploaded.kind) {
        case "gone":
          return restart();
        case "uploaded":
          parts = [...parts, uploaded.part];
          break;
        default:
          return absurd(uploaded);
      }
      await saveUpload(file, { kind: "multipart", uploadID, parts });
    }
    const completed = await transport.complete({ spaceID, blobID, uploadID, parts }, signal);
    switch (completed.kind) {
      case "gone":
        return restart();
      case "completed":
        return { kind: "uploaded" };
      default:
        return absurd(completed);
    }
  }

  /**
   * Deletes blobs that no visible record names: copies on this device at once,
   * and the relay's once the relay says they are old. A file on this device
   * that a record names but the relay lacks, such as one deleted while the
   * device that uploaded it was offline, uploads again.
   */
  async function collect(spaceID: SpaceID, signal: AbortSignal): Promise<{ reupload: boolean }> {
    if (!transport || Date.now() - lastCollectedAtMs < COLLECT_EVERY_MS) return { reupload: false };
    lastCollectedAtMs = Date.now();
    const stored = new Set<BlobID>();
    const old: BlobID[] = [];
    let after: BlobID | null = null;
    do {
      signal.throwIfAborted();
      const page: BlobPage = await transport.list({ spaceID, after }, signal);
      // Ages by the relay's clock, which `createdAt` is from: a device's own clock may be days off.
      for (const blob of page.blobs) {
        if (blob.complete) stored.add(blob.blobID);
        if (blob.createdAt < page.now - COLLECT_AFTER_MS) old.push(blob.blobID);
      }
      after = page.cursor;
    } while (after);
    const names = await referenced();
    const uploading = new Set<BlobID>();
    let reupload = false;
    for (const file of await store.list()) {
      const { blobID } = file.ref;
      if (file.upload) uploading.add(blobID);
      else if (!names.has(blobID)) await store.delete(blobID);
      else if (!stored.has(blobID)) {
        await store.put({ ...file, upload: { kind: "queued" } });
        reupload = true;
      } else continue;
      changed(blobID);
    }
    for (const blobID of old) {
      signal.throwIfAborted();
      if (!names.has(blobID) && !uploading.has(blobID))
        await transport.remove({ spaceID, blobID }, signal);
    }
    return { reupload };
  }

  /**
   * Uploads queued files, again while `takeRerun` says more were queued meanwhile,
   * then collects. `reupload`: collecting queued files again, for another run.
   */
  async function drain(
    spaceID: SpaceID,
    sync: FileSync,
    signal: AbortSignal,
    takeRerun: () => boolean,
  ): Promise<{ reupload: boolean }> {
    // A file that fails waits for the retry delay, even when more files queue meanwhile.
    const failed = new Set<BlobID>();
    do {
      let queued = (await store.list())
        .filter(
          (file) => file.upload && !failed.has(file.ref.blobID) && !refused.has(file.ref.blobID),
        )
        .sort((a, b) => a.usedAt - b.usedAt);
      // A file no record names, a while after it was put, was replaced or its record deleted: sending it would only
      // spend bandwidth and quota until collection deleted it. Records are local, so this holds before catching up.
      const queuedBeforeMs = Date.now() - DISCARD_AFTER_MS;
      if (queued.some((file) => file.usedAt < queuedBeforeMs)) {
        const names = await referenced();
        const dropped = queued.filter(
          (file) => file.usedAt < queuedBeforeMs && !names.has(file.ref.blobID),
        );
        for (const { ref } of dropped) {
          await store.delete(ref.blobID);
          errors.delete(ref.blobID);
          changed(ref.blobID);
        }
        queued = queued.filter((file) => !dropped.includes(file));
      }
      for (const { ref } of queued) {
        if (signal.aborted || !sync.leader) return { reupload: false };
        try {
          const outcome = await uploadOne(ref.blobID, spaceID, signal);
          switch (outcome.kind) {
            case "uploaded":
              break;
            case "refused":
              // Too large, or over the space's quota: retrying cannot help until files are deleted or sync restarts.
              refused.add(ref.blobID);
              errors.set(ref.blobID, new FileRefusedError(ref.blobID, outcome.reason));
              changed(ref.blobID);
              break;
            default:
              return absurd(outcome);
          }
        } catch (error) {
          if (signal.aborted) return { reupload: false };
          failed.add(ref.blobID);
          errors.set(ref.blobID, error);
          changed(ref.blobID);
        }
      }
    } while (takeRerun());
    // Collect only once caught up, when every record this device can see is applied, even
    // when uploads fail: collecting may be what frees the quota they need.
    const collected =
      sync.status.kind === "idle" ? await collect(spaceID, signal) : { reupload: false };
    if (failed.size) throw new Error("Some files did not upload");
    return collected;
  }

  /** Queues a run, or a re-run once the current one ends, while this tab leads and no retry waits. */
  function kick(): void {
    if (uploader.kind === "detached" || uploader.kind === "waiting-retry") return;
    if (!uploader.attachment.sync.leader) return;
    if (uploader.kind === "running") {
      uploader = { ...uploader, rerun: true };
      return;
    }
    startRun(uploader.attachment, 0);
  }

  function startRun(attachment: Attachment, failures: number): void {
    const { spaceID, sync } = attachment;
    const controller = new AbortController();
    uploader = { kind: "running", attachment, failures, controller, rerun: false };
    // Only this run's own state: a halted run may still be settling beside a newer one.
    const takeRerun = () => {
      if (uploader.kind !== "running" || uploader.controller !== controller || !uploader.rerun)
        return false;
      uploader = { ...uploader, rerun: false };
      return true;
    };
    // A halted run settles at once, even if a request it awaits never does, so closing never waits on the network.
    const done = abortable(
      () => drain(spaceID, sync, controller.signal, takeRerun),
      controller.signal,
    ).then(
      ({ reupload }) => endRun(controller, { kind: "drained", reupload }),
      (error: unknown) => endRun(controller, { kind: "failed", error }),
    );
    settling.add(done);
    void done.finally(() => settling.delete(done));
  }

  /** Moves on once a run ends by itself; the end of a halted run changes nothing, as halting already moved on. */
  function endRun(controller: AbortController, outcome: RunOutcome): void {
    if (uploader.kind !== "running" || uploader.controller !== controller) return;
    const { attachment, failures, rerun } = uploader;
    switch (outcome.kind) {
      case "drained":
        uploader = { kind: "idle", attachment };
        if (rerun || outcome.reupload) kick();
        return;
      case "failed": {
        // Files queued during a failed run wait for its retry.
        if (failures === 0) console.warn("File uploads failed; will retry", outcome.error);
        const delayMs = retryDelayMs(failures, {
          baseMs: RETRY_DELAY_MS,
          maxMs: MAX_RETRY_DELAY_MS,
        });
        const timer = setTimeout(retry, delayMs);
        uploader = { kind: "waiting-retry", attachment, failures: failures + 1, timer };
        return;
      }
      default:
        return absurd(outcome);
    }
  }

  function retry(): void {
    if (uploader.kind !== "waiting-retry") return;
    const { attachment, failures } = uploader;
    uploader = { kind: "idle", attachment };
    if (attachment.sync.leader) startRun(attachment, failures);
  }

  /** Stops uploading now, such as when this tab stops leading; the next leader resumes from the saved parts. */
  function halt(): void {
    if (uploader.kind === "detached" || uploader.kind === "idle") return;
    const stopped = uploader;
    uploader = { kind: "idle", attachment: stopped.attachment };
    switch (stopped.kind) {
      case "running":
        stopped.controller.abort();
        return;
      case "waiting-retry":
        clearTimeout(stopped.timer);
        return;
      default:
        return absurd(stopped);
    }
  }

  /** Uploads and collects while `sync` leads, starting now and whenever its status changes. */
  function attach(spaceID: SpaceID, sync: FileSync): void {
    detach();
    // A relay that stores no files would refuse every run, retrying forever.
    if (!transport) return;
    refused.clear();
    const unsubscribe = sync.subscribe(() => {
      if (!sync.leader) halt();
      else kick();
    });
    uploader = { kind: "idle", attachment: { spaceID, sync, unsubscribe } };
    kick();
  }

  function detach(): void {
    halt();
    if (uploader.kind === "detached") return;
    uploader.attachment.unsubscribe();
    uploader = { kind: "detached" };
  }

  return {
    files,
    attach,
    detach,
    /** Whether a file on this device still waits to reach the relay. */
    async hasPendingUploads(): Promise<boolean> {
      return (await store.list()).some((file) => file.upload);
    },
    async close(): Promise<void> {
      detach();
      await Promise.all(settling);
      channel?.close();
      await store.close();
    },
  };
}
