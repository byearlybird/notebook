import { createAI } from "./server/ai/create-ai";
import { bundleWorkers } from "@byearlybird/starling-client/bundle-workers";
import { createStarling } from "@byearlybird/starling-server";
import page from "./index.html";
import { WORKER_ENTRYPOINTS } from "./worker-entrypoints";
import { serveAPI } from "./server/serve-api";

// As in server/index.ts, but for a password that only guards this machine's accounts
const starling = createStarling({
  dataDir: "data",
  adminPassword: process.env.ADMIN_PASSWORD ?? "notebook in development",
  // A browser drops Secure cookies on plain HTTP
  secureCookie: false,
  dashboardName: "Notebook",
});

const services = {
  authenticate: starling.authenticate,
  // Without a key the page still works, and only recaps fail
  serveAI: createAI(process.env.OPENAI_API_KEY ?? ""),
};

/** Bundled again for each request, so reloading the page picks up a change. */
async function serveWorker(name: string): Promise<Response> {
  const { outputs } = await bundleWorkers({
    entrypoints: WORKER_ENTRYPOINTS,
    isDevelopment: true,
  });
  const worker = outputs.find(({ path }) => path.endsWith(`/${name}`));
  return worker ? new Response(worker) : new Response("Not found", { status: 404 });
}

const server = Bun.serve({
  hostname: "localhost",
  // The apps' own, so the web page can run beside it (src-tauri: tauri.conf.json, hot-reload-socket.js)
  port: Number(process.env.PORT ?? 1420),
  development: true,
  // As in server/index.ts
  idleTimeout: 120,
  routes: {
    "/*": page,
    "/starling/*": starling.handle,
    "/api/*": (request) => serveAPI(request, services),
    "/workers/:name": (request) => serveWorker(request.params.name),
  },
});

console.log(`The notebook is at ${server.url}`);
