import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import { relayPath } from "@byearlybird/starling-protocol/routes";
import type { RelayContext } from "../routes/context";
import { relayRoute } from "./http";
import { routeName, serveRoute } from "../routes/serve";
export { SpaceObject } from "./space";

// Serves the relay at /relay/ with every request signed in as a user
// whose personal space is the one it names, so Node tests can sync with any
// space; a request that names none is signed out. The relay's own worker tests cover identity and access.
async function requestedSpaceID(request: Request): Promise<unknown> {
  const fromQuery = new URL(request.url).searchParams.get("space");
  if (fromQuery) return fromQuery;
  if (request.method !== "POST") return undefined;
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  return typeof body === "object" && body !== null && "spaceID" in body ? body.spaceID : undefined;
}

const prefix = relayPath();

function serve(request: Request, env: Env): Promise<Response> {
  const name = routeName(request, prefix);
  if (name === undefined) return Promise.resolve(new Response("Not found", { status: 404 }));
  const context = async (): Promise<RelayContext> => {
    const spaceID = parseSpaceID(await requestedSpaceID(request));
    const user = spaceID.ok
      ? { userID: "test-user", email: "test@example.com", spaceID: spaceID.value }
      : null;
    return {
      request,
      user: async () => user,
      spaces: env.SPACES,
    };
  };
  return serveRoute(relayRoute(name), request, context);
}

export default { fetch: serve } satisfies ExportedHandler<Env>;
