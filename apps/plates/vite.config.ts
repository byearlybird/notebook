import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";
import { VitePWA } from "vite-plugin-pwa";

// The Worker (worker/index.ts) and earlybird-sync run in workerd beside the client in dev and
// preview, with sync's Durable Objects and D1. Tests use vitest.config.ts, which leaves the
// Cloudflare plugin out.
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
        // Precache the app shell so the app works offline
        globPatterns: ["**/*.{js,css,html,png,woff2}"],
        navigateFallback: "/index.html",
        // The Worker answers /api/, so the service worker never serves the app shell there
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
    // earlybird-sync (apps/sync) runs beside the app's Worker, which forwards /api/ to it
    cloudflare({ auxiliaryWorkers: [{ configPath: "../sync/wrangler.jsonc" }] }),
  ]),

  server: {
    port: 1426,
    strictPort: true,
  },
});
