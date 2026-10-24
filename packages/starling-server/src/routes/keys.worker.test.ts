import { env, exports } from "cloudflare:workers";
import { expect, test, vi } from "vite-plus/test";
import { parsePull } from "@byearlybird/starling-protocol/sync";
import { valid } from "@byearlybird/starling-protocol/test-utils";
import type { User } from "@byearlybird/starling-protocol/account";

/** Requests to the Worker as a user signed in with an emailed code. */
async function signedIn(email: string) {
  const sent: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((text: string) => {
    sent.push(text);
  });
  const request = (
    path: string,
    init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } & {
      cookie?: string;
    } = {},
  ) =>
    exports.default.fetch(new URL(path, "http://localhost"), {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...init.headers,
      },
    });
  try {
    await request("/relay/auth/code", { method: "POST", body: JSON.stringify({ email }) });
    const code = sent.at(-1)!.match(/\b\d{6}\b/)![0];
    const verified = await request("/relay/auth/verify", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    });
    const cookie = verified.headers.get("set-cookie")!.split(";")[0]!;
    const { account } = await verified.json<{ account: User }>();
    return {
      account,
      cookie,
      readKey: (asCookie: string | undefined = cookie) =>
        request("/relay/keys", { cookie: asCookie }),
      saveKey: (body: object, init: Parameters<typeof request>[1] = { cookie }) =>
        request("/relay/keys", { ...init, method: "POST", body: JSON.stringify(body) }),
      me: async () => (await (await request("/relay/me", { cookie })).json<{ me: User }>()).me,
    };
  } finally {
    log.mockRestore();
  }
}

/** How many entries a space's log holds, read as an outside observer. */
async function logLength(spaceID: string) {
  const result = await env.SPACES.getByName(spaceID).pull(valid(parsePull("observer", 0, 1000)));
  if (result.kind !== "page") throw new Error("Expected a page of the log");
  return result.page.entries.length;
}

const bundle = (keyID: string, salt = "c2FsdA") => ({
  version: 1,
  keyID,
  kdf: { name: "PBKDF2", hash: "SHA-256", iterations: 1000, salt },
  iv: "aXY",
  wrappedKey: "a2V5",
});

test("an account saves one key bundle, which only it can read", async () => {
  const ada = await signedIn("ada-keys@example.com");
  const grace = await signedIn("grace-keys@example.com");
  expect(await (await ada.readKey()).json()).toEqual({ bundle: null });
  expect((await ada.readKey(undefined)).status).toBe(200);
  expect((await ada.readKey("session=not-a-session")).status).toBe(401);
  expect((await ada.saveKey({ bundle: bundle("k1"), replaces: null }, {})).status).toBe(401);

  const saved = await ada.saveKey({ bundle: bundle("k1"), replaces: null });
  expect(saved.status).toBe(200);
  expect(await (await ada.readKey()).json()).toEqual({ bundle: bundle("k1") });
  expect(await (await grace.readKey()).json()).toEqual({ bundle: null });

  // A second device setting up at the same time loses, and unlocks instead.
  expect((await ada.saveKey({ bundle: bundle("k2"), replaces: null })).status).toBe(409);
  expect((await ada.saveKey({ bundle: bundle("k2"), replaces: "stale" })).status).toBe(409);
  expect(await (await ada.readKey()).json()).toEqual({ bundle: bundle("k1") });
});

