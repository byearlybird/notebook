import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import type { SyncContext } from "./context";
import { failure, invalid } from "./serve";
import type { Route } from "./serve";

/** The space is named in the query, as the body is StarlingDB's own. */
export const databaseRoutes: Record<string, Route<SyncContext>> = {
  "database/sync": {
    async POST(context) {
      const spaceID = parseSpaceID(new URL(context.request.url).searchParams.get("space"));
      if (!spaceID.ok) return invalid(spaceID.error);
      const user = await context.user();
      if (!user) return failure(401, "Sign in to sync");
      if (spaceID.value !== user.spaceID)
        return failure(403, "This account cannot sync with that space");
      return context.databases.getByName(spaceID.value).fetch(context.request);
    },
  },
};
