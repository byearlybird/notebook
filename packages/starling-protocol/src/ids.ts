import { Err, isCount, Ok, parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

// Each Starling brand (docs/decisions/code-conventions.md) is created here, by
// the function that checks it or makes a new one, and nowhere else.

/** A space: one sync log. */
export type SpaceID = Branded<string, "SpaceID">;
/** A device, or a database on one, that pushes to a space's log. */
export type DeviceID = Branded<string, "DeviceID">;
/** The account key that encrypts a payload. */
export type KeyID = Branded<string, "KeyID">;
/** An encrypted file's blob at the relay: 128 random bits in base64url. */
export type BlobID = Branded<string, "BlobID">;
/** A compaction job. */
export type JobID = Branded<string, "JobID">;
/** A position in a space's log: 0 before its first entry, then each entry's sequence number. */
export type Seq = Branded<number, "Seq">;
/** One of a device's transactions, numbered from 1 in the order it made them. */
export type MutationID = Branded<number, "MutationID">;
/** A schema compatibility epoch, from 1. */
export type Epoch = Branded<number, "Epoch">;
/** An envelope's payload: ciphertext of bounded size, which the relay stores but cannot read. */
export type Ciphertext = Branded<string, "Ciphertext">;

const BASE64URL_ID = /^[A-Za-z0-9_-]{22}$/;

export function parseSpaceID(value: unknown): Result<SpaceID, ParseError> {
  return parseID<SpaceID>(value, "space ID");
}

export function parseDeviceID(value: unknown): Result<DeviceID, ParseError> {
  return parseID<DeviceID>(value, "device ID");
}

/** A key ID: base64url, as `newKeyID` makes them, of at most 64 characters. */
export function parseKeyID(value: unknown): Result<KeyID, ParseError> {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value)
    ? Ok(value as KeyID)
    : Err({ kind: "invalid", label: "key ID" });
}

export function parseJobID(value: unknown): Result<JobID, ParseError> {
  return parseID<JobID>(value, "job ID");
}

/** Whether a value is a blob ID: 128 random bits in base64url. */
export const isBlobID = (value: unknown): value is BlobID =>
  typeof value === "string" && BASE64URL_ID.test(value);

export function parseBlobID(value: unknown): Result<BlobID, ParseError> {
  return isBlobID(value) ? Ok(value) : Err({ kind: "invalid", label: "blob ID" });
}

export function parseSeq(value: unknown, label = "cursor"): Result<Seq, ParseError> {
  return isCount(value, 0) ? Ok(value as Seq) : Err({ kind: "too-small", label, min: 0 });
}

export function parseMutationID(value: unknown): Result<MutationID, ParseError> {
  return isCount(value, 1)
    ? Ok(value as MutationID)
    : Err({ kind: "too-small", label: "mutation ID", min: 1 });
}

export function parseEpoch(value: unknown): Result<Epoch, ParseError> {
  return isCount(value, 1)
    ? Ok(value as Epoch)
    : Err({ kind: "too-small", label: "epoch", min: 1 });
}

/**
 * The largest payload, one client transaction, in UTF-8 bytes. A log row in
 * Durable Object SQLite holds at most 2 MB, and one entry must download within a
 * sync attempt's deadline on a slow connection.
 */
export const MAX_PAYLOAD_BYTES = 1 << 20;
const utf8 = new TextEncoder();

export function parseCiphertext(value: unknown): Result<Ciphertext, ParseError> {
  if (typeof value !== "string") return Err({ kind: "invalid", label: "payload" });
  // A string's UTF-8 form is at least as long as the string, so the length check skips encoding most oversized payloads.
  if (value.length > MAX_PAYLOAD_BYTES || utf8.encode(value).byteLength > MAX_PAYLOAD_BYTES) {
    return Err({ kind: "too-large", label: "a payload", max: MAX_PAYLOAD_BYTES, unit: "bytes" });
  }
  return Ok(value as Ciphertext);
}

/** The start of every log, before its first entry. */
export const LOG_START = 0 as Seq;
/** The epoch of a log that has no entries yet. */
export const FIRST_EPOCH = 1 as Epoch;
/** A device's first mutation ID. */
export const FIRST_MUTATION_ID = 1 as MutationID;

export const nextSeq = (seq: Seq): Seq => (seq + 1) as Seq;
export const nextMutationID = (mutationID: MutationID): MutationID =>
  (mutationID + 1) as MutationID;

/** Bytes as unpadded base64url, the encoding of key IDs, blob IDs and ciphertext. */
export function toBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The bytes of unpadded base64url; throws for any other text. */
export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new TypeError("Invalid base64url");
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const randomBase64url = (bytes: number): string =>
  toBase64url(crypto.getRandomValues(new Uint8Array(bytes)));

export const newSpaceID = (): SpaceID => crypto.randomUUID() as SpaceID;
export const newDeviceID = (): DeviceID => crypto.randomUUID() as DeviceID;
export const newJobID = (): JobID => crypto.randomUUID() as JobID;
export const newKeyID = (): KeyID => randomBase64url(16) as KeyID;
export const newBlobID = (): BlobID => randomBase64url(16) as BlobID;
