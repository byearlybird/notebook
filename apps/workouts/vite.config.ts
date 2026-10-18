import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig, lazyPlugins } from "vite-plus";
import { VitePWA } from "vite-plugin-pwa";

// The Worker (worker/index.ts) runs in workerd beside the client in dev and preview, with its
// Durable Objects and D1.
export default defineConfig({
  plugins: lazyPlugins(() => [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      // A new version waits until the user accepts the in-app prompt (src/pwa.ts)
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        id: "/",
        name: "Workouts by Early Bird",
        short_name: "Workouts",
        description: "Plan workouts and track every set, offline.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        categories: ["fitness", "health"],
        background_color: "#201e1b",
        theme_color: "#201e1b",
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // Precache the app shell and the static exercise data so the app works offline
        globPatterns: ["**/*.{js,css,html,json,png,woff2}"],
        // exercises.json is ~0.9 MB
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: "/index.html",
        // The Worker answers /relay/, so the service worker never serves the app shell there
        navigateFallbackDenylist: [/^\/relay\//],
      },
    }),
    cloudflare(),
  ]),

  resolve: {
    alias: {
      $lib: fileURLToPath(new URL("./src/lib", import.meta.url)),
    },
  },

  server: {
    port: 1422,
    strictPort: true,
  },
});
