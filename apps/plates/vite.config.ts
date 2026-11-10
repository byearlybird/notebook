import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";
import { VitePWA } from "vite-plugin-pwa";

// The Worker (worker/index.ts) runs in workerd beside the client in dev and preview, with its
// Durable Objects and D1. Tests use vitest.config.ts, which leaves the Cloudflare plugin out.
export default defineConfig({
  plugins: lazyPlugins(() => [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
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
        // The Worker answers /relay/, so the service worker never serves the app shell there
        navigateFallbackDenylist: [/^\/relay\//],
      },
    }),
    cloudflare(),
  ]),

  server: {
    port: 1426,
    strictPort: true,
  },
});
