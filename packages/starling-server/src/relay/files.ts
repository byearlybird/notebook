import type { SpaceObject } from "./space";
import { failure, invalid, readBody } from "../routes/serve";
import type { Route } from "../routes/serve";
import { syncQuery } from "./http";
import type { RelayContext } from "../routes/context";
import {
  MAX_BLOB_PAGE,
  MAX_PART_BYTES,
  PART_BYTES,
  parsePartNumber,
  parseParts,
  parseReservation,
} from "@byearlybird/starling-protocol/files";
import type { BlobPage, Reservation, UploadedPart } from "@byearlybird/starling-protocol/files";
import { parseBlobID } from "@byearlybird/starling-protocol/ids";
import type { BlobID, SpaceID } from "@byearlybird/starling-protocol/ids";
import { absurd, Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

// Encrypted files: each blob of ciphertext is an object in the app's R2 bucket,
// at `<spaceID>/<blobID>`, and a row in its space's object, which keeps the
// space's quota and lists its blobs. Clients encrypt before uploading and
// decrypt after downloading, so the relay never sees a file's contents, name or
// type; it sees blob sizes and when they move. The same access rule as sync
// applies: an account reaches only its personal space's blobs.

export type FilesOptions<Env> = {
  /** The bucket that holds every space's blobs. */
  bucket: (env: Env) => R2Bucket;
  /** The largest blob, in bytes of ciphertext. Defaults to 1 GiB. */
  maxBlobBytes?: number;
  /** The most a space's blobs may total, in bytes of ciphertext, counting uploads in progress. Defaults to 10 GiB. */
  quotaBytes?: number;
};
export type FilesContext = { bucket: R2Bucket; maxBlobBytes: number; quotaBytes: number };

/** Each space's blobs may total 10 GiB, and one may be 1 GiB, unless the app says otherwise. */
const DEFAULT_QUOTA_BYTES = 10 * 2 ** 30;
const DEFAULT_MAX_BLOB_BYTES = 2 ** 30;

/** The files options for a request's `env`, with their defaults filled in. */
export function filesContext<Env>(options: FilesOptions<Env>, env: Env): FilesContext {
  return {
    bucket: options.bucket(env),
    maxBlobBytes: options.maxBlobBytes ?? DEFAULT_MAX_BLOB_BYTES,
    quotaBytes: options.quotaBytes ?? DEFAULT_QUOTA_BYTES,
  };
}

const objectKey = (spaceID: SpaceID, blobID: BlobID) => `${spaceID}/${blobID}`;

/** Aborting, not just forgetting, an upload removes its parts, which the quota does not count. */
async function abortUpload(
  bucket: R2Bucket,
  space: DurableObjectStub<SpaceObject>,
  key: string,
  blobID: BlobID,
  uploadID: string,
): Promise<void> {
  await abortForgotten(bucket, key, uploadID);
  await space.endUpload(blobID, uploadID);
}

/**
 * Aborts a multipart upload its blob no longer records, such as one another
 * request started while the blob was put in one request or deleted.
 */
async function abortForgotten(bucket: R2Bucket, key: string, uploadID: string): Promise<void> {
  // Best-effort: the bucket aborts uploads left incomplete after a week regardless.
  try {
    await bucket.resumeMultipartUpload(key, uploadID).abort();
  } catch (error) {
    console.warn(`Could not abort the upload of ${key}`, error);
  }
}

/**
 * Records a blob as uploaded, deleting the object if the blob was deleted
 * meanwhile or reserved again with another size, and aborts any other
 * multipart upload that completing it forgot.
 */
async function complete(
  files: FilesContext,
  space: DurableObjectStub<SpaceObject>,
  key: string,
  blobID: BlobID,
  size: number,
  completedUpload: string | null,
): Promise<void> {
  const completed = await space.completeBlob(blobID, size);
  switch (completed.kind) {
    case "missing":
      await files.bucket.delete(key);
      return;
    case "completed":
      if (completed.forgotUpload !== null && completed.forgotUpload !== completedUpload)
        await abortForgotten(files.bucket, key, completed.forgotUpload);
      return;
    default:
      return absurd(completed);
  }
}

type BlobRequest = {
  files: FilesContext;
  spaceID: SpaceID;
  params: URLSearchParams;
  space: DurableObjectStub<SpaceObject>;
};

/** Checks access the way sync does, then hands the handler the space's bucket and object. */
function scoped(
  handler: (context: RelayContext, request: BlobRequest) => Promise<Response | object>,
) {
  return async (context: RelayContext) => {
    if (!context.files) return failure(404, "This relay does not store files");
    const query = await syncQuery(context);
    if (query instanceof Response) return query;
    const { spaceID, params, space } = query;
    return handler(context, { files: context.files, spaceID, params, space });
  };
}

/** Like `scoped`, once the path's `id` parses as a blob ID. */
function forBlob(
  id: string,
  handler: (
    context: RelayContext,
    request: BlobRequest,
    blobID: BlobID,
  ) => Promise<Response | object>,
) {
  return scoped(async (context, request) => {
    const blobID = parseBlobID(id);
    return blobID.ok ? handler(context, request, blobID.value) : invalid(blobID.error);
  });
}

/** An upload's body and its declared length, which uploads need: the bucket accepts only streams of known length. */
function uploadBody(
  request: Request,
): Result<{ body: ReadableStream; length: number }, ParseError> {
  const header = request.headers.get("content-length");
  const length = header !== null && /^\d{1,15}$/.test(header) ? Number(header) : NaN;
  if (!(length >= 1)) return Err({ kind: "invalid", label: "Content-Length: uploads need one" });
  if (length > MAX_PART_BYTES)
    return Err({
      kind: "too-large",
      label: "an upload request",
      max: MAX_PART_BYTES,
      unit: "bytes; upload larger blobs in parts",
    });
  if (!request.body) return Err({ kind: "invalid", label: "upload: it has no body" });
  return Ok({ body: request.body, length });
}

/** Where the bytes of a ranged read start in a blob of `size` bytes, and how many there are. */
function rangeOf(range: R2Range, size: number): { offset: number; length: number } {
  // workerd sets every key, leaving those that do not apply undefined, so `in` alone does not tell the shapes apart.
  const suffix = "suffix" in range ? range.suffix : undefined;
  if (suffix !== undefined) {
    const offset = Math.max(0, size - suffix);
    return { offset, length: size - offset };
  }
  const offset = ("offset" in range ? range.offset : undefined) ?? 0;
  const length = ("length" in range ? range.length : undefined) ?? size - offset;
  return { offset, length };
}

/** Reads a stored blob, or the byte range the request asks for. */
async function download(
  { request }: RelayContext,
  { files, spaceID }: BlobRequest,
  blobID: BlobID,
): Promise<Response> {
  const key = objectKey(spaceID, blobID);
  const headers = new Headers({
    "cache-control": "private, max-age=31536000, immutable",
    "accept-ranges": "bytes",
  });
  if (request.method === "HEAD") {
    const object = await files.bucket.head(key);
    if (!object) return failure(404, "No such blob");
    headers.set("content-length", String(object.size));
    headers.set("etag", object.httpEtag);
    return new Response(null, { headers });
  }
  const ranged = request.headers.has("range");
  const object = await files.bucket.get(key, ranged ? { range: request.headers } : {});
  if (!object) return failure(404, "No such blob");
  headers.set("etag", object.httpEtag);
  if (!ranged || !object.range) {
    headers.set("content-length", String(object.size));
    return new Response(object.body, { headers });
  }
  const { offset, length } = rangeOf(object.range, object.size);
  headers.set("content-length", String(length));
  headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
  return new Response(object.body, { status: 206, headers });
}

/** The space's blobs, a page at a time, for clients to find those no record names. */
async function listBlobs(
  _context: RelayContext,
  { space, params }: BlobRequest,
): Promise<Response | BlobPage> {
  const after = params.get("after");
  if (after === null) return space.listBlobs({ after: null, limit: MAX_BLOB_PAGE });
  const blobID = parseBlobID(after);
  if (!blobID.ok) return invalid(blobID.error);
  return space.listBlobs({ after: blobID.value, limit: MAX_BLOB_PAGE });
}

/** Reserves room for a blob. One uploading in parts gets its multipart upload, the same one each time it reserves again. */
async function reserveBlob(
  { request }: RelayContext,
  { files, spaceID, space }: BlobRequest,
  blobID: BlobID,
): Promise<Response | Reservation> {
  const body = await readBody(request);
  if (!body.ok) return invalid(body.error);
  const reservation = parseReservation(body.value);
  if (!reservation.ok) return invalid(reservation.error);
  const { size, multipart } = reservation.value;
  const reserved = await space.reserveBlob({
    blobID,
    size,
    maxBlobBytes: files.maxBlobBytes,
    quotaBytes: files.quotaBytes,
  });
  switch (reserved.kind) {
    case "complete":
      return { kind: "complete" };
    case "conflict":
      return failure(409, "That blob was reserved with another size");
    case "too-large":
      return failure(413, `A file can be at most ${reserved.limit} bytes once encrypted`);
    case "over-quota":
      return failure(413, `This would take your files past their limit of ${reserved.quota} bytes`);
    case "reserved":
      if (!multipart) return { kind: "reserved" };
      return startMultipartUpload(files, space, objectKey(spaceID, blobID), blobID);
    case "multipart":
      if (!multipart) return { kind: "reserved" };
      return { kind: "multipart", uploadID: reserved.uploadID };
    default:
      return absurd(reserved);
  }
}

/** Starts a reserved blob's multipart upload, unless another request recorded one first. */
async function startMultipartUpload(
  files: FilesContext,
  space: DurableObjectStub<SpaceObject>,
  key: string,
  blobID: BlobID,
): Promise<Response | Reservation> {
  const started = await files.bucket.createMultipartUpload(key);
  const uploadID = await space.startUpload(blobID, started.uploadId);
  // Another request recorded an upload first; this one is not needed. Aborting it is
  // best-effort, since the bucket aborts uploads left incomplete after a week regardless.
  if (uploadID !== started.uploadId) {
    try {
      await started.abort();
    } catch (error) {
      console.warn(`Could not abort a spare upload of ${key}`, error);
    }
  }
  if (!uploadID) return failure(409, "That blob is not being uploaded");
  return { kind: "multipart", uploadID };
}

/** Uploads a reserved blob in one request. */
async function putBlob(
  { request }: RelayContext,
  { files, spaceID, space }: BlobRequest,
  blobID: BlobID,
): Promise<Response | object> {
  const upload = uploadBody(request);
  if (!upload.ok) return invalid(upload.error);
  const { body, length } = upload.value;
  const reserved = await space.blob(blobID);
  if (!reserved) return failure(409, "Reserve the blob first");
  if (reserved.kind === "complete") return {};
  if (reserved.size !== length)
    return failure(400, `${reserved.size} bytes were reserved for that blob`);
  const key = objectKey(spaceID, blobID);
  // Completing forgets the blob's multipart upload, so its parts are aborted first rather than left outside the quota.
  if (reserved.kind === "multipart")
    await abortUpload(files.bucket, space, key, blobID, reserved.uploadID);
  await files.bucket.put(key, body);
  // A multipart upload started while the body arrived is aborted too.
  await complete(files, space, key, blobID, length, null);
  return {};
}

/** Uploads part `partNumber` of the blob's multipart upload. */
async function uploadPart(
  { request }: RelayContext,
  { files, spaceID, params, space }: BlobRequest,
  blobID: BlobID,
  partNumber: string,
): Promise<Response | UploadedPart> {
  const parsedNumber = parsePartNumber(partNumber);
  if (!parsedNumber.ok) return invalid(parsedNumber.error);
  const number = parsedNumber.value;
  const upload = uploadBody(request);
  if (!upload.ok) return invalid(upload.error);
  const { body, length } = upload.value;
  const reserved = await space.blob(blobID);
  const uploadID = params.get("upload");
  // An upload the bucket aborted, or one already completed, is gone; the client reserves again.
  if (reserved?.kind !== "multipart" || reserved.uploadID !== uploadID)
    return failure(404, "No such upload");
  // Each part number has one size, so however often parts are sent, they hold at most the reserved bytes.
  const partCount = Math.ceil(reserved.size / PART_BYTES);
  if (number > partCount) return failure(400, `That blob has ${partCount} parts`);
  const partBytes = number < partCount ? PART_BYTES : reserved.size - (partCount - 1) * PART_BYTES;
  if (length !== partBytes)
    return failure(400, `Part ${number} of that blob must be ${partBytes} bytes`);
  const key = objectKey(spaceID, blobID);
  try {
    const uploaded = await files.bucket
      .resumeMultipartUpload(key, uploadID)
      .uploadPart(number, body);
    return { partNumber: uploaded.partNumber, etag: uploaded.etag };
  } catch (error) {
    console.warn("A part upload failed", error);
    await abortUpload(files.bucket, space, key, blobID, uploadID);
    return failure(404, "No such upload");
  }
}

/** Finishes the blob's multipart upload. A blob of another size than reserved is deleted. */
async function completeUpload(
  { request }: RelayContext,
  { files, spaceID, params, space }: BlobRequest,
  blobID: BlobID,
): Promise<Response | object> {
  const body = await readBody(request);
  if (!body.ok) return invalid(body.error);
  const parsedParts = parseParts(body.value.parts);
  if (!parsedParts.ok) return invalid(parsedParts.error);
  const uploadedParts = parsedParts.value;
  const reserved = await space.blob(blobID);
  if (reserved?.kind === "complete") return {};
  const uploadID = params.get("upload");
  if (reserved?.kind !== "multipart" || reserved.uploadID !== uploadID)
    return failure(404, "No such upload");
  const key = objectKey(spaceID, blobID);
  let object: R2Object;
  try {
    object = await files.bucket.resumeMultipartUpload(key, uploadID).complete(uploadedParts);
  } catch (error) {
    console.warn("Completing an upload failed", error);
    await abortUpload(files.bucket, space, key, blobID, uploadID);
    return failure(404, "No such upload, or a part is missing");
  }
  if (object.size !== reserved.size) {
    await files.bucket.delete(key);
    await space.endUpload(blobID, uploadID);
    return failure(400, `The upload holds ${object.size} bytes; ${reserved.size} were reserved`);
  }
  await complete(files, space, key, blobID, reserved.size, uploadID);
  return {};
}

async function deleteBlob(
  _context: RelayContext,
  { files, spaceID, space }: BlobRequest,
  blobID: BlobID,
): Promise<object> {
  const key = objectKey(spaceID, blobID);
  const reserved = await space.blob(blobID);
  if (reserved?.kind === "multipart")
    await abortUpload(files.bucket, space, key, blobID, reserved.uploadID);
  // One started since is forgotten with the blob, so it is aborted too.
  const forgotUpload = await space.deleteBlob(blobID);
  if (forgotUpload !== null) await abortForgotten(files.bucket, key, forgotUpload);
  // Forgotten before its object is deleted: a put still in flight lands either
  // before this delete, which removes it, or after, when completing finds the
  // blob missing and deletes it itself.
  await files.bucket.delete(key);
  return {};
}

/**
 * A path under `blobs/`. Its IDs stay strings until a handler parses them,
 * after checking access, so a signed-out request is refused as one first.
 */
type BlobPath =
  | { readonly kind: "list" }
  | { readonly kind: "blob"; readonly id: string }
  | { readonly kind: "part"; readonly id: string; readonly partNumber: string }
  | { readonly kind: "complete"; readonly id: string };

function parseBlobPath(name: string): BlobPath | undefined {
  if (name === "blobs") return { kind: "list" };
  const match = /^blobs\/([^/]+)(?:\/parts\/([^/]+)|\/(complete))?$/.exec(name);
  const [, id, partNumber, complete] = match ?? [];
  if (id === undefined) return undefined;
  if (partNumber !== undefined) return { kind: "part", id, partNumber };
  if (complete !== undefined) return { kind: "complete", id };
  return { kind: "blob", id };
}

/** The routes under `blobs/`, or undefined for a path that is not one of them. */
export function blobRoute(name: string): Route<RelayContext> | undefined {
  const path = parseBlobPath(name);
  if (!path) return undefined;
  switch (path.kind) {
    case "list":
      return { GET: scoped(listBlobs) };
    case "part": {
      const { id, partNumber } = path;
      return {
        PUT: forBlob(id, (context, request, blobID) =>
          uploadPart(context, request, blobID, partNumber),
        ),
      };
    }
    case "complete":
      return { POST: forBlob(path.id, completeUpload) };
    case "blob":
      return {
        POST: forBlob(path.id, reserveBlob),
        PUT: forBlob(path.id, putBlob),
        GET: forBlob(path.id, download),
        HEAD: forBlob(path.id, download),
        DELETE: forBlob(path.id, deleteBlob),
      };
    default:
      return absurd(path);
  }
}

/**
 * Deletes every blob of a space from the bucket, such as alongside `destroy()`
 * on its object when the key that encrypted it is replaced. Multipart uploads
 * in progress are left for the bucket to abort.
 */
export async function deleteSpaceBlobs(bucket: R2Bucket, spaceID: SpaceID): Promise<void> {
  const prefix = `${spaceID}/`;
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ prefix, cursor, limit: 1000 });
    if (listed.objects.length) await bucket.delete(listed.objects.map(({ key }) => key));
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
}
