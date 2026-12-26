import { afterAll, mock } from "bun:test";
import { plugin } from "bun";
import { createTestHarness } from "wrangler";

/**
 * Runs the Worker, its D1 database and its Durable Objects in workerd, and lets tests, which run in
 * Bun, import them from `cloudflare:workers`. So a test that calls the Worker through `exports`
 * runs it in workerd, and one that imports a module runs that module in Bun against real storage.
 * Every file shares one database, so each uses email addresses of its own.
 */
const server = createTestHarness({
  root: import.meta.dir,
  workers: [{ configPath: "wrangler.test.jsonc" }],
});
await server.listen();
const worker = server.getWorker();
await worker.applyD1Migrations("ACCOUNTS");
const env = await worker.getEnv();
const api: { fetch(url: URL, init?: RequestInit): Promise<Response> } = await worker.getExport();

/** Repeats what the Worker logged on this console, where tests read the sign-in codes. */
async function fetchAndLog(url: URL, init?: RequestInit): Promise<Response> {
  const response = await api.fetch(url, init);
  for (const { message } of server.getLogs()) console.log(message);
  server.clearLogs();
  return response;
}

void mock.module("cloudflare:workers", () => ({
  env,
  exports: { default: { fetch: fetchAndLog } },
  // StarlingDB's module extends this as it loads. The objects themselves run in workerd.
  DurableObject: class {},
}));

// Workers import wasm as a compiled module, where Bun gives its path.
plugin({
  name: "wasm-as-module",
  setup(build) {
    build.onLoad({ filter: /\.wasm$/ }, async ({ path }) => ({
      loader: "object",
      exports: { default: new WebAssembly.Module(await Bun.file(path).arrayBuffer()) },
    }));
  },
});

afterAll(() => server.close());
