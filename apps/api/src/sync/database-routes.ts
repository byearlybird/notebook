import { parseSyncQuery } from "@studio/contract";
import type { SpaceID } from "@studio/contract/ids";
import { absurd } from "@studio/utils";
import type { Context } from "../context";

type SyncContext = Pick<Context, "request" | "user" | "databases">;

const refuse = (status: number, error: string): Response => Response.json({ error }, { status });

async function refusal(context: SyncContext, spaceID: SpaceID): Promise<Response | undefined> {
  const user = await context.user();
  if (!user) return refuse(401, "Sign in to sync");
  if (spaceID !== user.spaceID) return refuse(403, "This account cannot sync with that space");
  return undefined;
}

/** Outside the contract: the space's object answers StarlingDB's worker, and nothing changes it. */
export async function serveSync(context: SyncContext): Promise<Response> {
  const named = parseSyncQuery(new URL(context.request.url).searchParams);
  if (!named.success) return refuse(400, "A sync names a space and a database");
  const { spaceID, database } = named.data;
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
      return refuse(409, "This space has as many databases as it may");
    default:
      return absurd(found);
  }
}