test("a new key moves the account to a new space and deletes the old one's data, and a new passphrase does not", async () => {
  const ada = await signedIn("ada-rotate@example.com");
  const first = ada.account.spaceID;
  const { account: setUp } = await (
    await ada.saveKey({ bundle: bundle("k1"), replaces: null })
  ).json<{ account: User }>();
  expect(setUp.spaceID).not.toBe(first);
  expect((await ada.me()).spaceID).toBe(setUp.spaceID);

  // Changing the passphrase re-wraps the same key.
  const { account: changed } = await (
    await ada.saveKey({ bundle: bundle("k1", "bmV3"), replaces: "k1" })
  ).json<{ account: User }>();
  expect(changed.spaceID).toBe(setUp.spaceID);
  expect(await (await ada.readKey()).json()).toEqual({ bundle: bundle("k1", "bmV3") });

  // Changing the passphrase keeps the space's log.
  const push = (spaceID: string) =>
    exports.default.fetch(new URL("/relay/sync/push", "http://localhost"), {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ada.cookie },
      body: JSON.stringify({
        spaceID,
        deviceID: "d",
        mutations: [{ mutationID: 1, epoch: 1, format: 1, keyID: "k1", payload: "ciphertext" }],
      }),
    });
  expect((await push(setUp.spaceID)).status).toBe(200);
  expect(await logLength(setUp.spaceID)).toBe(1);

  // And its files: a blob of ciphertext uploaded through the relay's routes.
  const blobID = "AAAAAAAAAAAAAAAAAAAAAA";
  const blobs = (
    path: string,
    init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> },
  ) =>
    exports.default.fetch(new URL(`/relay/${path}?space=${setUp.spaceID}`, "http://localhost"), {
      ...init,
      headers: { cookie: ada.cookie, ...init.headers },
    });
  expect(
    (
      await blobs(`blobs/${blobID}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ size: 3, multipart: false }),
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await blobs(`blobs/${blobID}`, {
        method: "PUT",
        headers: { "content-length": "3" },
        body: new Uint8Array([1, 2, 3]),
      })
    ).status,
  ).toBe(200);
  const stored = () => env.FILES.head(`${setUp.spaceID}/${blobID}`);
  expect(await stored()).not.toBeNull();
  await ada.saveKey({ bundle: bundle("k1", "bmV3ZXI"), replaces: "k1" });
  expect(await stored()).not.toBeNull();

  // Resetting encryption starts a new space and deletes the old one's log and files.
  const { account: reset } = await (
    await ada.saveKey({ bundle: bundle("k2"), replaces: "k1" })
  ).json<{ account: User }>();
  expect(await logLength(setUp.spaceID)).toBe(0);
  expect(await stored()).toBeNull();
  expect(reset.spaceID).not.toBe(setUp.spaceID);
  expect((await ada.me()).spaceID).toBe(reset.spaceID);
  const row = await env.ACCOUNTS.prepare("SELECT key_id FROM account_keys WHERE user_id = ?")
    .bind(ada.account.userID)
    .first();
  expect(row).toEqual({ key_id: "k2" });
});

test("malformed bundles and cross-site saves are refused", async () => {
  const ada = await signedIn("ada-invalid@example.com");
  for (const body of [
    {},
    { bundle: null, replaces: null },
    { bundle: { keyID: "" }, replaces: null },
    { bundle: { keyID: "has space" }, replaces: null },
    { bundle: { ...bundle("k1"), padding: "x".repeat(5000) }, replaces: null },
    { bundle: bundle("k1"), replaces: 7 },
  ]) {
    expect((await ada.saveKey(body)).status).toBe(400);
  }
  const crossSite = await ada.saveKey(
    { bundle: bundle("k1"), replaces: null },
    { cookie: ada.cookie, headers: { "sec-fetch-site": "cross-site" } },
  );
  expect(crossSite.status).toBe(403);
  expect(await (await ada.readKey()).json()).toEqual({ bundle: null });
});

test("the relay refuses plaintext payloads", async () => {
  const ada = await signedIn("ada-plaintext@example.com");
  const push = (mutationID: number, keyID: string | null) =>
    exports.default.fetch(new URL("/relay/sync/push", "http://localhost"), {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ada.cookie },
      body: JSON.stringify({
        spaceID: ada.account.spaceID,
        deviceID: "d",
        mutations: [{ mutationID, epoch: 1, format: keyID ? 2 : 1, keyID, payload: "{}" }],
      }),
    });
  expect((await push(1, null)).status).toBe(400);
  expect((await push(1, "k1")).status).toBe(200);
});
