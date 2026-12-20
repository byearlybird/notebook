// @vitest-environment happy-dom
import { expect, test, vi } from "vite-plus/test";
import type { User } from "@studio/contract";
import { createApiClient } from "@studio/contract/client";
import { httpAccountClient } from "./accounts";
import { httpSignIn } from "./sign-in";
import { httpKeyClient, memoryDeviceKeys } from "./keys";
import { accountKeys, ada, fakeData, fakeDevice, waitForEncryption } from "./test-utils";
import { openSession } from "./session";
import { memorySessionCache } from "./accounts";

const routes = new URL("https://sync.example/api/");

function serve(respond: (url: URL) => Response) {
  const calls: { url: string; method: string; body?: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const body = await request.text();
    calls.push({
      url: request.url,
      method: request.method,
      ...(body === "" ? {} : { body: JSON.parse(body) }),
    });
    return respond(new URL(request.url));
  };
  return { calls, api: createApiClient(routes, fetch) };
}

test("accounts sign in under /api/, beside me, which says who the session belongs to", async () => {
  const { calls, api } = serve((url) =>
    url.pathname.endsWith("/me")
      ? Response.json({ me: { ...ada, spaceID: "space-ada" } })
      : Response.json(
          url.pathname.endsWith("/verify")
            ? { account: { ...ada, spaceID: "space-ada" } }
            : { kind: "sent" },
        ),
  );
  const accounts = httpAccountClient(api);
  const signedInAs = vi.fn(async (_user: User) => {});
  const signIn = httpSignIn(api, signedInAs);
  expect(await accounts.current()).toEqual(ada);
  await signIn.requestCode("ada@example.com");
  expect(signedInAs).not.toHaveBeenCalled();
  await signIn.verifyCode("ada@example.com", "123456");
  expect(signedInAs).toHaveBeenCalledWith(ada);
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

test("refusals reject with the server's message, and a key that changed elsewhere with KEY_CONFLICT", async () => {
  const refusal = (code: string, status: number, message: string) =>
    Response.json({ defined: code === "KEY_CONFLICT", code, status, message }, { status });
  const { api } = serve((url) =>
    url.pathname.endsWith("/keys")
      ? refusal("KEY_CONFLICT", 409, "Your key changed on another device")
      : refusal("BAD_REQUEST", 400, "That code is wrong or has expired"),
  );
  const signedInAs = vi.fn(async (_user: User) => {});
  await expect(httpSignIn(api, signedInAs).verifyCode("ada@example.com", "000000")).rejects.toThrow(
    "That code is wrong or has expired",
  );
  expect(signedInAs).not.toHaveBeenCalled();
  await expect(
    httpKeyClient(api).save(accountKeys[ada.userID]!.bundle, null),
  ).rejects.toMatchObject({
    code: "KEY_CONFLICT",
    message: "Your key changed on another device",
  });
});

test("key bundles, and the account a save moves, are parsed on arrival", async () => {
  const { bundle } = accountKeys[ada.userID]!;
  const keys = (answer: object) => httpKeyClient(serve(() => Response.json(answer)).api);
  expect(await keys({ bundle }).read()).toEqual(bundle);
  expect(await keys({ account: ada }).save(bundle, null)).toEqual(ada);
  await expect(keys({}).save(bundle, null)).rejects.toThrow();
  await expect(keys({ bundle: { keyID: "k" } }).read()).rejects.toThrow();
});

test("openSession reaches every route through its client, and never the page's fetch", async () => {
  const page = vi.spyOn(globalThis, "fetch");
  const { calls, api } = serve((url) =>
    Response.json(url.pathname.endsWith("/keys") ? { bundle: null } : { me: ada }),
  );
  const session = openSession({
    name: "shelled",
    data: fakeData().data,
    deviceKeys: memoryDeviceKeys(),
    session: memorySessionCache(),
    device: fakeDevice(),
    api,
  });
  try {
    await waitForEncryption(session, "needs-passphrase");
    expect(new Set(calls.map(({ url }) => url))).toEqual(new Set([`${routes}me`, `${routes}keys`]));
    expect(page).not.toHaveBeenCalled();
  } finally {
    session.close();
    page.mockRestore();
  }
});
