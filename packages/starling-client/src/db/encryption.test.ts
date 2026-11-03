import { describe, expect, test } from "vite-plus/test";
import * as ids from "@byearlybird/starling-protocol/test-utils";
import {
  changePassphrase,
  createAccountKey,
  decryptPayload,
  ENCRYPTED_FORMAT,
  INCREMENT_FORMAT,
  encryptPayload,
  maxPlaintextBytes,
  parseKeyBundle,
  PBKDF2_ITERATIONS,
  unlockAccountKey,
  UnknownKeyError,
  WrongPassphraseError,
} from "./encryption";
import type { AccountKey, EncryptedPayload, PayloadContext } from "./encryption";

const passphrase = "correct horse battery staple";
const fast = { iterations: 1000 };
const context: PayloadContext = {
  spaceID: ids.spaceID("space-1"),
  deviceID: ids.deviceID("device-1"),
  mutationID: ids.mutationID(7),
  epoch: ids.epoch(1),
};
const payload = {
  mutations: [
    {
      kind: "create" as const,
      collection: "notes",
      entityID: "a",
      value: { id: "a", title: "Top secret" },
    },
  ],
};
const encode = (key: AccountKey, value: unknown = payload, at = context) =>
  encryptPayload(key, JSON.stringify(value), at);
const decode = async (key: AccountKey, envelope: EncryptedPayload, at = context) => {
  const text = await decryptPayload(key, envelope, at);
  return text === undefined ? undefined : (JSON.parse(text) as unknown);
};

