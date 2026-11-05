import { describeParseError, Err, isCount, isRecord, Ok, orThrow } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import {
  fromBase64url,
  newKeyID,
  parseCiphertext,
  parseKeyID,
  parseLabel,
  toBase64url,
} from "@byearlybird/starling-protocol/ids";
import type {
  Ciphertext,
  DeviceID,
  Epoch,
  KeyID,
  Label,
  MutationID,
  SpaceID,
} from "@byearlybird/starling-protocol/ids";

// End-to-end encryption. Each account has one account key, which encrypts every
// record's value before it leaves the client. The server stores that key only wrapped
// by a key derived from the user's passphrase, in a key bundle it cannot open.
// Everything here is WebCrypto, so it runs the same in browsers, Node and workerd.

/**
 * The payload format: a record's collection, ID and value as JSON, encrypted with AES-256-GCM, its
 * IV before the ciphertext, in base64url. Every payload is encrypted. The log's payloads were
 * formats 1 and 2, so no client mistakes one for the other.
 */
export const RECORD_FORMAT = 3;
/** The shortest passphrase that can wrap an account key. Anyone with the key bundle can guess offline, so length is the defense. */
export const MIN_PASSPHRASE_LENGTH = 12;
/** PBKDF2-HMAC-SHA256 iterations for new bundles, OWASP's recommendation. Bundles record theirs, so it can rise later. */
export const PBKDF2_ITERATIONS = 600_000;
const MAX_ITERATIONS = 10_000_000;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** How long a payload is once encrypted, for plaintext of `bytes` UTF-8 bytes. */
export const encryptedLength = (bytes: number): number =>
  Math.ceil(((bytes + IV_BYTES + TAG_BYTES) * 4) / 3);

/**
 * An unlocked account key. `key` is a non-extractable AES-GCM key, so it can be stored on a device
 * but never read out. `labelKey`, a non-extractable HMAC-SHA-256 key, names records for the relay;
 * it is derived from the same secret whenever the key is unlocked, so bundles hold only one key.
 */
export type AccountKey = { keyID: KeyID; key: CryptoKey; labelKey: CryptoKey };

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

/**
 * The account's two keys, each derived from its raw secret under its own HKDF `info`: the
 * AES-GCM key that encrypts records, and the HMAC key that labels them. The secret itself only
 * ever feeds HKDF, so no key is used by two algorithms. Labels and payloads persist on the relay,
 * so these parameters are fixed: changing one means starting every space again.
 */
async function importAccountKey(keyID: KeyID, raw: Uint8Array<ArrayBuffer>): Promise<AccountKey> {
  const secret = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]);
  const hkdf = (info: string) => ({
    name: "HKDF",
    hash: "SHA-256",
    salt: new Uint8Array(),
    info: utf8.encode(info),
  });
  const [key, labelKey] = await Promise.all([
    crypto.subtle.deriveKey(
      hkdf("starling-encryption-key"),
      secret,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    ),
    crypto.subtle.deriveKey(
      hkdf("starling-label-key"),
      secret,
      { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      ["sign"],
    ),
  ]);
  return { keyID, key, labelKey };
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

/** A label key of its own, for records that never sync, such as a test space's. */
export const newLabelKey = (): Promise<CryptoKey> =>
  crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]);

/**
 * A record's label: an HMAC of its collection and ID under the account's label key, so the relay
 * tells records apart without learning either, even an ID it could guess, and every device of the
 * account names a record alike.
 */
export async function labelRecord(
  labelKey: CryptoKey,
  collection: string,
  entityID: string,
): Promise<Label> {
  const digest = await crypto.subtle.sign(
    "HMAC",
    labelKey,
    utf8.encode(JSON.stringify(["starling-label", collection, entityID])),
  );
  // An HMAC-SHA-256 is always 43 characters of base64url.
  return orThrow(parseLabel(toBase64url(new Uint8Array(digest))), "HMAC label");
}

/**
 * Additional data for a payload: the record it holds and the write that made it, so a payload
 * decrypts only as the record, space, device, transaction and epoch it was made for.
 */
const recordAAD = ({ spaceID, label, deviceID, mutationID, epoch }: RecordContext, keyID: KeyID) =>
  utf8.encode(
    JSON.stringify([
      "starling-record",
      spaceID,
      label,
      deviceID,
      mutationID,
      epoch,
      RECORD_FORMAT,
      keyID,
    ]),
  );

/**
 * A record's payload in the relay: its space and label, and the device, mutation ID and epoch of
 * the push that wrote it. Its version is not here, since the relay assigns that after encryption.
 */
export type RecordContext = {
  spaceID: SpaceID;
  label: Label;
  deviceID: DeviceID;
  mutationID: MutationID;
  epoch: Epoch;
};
/** A payload in its wire form: its format, the key that encrypts it, and the ciphertext. */
export type EncryptedPayload = { format: number; keyID: KeyID; payload: Ciphertext };

/** Encrypts a record's payload, its collection, ID and value as JSON, for the write that carries it. */
export async function encryptRecord(
  { keyID, key }: AccountKey,
  text: string,
  context: RecordContext,
): Promise<EncryptedPayload> {
  const additionalData = recordAAD(context, keyID);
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
  return { format: RECORD_FORMAT, keyID, payload: payload.value };
}

/**
 * Decrypts a pulled record's payload to its text. Throws for a format this client cannot read yet,
 * and UnknownKeyError for another key, so sync stops rather than skip data; a payload that fails
 * authentication, having been moved or altered, decrypts to undefined, as invalid content.
 */
export async function decryptRecord(
  { keyID, key }: AccountKey,
  envelope: EncryptedPayload,
  context: RecordContext,
): Promise<string | undefined> {
  const { format } = envelope;
  if (format !== RECORD_FORMAT) throw new Error(`Unsupported payload format: ${format}`);
  if (envelope.keyID !== keyID) throw new UnknownKeyError(envelope.keyID);
  try {
    const sealed = fromBase64url(envelope.payload);
    if (sealed.length < IV_BYTES + TAG_BYTES) return undefined;
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: sealed.subarray(0, IV_BYTES),
        additionalData: recordAAD(context, envelope.keyID),
      },
      key,
      sealed.subarray(IV_BYTES),
    );
    return fromUTF8.decode(plaintext);
  } catch {
    return undefined;
  }
}
