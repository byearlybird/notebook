import { defineConfig } from "vite-plus";

// The source starts its worker from `./worker.ts`, so workspace apps and tests use the source as
// they do every package here; the bundle names the built file instead.
const workerURL = {
  name: "built-worker-url",
  renderChunk: (code: string) => code.replaceAll('new URL("./worker.ts"', 'new URL("./worker.js"'),
};

export default defineConfig({
  // Bundled, so the source's imports need no extensions. The worker is its own entry because
  // `index.ts` starts it by URL.
  pack: {
    entry: ["src/index.ts", "src/worker.ts"],
    platform: "browser",
    dts: true,
    sourcemap: true,
    plugins: [workerURL],
  },
  // Node runs SQLite in memory, and Node's own Web Locks and BroadcastChannel connect "tabs", each an
  // owner and a client in one process. OPFS and real tabs are `pnpm test:browser`'s.
  test: { name: "sqlite", include: ["src/**/*.test.ts"] },
});
