import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { defineConfig, lazyPlugins } from "vite-plus";
import type { Plugin, ViteDevServer } from "vite-plus";
import { VitePWA } from "vite-plugin-pwa";
import type notebookWorker from "./worker/index";

const PORT = 1420;
const SYNC_IN_DEV = "http://localhost:8788";

const CALDAV_PATH = "/api/caldav";

/**
 * In development no Worker serves the page: `server.proxy` hands `/api/` to `pnpm dev:api`, and
 * this runs the notebook's Worker for the one route that is its own.
 */
function caldavInDev(): Plugin {
  const sync = {
    fetch: (request: Request) =>
      fetch(new Request(new URL(new URL(request.url).pathname, SYNC_IN_DEV), request)),
  };
  async function relay(
    server: ViteDevServer,
    incoming: IncomingMessage,
    outgoing: ServerResponse,
  ): Promise<void> {
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === "string") headers.set(name, value);
    }
    const request = new Request(`http://localhost:${PORT}${CALDAV_PATH}`, {
      method: incoming.method,
      headers,
      body: incoming.method === "POST" ? Readable.toWeb(incoming) : undefined,
      duplex: "half",
    });
    // Loaded through Vite, as the Worker imports workspace packages that are TypeScript source.
    const loaded = await server.ssrLoadModule("/worker/index.ts");
    const worker: typeof notebookWorker = loaded.default;
    const answer = await worker.fetch(request, { SYNC: sync });
    outgoing.writeHead(answer.status, Object.fromEntries(answer.headers));
    outgoing.end(Buffer.from(await answer.arrayBuffer()));
  }
  return {
    name: "notebook-caldav-in-dev",
    configureServer(server) {
      server.middlewares.use(CALDAV_PATH, (incoming, outgoing, next) => {
        relay(server, incoming, outgoing).catch(next);
      });
    },
  };
}

export default defineConfig({
  plugins: lazyPlugins(() => [
    caldavInDev(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        id: "/",
        name: "Notebook by Early Bird",
        short_name: "Notebook",
        description: "Daily notes and tasks, kept on your device.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        categories: ["productivity"],
        background_color: "#0b0a09",
        theme_color: "#0b0a09",
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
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
    port: PORT,
    strictPort: true,
    // Names the app, as the notebook's Worker does in production (worker/index.ts).
    proxy: { "/api/": { target: SYNC_IN_DEV, headers: { "earlybird-app": "notebook" } } },
  },

  test: {
    include: ["tests/**/*.test.ts"],
  },
});
