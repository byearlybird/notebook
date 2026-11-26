import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";

const PLATFORM_BY_MODE: Partial<Record<string, string>> = { web: "web", test: "none" };

// One page, two builds. By default it is the page Tauri bundles into the macOS and iOS apps
// (src-tauri/tauri.conf.json), and in development it reaches earlybird-sync on its own dev server
// (`pnpm dev:sync`). `--mode web` builds it for the browser into `dist-web`, which the Worker in
// `worker/` serves at notebook.byearlybird.com, and its dev server forwards `/api/` to
// earlybird-sync, as the Worker does, so the page reaches the server on its own origin.
export default defineConfig(({ mode }) => {
  const web = mode === "web";
  const platformFile = PLATFORM_BY_MODE[mode] ?? "tauri";
  const platform = fileURLToPath(new URL(`./src/platform/${platformFile}.ts`, import.meta.url));
  return {
    plugins: lazyPlugins(() => [react(), tailwindcss()]),

    // TypeScript reads `#platform` from package.json's `imports`, which names `none.ts`, as tests do.
    resolve: { alias: { "#platform": platform } },

    // SQLite's wasm build finds its .wasm file next to its own module, which prebundling moves.
    optimizeDeps: { exclude: web ? ["@sqlite.org/sqlite-wasm"] : [] },

    build: { outDir: web ? "dist-web" : "dist" },

    server: {
      port: 1420,
      strictPort: true,
      // `tauri ios dev` sets this to the address a phone can reach the dev server at
      host: process.env.TAURI_DEV_HOST || false,
      proxy: web ? { "/api/": "http://localhost:8788" } : undefined,
    },

    test: {
      include: ["tests/**/*.test.ts"],
    },
  };
});
