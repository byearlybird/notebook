import { bundleWorkers } from "./bundle-workers";
import page from "./index.html";
import notebookWorker from "./worker/index";

const SYNC_IN_DEV = "http://localhost:8788";

/** `bun dev:api`, in place of the service binding the notebook's Worker has in production. */
const sync = {
  fetch(request: Request): Promise<Response> {
    const { pathname, search } = new URL(request.url);
    const { method, body } = request;
    const headers = new Headers(request.headers);
    // `fetch` would decompress the answer but leave its content-encoding header, misleading the page
    headers.set("accept-encoding", "identity");
    return fetch(new URL(pathname + search, SYNC_IN_DEV), { method, headers, body });
  },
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
    "/api/*": (request) => notebookWorker.fetch(request, { SYNC: sync }),
    "/workers/:name": (request) => serveWorker(request.params.name),
  },
});

console.log(`The notebook is at ${server.url}`);
