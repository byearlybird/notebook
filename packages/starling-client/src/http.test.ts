// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vite-plus/test";
import { relayBase } from "./db/http";
import { httpAccountClient } from "./accounts";
import { httpKeyClient, KeyConflictError } from "./keys";
import { accountKeys, ada, fakeDevice, waitForEncryption } from "./test-utils";
import { passphraseEncryption } from "./passphrase";
import { openClient } from "./client";
import { collection, s } from "./db/database";
import { memoryDeviceKeys, memorySessionCache, memoryStorage } from "./testing";

/** Answers each request with `respond`, recording what was asked. */
function serve(respond: (url: URL, init: RequestInit) => Response) {
  const calls: { url: string; method: string; body?: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL, init: RequestInit = {}) => {
      calls.push({
        url: input.href,
        method: init.method ?? "GET",
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      });
      return respond(input, init);
    }),
  );
  return calls;
}
afterEach(() => {
  vi.unstubAllGlobals();
});

test("accounts sign in under /relay/, beside the relay's me, which says who the session belongs to", async () => {
  const calls = serve((url) =>
    url.pathname.endsWith("/me")
      ? Response.json({ me: { ...ada, spaceID: "space-ada" } })
      : Response.json(
          url.pathname.endsWith("/verify")
            ? { account: { ...ada, spaceID: "space-ada" } }
            : { kind: "sent" },
        ),
  );
  const accounts = httpAccountClient(relayBase());
  expect(await accounts.current()).toEqual(ada);
  await accounts.requestCode("ada@example.com");
  expect(await accounts.verifyCode("ada@example.com", "123456")).toEqual(ada);
  await accounts.signOut();
  expect(calls).toEqual([
    { url: "http://localhost:3000/relay/me", method: "GET" },
    {
      url: "http://localhost:3000/relay/auth/code",
      method: "POST",
      body: { email: "ada@example.com" },
    },
    {
      url: "http://localhost:3000/relay/auth/verify",
      method: "POST",
      body: { email: "ada@example.com", code: "123456" },
    },
    { url: "http://localhost:3000/relay/auth/sign-out", method: "POST" },
  ]);
});

test("with token credentials, signing in saves the server's token, every request sends it, and signing out removes it", async () => {
  const sent: { path: string; authorization: string | null }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL, init: RequestInit = {}) => {
      const { pathname } = input;
      sent.push({
        path: pathname.slice("/relay/".length),
        authorization: new Headers(init.headers).get("authorization"),
      });
      if (pathname.endsWith("/token"))
        return Response.json({
          account: { ...ada, spaceID: "space-ada" },
          sessionToken: "token-ada",
          expiresAtMs: 1,
        });
      if (pathname.endsWith("/keys")) return Response.json({ bundle: null });
      return Response.json({ me: null });
    }),
  );
  let saved: string | null = null;
  const credentials = {
    kind: "token" as const,
    tokens: { read: () => saved, write: (token: string | null) => void (saved = token) },
  };
  const accounts = httpAccountClient(relayBase(), credentials);
  await accounts.current();
  expect(await accounts.verifyCode("ada@example.com", "123456")).toEqual(ada);
  expect(saved).toBe("token-ada");
  await accounts.current();
  await httpKeyClient(relayBase(), credentials).read();
  await accounts.signOut();
  expect(saved).toBeNull();
  expect(sent).toEqual([
    { path: "me", authorization: null },
    { path: "auth/token", authorization: null },
    { path: "me", authorization: "Bearer token-ada" },
    { path: "keys", authorization: "Bearer token-ada" },
    { path: "auth/sign-out", authorization: "Bearer token-ada" },
  ]);
});

test("refusals reject with the server's message, and a key that changed elsewhere with KeyConflictError", async () => {
  serve((url) =>
    url.pathname.endsWith("/keys")
      ? Response.json({ error: "Your key changed on another device" }, { status: 409 })
      : Response.json({ error: "That code is wrong or has expired" }, { status: 400 }),
  );
  await expect(
    httpAccountClient(relayBase()).verifyCode("ada@example.com", "000000"),
  ).rejects.toThrow("That code is wrong or has expired");
  await expect(
    httpKeyClient(relayBase()).save(accountKeys[ada.userID]!.bundle, null),
  ).rejects.toThrow(KeyConflictError);
});

test("key bundles, and the account a save moves, are parsed on arrival", async () => {
  const { bundle } = accountKeys[ada.userID]!;
  serve(() => Response.json({ bundle }));
  expect(await httpKeyClient(relayBase()).read()).toEqual(bundle);
  serve(() => Response.json({ account: ada }));
  expect(await httpKeyClient(relayBase()).save(bundle, null)).toEqual(ada);
  serve(() => Response.json({}));
  await expect(httpKeyClient(relayBase()).save(bundle, null)).rejects.toThrow();
  serve(() => Response.json({ bundle: { keyID: "k" } }));
  await expect(httpKeyClient(relayBase()).read()).rejects.toThrow();
});

test.each([
  ["/sync", "http://localhost:3000/sync/relay/"],
  ["https://api.example.com/sync", "https://api.example.com/sync/relay/"],
])(
  "openClient's default HTTP clients reach every route below relay/ under its base path %s",
  async (basePath, routes) => {
    const calls = serve((url) =>
      Response.json(
        url.pathname.endsWith("/keys")
          ? { bundle: null }
          : { me: { ...ada, spaceID: "space-ada" } },
      ),
    );
    const client = await openClient({
      name: "based",
      basePath,
      collections: { notes: collection({ schema: s.object({ id: s.string() }), key: "id" }) },
      storage: memoryStorage(),
      encryption: passphraseEncryption({ deviceKeys: memoryDeviceKeys() }),
      session: memorySessionCache(),
      device: fakeDevice(),
    });
    try {
      await waitForEncryption(client, "needs-passphrase");
      expect(new Set(calls.map(({ url }) => url))).toEqual(
        new Set([`${routes}me`, `${routes}keys`]),
      );
    } finally {
      await client.close();
    }
  },
);
