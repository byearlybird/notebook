import { absurd, Err, Ok, type Result } from "./result";

// Values that have passed a check, and that share a primitive type with values
// they must never be swapped for, carry a type-only brand (docs/decisions/code-conventions.md).
// Each brand is created here, by the function that checks it or makes a new
// one, and nowhere else. Brands cost nothing at runtime: values stay plain
// strings and numbers in storage, JSON and RPC.

declare const brand: unique symbol;
export type Branded<T, N extends string> = T & { readonly [brand]: N };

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

/** Why a value from outside failed to parse. `label` names the value, in lower case. */
export type ParseError =
  | { readonly kind: "invalid"; readonly label: string }
  | { readonly kind: "too-small"; readonly label: string; readonly min: number }
  | {
      readonly kind: "out-of-range";
      readonly label: string;
      readonly min: number;
      readonly max: number;
    }
  | {
      readonly kind: "too-large";
      readonly label: string;
      readonly max: number;
      readonly unit: string;
    }
  | { readonly kind: "out-of-order"; readonly label: string }
  | { readonly kind: "unencrypted" };

const capitalized = (label: string) => label[0]!.toUpperCase() + label.slice(1);

/** A parse error as a sentence, for a response body or an exception. */
export function describeParseError(error: ParseError): string {
  switch (error.kind) {
    case "invalid":
      return `Invalid ${error.label}`;
    case "too-small":
      return `${capitalized(error.label)} must be a safe integer of at least ${error.min}`;
    case "out-of-range":
      return `${capitalized(error.label)} must be from ${error.min} to ${error.max}`;
    case "too-large":
      return `${capitalized(error.label)} can be at most ${error.max} ${error.unit}`;
    case "out-of-order":
      return `${capitalized(error.label)} must increase`;
    case "unencrypted":
      return "Invalid key ID: payloads must be encrypted";
    default:
      return absurd(error);
  }
}

/**
 * The value of an Ok. For an Err, throws a TypeError that starts with `what`,
 * for input no caller can handle, such as a response from a broken relay.
 */
export function orThrow<T>(result: Result<T, ParseError>, what: string): T {
  if (!result.ok) throw new TypeError(`${what}: ${describeParseError(result.error)}`);
  return result.value;
}

/** Whether a value is a safe integer of at least `min`. */
export const isCount = (value: unknown, min = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min;

/** A safe integer of at least `min`. */
export function parseCount(value: unknown, label: string, min = 0): Result<number, ParseError> {
  return isCount(value, min) ? Ok(value) : Err({ kind: "too-small", label, min });
}

const isID = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128;
const BASE64URL_ID = /^[A-Za-z0-9_-]{22}$/;

export function parseSpaceID(value: unknown): Result<SpaceID, ParseError> {
  return isID(value) ? Ok(value as SpaceID) : Err({ kind: "invalid", label: "space ID" });
}

export function parseDeviceID(value: unknown): Result<DeviceID, ParseError> {
  return isID(value) ? Ok(value as DeviceID) : Err({ kind: "invalid", label: "device ID" });
}

/** A key ID: base64url, as `newKeyID` makes them, of at most 64 characters. */
export function parseKeyID(value: unknown): Result<KeyID, ParseError> {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value)
    ? Ok(value as KeyID)
    : Err({ kind: "invalid", label: "key ID" });
}

export function parseJobID(value: unknown): Result<JobID, ParseError> {
  return isID(value) ? Ok(value as JobID) : Err({ kind: "invalid", label: "job ID" });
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

function randomBase64url(bytes: number): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export const newSpaceID = (): SpaceID => crypto.randomUUID() as SpaceID;
export const newDeviceID = (): DeviceID => crypto.randomUUID() as DeviceID;
export const newJobID = (): JobID => crypto.randomUUID() as JobID;
export const newKeyID = (): KeyID => randomBase64url(16) as KeyID;
export const newBlobID = (): BlobID => randomBase64url(16) as BlobID;
