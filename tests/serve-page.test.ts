import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPage } from "../server/serve-page";

const directory = await mkdtemp(join(tmpdir(), "notebook-page-"));
afterAll(() => rm(directory, { recursive: true }));

const PAGE = "<!doctype html><title>Notebook</title>";
await Bun.write(`${directory}/index.html`, PAGE);
await Bun.write(`${directory}/sw.js`, "self.skipWaiting();");
await Bun.write(`${directory}/assets/index-abc123.js`, "console.log('hello');");
const servePage = await loadPage(directory, "https://starling.example.com");

const get = (path: string, headers: Record<string, string> = {}) =>
  servePage(new Request(new URL(path, "https://notebook.byearlybird.com"), { headers }));

test("every route gets the page, but a missing file gets a 404", async () => {
  for (const path of ["/", "/tasks", "/day/2026-01-01"]) {
    const answer = get(path);
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe(PAGE);
  }
  expect(get("/assets/index-gone.js").status).toBe(404);
  expect(get("/workers/gone.wasm").status).toBe(404);
});

test("only files whose names hold a hash are kept without asking again", () => {
  expect(get("/assets/index-abc123.js").headers.get("cache-control")).toContain("immutable");
  // An installed page would otherwise go on running an old version
  for (const path of ["/", "/sw.js"]) {
    expect(get(path).headers.get("cache-control")).toBe("no-cache");
  }
});

test("a file the browser already holds isn't sent again", async () => {
  const etag = get("/sw.js").headers.get("etag") ?? "";
  const answer = get("/sw.js", { "if-none-match": etag });
  expect(answer.status).toBe(304);
  expect(await answer.text()).toBe("");
});

test("a browser that takes gzip gets the same file gzipped", async () => {
  const answer = get("/", { "accept-encoding": "gzip, br" });
  expect(answer.headers.get("content-encoding")).toBe("gzip");
  expect(Bun.gunzipSync(await answer.bytes())).toEqual(new TextEncoder().encode(PAGE));
});

test("the page can't be framed, and connects only to itself and Starling", () => {
  const directives = get("/").headers.get("content-security-policy")?.split("; ");
  expect(directives).toContain("frame-ancestors 'none'");
  expect(directives).toContain("connect-src 'self' https://starling.example.com");
});
