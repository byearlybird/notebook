import { Err, Ok, parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

/** One account's synced records in one app. */
export type SpaceID = Branded<string, "SpaceID">;
export type KeyID = Branded<string, "KeyID">;
/**
 * One of a space's databases, chosen by the app. Letters, digits, `-` and `_` only, so a space and
 * one of its databases name one Durable Object without clashing with another pair.
 */
export type DatabaseID = Branded<string, "DatabaseID">;

export function parseSpaceID(value: unknown): Result<SpaceID, ParseError> {
  return parseID<SpaceID>(value, "space ID");
}

export function parseKeyID(value: unknown): Result<KeyID, ParseError> {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value)
    ? Ok(value as KeyID)
    : Err({ kind: "invalid", label: "key ID" });
}

export function parseDatabaseID(value: unknown): Result<DatabaseID, ParseError> {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value)
    ? Ok(value as DatabaseID)
    : Err({ kind: "invalid", label: "database ID" });
}

export function toBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new TypeError("Invalid base64url");
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const newSpaceID = (): SpaceID => crypto.randomUUID() as SpaceID;
export const newDatabaseID = (): DatabaseID => crypto.randomUUID() as DatabaseID;
export const newKeyID = (): KeyID =>
  toBase64url(crypto.getRandomValues(new Uint8Array(16))) as KeyID;
