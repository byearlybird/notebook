import { Err, isCount, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import {
  fromBase64url,
  newKeyID,
  parseKeyID,
  toBase64url,
} from "@byearlybird/starling-protocol/ids";
import type { KeyID } from "@byearlybird/starling-protocol/ids";

// The account's key (docs/decisions/encryption.md). Each account has one secret, which seals
// everything an app syncs before it leaves the device. The server stores it only wrapped by a
// key derived from the user's passphrase, in a key bundle it cannot open.
// Everything here is WebCrypto, so it runs the same in browsers and Node.

/** The shortest passphrase that can wrap an account key. Anyone with the key bundle can guess offline, so length is the defense. */
const MIN_PASSPHRASE_LENGTH = 12;
/** PBKDF2-HMAC-SHA256 iterations for new bundles, OWASP's recommendation. Bundles record theirs, so it can rise later. */
export const PBKDF2_ITERATIONS = 600_000;
const MAX_ITERATIONS = 10_000_000;
const IV_BYTES = 12;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/**
 * An unlocked account key. `secret` is an HKDF key that can only derive keys, never be read
 * out, so it can be stored on a device. It is what StarlingDB takes as its `secret`
 * (docs/decisions/plates-starlingdb.md), and it derives its own keys under its own `info`.
 */
export type AccountKey = {
  keyID: KeyID;
  secret: CryptoKey;
};

/**
 * An account key wrapped with a key derived from a passphrase, which the server
 * stores and sends back. It reveals nothing without the passphrase.
 */
export type KeyBundle = {
  version: 1;
  keyID: KeyID;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  iv: string;
  wrappedKey: string;
};

/** The passphrase does not unwrap the bundle. */
export class WrongPassphraseError extends Error {
  constructor() {
    super("That passphrase is wrong");
    this.name = "WrongPassphraseError";
  }
}

const utf8 = new TextEncoder();

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/**
 * Why a passphrase can't wrap an account key, as a sentence to show, or null
 * when it can. Counts code points, so a character outside the BMP counts once.
 */
export function passphraseProblem(passphrase: string): string | null {
  // oxlint-disable-next-line typescript/no-misused-spread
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

/** The raw account key, briefly, for re-wrapping it. Rejects with WrongPassphraseError. */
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

/**
 * Makes a new account key and wraps it with `passphrase` for `userID`. Returns
 * the unlocked key for this device and the bundle for the server. Throws a
 * RangeError for a passphrase shorter than MIN_PASSPHRASE_LENGTH.
 */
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

/** Unwraps the account key in `bundle` as a non-extractable key. Rejects with WrongPassphraseError. */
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

/**
 * Wraps the same account key with a new passphrase, so nothing it encrypted
 * changes. Rejects with WrongPassphraseError when `currentPassphrase` is wrong.
 */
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

const isBase64url = (value: unknown, maxLength = 256): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maxLength &&
  /^[A-Za-z0-9_-]+$/.test(value);

export function parseKeyBundle(value: unknown): Result<KeyBundle, ParseError> {
  const invalid: Result<never, ParseError> = Err({ kind: "invalid", label: "key bundle" });
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !isBase64url(value.keyID, 64) ||
    !isBase64url(value.iv) ||
    !isBase64url(value.wrappedKey) ||
    !isRecord(value.kdf)
  ) {
    return invalid;
  }
  const keyID = parseKeyID(value.keyID);
  if (!keyID.ok) return invalid;
  const { name, hash, iterations, salt } = value.kdf;
  if (
    name !== "PBKDF2" ||
    hash !== "SHA-256" ||
    !isCount(iterations, 1) ||
    iterations > MAX_ITERATIONS ||
    !isBase64url(salt)
  ) {
    return invalid;
  }
  return Ok({
    version: 1,
    keyID: keyID.value,
    kdf: { name, hash, iterations, salt },
    iv: value.iv,
    wrappedKey: value.wrappedKey,
  });
}
