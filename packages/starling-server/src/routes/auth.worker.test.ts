import { env, exports } from "cloudflare:workers";
import { relayRoute } from "../relay/http";
import { expect, test, vi } from "vite-plus/test";
import type { User } from "@byearlybird/starling-protocol/account";
import { parsePull } from "@byearlybird/starling-protocol/sync";
import { valid } from "@byearlybird/starling-protocol/test-utils";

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
    expect((await post("/api/auth/code", { email })).status).toBe(200);
    const code = sent.at(-1)!.match(/\b\d{6}\b/)![0];
    const verified = await post("/api/auth/verify", { email, code });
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
    expect(await (await request("/api/me", { cookie: ada.cookie })).json()).toEqual({
      me: ada.account,
    });
    expect(await (await request("/api/me")).json()).toEqual({ me: null });

    const push = (spaceID: string, cookie?: string) =>
      post("/api/sync/push", pushBody(spaceID), { cookie });
    const pull = (spaceID: string, cookie?: string) =>
      request(`/api/sync/pull?space=${spaceID}&device=other&after=0`, { cookie });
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
      (await request(`/api/sync/events?space=${ada.account.spaceID}`, { cookie: grace.cookie }))
        .status,
    ).toBe(403);
    expect(
      (await (await pull(grace.account.spaceID, grace.cookie)).json<{ records: unknown[] }>())
        .records,
    ).toEqual([]);

    expect(
      (await post("/api/auth/sign-out", {}, { cookie: ada.cookie })).headers.get("set-cookie"),
    ).toContain("session=;");
    expect((await push(ada.account.spaceID, ada.cookie)).status).toBe(401);
    expect(await (await request("/api/me", { cookie: ada.cookie })).json()).toEqual({ me: null });
  } finally {
    restore();
  }
});

test("deleting an account ends its session and removes what it synced", async () => {
  const { request, post, signIn, restore } = testWorker();
  try {
    expect((await post("/api/auth/delete-account", {})).status).toBe(401);

    const ada = await signIn("ada-deleted@example.com");
    const pull = (spaceID: string, cookie: string) =>
      request(`/api/sync/pull?space=${spaceID}&device=other&after=0`, { cookie });
    expect(
      (await post("/api/sync/push", pushBody(ada.account.spaceID), { cookie: ada.cookie })).status,
    ).toBe(200);

    const deleted = await post("/api/auth/delete-account", {}, { cookie: ada.cookie });
    expect(deleted.status).toBe(200);
    expect(deleted.headers.get("set-cookie")).toContain("session=;");
    expect(await (await request("/api/me", { cookie: ada.cookie })).json()).toEqual({ me: null });
    expect((await pull(ada.account.spaceID, ada.cookie)).status).toBe(401);

    // The same email starts over: a new account, and nothing left in the old space.
    const again = await signIn("ada-deleted@example.com");
    expect(again.account.userID).not.toBe(ada.account.userID);
    expect(
      await env.SPACES.getByName(ada.account.spaceID).pull(valid(parsePull("other", 0))),
    ).toMatchObject({ kind: "page", page: { records: [] } });
  } finally {
    restore();
  }
});

test("me extends a session in use and its cookie, and leaves a fresh one alone", async () => {
  const { request, signIn, restore } = testWorker();
  try {
    const { account, cookie } = await signIn("renewed@example.com");
    const fresh = await request("/api/me", { cookie });
    expect(fresh.headers.get("set-cookie")).toBeNull();

    // As if the session were signed in two days ago.
    await env.ACCOUNTS.prepare("UPDATE sessions SET expires_at_ms = expires_at_ms - ?")
      .bind(2 * 24 * 60 * 60_000)
      .run();
    const renewed = await request("/api/me", { cookie });
    expect(await renewed.json()).toEqual({ me: account });
    const setCookie = renewed.headers.get("set-cookie")!;
    expect(setCookie.split(";")[0]).toBe(cookie);
    const expires = Date.parse(setCookie.match(/Expires=([^;]+)/)![1]!);
    expect(expires).toBeGreaterThan(Date.now() + 89 * 24 * 60 * 60_000);
    expect(setCookie).toContain("HttpOnly");
  } finally {
    restore();
  }
});

test("wrong codes, malformed input, cross-site requests and repeated requests are refused", async () => {
  // Storage lasts for the whole file, so this uses an address the other test does not.
  const { sent, post, restore } = testWorker();
  try {
    expect((await post("/api/auth/code", { email: "not an email" })).status).toBe(400);
    expect(
      (
        await post(
          "/api/auth/code",
          { email: "lovelace@example.com" },
          { headers: { "sec-fetch-site": "cross-site" } },
        )
      ).status,
    ).toBe(403);
    expect(sent).toEqual([]);

    expect((await post("/api/auth/code", { email: "lovelace@example.com" })).status).toBe(200);
    const code = sent.at(-1)!.match(/\b\d{6}\b/)![0];
    const wrong = await post("/api/auth/verify", {
      email: "lovelace@example.com",
      code: code === "000000" ? "000001" : "000000",
    });
    expect(wrong.status).toBe(400);
    expect(wrong.headers.get("set-cookie")).toBeNull();
    expect(
      (
        await post(
          "/api/auth/verify",
          { email: "lovelace@example.com", code },
          { headers: { "sec-fetch-site": "same-site" } },
        )
      ).status,
    ).toBe(403);

    for (let i = 0; i < 4; i++) await post("/api/auth/code", { email: "lovelace@example.com" });
    const limited = await post("/api/auth/code", { email: "lovelace@example.com" });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(sent).toHaveLength(5);
  } finally {
    restore();
  }
});

test("every route lives under /api/, unknown paths and methods there are refused, and other paths are the app's", async () => {
  const { request, restore } = testWorker();
  try {
    expect((await request("/api/auth/session")).status).toBe(404);
    expect((await request("/api/nowhere")).status).toBe(404);
    expect((await request("/api/auth/code")).status).toBe(405);
    expect((await request("/api/keys", { method: "PUT" })).status).toBe(405);
    // The test Worker answers whatever `serve` leaves to it with its own 404, as an app's assets would.
    for (const path of ["/api", "/elsewhere"]) {
      expect(await (await request(path)).text()).toBe("Not found");
    }
  } finally {
    restore();
  }
});

test("the relay has none of the account routes' names, so neither can shadow the other", () => {
  for (const name of [
    "auth/code",
    "auth/verify",
    "auth/sign-out",
    "auth/delete-account",
    "me",
    "keys",
  ])
    expect(relayRoute(name)).toBeUndefined();
});
