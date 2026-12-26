import { env, exports } from "cloudflare:workers";
import { expect, test, vi } from "vite-plus/test";
import type { User } from "@studio/contract";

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
        "earlybird-app": "notebook",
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

const SYNC = { v: 2 };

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

    const sync = (spaceID: string, cookie?: string) =>
      post(`/api/database/sync?space=${spaceID}&database=main`, SYNC, { cookie });
    expect((await sync(ada.account.spaceID)).status).toBe(401);
    expect((await sync(ada.account.spaceID, ada.cookie)).status).toBe(200);

    const grace = await signIn("grace@example.com");
    expect((await sync(ada.account.spaceID, grace.cookie)).status).toBe(403);
    expect((await sync(grace.account.spaceID, grace.cookie)).status).toBe(200);

    expect(
      (await post("/api/auth/sign-out", {}, { cookie: ada.cookie })).headers.get("set-cookie"),
    ).toContain("session=;");
    expect((await sync(ada.account.spaceID, ada.cookie)).status).toBe(401);
    expect(await (await request("/api/me", { cookie: ada.cookie })).json()).toEqual({ me: null });
  } finally {
    restore();
  }
});

test("malformed emails and codes are refused before anything is sent", async () => {
  const { sent, post, restore } = testWorker();
  const refusal = async (path: string, body: object) => {
    const answer = await post(path, body);
    expect(answer.status).toBe(400);
    return (await answer.json<{ message: string }>()).message;
  };
  try {
    for (const email of [
      "",
      "ada",
      "ada@example",
      "a b@example.com",
      7,
      `${"a".repeat(250)}@example.com`,
      // Long enough to hang the pattern, which the length check has to spare it.
      `a@${".".repeat(200_000)}@`,
    ]) {
      expect(await refusal("/api/auth/code", { email })).toBe("Invalid email address");
    }
    for (const code of ["12345", "1234567", "abcdef", 123456]) {
      expect(await refusal("/api/auth/verify", { email: "ada@example.com", code })).toBe(
        "Invalid sign-in code: codes are six digits",
      );
    }
    expect(sent).toEqual([]);
  } finally {
    restore();
  }
});

test("deleting an account ends its session and removes what it synced", async () => {
  const { request, post, signIn, restore } = testWorker();
  try {
    expect((await post("/api/auth/delete-account", {})).status).toBe(401);

    const ada = await signIn("ada-deleted@example.com");
    const sync = (spaceID: string, cookie: string) =>
      post(`/api/database/sync?space=${spaceID}&database=main`, SYNC, { cookie });
    expect((await sync(ada.account.spaceID, ada.cookie)).status).toBe(200);

    const deleted = await post("/api/auth/delete-account", {}, { cookie: ada.cookie });
    expect(deleted.status).toBe(200);
    expect(deleted.headers.get("set-cookie")).toContain("session=;");
    expect(await (await request("/api/me", { cookie: ada.cookie })).json()).toEqual({ me: null });
    expect((await sync(ada.account.spaceID, ada.cookie)).status).toBe(401);

    const again = await signIn("ada-deleted@example.com");
    expect(again.account.userID).not.toBe(ada.account.userID);
    expect(again.account.spaceID).not.toBe(ada.account.spaceID);
    const old = env.DATABASES.getByName(ada.account.spaceID);
    const answer = await old.fetch("http://localhost/", {
      method: "POST",
      body: JSON.stringify(SYNC),
    });
    expect(answer.status).toBe(410);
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

test("every route lives under /api/, and unknown paths, there or elsewhere, and unknown methods are not found", async () => {
  const { request, restore } = testWorker();
  try {
    expect((await request("/api/auth/session")).status).toBe(404);
    expect((await request("/api/nowhere")).status).toBe(404);
    expect((await request("/api/auth/code")).status).toBe(404);
    expect((await request("/api/keys", { method: "PUT" })).status).toBe(404);
    for (const path of ["/api", "/elsewhere"]) expect((await request(path)).status).toBe(404);
  } finally {
    restore();
  }
});
