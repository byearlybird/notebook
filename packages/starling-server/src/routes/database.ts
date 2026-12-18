import { parseDatabaseID, parseSpaceID } from "@byearlybird/starling-protocol/ids";
import type { DatabaseID, SpaceID } from "@byearlybird/starling-protocol/ids";
import type { ParseError, Result } from "@studio/utils";
import { absurd, Ok } from "@studio/utils";
import type { SyncContext } from "./context";
import { failure, invalid } from "./serve";
import type { Route } from "./serve";

type Named = { spaceID: SpaceID; database: DatabaseID };

/** The space and database are named in the query, as a sync's body is StarlingDB's own. */
function parseNamed(request: Request): Result<Named, ParseError> {
  const params = new URL(request.url).searchParams;
  const spaceID = parseSpaceID(params.get("space"));
  if (!spaceID.ok) return spaceID;
  const databaseID = parseDatabaseID(params.get("database"));
  if (!databaseID.ok) return databaseID;
  return Ok({ spaceID: spaceID.value, database: databaseID.value });
}

/** The response refusing the session the space, if its account may not reach it. */
async function refusal(context: SyncContext, spaceID: SpaceID): Promise<Response | undefined> {
  const user = await context.user();
  if (!user) return failure(401, "Sign in to sync");
  if (spaceID !== user.spaceID) return failure(403, "This account cannot sync with that space");
  return undefined;
}

export const databaseRoutes: Record<string, Route<SyncContext>> = {
  "database/sync": {
    async POST(context) {
      const named = parseNamed(context.request);
      if (!named.ok) return invalid(named.error);
      const { spaceID, database } = named.value;
      // Every few seconds from each device, so the list is read beside the session, not after.
      // Nothing is listed before the session is known to own the space.
      const [refused, listed] = await Promise.all([
        refusal(context, spaceID),
        context.databases.listed(spaceID, database),
      ]);
      if (refused) return refused;
      const found =
        listed.kind === "unlisted" ? await context.databases.add(spaceID, database) : listed;
      switch (found.kind) {
        case "listed":
          return found.object.fetch(context.request);
        case "full":
          return failure(409, "This space has as many databases as it may");
        default:
          return absurd(found);
      }
    },
  },
};
