import { exports } from "cloudflare:workers";
import { expect, test } from "vite-plus/test";

const post = (path: string, headers: Record<string, string>) =>
  exports.default.fetch(new URL(path, "http://localhost"), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ text: "toast" }),
  });

test("a request names a known app, and the ai routes refuse other sites and other methods", async () => {
  expect((await post("/api/ai/icon", {})).status).toBe(400);
  expect((await post("/api/ai/icon", { "earlybird-app": "nope" })).status).toBe(400);

  const plates = { "earlybird-app": "plates" };
  expect((await post("/api/ai/icon", { ...plates, "sec-fetch-site": "cross-site" })).status).toBe(
    403,
  );
  expect((await post("/api/ai/nope", plates)).status).toBe(404);
  const get = await exports.default.fetch(new URL("/api/ai/icon", "http://localhost"), {
    headers: plates,
  });
  expect(get.status).toBe(405);
});
