import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";

// The page Tauri bundles into the macOS and iOS apps (src-tauri/tauri.conf.json), built as a plain
// Vite page. In development it reaches earlybird-sync on its own dev server (`pnpm dev:sync`).
export default defineConfig({
  plugins: lazyPlugins(() => [react(), tailwindcss()]),

  server: {
    port: 1420,
    strictPort: true,
    // `tauri ios dev` sets this to the address a phone can reach the dev server at
    host: process.env.TAURI_DEV_HOST || false,
  },

  test: {
    include: ["tests/**/*.test.ts"],
  },
});
