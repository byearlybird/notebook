import { afterAll, expect, test } from "bun:test";
import { MAX_RECAP_CHARS } from "@studio/contract";
import { createTestHarness } from "wrangler";

/** Runs the Worker in workerd. */
const server = createTestHarness({
  root: new URL("..", import.meta.url).pathname,
  // An empty key, even over .dev.vars, so recaps fail before any request leaves
  workers: [{ configPath: "wrangler.jsonc", secrets: { OPENAI_API_KEY: "" } }],
});
await server.listen();
const worker: { fetch(url: URL, init?: RequestInit): Promise<Response> } = await server
  .getWorker()
  .getExport();
afterAll(() => server.close());

const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  worker.fetch(new URL(path, "http://localhost"), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

test("other sites, other methods and other routes are refused", async () => {
  const crossSite = await post(
    "/api/ai/recap",
    { text: "toast" },
    { "sec-fetch-site": "cross-site" },
  );
  expect(crossSite.status).toBe(403);
  expect((await post("/api/ai/nope", {})).status).toBe(404);
  expect((await worker.fetch(new URL("/api/ai/recap", "http://localhost"))).status).toBe(404);
});

test("a recap is refused without text, with blank text, and with text over the cap", async () => {
  for (const body of [
    {},
    { text: 42 },
    { text: "   " },
    { text: "x".repeat(MAX_RECAP_CHARS + 1) },
  ]) {
    expect((await post("/api/ai/recap", body)).status).toBe(400);
  }
});

test("an IP that keeps asking for recaps is refused", async () => {
  const statuses: number[] = [];
  // Twice the limit and one more, as a new minute may start between requests.
  for (let request = 0; request < 11; request += 1) {
    const answer = await post(
      "/api/ai/recap",
      { text: "toast" },
      { "cf-connecting-ip": "203.0.113.7" },
    );
    statuses.push(answer.status);
  }
  expect(statuses[0]).toBe(502);
  expect(statuses).toContain(429);
});
