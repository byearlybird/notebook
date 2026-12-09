import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";
import { VitePWA } from "vite-plugin-pwa";

// The page the `earlybird-plates` Worker serves (wrangler.jsonc), installable to a home screen.
export default defineConfig({
  plugins: lazyPlugins(() => [
    react(),
    tailwindcss(),
    VitePWA({
      // A new version waits until the user accepts the in-app prompt (@studio/app's UpdatePrompt)
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        id: "/",
        name: "Plates by Early Bird",
        short_name: "Plates",
        description: "Log how full and how healthy each meal was, in seconds.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        categories: ["food", "health"],
        background_color: "#0b0a09",
        theme_color: "#0b0a09",
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // The whole page is kept for offline use, StarlingDB's wasm included
        globPatterns: ["**/*.{js,css,html,png,woff2,wasm}"],
        navigateFallback: "/index.html",
        // The Worker answers /api/, so the service worker never serves the page there
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ]),

  // The database's worker (src/db.worker.ts) is a module, as StarlingDB loads its wasm by URL.
  worker: { format: "es" },

  server: {
    port: 1426,
    strictPort: true,
    // As the Worker does in production (worker/index.ts): `pnpm dev:sync` answers /api/
    proxy: { "/api/": "http://localhost:8788" },
  },

  test: {
    include: ["tests/**/*.test.ts"],
  },
});
