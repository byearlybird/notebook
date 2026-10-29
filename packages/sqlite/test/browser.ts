// Checks the package in headless Chromium, against real OPFS, Web Locks and tabs, served by Vite
// with no cross-origin isolation headers. Not part of `pnpm test`, which has no browser.
//
//   pnpm --filter @byearlybird/sqlite test:browser [--build] [--headed]
//
// The page imports `dist/`, built first by the script. `--build` checks a production build, as
// `vite build` bundles the worker and SQLite's wasm, served by `vite preview`; without it, Vite's dev
// server serves `dist/` as is.
//
// Needs a Playwright Chromium: `pnpm exec playwright-core install chromium` once, or set
// CHROMIUM_PATH to an existing Chrome/Chromium binary.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import type { Page } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, createServer, preview } from "vite";
import type { TestTab } from "./browser.client";

const { values: args } = parseArgs({
  options: {
    build: { type: "boolean", default: false },
    headed: { type: "boolean", default: false },
  },
});

const root = new URL(".", import.meta.url).pathname;
const outDir = mkdtempSync(join(tmpdir(), "starling-sqlite-"));
// The page imports the package by name, so what runs is the build in `dist/`, as a consumer gets it.
const config = {
  root,
  configFile: false,
  logLevel: "warn",
  resolve: { alias: { "@byearlybird/sqlite": join(root, "../dist/index.js") } },
} as const;
const network = { host: "127.0.0.1", port: 0 };
let server: { resolvedUrls: { local: string[] } | null; close(): Promise<void> };
if (args.build) {
  await build({
    ...config,
    build: { outDir, emptyOutDir: true, rollupOptions: { input: join(root, "browser.html") } },
  });
  server = await preview({ ...config, build: { outDir }, preview: network });
} else {
  const dev = await createServer({ ...config, server: network });
  await dev.listen();
  server = dev;
}
const browser = await chromium.launch({
  headless: !args.headed,
  executablePath: process.env.CHROMIUM_PATH,
});

type TabWindow = { tab: TestTab };
const isolated = (page: Page) => page.evaluate(() => (window as unknown as TabWindow).tab.isolated);
const put = (page: Page, key: string, value: number) =>
  page.evaluate(([key, value]) => (window as unknown as TabWindow).tab.put(key, value), [
    key,
    value,
  ] as const);
const get = (page: Page, key: string) =>
  page.evaluate((key) => (window as unknown as TabWindow).tab.get(key), key);
const deleteData = (page: Page) =>
  page.evaluate(() => (window as unknown as TabWindow).tab.deleteData());

async function openTab(): Promise<Page> {
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(`[browser] ${error}`));
  await page.goto(`${server.resolvedUrls!.local[0]}browser.html`);
  await page.waitForFunction(() => "tab" in window, null, { timeout: 10_000 });
  return page;
}

const context = await browser.newContext();
try {
  const first = await openTab();
  assert.equal(await isolated(first), false, "served without COOP/COEP");
  await put(first, "a", 1);

  const second = await openTab();
  assert.equal(await get(second, "a"), 1, "a second tab reads through the owner");

  // The first tab's worker owns the database; closing it hands the files to the second's.
  await first.close();
  await put(second, "b", 2);
  assert.equal(await get(second, "a"), 1, "data outlives the owner's tab");
  assert.equal(await get(second, "b"), 2, "the new owner writes");

  await second.reload();
  await second.waitForFunction(() => "tab" in window, null, { timeout: 10_000 });
  assert.equal(await get(second, "b"), 2, "data outlives a reload");

  const third = await openTab();
  await deleteData(third);
  assert.equal(await get(second, "b"), undefined, "delete empties it for every tab");
  console.log("@byearlybird/sqlite works in the browser");
} finally {
  await browser.close();
  await server.close();
  rmSync(outDir, { recursive: true, force: true });
}
