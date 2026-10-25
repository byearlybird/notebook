import { absurd } from "@studio/utils";
import type { SpaceObject } from "./space";
import {
  parseCommit,
  parsePlan,
  parsePull,
  parsePush,
  parseReadLog,
  parseReadSegment,
  parseUpload,
} from "@byearlybird/starling-protocol/sync";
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
export async function syncQuery(context: RelayContext): Promise<
  | {
      spaceID: SpaceID;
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
      spaceID: spaceID.value,
      params,
      number,
      space: context.spaces.getByName(spaceID.value),
    }
  );
}

const jobGone = () => failure(409, "This compaction job is no longer current");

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
      const segment = params.has("segmentEnd")
        ? { end: number("segmentEnd"), applied: number("applied") }
        : undefined;
      const pull = parsePull(params.get("device"), number("after"), number("limit"), segment);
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
  "sync/compact/plan": {
    async POST(context) {
      const request = await syncBody(context);
      if (request instanceof Response) return request;
      const plan = parsePlan(request.body.epoch, request.body.keyID);
      if (!plan.ok) return invalid(plan.error);
      return request.space.planCompaction(plan.value);
    },
  },
  "sync/compact/log": {
    async GET(context) {
      const query = await syncQuery(context);
      if (query instanceof Response) return query;
      const read = parseReadLog(query.number("after"), query.number("end"), query.number("limit"));
      if (!read.ok) return invalid(read.error);
      return query.space.readLog(read.value);
    },
  },
  "sync/compact/segment": {
    async GET(context) {
      const query = await syncQuery(context);
      if (query instanceof Response) return query;
      const read = parseReadSegment(
        query.number("start"),
        query.number("end"),
        query.number("part"),
      );
      if (!read.ok) return invalid(read.error);
      const result = await query.space.readSegment(read.value);
      switch (result.kind) {
        case "ok":
          return { payload: result.payload };
        case "gone":
          return failure(409, "This segment no longer exists");
        default:
          return absurd(result);
      }
    },
  },
  "sync/compact/upload": {
    async POST(context) {
      const request = await syncBody(context);
      if (request instanceof Response) return request;
      const { body, space } = request;
      const upload = parseUpload(body.jobID, body.part, body.payload);
      if (!upload.ok) return invalid(upload.error);
      const result = await space.uploadPart(upload.value);
      switch (result.kind) {
        case "ok":
          return {};
        case "gone":
          return jobGone();
        default:
          return absurd(result);
      }
    },
  },
  "sync/compact/commit": {
    async POST(context) {
      const request = await syncBody(context);
      if (request instanceof Response) return request;
      const { body, space } = request;
      const commit = parseCommit(body.jobID, body.parts, body.format);
      if (!commit.ok) return invalid(commit.error);
      const result = await space.commitCompaction(commit.value);
      switch (result.kind) {
        case "ok":
          return {};
        case "gone":
          return jobGone();
        case "incomplete":
          return failure(400, "Upload every part before committing");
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
