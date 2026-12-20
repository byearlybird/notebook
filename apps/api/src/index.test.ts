import { exports } from "cloudflare:workers";
import { expect, test } from "vite-plus/test";
import { MAX_RECAP_CHARS } from "@studio/contract";

const post = (path: string, headers: Record<string, string>) =>
  exports.default.fetch(new URL(path, "http://localhost"), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ text: "toast" }),
  });

test("a request names a known app, and other sites and other methods are refused", async () => {
  expect((await post("/api/ai/recap", {})).status).toBe(400);
  expect((await post("/api/ai/recap", { "earlybird-app": "nope" })).status).toBe(400);

  const notebook = { "earlybird-app": "notebook" };
  expect(
    (await post("/api/ai/recap", { ...notebook, "sec-fetch-site": "cross-site" })).status,
  ).toBe(403);
  // Past the check, a sync without a session is a 401.
  const sync = "/api/database/sync?space=s&database=main";
  expect((await post(sync, { ...notebook, "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await post(sync, notebook)).status).toBe(401);
  expect((await post("/api/ai/nope", notebook)).status).toBe(404);
  const get = await exports.default.fetch(new URL("/api/ai/recap", "http://localhost"), {
    headers: notebook,
  });
  expect(get.status).toBe(404);
});

test("a recap is refused without text, with blank text, and with text over the cap", async () => {
  for (const body of [
    {},
    { text: 42 },
    { text: "   " },
    { text: "x".repeat(MAX_RECAP_CHARS + 1) },
  ]) {
    const answer = await exports.default.fetch(new URL("/api/ai/recap", "http://localhost"), {
      method: "POST",
      headers: { "content-type": "application/json", "earlybird-app": "notebook" },
      body: JSON.stringify(body),
    });
    expect(answer.status).toBe(400);
  }
});
