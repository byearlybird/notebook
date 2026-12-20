import { exports } from "cloudflare:workers";
import { expect, test } from "vite-plus/test";

const post = (path: string, headers: Record<string, string>) =>
  exports.default.fetch(new URL(path, "http://localhost"), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ text: "toast" }),
  });

test("a request names a known app, and the ai routes refuse other sites and other methods", async () => {
  expect((await post("/api/ai/recap", {})).status).toBe(400);
  expect((await post("/api/ai/recap", { "earlybird-app": "nope" })).status).toBe(400);

  const notebook = { "earlybird-app": "notebook" };
  expect(
    (await post("/api/ai/recap", { ...notebook, "sec-fetch-site": "cross-site" })).status,
  ).toBe(403);
  expect((await post("/api/ai/nope", notebook)).status).toBe(404);
  const get = await exports.default.fetch(new URL("/api/ai/recap", "http://localhost"), {
    headers: notebook,
  });
  expect(get.status).toBe(405);
});
