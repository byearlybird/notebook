// @vitest-environment happy-dom
import { expect, test, vi } from "vite-plus/test";
import { httpAccountClient } from "./accounts";
import { httpKeyClient, KeyConflictError } from "./keys";
import { accountKeys, ada, collections, fakeDevice, waitForEncryption } from "./test-utils";
import { openClient } from "./client";
import { memorySessionCache } from "./accounts";
import { memoryDeviceKeys, memoryStorage } from "./testing";

const routes = new URL("https://sync.example/api/");

/** A shell's `fetch` that answers each request with `respond`, recording what was asked. */
function serve(respond: (url: URL, init: RequestInit) => Response) {
  const calls: { url: string; method: string; body?: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push({
      url: url.href,
      method: init.method ?? "GET",
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return respond(url, init);
  };
  return { calls, fetch };
}

test("accounts sign in under /api/, beside the relay's me, which says who the session belongs to", async () => {
  const { calls, fetch } = serve((url) =>
    url.pathname.endsWith("/me")
      ? Response.json({ me: { ...ada, spaceID: "space-ada" } })
      : Response.json(
          url.pathname.endsWith("/verify")
            ? { account: { ...ada, spaceID: "space-ada" } }
            : { kind: "sent" },
        ),
  );
  const accounts = httpAccountClient(routes, fetch);
  expect(await accounts.current()).toEqual(ada);
  await accounts.requestCode("ada@example.com");
  expect(await accounts.verifyCode("ada@example.com", "123456")).toEqual(ada);
  await accounts.signOut();
  await accounts.deleteAccount();
  expect(calls).toEqual([
    { url: "https://sync.example/api/me", method: "GET" },
    {
      url: "https://sync.example/api/auth/code",
      method: "POST",
      body: { email: "ada@example.com" },
    },
    {
      url: "https://sync.example/api/auth/verify",
      method: "POST",
      body: { email: "ada@example.com", code: "123456" },
    },
    { url: "https://sync.example/api/auth/sign-out", method: "POST" },
    { url: "https://sync.example/api/auth/delete-account", method: "POST" },
  ]);
});

test("refusals reject with the server's message, and a key that changed elsewhere with KeyConflictError", async () => {
  const { fetch } = serve((url) =>
    url.pathname.endsWith("/keys")
      ? Response.json({ error: "Your key changed on another device" }, { status: 409 })
      : Response.json({ error: "That code is wrong or has expired" }, { status: 400 }),
  );
  await expect(
    httpAccountClient(routes, fetch).verifyCode("ada@example.com", "000000"),
  ).rejects.toThrow("That code is wrong or has expired");
  await expect(
    httpKeyClient(routes, fetch).save(accountKeys[ada.userID]!.bundle, null),
  ).rejects.toThrow(KeyConflictError);
});

test("key bundles, and the account a save moves, are parsed on arrival", async () => {
  const { bundle } = accountKeys[ada.userID]!;
  const keys = (answer: object) => httpKeyClient(routes, serve(() => Response.json(answer)).fetch);
  expect(await keys({ bundle }).read()).toEqual(bundle);
  expect(await keys({ account: ada }).save(bundle, null)).toEqual(ada);
  await expect(keys({}).save(bundle, null)).rejects.toThrow();
  await expect(keys({ bundle: { keyID: "k" } }).read()).rejects.toThrow();
});

test("openClient reaches every route through the server's fetch, at its URL, and never the page's", async () => {
  const page = vi.spyOn(globalThis, "fetch");
  const { calls, fetch } = serve((url) =>
    Response.json(url.pathname.endsWith("/keys") ? { bundle: null } : { me: ada }),
  );
  const client = await openClient({
    name: "shelled",
    collections,
    storage: memoryStorage(),
    deviceKeys: memoryDeviceKeys(),
    session: memorySessionCache(),
    device: fakeDevice(),
    server: { url: routes, fetch },
  });
  try {
    await waitForEncryption(client, "needs-passphrase");
    expect(new Set(calls.map(({ url }) => url))).toEqual(new Set([`${routes}me`, `${routes}keys`]));
    expect(page).not.toHaveBeenCalled();
  } finally {
    await client.close();
    page.mockRestore();
  }
});
