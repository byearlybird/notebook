import { describe, expect, test } from "bun:test";
import {
  changePassphrase,
  createAccountKey,
  deriveFieldKey,
  KeyBundleSchema,
  PBKDF2_ITERATIONS,
  unlockAccountKey,
  WrongPassphraseError,
} from "./account-key";
import type { AccountKey } from "./account-key";

const passphrase = "correct horse battery staple";
const fast = { iterations: 1000 };

async function derived(key: AccountKey): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: new Uint8Array() },
    key.secret,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
const iv = new Uint8Array(12);
const sealed = async (key: AccountKey) =>
  crypto.subtle.encrypt({ name: "AES-GCM", iv }, await derived(key), new Uint8Array([1, 2, 3]));
const opens = async (key: AccountKey, sealedBy: AccountKey): Promise<boolean> =>
  crypto.subtle.decrypt({ name: "AES-GCM", iv }, await derived(key), await sealed(sealedBy)).then(
    () => true,
    () => false,
  );

describe("account keys", () => {
  test("every device that unlocks a key encrypts fields with the same 32 bytes", async () => {
    const { key, bundle } = await createAccountKey(passphrase, "user-1", fast);
    const other = await createAccountKey(passphrase, "user-1", fast);
    const fieldKey = await deriveFieldKey(key.secret);
    expect(fieldKey).toHaveLength(32);
    const unlocked = await unlockAccountKey(bundle, passphrase, "user-1");
    expect(await deriveFieldKey(unlocked.secret)).toEqual(fieldKey);
    expect(await deriveFieldKey(other.key.secret)).not.toEqual(fieldKey);
  });

  test("a new key comes with a bundle that unlocks it with the passphrase", async () => {
    const { key, bundle } = await createAccountKey(passphrase, "user-1");
    expect(bundle).toMatchObject({
      version: 1,
      keyID: key.keyID,
      kdf: { name: "PBKDF2", hash: "SHA-256", iterations: PBKDF2_ITERATIONS },
    });
    expect(KeyBundleSchema.parse(JSON.parse(JSON.stringify(bundle)))).toEqual(bundle);
    const unlocked = await unlockAccountKey(bundle, passphrase, "user-1");
    expect(unlocked.keyID).toBe(key.keyID);
    expect(await opens(unlocked, key)).toBe(true);
    const other = await createAccountKey(passphrase, "user-1", fast);
    expect(await opens(other.key, key)).toBe(false);
  });

  test("keys cannot be read out of the device", async () => {
    const { key, bundle } = await createAccountKey(passphrase, "user-1", fast);
    const unlocked = await unlockAccountKey(bundle, passphrase, "user-1");
    for (const { secret } of [key, unlocked]) {
      expect(secret.extractable).toBe(false);
      await expect(crypto.subtle.exportKey("raw", secret)).rejects.toThrow();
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
      unlockAccountKey({ ...bundle, keyID: "another-key" }, passphrase, "user-1"),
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
    expect(await opens(unlocked, key)).toBe(true);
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
    expect(KeyBundleSchema.parse(valid)).toEqual<unknown>(valid);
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
      expect(KeyBundleSchema.safeParse(invalid).success).toBe(false);
  });
});
