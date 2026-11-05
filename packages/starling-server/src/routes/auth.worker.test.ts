import { env, exports } from "cloudflare:workers";
import { relayRoute } from "../relay/http";
import { createServer } from "../index";
import { expect, test, vi } from "vite-plus/test";
import type { User } from "@byearlybird/starling-protocol/account";

/** Requests to the Worker, and the sign-in emails development prints. */
function testWorker() {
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
  const post = (
    path: string,
    body: object,
    init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } & {
      cookie?: string;
    } = {},
  ) => request(path, { ...init, method: "POST", body: JSON.stringify(body) });
  /** Signs in over HTTP and returns the account with its session cookie. */
  async function signIn(
    email: string,
  ): Promise<{ account: User; cookie: string; setCookie: string }> {
    expect((await post("/relay/auth/code", { email })).status).toBe(200);
    const code = sent.at(-1)!.match(/\b\d{6}\b/)![0];
    const verified = await post("/relay/auth/verify", { email, code });
    expect(verified.status).toBe(200);
    const setCookie = verified.headers.get("set-cookie")!;
    return {
      account: (await verified.json<{ account: User }>()).account,
      cookie: setCookie.split(";")[0]!,
      setCookie,
    };
  }
  return {
    sent,
    request,
    post,
    signIn,
    restore: () => {
      log.mockRestore();
    },
  };
}

/** A device's first push, of one encrypted record. */
const pushBody = (spaceID: string) => ({
  spaceID,
  deviceID: "device",
  mutationID: 1,
  epoch: 1,
  records: [{ kind: "write", label: "r1", base: 0, format: 3, keyID: "key-1", payload: "opaque" }],
});

test("signing in with an emailed code opens the account's own space and nothing else", async () => {
  const { request, post, signIn, restore } = testWorker();
  try {
    const ada = await signIn("ada@example.com");
    expect(ada.setCookie).toContain("HttpOnly");
    expect(ada.setCookie).toContain("SameSite=Lax");
    expect(ada.setCookie).not.toContain("Secure");
    expect(await (await request("/relay/me", { cookie: ada.cookie })).json()).toEqual({
      me: ada.account,
    });
    expect(await (await request("/relay/me")).json()).toEqual({ me: null });

    const push = (spaceID: string, cookie?: string) =>
      post("/relay/sync/push", pushBody(spaceID), { cookie });
    const pull = (spaceID: string, cookie?: string) =>
      request(`/relay/sync/pull?space=${spaceID}&device=other&after=0`, { cookie });
    expect((await push(ada.account.spaceID)).status).toBe(401);
    expect((await push(ada.account.spaceID, ada.cookie)).status).toBe(200);
    expect(
      (await (await pull(ada.account.spaceID, ada.cookie)).json<{ records: unknown[] }>()).records,
    ).toHaveLength(1);

    const grace = await signIn("grace@example.com");
    expect((await push(ada.account.spaceID, grace.cookie)).status).toBe(403);
    expect((await pull(ada.account.spaceID, grace.cookie)).status).toBe(403);
    expect((await pull(ada.account.spaceID)).status).toBe(401);
    expect(
      (await request(`/relay/sync/events?space=${ada.account.spaceID}`, { cookie: grace.cookie }))
        .status,
    ).toBe(403);
    expect(
      (await (await pull(grace.account.spaceID, grace.cookie)).json<{ records: unknown[] }>())
        .records,
    ).toEqual([]);

    expect(
      (await post("/relay/auth/sign-out", {}, { cookie: ada.cookie })).headers.get("set-cookie"),
    ).toContain("session=;");
    expect((await push(ada.account.spaceID, ada.cookie)).status).toBe(401);
    expect(await (await request("/relay/me", { cookie: ada.cookie })).json()).toEqual({ me: null });
  } finally {
    restore();
  }
});

