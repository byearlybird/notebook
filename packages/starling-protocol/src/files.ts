import { Err, isCount, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { isBlobID } from "./ids";
import type { BlobID } from "./ids";

// What crosses between clients and a relay for files. A file's bytes are
// encrypted on the client, so the relay stores a blob of ciphertext it cannot
// read, named by a random blob ID; it knows only each blob's size and when it
// was reserved. Records name blobs by ID, inside payloads the relay cannot read.

/** The largest request body a part upload, or a blob uploaded in one request, may have: well under Workers' 100 MB limit on request bodies. */
export const MAX_PART_BYTES = 64 << 20;
/**
 * The size of every part of a multipart upload except the last, which holds
 * the rest, so a blob's parts can never total more than its reservation. It is
 * above R2's 5 MiB smallest part, and is 128 sealed chunks of the client's
 * default 64 KiB, the parts it sent before this was fixed, so uploads in
 * progress carry on.
 */
export const PART_BYTES = 128 * ((64 << 10) + 16);
/** R2's limit on the parts of one multipart upload. */
export const MAX_PARTS = 10_000;
/** The most blobs one listing returns. */
export const MAX_BLOB_PAGE = 1000;

/** A blob the relay stores: its size in bytes, when it was reserved, and whether its upload completed. */
export type StoredBlob = { blobID: BlobID; size: number; createdAt: number; complete: boolean };
/**
 * One page of a space's blobs in blob ID order; `cursor` continues it, and is
 * null after the last page. `now` is the relay's clock, which `createdAt` is
 * from, so clients judge a blob's age without trusting their own clock.
 */
export type BlobPage = { blobs: StoredBlob[]; cursor: BlobID | null; now: number };
/**
 * A reservation's answer: `complete` when the relay already stores the blob;
 * otherwise `reserved`, to upload it in one request, or `multipart`, to send
 * its parts to the multipart upload `uploadID`, the same one each time it is
 * reserved until that upload ends.
 */
export type Reservation =
  | { readonly kind: "complete" }
  | { readonly kind: "reserved" }
  | { readonly kind: "multipart"; readonly uploadID: string };
/** A part of a multipart upload, as the relay acknowledged it. */
export type UploadedPart = { partNumber: number; etag: string };

/** Parses a client's reservation: the blob's size, at least one byte, and whether it uploads in parts. */
export function parseReservation(
  value: unknown,
): Result<{ size: number; multipart: boolean }, ParseError> {
  if (
    !isRecord(value) ||
    !isCount(value.size) ||
    value.size < 1 ||
    typeof value.multipart !== "boolean"
  )
    return Err({ kind: "invalid", label: "blob reservation" });
  return Ok({ size: value.size, multipart: value.multipart });
}

export function parsePartNumber(value: unknown): Result<number, ParseError> {
  const number = typeof value === "string" && /^\d{1,5}$/.test(value) ? Number(value) : NaN;
  return number >= 1 && number <= MAX_PARTS
    ? Ok(number)
    : Err({ kind: "out-of-range", label: "a part number", min: 1, max: MAX_PARTS });
}

const isEtag = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 1024;
const isPart = (value: unknown): value is UploadedPart =>
  isRecord(value) &&
  isCount(value.partNumber, 1) &&
  value.partNumber <= MAX_PARTS &&
  isEtag(value.etag);

/** Parses the parts a client completes an upload with, in increasing order. */
export function parseParts(value: unknown): Result<UploadedPart[], ParseError> {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_PARTS || !value.every(isPart))
    return Err({ kind: "invalid", label: "upload parts" });
  const parts = value.map(({ partNumber, etag }) => ({ partNumber, etag }));
  for (let i = 1; i < parts.length; i++) {
    if (parts[i]!.partNumber <= parts[i - 1]!.partNumber)
      return Err({ kind: "out-of-order", label: "part numbers" });
  }
  return Ok(parts);
}

/** Parses the relay's answer to a reservation. */
export function parseReservationResponse(value: unknown): Result<Reservation, ParseError> {
  const invalid: Result<never, ParseError> = Err({
    kind: "invalid",
    label: "reservation response",
  });
  if (!isRecord(value)) return invalid;
  switch (value.kind) {
    case "complete":
      return Ok({ kind: "complete" });
    case "reserved":
      return Ok({ kind: "reserved" });
    case "multipart":
      if (typeof value.uploadID !== "string" || !value.uploadID) return invalid;
      return Ok({ kind: "multipart", uploadID: value.uploadID });
    default:
      return invalid;
  }
}

/** Parses the relay's answer to a part upload. */
export function parseUploadedPart(value: unknown): Result<UploadedPart, ParseError> {
  if (!isPart(value)) return Err({ kind: "invalid", label: "part upload response" });
  return Ok({ partNumber: value.partNumber, etag: value.etag });
}

/** Parses a page of a space's blobs from the relay. */
export function parseBlobPage(value: unknown): Result<BlobPage, ParseError> {
  const invalid: Result<never, ParseError> = Err({ kind: "invalid", label: "blob listing" });
  if (
    !isRecord(value) ||
    !Array.isArray(value.blobs) ||
    (value.cursor !== null && !isBlobID(value.cursor)) ||
    !isCount(value.now)
  )
    return invalid;
  const blobs: StoredBlob[] = [];
  for (const blob of value.blobs as unknown[]) {
    if (
      !isRecord(blob) ||
      !isBlobID(blob.blobID) ||
      !isCount(blob.size) ||
      !isCount(blob.createdAt) ||
      typeof blob.complete !== "boolean"
    )
      return invalid;
    blobs.push({
      blobID: blob.blobID,
      size: blob.size,
      createdAt: blob.createdAt,
      complete: blob.complete,
    });
  }
  return Ok({ blobs, cursor: value.cursor, now: value.now });
}
