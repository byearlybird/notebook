import { afterEach, expect, setSystemTime, test } from "bun:test";
import { MAX_RECAP_CHARS } from "@studio/contract";
import { createAI } from "../src/index";

// An empty key, so recaps fail before any request leaves
const serveAI = createAI({
  openAIKey: "",
  requesterIP: (request) => request.headers.get("test-ip") ?? "",
});
afterEach(() => setSystemTime());

const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  serveAI(
    new Request(new URL(path, "http://localhost"), {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );

test("other sites, other methods and other routes are refused", async () => {
  const crossSite = await post(
    "/api/ai/recap",
    { text: "toast" },
    { "sec-fetch-site": "cross-site" },
  );
  expect(crossSite.status).toBe(403);
  expect((await post("/api/ai/nope", {})).status).toBe(404);
  expect((await serveAI(new Request("http://localhost/api/ai/recap"))).status).toBe(404);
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

test("an IP that keeps asking for recaps is refused until the next minute", async () => {
  setSystemTime(new Date("2026-01-01T00:00:00Z"));
  const askFrom = async (ip: string) =>
    (await post("/api/ai/recap", { text: "toast" }, { "test-ip": ip })).status;

  // 502, as the key is empty: the limit let them through
  for (let request = 0; request < 5; request += 1) expect(await askFrom("203.0.113.7")).toBe(502);
  expect(await askFrom("203.0.113.7")).toBe(429);
  expect(await askFrom("203.0.113.8")).toBe(502);

  setSystemTime(new Date("2026-01-01T00:01:00Z"));
  expect(await askFrom("203.0.113.7")).toBe(502);
});
