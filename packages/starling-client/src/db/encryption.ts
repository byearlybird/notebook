import { describeParseError, Err, isCount, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import {
  fromBase64url,
  newKeyID,
  parseCiphertext,
  parseKeyID,
  toBase64url,
} from "@byearlybird/starling-protocol/ids";
import type {
  Ciphertext,
  DeviceID,
  Epoch,
  KeyID,
  MutationID,
  SpaceID,
} from "@byearlybird/starling-protocol/ids";

// End-to-end encryption. Each account has one account key, which encrypts every
// payload before it leaves the client. The server stores that key only wrapped
// by a key derived from the user's passphrase, in a key bundle it cannot open.
// Everything here is WebCrypto, so it runs the same in browsers, Node and workerd.

/** The payload format: AES-256-GCM, with its IV before the ciphertext, in base64url. Every payload is encrypted. */
export const ENCRYPTED_FORMAT = 1;
/**
 * Encrypted as `ENCRYPTED_FORMAT` is, for a transaction that holds increments. A client from
 * before increments would skip such a transaction as invalid, and so hold different data from
 * every other client; it stops at a format it doesn't know instead.
 */
export const INCREMENT_FORMAT = 2;
export type PayloadFormat = typeof ENCRYPTED_FORMAT | typeof INCREMENT_FORMAT;
const isPayloadFormat = (format: number): format is PayloadFormat =>
  format === ENCRYPTED_FORMAT || format === INCREMENT_FORMAT;
/** The shortest passphrase that can wrap an account key. Anyone with the key bundle can guess offline, so length is the defense. */
export const MIN_PASSPHRASE_LENGTH = 12;
/** PBKDF2-HMAC-SHA256 iterations for new bundles, OWASP's recommendation. Bundles record theirs, so it can rise later. */
export const PBKDF2_ITERATIONS = 600_000;
const MAX_ITERATIONS = 10_000_000;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** The largest transaction, in UTF-8 bytes, whose encrypted payload fits a relay's limit of `maxPayloadBytes`. */
export const maxPlaintextBytes = (maxPayloadBytes: number): number =>
  Math.floor((maxPayloadBytes * 3) / 4) - IV_BYTES - TAG_BYTES;

/** An unlocked account key. `key` is a non-extractable AES-GCM key, so it can be stored on a device but never read out. */
export type AccountKey = { keyID: KeyID; key: CryptoKey };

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

/** A payload encrypted with a key this client does not hold. */
export class UnknownKeyError extends Error {
  readonly keyID: KeyID;

  constructor(keyID: KeyID) {
    super(`This client cannot decrypt payloads encrypted with key ${keyID}`);
    this.keyID = keyID;
    this.name = "UnknownKeyError";
  }
}

const utf8 = new TextEncoder();
const fromUTF8 = new TextDecoder("utf-8", { fatal: true });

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

const importAESKey = (raw: Uint8Array<ArrayBuffer>) =>
  crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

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
    return { key: { keyID, key: await importAESKey(raw) }, bundle };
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
    return { keyID: bundle.keyID, key: await importAESKey(raw) };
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

/** Parses a key bundle from the server. */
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

/**
 * Additional data for a payload: everything about where it sits in the log, so
 * a payload decrypts only in the space, device, position and epoch it was made for.
 */
const payloadAAD = (
  { spaceID, deviceID, mutationID, epoch }: PayloadContext,
  format: PayloadFormat,
  keyID: KeyID,
) =>
  utf8.encode(
    JSON.stringify(["starling-payload", spaceID, deviceID, mutationID, epoch, format, keyID]),
  );

/** Where a payload sits in the log: its space, the device that made it, and that device's mutation ID and epoch. */
export type PayloadContext = {
  spaceID: SpaceID;
  deviceID: DeviceID;
  mutationID: MutationID;
  epoch: Epoch;
};
/** A payload in its wire form: its format, the key that encrypts it, and the ciphertext. */
export type EncryptedPayload = { format: number; keyID: KeyID; payload: Ciphertext };

async function seal(
  { keyID, key }: AccountKey,
  text: string,
  format: PayloadFormat,
  additionalData: Uint8Array<ArrayBuffer>,
): Promise<EncryptedPayload> {
  const iv = randomBytes(IV_BYTES);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData },
    key,
    utf8.encode(text),
  );
  const sealed = new Uint8Array(IV_BYTES + ciphertext.byteLength);
  sealed.set(iv);
  sealed.set(new Uint8Array(ciphertext), IV_BYTES);
  // Callers keep plaintext within what fits a payload, so ciphertext that does not fit is a bug.
  const payload = parseCiphertext(toBase64url(sealed));
  if (!payload.ok) throw new RangeError(describeParseError(payload.error));
  return { format, keyID, payload: payload.value };
}

async function unseal(
  { keyID, key }: AccountKey,
  envelope: EncryptedPayload,
  additionalData: (format: PayloadFormat, keyID: KeyID) => Uint8Array<ArrayBuffer>,
): Promise<string | undefined> {
  const { format } = envelope;
  if (!isPayloadFormat(format)) throw new Error(`Unsupported payload format: ${format}`);
  if (envelope.keyID !== keyID) throw new UnknownKeyError(envelope.keyID);
  try {
    const sealed = fromBase64url(envelope.payload);
    if (sealed.length < IV_BYTES + TAG_BYTES) return undefined;
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: sealed.subarray(0, IV_BYTES),
        additionalData: additionalData(format, keyID),
      },
      key,
      sealed.subarray(IV_BYTES),
    );
    return fromUTF8.decode(plaintext);
  } catch {
    return undefined;
  }
}

/**
 * Encrypts a payload's text, a transaction's mutations as JSON, for its place in the log. The
 * format is bound to the ciphertext, so a payload relabelled with another decodes as invalid.
 */
export function encryptPayload(
  key: AccountKey,
  text: string,
  context: PayloadContext,
  format: PayloadFormat = ENCRYPTED_FORMAT,
): Promise<EncryptedPayload> {
  return seal(key, text, format, payloadAAD(context, format, key.keyID));
}

/**
 * Decrypts a pulled payload to its text. Throws for a format this client cannot
 * read yet, and UnknownKeyError for another key, so sync stops rather than skip
 * data; a payload that fails authentication, having been moved or altered,
 * decrypts to undefined, as invalid content every client skips.
 */
export function decryptPayload(
  key: AccountKey,
  envelope: EncryptedPayload,
  context: PayloadContext,
): Promise<string | undefined> {
  return unseal(key, envelope, (format, keyID) => payloadAAD(context, format, keyID));
}
