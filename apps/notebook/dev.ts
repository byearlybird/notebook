import { bundleWorkers } from "./bundle-workers";
import page from "./index.html";
import { DEV_STARLING_URL } from "./src/starling-url";
import { serveAPI } from "./worker/serve-api";

/** A Worker's dev server, in place of the service binding the notebook's has in production. */
const serviceAt = (origin: string) => ({
  fetch(request: Request): Promise<Response> {
    const { pathname, search } = new URL(request.url);
    const { method, body } = request;
    const headers = new Headers(request.headers);
    // `fetch` would decompress the answer but leave its content-encoding header, misleading the page
    headers.set("accept-encoding", "identity");
    return fetch(new URL(pathname + search, origin), { method, headers, body });
  },
});

const services = {
  starlingURL: DEV_STARLING_URL,
  AI: serviceAt("http://localhost:8789"), // bun dev:ai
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
  routes: {
    "/*": page,
    "/api/*": (request) => serveAPI(request, services),
    "/workers/:name": (request) => serveWorker(request.params.name),
  },
});

console.log(`The notebook is at ${server.url}`);
