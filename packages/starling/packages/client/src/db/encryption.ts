import { isRecord } from "@starling/protocol/is-record";
import {
  describeParseError,
  isBlobID,
  newBlobID,
  newKeyID,
  parseCiphertext,
  parseKeyID,
  type BlobID,
  type Ciphertext,
  type DeviceID,
  type Epoch,
  type KeyID,
  type MutationID,
  type ParseError,
  type Seq,
  type SpaceID,
} from "@starling/protocol/ids";
import { Err, Ok, type Result } from "@starling/protocol/result";

// End-to-end encryption. Each account has one account key, which encrypts every
// payload before it leaves the client. The server stores that key only wrapped
// by a key derived from the user's passphrase, in a key bundle it cannot open.
// Everything here is WebCrypto, so it runs the same in browsers, Node and workerd.

/** The payload format: AES-256-GCM, with its IV before the ciphertext, in base64url. Every payload is encrypted. */
export const ENCRYPTED_FORMAT = 1;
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

function toBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new TypeError("Invalid base64url");
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

function checkPassphrase(passphrase: string): void {
  // Counts code points, so a character outside the BMP counts once.
  // oxlint-disable-next-line typescript/no-misused-spread
  if (typeof passphrase !== "string" || [...passphrase].length < MIN_PASSPHRASE_LENGTH) {
    throw new RangeError(`A passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters`);
  }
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

const isSize = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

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
    !isSize(iterations, 1, MAX_ITERATIONS) ||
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
const payloadAAD = ({ spaceID, deviceID, mutationID, epoch }: PayloadContext, keyID: KeyID) =>
  utf8.encode(
    JSON.stringify([
      "starling-payload",
      spaceID,
      deviceID,
      mutationID,
      epoch,
      ENCRYPTED_FORMAT,
      keyID,
    ]),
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

/**
 * Additional data for one part of a segment: its space, the log range it
 * replaced, its epoch, its place among the segment's parts and whether it is the
 * last, so a part decrypts only where it was made for, and dropping a segment's
 * last parts fails.
 */
const segmentAAD = ({ spaceID, start, end, epoch, part, last }: SegmentContext, keyID: KeyID) =>
  utf8.encode(
    JSON.stringify([
      "starling-segment",
      spaceID,
      start,
      end,
      epoch,
      ENCRYPTED_FORMAT,
      keyID,
      part,
      last,
    ]),
  );

/** Where a segment's part sits: its space, the log range after `start` up to `end` it replaced, its epoch, and its index among the parts. */
export type SegmentContext = {
  spaceID: SpaceID;
  start: Seq;
  end: Seq;
  epoch: Epoch;
  part: number;
  last: boolean;
};

async function seal(
  { keyID, key }: AccountKey,
  text: string,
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
  return { format: ENCRYPTED_FORMAT, keyID, payload: payload.value };
}

async function unseal(
  { keyID, key }: AccountKey,
  envelope: EncryptedPayload,
  additionalData: (keyID: KeyID) => Uint8Array<ArrayBuffer>,
): Promise<string | undefined> {
  if (envelope.format !== ENCRYPTED_FORMAT)
    throw new Error(`Unsupported payload format: ${envelope.format}`);
  if (envelope.keyID !== keyID) throw new UnknownKeyError(envelope.keyID);
  try {
    const sealed = fromBase64url(envelope.payload);
    if (sealed.length < IV_BYTES + TAG_BYTES) return undefined;
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: sealed.subarray(0, IV_BYTES), additionalData: additionalData(keyID) },
      key,
      sealed.subarray(IV_BYTES),
    );
    return fromUTF8.decode(plaintext);
  } catch {
    return undefined;
  }
}

/** Encrypts a payload's text, a transaction's mutations as JSON, for its place in the log. */
export function encryptPayload(
  key: AccountKey,
  text: string,
  context: PayloadContext,
): Promise<EncryptedPayload> {
  return seal(key, text, payloadAAD(context, key.keyID));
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
  return unseal(key, envelope, (keyID) => payloadAAD(context, keyID));
}

/** Encrypts one part of a segment, its mutations as JSON, for its place in the log. */
export function encryptSegmentPart(
  key: AccountKey,
  text: string,
  context: SegmentContext,
): Promise<EncryptedPayload> {
  return seal(key, text, segmentAAD(context, key.keyID));
}

/** Decrypts one part of a segment, failing as `decryptPayload` does. */
export function decryptSegmentPart(
  key: AccountKey,
  envelope: EncryptedPayload,
  context: SegmentContext,
): Promise<string | undefined> {
  return unseal(key, envelope, (keyID) => segmentAAD(context, keyID));
}

// Files. Each file has its own random key, kept in its `FileRef` inside a
// record, so the account key encrypts the reference wherever the record syncs
// and never touches the file's bytes. A file is split into chunks of
// `chunkSize` bytes, each sealed with AES-GCM under the file's key. A key seals
// exactly one immutable file, so a chunk's nonce is its index, and the
// additional data marks the last chunk: chunks cannot be reordered, and a file
// cannot be cut short without failing to decrypt.

/** Plaintext bytes per chunk: small enough to seek within media, large enough that tags add 0.02%. */
const FILE_CHUNK_BYTES = 64 << 10;
const MAX_CHUNK_BYTES = 16 << 20;
const MAX_TYPE_LENGTH = 255;

