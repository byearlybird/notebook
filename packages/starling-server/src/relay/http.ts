import { absurd } from "@studio/utils";
import type { SpaceObject } from "./space";
import { parsePull, parsePush } from "@byearlybird/starling-protocol/sync";
import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import type { RelayContext } from "../routes/context";
import { failure, invalid, readBody } from "../routes/serve";
import type { Route } from "../routes/serve";

// The relay's HTTP side: sync by RPC to each space's object and its WebSocket
// change feed, served by `createServer` beside sign-in and keys. Each
// account syncs only its personal space, the one its `User` names.
// `httpRelay` in the client's database speaks to it, and both put every route below relay/, under an optional base path.

/** Checks that the request comes from the account whose personal space it names, returning the response that refuses it. */
async function syncRefusal(context: RelayContext, spaceID: SpaceID): Promise<Response | undefined> {
  const user = await context.user();
  if (!user) return failure(401, "Sign in to sync");
  if (spaceID !== user.spaceID) return failure(403, "This account cannot sync with that space");
  return undefined;
}

/** Reads a sync body, and checks the account may use the space it names. */
async function syncBody(
  context: RelayContext,
): Promise<{ body: Record<string, unknown>; space: DurableObjectStub<SpaceObject> } | Response> {
  const body = await readBody(context.request);
  if (!body.ok) return invalid(body.error);
  const spaceID = parseSpaceID(body.value.spaceID);
  if (!spaceID.ok) return invalid(spaceID.error);
  return (
    (await syncRefusal(context, spaceID.value)) ?? {
      body: body.value,
      space: context.spaces.getByName(spaceID.value),
    }
  );
}

/** Reads a sync query, and checks the account may use the space it names. */
async function syncQuery(context: RelayContext): Promise<
  | {
      params: URLSearchParams;
      number: (name: string) => number | undefined;
      space: DurableObjectStub<SpaceObject>;
    }
  | Response
> {
  const params = new URL(context.request.url).searchParams;
  const spaceID = parseSpaceID(params.get("space"));
  if (!spaceID.ok) return invalid(spaceID.error);
  // Digits only: Number() reads "" as 0 and accepts forms such as "1e3", which no client sends. NaN fails the protocol's parsers.
  const number = (name: string) => {
    const value = params.get(name);
    if (value === null) return undefined;
    return /^\d+$/.test(value) ? Number(value) : NaN;
  };
  return (
    (await syncRefusal(context, spaceID.value)) ?? {
      params,
      number,
      space: context.spaces.getByName(spaceID.value),
    }
  );
}

/** Sync with the account's personal space, below `relay/sync/`. */
export const syncRoutes: Record<string, Route<RelayContext>> = {
  "sync/push": {
    async POST(context) {
      const request = await syncBody(context);
      if (request instanceof Response) return request;
      const push = parsePush(request.body.deviceID, request.body.mutations);
      if (!push.ok) return invalid(push.error);
      const { lastMutationID, epoch } = await request.space.push(push.value);
      return { lastMutationID, epoch };
    },
  },
  "sync/pull": {
    async GET(context) {
      const query = await syncQuery(context);
      if (query instanceof Response) return query;
      const { params, number, space } = query;
      const pull = parsePull(params.get("device"), number("after"), number("limit"));
      if (!pull.ok) return invalid(pull.error);
      const result = await space.pull(pull.value);
      switch (result.kind) {
        case "page":
          return result.page;
        case "cursor-ahead":
          return failure(400, "Cursor is ahead of the space's log");
        default:
          return absurd(result);
      }
    },
  },
  "sync/events": {
    async GET(context) {
      const query = await syncQuery(context);
      if (query instanceof Response) return query;
      return query.space.fetch(context.request);
    },
  },
};

/** The relay's route for a path below `relay/`, or undefined for none. */
export function relayRoute(name: string): Route<RelayContext> | undefined {
  return Object.hasOwn(syncRoutes, name) ? syncRoutes[name] : undefined;
}
