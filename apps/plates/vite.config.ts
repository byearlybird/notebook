import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";

// The page Tauri bundles into the iOS app (src-tauri/tauri.conf.json), built as a plain
// Vite page.
export default defineConfig({
  plugins: lazyPlugins(() => [react(), tailwindcss()]),

  // The database's worker (src/db.worker.ts) is a module, as StarlingDB loads its wasm by URL.
  worker: { format: "es" },

  server: {
    port: 1426,
    strictPort: true,
    // `tauri ios dev` sets this to the address a phone can reach the dev server at
    host: process.env.TAURI_DEV_HOST || false,
  },

  test: {
    include: ["tests/**/*.test.ts"],
  },
});
