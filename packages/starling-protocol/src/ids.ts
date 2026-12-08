import { Err, Ok, parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

// Each Starling brand (docs/decisions/code-conventions.md) is created here, by
// the function that checks it or makes a new one, and nowhere else.

/** A space: one account's synced records in one app. */
export type SpaceID = Branded<string, "SpaceID">;
/** An account key. */
export type KeyID = Branded<string, "KeyID">;

export function parseSpaceID(value: unknown): Result<SpaceID, ParseError> {
  return parseID<SpaceID>(value, "space ID");
}

/** A key ID: base64url, as `newKeyID` makes them, of at most 64 characters. */
export function parseKeyID(value: unknown): Result<KeyID, ParseError> {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value)
    ? Ok(value as KeyID)
    : Err({ kind: "invalid", label: "key ID" });
}

/** Bytes as unpadded base64url, the encoding of key IDs and key bundles. */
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

export const newSpaceID = (): SpaceID => crypto.randomUUID() as SpaceID;
export const newKeyID = (): KeyID =>
  toBase64url(crypto.getRandomValues(new Uint8Array(16))) as KeyID;
