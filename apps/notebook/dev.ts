import { createAI } from "@studio/ai";
import { bundleWorkers } from "./bundle-workers";
import page from "./index.html";
import { DEV_STARLING_URL } from "./src/starling-url";
import { serveAPI } from "./server/serve-api";

const services = {
  starlingURL: DEV_STARLING_URL,
  // Without a key the page still works, and only recaps fail
  serveAI: createAI({
    openAIKey: process.env.OPENAI_API_KEY ?? "",
    requesterIP: () => "localhost",
  }),
};

/** Bundled again for each request, so reloading the page picks up a change. */
async function serveWorker(name: string): Promise<Response> {
  const { outputs } = await bundleWorkers({ development: true });
  const worker = outputs.find(({ path }) => path.endsWith(`/${name}`));
  return worker ? new Response(worker) : new Response("Not found", { status: 404 });
}

const server = Bun.serve({
  hostname: "localhost",
  port: 1420,
  development: true,
  // As in server/index.ts
  idleTimeout: 120,
  routes: {
    "/*": page,
    "/api/*": (request) => serveAPI(request, services),
    "/workers/:name": (request) => serveWorker(request.params.name),
  },
});

console.log(`The notebook is at ${server.url}`);