test("clients without cookies exchange a code for a token, which works as a bearer token until signing out", async () => {
  const { sent, request, post, restore } = testWorker();
  try {
    const email = "hopper@example.com";
    expect((await post("/relay/auth/code", { email })).status).toBe(200);
    const code = sent.at(-1)!.match(/\b\d{6}\b/)![0];
    const verified = await post("/relay/auth/token", { email, code });
    expect(verified.status).toBe(200);
    expect(verified.headers.get("set-cookie")).toBeNull();
    const { account, sessionToken } = await verified.json<{
      account: User;
      sessionToken: string;
    }>();
    const bearer = { headers: { authorization: `Bearer ${sessionToken}` } };
    expect(await (await request("/relay/me", bearer)).json()).toEqual({ me: account });
    expect((await post("/relay/sync/push", pushBody(account.spaceID), bearer)).status).toBe(200);
    expect((await post("/relay/auth/token", { email, code })).status).toBe(400);

    await post("/relay/auth/sign-out", {}, bearer);
    expect(await (await request("/relay/me", bearer)).json()).toEqual({ me: null });
  } finally {
    restore();
  }
});

test("wrong codes, malformed input, cross-site requests and repeated requests are refused", async () => {
  // Storage lasts for the whole file, so this uses an address the other test does not.
  const { sent, post, restore } = testWorker();
  try {
    expect((await post("/relay/auth/code", { email: "not an email" })).status).toBe(400);
    expect(
      (
        await post(
          "/relay/auth/code",
          { email: "lovelace@example.com" },
          { headers: { "sec-fetch-site": "cross-site" } },
        )
      ).status,
    ).toBe(403);
    expect(sent).toEqual([]);

    expect((await post("/relay/auth/code", { email: "lovelace@example.com" })).status).toBe(200);
    const code = sent.at(-1)!.match(/\b\d{6}\b/)![0];
    const wrong = await post("/relay/auth/verify", {
      email: "lovelace@example.com",
      code: code === "000000" ? "000001" : "000000",
    });
    expect(wrong.status).toBe(400);
    expect(wrong.headers.get("set-cookie")).toBeNull();
    expect(
      (
        await post(
          "/relay/auth/verify",
          { email: "lovelace@example.com", code },
          { headers: { "sec-fetch-site": "same-site" } },
        )
      ).status,
    ).toBe(403);

    for (let i = 0; i < 4; i++) await post("/relay/auth/code", { email: "lovelace@example.com" });
    const limited = await post("/relay/auth/code", { email: "lovelace@example.com" });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(sent).toHaveLength(5);
  } finally {
    restore();
  }
});

test("every route lives under /relay/, unknown paths and methods there are refused, and other paths are the app's", async () => {
  const { request, restore } = testWorker();
  try {
    expect((await request("/relay/auth/session")).status).toBe(404);
    expect((await request("/relay/nowhere")).status).toBe(404);
    expect((await request("/relay/auth/code")).status).toBe(405);
    expect((await request("/relay/keys", { method: "PUT" })).status).toBe(405);
    // The test Worker answers whatever `serve` leaves to it with its own 404, as an app's assets would.
    for (const path of ["/relay", "/elsewhere"]) {
      expect(await (await request(path)).text()).toBe("Not found");
    }
  } finally {
    restore();
  }
});

test("the relay has none of the account routes' names, so neither can shadow the other", () => {
  for (const name of ["auth/code", "auth/verify", "auth/sign-out", "me", "keys"])
    expect(relayRoute(name)).toBeUndefined();
});

test("a base path goes in front of relay/, and the paths without it are left to the app", async () => {
  const sent: string[] = [];
  const server = createServer<typeof env>({
    spaces: (env) => env.SPACES,
    accounts: (env) => env.ACCOUNTS,
    email:
      () =>
      async ({ text }) => {
        sent.push(text);
      },
    basePath: "/sync",
  });
  const serve = (path: string, init?: RequestInit) =>
    server.serve(new Request(new URL(path, "http://localhost"), init), env);
  const post = (path: string, body: object) =>
    serve(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })!;
  expect((await post("/sync/relay/auth/code", { email: "based@example.com" })).status).toBe(200);
  const verified = await post("/sync/relay/auth/verify", {
    email: "based@example.com",
    code: sent.at(-1)!.match(/\b\d{6}\b/)![0],
  });
  const cookie = verified.headers.get("set-cookie")!.split(";")[0]!;
  const me = await serve("/sync/relay/me", { headers: { cookie } })!;
  expect((await me.json<{ me: { email: string } }>()).me.email).toBe("based@example.com");
  expect(await (await serve("/sync/relay/keys", { headers: { cookie } })!).json()).toEqual({
    bundle: null,
  });
  for (const path of ["/relay/auth/code", "/relay/me", "/sync/auth/code", "/sync"])
    expect(serve(path)).toBeUndefined();
});
