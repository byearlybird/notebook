import * as z from "zod/mini";
import { fromBase64url, KeyIDSchema, newKeyID, toBase64url } from "@studio/contract/ids";
import type { KeyID } from "@studio/contract/ids";

// The server stores the account's secret only wrapped by a key derived from the user's passphrase.

/** Anyone with the key bundle can guess offline, so length is the defense. */
const MIN_PASSPHRASE_LENGTH = 12;
/** OWASP's recommendation for PBKDF2-HMAC-SHA256. Bundles record theirs, so it can rise later. */
export const PBKDF2_ITERATIONS = 600_000;
const MAX_ITERATIONS = 10_000_000;
const IV_BYTES = 12;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/**
 * `secret` is an HKDF key that can only derive keys, never be read out, so it can be stored on a
 * device. `deriveFieldKey` makes the key that records are encrypted with.
 */
export type AccountKey = {
  keyID: KeyID;
  secret: CryptoKey;
};

const Base64urlSchema = z.string().check(z.maxLength(256), z.regex(/^[A-Za-z0-9_-]+$/));

export const KeyBundleSchema = z.object({
  version: z.literal(1),
  keyID: KeyIDSchema,
  kdf: z.object({
    name: z.literal("PBKDF2"),
    hash: z.literal("SHA-256"),
    // The server could otherwise ask for enough work to hang the device.
    iterations: z.int().check(z.minimum(1), z.maximum(MAX_ITERATIONS)),
    salt: Base64urlSchema,
  }),
  iv: Base64urlSchema,
  wrappedKey: Base64urlSchema,
});
export type KeyBundle = z.infer<typeof KeyBundleSchema>;

export class WrongPassphraseError extends Error {
  constructor() {
    super("That passphrase is wrong");
    this.name = "WrongPassphraseError";
  }
}

const utf8 = new TextEncoder();

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** Counts code points, so a character outside the BMP counts once. */
export function passphraseProblem(passphrase: string): string | null {
  // eslint-disable-next-line typescript/no-misused-spread
  if (typeof passphrase !== "string" || [...passphrase].length < MIN_PASSPHRASE_LENGTH) {
    return `A passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters`;
  }
  return null;
}

function checkPassphrase(passphrase: string): void {
  const problem = passphraseProblem(passphrase);
  if (problem) throw new RangeError(problem);
}

async function deriveKEK(passphrase: string, kdf: KeyBundle["kdf"]): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    utf8.encode(passphrase.normalize("NFC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: kdf.hash, iterations: kdf.iterations, salt: fromBase64url(kdf.salt) },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt", "unwrapKey"],
  );
}

/** Binds a wrapped key to its account and ID, so a bundle cannot be passed off as another account's or key's. */
const wrapAAD = (userID: string, keyID: KeyID) =>
  utf8.encode(JSON.stringify(["starling-account-key", userID, keyID]));

async function importAccountKey(keyID: KeyID, raw: Uint8Array<ArrayBuffer>): Promise<AccountKey> {
  const secret = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]);
  return { keyID, secret };
}

/** The 32 bytes an app encrypts its records' private fields with. */
export async function deriveFieldKey(secret: CryptoKey): Promise<Uint8Array> {
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: utf8.encode("starling-fields") },
    secret,
    // Only a way to 256 bits, as `secret` can't derive bits: Web Crypto never uses the key itself.
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt"],
  );
  return new Uint8Array(await crypto.subtle.exportKey("raw", key));
}

async function wrap(
  raw: Uint8Array<ArrayBuffer>,
  {
    keyID,
    passphrase,
    userID,
    iterations,
  }: { keyID: KeyID; passphrase: string; userID: string; iterations: number },
): Promise<KeyBundle> {
  const kdf = {
    name: "PBKDF2",
    hash: "SHA-256",
    iterations,
    salt: toBase64url(randomBytes(SALT_BYTES)),
  } as const;
  const kek = await deriveKEK(passphrase, kdf);
  const iv = randomBytes(IV_BYTES);
  const wrapped = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: wrapAAD(userID, keyID) },
    kek,
    raw,
  );
  return {
    version: 1,
    keyID,
    kdf,
    iv: toBase64url(iv),
    wrappedKey: toBase64url(new Uint8Array(wrapped)),
  };
}

async function unwrapRaw(
  bundle: KeyBundle,
  passphrase: string,
  userID: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const kek = await deriveKEK(passphrase, bundle.kdf);
  try {
    const raw = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64url(bundle.iv),
        additionalData: wrapAAD(userID, bundle.keyID),
      },
      kek,
      fromBase64url(bundle.wrappedKey),
    );
    return new Uint8Array(raw);
  } catch {
    throw new WrongPassphraseError();
  }
}

export async function createAccountKey(
  passphrase: string,
  userID: string,
  { iterations = PBKDF2_ITERATIONS }: { iterations?: number } = {},
): Promise<{ key: AccountKey; bundle: KeyBundle }> {
  checkPassphrase(passphrase);
  const raw = randomBytes(KEY_BYTES);
  const keyID = newKeyID();
  try {
    const bundle = await wrap(raw, { keyID, passphrase, userID, iterations });
    return { key: await importAccountKey(keyID, raw), bundle };
  } finally {
    raw.fill(0);
  }
}

export async function unlockAccountKey(
  bundle: KeyBundle,
  passphrase: string,
  userID: string,
): Promise<AccountKey> {
  const raw = await unwrapRaw(bundle, passphrase, userID);
  try {
    return await importAccountKey(bundle.keyID, raw);
  } finally {
    raw.fill(0);
  }
}

export async function changePassphrase(
  bundle: KeyBundle,
  {
    userID,
    currentPassphrase,
    newPassphrase,
    iterations = PBKDF2_ITERATIONS,
  }: { userID: string; currentPassphrase: string; newPassphrase: string; iterations?: number },
): Promise<KeyBundle> {
  checkPassphrase(newPassphrase);
  const raw = await unwrapRaw(bundle, currentPassphrase, userID);
  try {
    return await wrap(raw, {
      keyID: bundle.keyID,
      passphrase: newPassphrase,
      userID,
      iterations,
    });
  } finally {
    raw.fill(0);
  }
}
