import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import { relayPath } from "@byearlybird/starling-protocol/routes";
import type { RelayContext } from "../routes/context";
import { filesContext } from "./files";
import { relayRoute } from "./routes";
import { routeName, serveRoute } from "../routes/serve";
import { DEFAULT_COMPACTION_POLICY, SpaceObject as RelaySpaceObject } from "./space";
import type { CompactionPolicy } from "./space";

/**
 * Compacts after a few entries, so tests reach segments and merges quickly. A
 * device counts as gone a few seconds after it last pulled.
 */
const TEST_COMPACTION_POLICY: CompactionPolicy = {
  ...DEFAULT_COMPACTION_POLICY,
  minEntries: 4,
  maxEntries: 8,
  fanout: 2,
  retentionMs: 2_000,
  jobTimeoutMs: 2_000,
};
export class SpaceObject extends RelaySpaceObject {
  protected override compactionPolicy(): CompactionPolicy {
    return TEST_COMPACTION_POLICY;
  }
}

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
      files: filesContext({ bucket: (env: Env) => env.FILES }, env),
    };
  };
  return serveRoute(relayRoute(name), request, context);
}

export default { fetch: serve } satisfies ExportedHandler<Env>;