describe("account keys", () => {
  test("a new key comes with a bundle that unlocks it with the passphrase", async () => {
    const { key, bundle } = await createAccountKey(passphrase, "user-1");
    expect(bundle).toMatchObject({
      version: 1,
      keyID: key.keyID,
      kdf: { name: "PBKDF2", hash: "SHA-256", iterations: PBKDF2_ITERATIONS },
    });
    expect(parseKeyBundle(JSON.parse(JSON.stringify(bundle)))).toEqual({ ok: true, value: bundle });
    const unlocked = await unlockAccountKey(bundle, passphrase, "user-1");
    expect(unlocked.keyID).toBe(key.keyID);
    // Both copies are the same key: one decrypts what the other encrypts.
    const encoded = await encode(key);
    expect(await decode(unlocked, encoded)).toEqual(payload);
  });

  test("keys cannot be read out of the device", async () => {
    const { key, bundle } = await createAccountKey(passphrase, "user-1", fast);
    const unlocked = await unlockAccountKey(bundle, passphrase, "user-1");
    for (const { key: cryptoKey } of [key, unlocked]) {
      expect(cryptoKey.extractable).toBe(false);
      await expect(crypto.subtle.exportKey("raw", cryptoKey)).rejects.toThrow();
    }
  });

  test("a wrong passphrase, or another account's bundle, does not unlock", async () => {
    const { bundle } = await createAccountKey(passphrase, "user-1", fast);
    await expect(
      unlockAccountKey(bundle, "incorrect horse battery staple", "user-1"),
    ).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(unlockAccountKey(bundle, passphrase, "user-2")).rejects.toBeInstanceOf(
      WrongPassphraseError,
    );
    await expect(
      unlockAccountKey({ ...bundle, keyID: ids.keyID("another-key") }, passphrase, "user-1"),
    ).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  test("short passphrases are refused", async () => {
    await expect(createAccountKey("too short", "user-1", fast)).rejects.toThrow(
      "at least 12 characters",
    );
    const { bundle } = await createAccountKey(passphrase, "user-1", fast);
    await expect(
      changePassphrase(bundle, {
        userID: "user-1",
        currentPassphrase: passphrase,
        newPassphrase: "too short",
        ...fast,
      }),
    ).rejects.toThrow("at least 12 characters");
  });

  test("changing the passphrase keeps the key", async () => {
    const { key, bundle } = await createAccountKey(passphrase, "user-1", fast);
    const changed = await changePassphrase(bundle, {
      userID: "user-1",
      currentPassphrase: passphrase,
      newPassphrase: "a whole new passphrase",
      ...fast,
    });
    expect(changed.keyID).toBe(bundle.keyID);
    expect(changed.kdf.salt).not.toBe(bundle.kdf.salt);
    await expect(unlockAccountKey(changed, passphrase, "user-1")).rejects.toBeInstanceOf(
      WrongPassphraseError,
    );
    const unlocked = await unlockAccountKey(changed, "a whole new passphrase", "user-1");
    expect(await decode(unlocked, await encode(key))).toEqual(payload);
    await expect(
      changePassphrase(bundle, {
        userID: "user-1",
        currentPassphrase: "not the passphrase",
        newPassphrase: "another passphrase",
        ...fast,
      }),
    ).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  test("malformed bundles are refused", () => {
    const valid = {
      version: 1,
      keyID: "k",
      kdf: { name: "PBKDF2", hash: "SHA-256", iterations: 1000, salt: "c2FsdA" },
      iv: "aXY",
      wrappedKey: "a2V5",
    };
    expect(parseKeyBundle(valid)).toEqual({ ok: true, value: valid });
    for (const invalid of [
      null,
      {},
      { ...valid, version: 2 },
      { ...valid, keyID: "" },
      { ...valid, iv: "not base64!" },
      { ...valid, kdf: { ...valid.kdf, name: "scrypt" } },
      { ...valid, kdf: { ...valid.kdf, iterations: 0 } },
      { ...valid, kdf: { ...valid.kdf, iterations: 1e9 } },
    ])
      expect(parseKeyBundle(invalid)).toEqual({
        ok: false,
        error: { kind: "invalid", label: "key bundle" },
      });
  });
});

describe("payload encryption", () => {
  test("payloads are unreadable without the key and decode with it", async () => {
    const { key } = await createAccountKey(passphrase, "user-1", fast);
    const encoded = await encode(key);
    expect(encoded).toMatchObject({ format: ENCRYPTED_FORMAT, keyID: key.keyID });
    expect(encoded.payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded.payload).not.toContain("secret");
    expect(await decode(key, encoded)).toEqual(payload);
    // A fresh IV each time, so equal transactions look different.
    expect((await encode(key)).payload).not.toBe(encoded.payload);
  });

  test("a payload moved to another place in the log, or altered, decodes as invalid", async () => {
    const { key } = await createAccountKey(passphrase, "user-1", fast);
    const encoded = await encode(key);
    for (const moved of [
      { spaceID: ids.spaceID("space-2") },
      { deviceID: ids.deviceID("device-2") },
      { mutationID: ids.mutationID(8) },
      { epoch: ids.epoch(2) },
    ]) {
      expect(await decode(key, encoded, { ...context, ...moved })).toBeUndefined();
    }
    const flipped =
      encoded.payload.slice(0, -2) +
      (encoded.payload.at(-2) === "A" ? "B" : "A") +
      encoded.payload.at(-1);
    expect(await decode(key, { ...encoded, payload: ids.ciphertext(flipped) })).toBeUndefined();
    expect(await decode(key, { ...encoded, payload: ids.ciphertext("AAAA") })).toBeUndefined();
    expect(
      await decode(key, { ...encoded, payload: ids.ciphertext("not base64!") }),
    ).toBeUndefined();
  });

  test("another key or format stops decoding instead of being skipped", async () => {
    const { key } = await createAccountKey(passphrase, "user-1", fast);
    const { key: other } = await createAccountKey(passphrase, "user-1", fast);
    const fromOther = await encode(other);
    await expect(decode(key, fromOther)).rejects.toBeInstanceOf(UnknownKeyError);
    const plaintext = {
      format: 3,
      keyID: key.keyID,
      payload: ids.ciphertext(JSON.stringify(payload)),
    };
    await expect(decode(key, plaintext)).rejects.toThrow("Unsupported payload format: 3");
  });

  test("a payload's format is bound to it, so one relabelled with another decodes as invalid", async () => {
    const { key } = await createAccountKey(passphrase, "user-1", fast);
    const encoded = await encryptPayload(key, JSON.stringify(payload), context, INCREMENT_FORMAT);
    expect(encoded.format).toBe(INCREMENT_FORMAT);
    expect(await decode(key, encoded)).toEqual(payload);
    expect(await decode(key, { ...encoded, format: ENCRYPTED_FORMAT })).toBeUndefined();
  });

  test("the largest transaction still fits the payload limit once encrypted", async () => {
    const { key } = await createAccountKey(passphrase, "user-1", fast);
    const limit = 4096;
    const wrapper = JSON.stringify({ mutations: [{ title: "" }] }).length;
    const largest = { mutations: [{ title: "x".repeat(maxPlaintextBytes(limit) - wrapper) }] };
    expect(JSON.stringify(largest).length).toBe(maxPlaintextBytes(limit));
    const encoded = await encode(key, largest);
    expect(encoded.payload.length).toBeLessThanOrEqual(limit);
  });
});
