import * as z from "zod/mini";

/** One account's synced records in one app. */
export type SpaceID = string;
export type KeyID = string;
/**
 * One of a space's databases, chosen by the app. Letters, digits, `-` and `_` only, so a space and
 * one of its databases name one Durable Object without clashing with another pair.
 */
export type DatabaseID = string;

export const KeyIDSchema = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,64}$/));
export const DatabaseIDSchema = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,64}$/));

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

export const newSpaceID = (): SpaceID => crypto.randomUUID();
export const newDatabaseID = (): DatabaseID => crypto.randomUUID();
export const newKeyID = (): KeyID => toBase64url(crypto.getRandomValues(new Uint8Array(16)));
