import { exports } from "cloudflare:workers";
import { expect, test } from "bun:test";

const post = (path: string, headers: Record<string, string>) =>
  exports.default.fetch(new URL(path, "http://localhost"), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: "{}",
  });

test("a request names a known app, and other sites and other methods are refused", async () => {
  expect((await post("/api/auth/sign-out", {})).status).toBe(400);
  expect((await post("/api/auth/sign-out", { "earlybird-app": "nope" })).status).toBe(400);

  const notebook = { "earlybird-app": "notebook" };
  expect(
    (await post("/api/auth/sign-out", { ...notebook, "sec-fetch-site": "cross-site" })).status,
  ).toBe(403);
  // Past the check, a sync without a session is a 401.
  const sync = "/api/database/sync?space=s&database=main";
  expect((await post(sync, { ...notebook, "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await post(sync, notebook)).status).toBe(401);
  expect((await post("/api/nope", notebook)).status).toBe(404);
  const get = await exports.default.fetch(new URL("/api/auth/sign-out", "http://localhost"), {
    headers: notebook,
  });
  expect(get.status).toBe(404);
});