/**
 * A file in a record: where its encrypted blob is and the key that opens it.
 * Store it in a field like any other value; `space.files` reads the file back.
 * Anyone who can read the record can read the file.
 */
export type FileRef = {
  "~file": 1;
  /** The blob's ID at the relay: 128 random bits in base64url. */
  blobID: BlobID;
  /** The file's AES-256-GCM key, raw, in base64url. */
  key: string;
  /** The file's size in bytes. */
  size: number;
  /** The file's media type, or "" when unknown. */
  type: string;
  chunkSize: number;
};

/** A file failed to decrypt: its blob was altered, cut short or swapped for another. */
export class FileIntegrityError extends Error {
  readonly blobID: BlobID;

  constructor(blobID: BlobID) {
    super(`File ${blobID} failed to decrypt; it may have been altered`);
    this.blobID = blobID;
    this.name = "FileIntegrityError";
  }
}

/** Whether a value is a file reference. */
export function isFileRef(value: unknown): value is FileRef {
  return (
    isRecord(value) &&
    value["~file"] === 1 &&
    isBlobID(value.blobID) &&
    typeof value.key === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(value.key) &&
    isSize(value.size, 0) &&
    typeof value.type === "string" &&
    value.type.length <= MAX_TYPE_LENGTH &&
    isSize(value.chunkSize, 1, MAX_CHUNK_BYTES)
  );
}

/** A new file reference for `size` bytes of media type `type`, with a new blob ID and key. */
export function createFileRef(size: number, type: string, chunkSize = FILE_CHUNK_BYTES): FileRef {
  if (!isSize(size, 0)) throw new RangeError("A file's size must be a safe integer");
  if (!isSize(chunkSize, 1, MAX_CHUNK_BYTES)) throw new RangeError("Invalid chunk size");
  const mediaType = typeof type === "string" && type.length <= MAX_TYPE_LENGTH ? type : "";
  return {
    "~file": 1,
    blobID: newBlobID(),
    key: toBase64url(randomBytes(KEY_BYTES)),
    size,
    type: mediaType,
    chunkSize,
  };
}

/** How many chunks a file has; an empty file has one empty chunk, so it still authenticates. */
export const chunkCount = ({ size, chunkSize }: Pick<FileRef, "size" | "chunkSize">): number =>
  Math.max(1, Math.ceil(size / chunkSize));
/** The size of a file's encrypted blob. */
export const encryptedSize = (ref: Pick<FileRef, "size" | "chunkSize">): number =>
  ref.size + chunkCount(ref) * TAG_BYTES;
/** Where chunk `index` starts in the encrypted blob. */
export const chunkOffset = ({ chunkSize }: Pick<FileRef, "chunkSize">, index: number): number =>
  index * (chunkSize + TAG_BYTES);
/** The plaintext length of chunk `index`. */
export const chunkLength = (ref: Pick<FileRef, "size" | "chunkSize">, index: number): number =>
  index === chunkCount(ref) - 1 ? ref.size - index * ref.chunkSize : ref.chunkSize;

/** The length of chunk `index` in the encrypted blob. */
export const sealedChunkLength = (
  ref: Pick<FileRef, "size" | "chunkSize">,
  index: number,
): number => chunkLength(ref, index) + TAG_BYTES;

const chunkNonce = (index: number) => {
  const nonce = new Uint8Array(IV_BYTES);
  new DataView(nonce.buffer).setBigUint64(IV_BYTES - 8, BigInt(index));
  return nonce;
};
const chunkAAD = (index: number, last: boolean) =>
  utf8.encode(JSON.stringify(["starling-file", 1, index, last]));

/** Seals and opens a file's chunks with its key. */
export type FileCipher = {
  /** Encrypts chunk `index`, which must hold that chunk's whole plaintext. */
  encrypt(index: number, plaintext: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
  /** Decrypts chunk `index`; rejects with FileIntegrityError when it was altered or is not that chunk. */
  decrypt(index: number, ciphertext: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
};

export async function fileCipher(ref: FileRef): Promise<FileCipher> {
  const raw = fromBase64url(ref.key);
  const key = await importAESKey(raw);
  raw.fill(0);
  const count = chunkCount(ref);
  const check = (index: number, length: number) => {
    if (!Number.isSafeInteger(index) || index < 0 || index >= count)
      throw new RangeError(`File ${ref.blobID} has no chunk ${index}`);
    if (length !== chunkLength(ref, index))
      throw new RangeError(
        `Chunk ${index} of file ${ref.blobID} holds ${chunkLength(ref, index)} bytes`,
      );
  };
  const params = (index: number) => ({
    name: "AES-GCM",
    iv: chunkNonce(index),
    additionalData: chunkAAD(index, index === count - 1),
  });
  return {
    async encrypt(index, plaintext) {
      check(index, plaintext.byteLength);
      return new Uint8Array(await crypto.subtle.encrypt(params(index), key, plaintext));
    },
    async decrypt(index, ciphertext) {
      check(index, chunkLength(ref, index));
      // A chunk of the wrong length came from the relay, so it is the blob that is wrong.
      if (ciphertext.byteLength !== sealedChunkLength(ref, index))
        throw new FileIntegrityError(ref.blobID);
      try {
        return new Uint8Array(await crypto.subtle.decrypt(params(index), key, ciphertext));
      } catch {
        throw new FileIntegrityError(ref.blobID);
      }
    },
  };
}
