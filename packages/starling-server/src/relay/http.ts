import { absurd, describeParseError, Err, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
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
import { blobRoute } from "./files";

// The relay's HTTP side: sync by RPC to each space's object and its WebSocket
// change feed, served by `createServer` beside sign-in and keys. Each
// account syncs only its personal space, the one its `User` names.
// `httpRelay` in the client's database speaks to it, and both put every route below relay/, under an optional base path.

const METHODS = ["GET", "HEAD", "POST", "PUT", "DELETE"] as const;
type Method = (typeof METHODS)[number];
const isMethod = (method: string): method is Method => METHODS.some((known) => known === method);
/** A path's handlers by method, each given a context `C`. */
export type Route<C> = Partial<Record<Method, (context: C) => Promise<Response | object>>>;

export const failure = (status: number, error: string, headers?: HeadersInit): Response =>
  Response.json({ error }, { status, headers });

/** The 400 that refuses input that failed to parse, with why. */
export const invalid = (error: ParseError): Response => failure(400, describeParseError(error));

/** Reads a request's body, which must be a JSON object. */
export async function readBody(
  request: Request,
): Promise<Result<Record<string, unknown>, ParseError>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    if (error instanceof SyntaxError) return Err({ kind: "invalid", label: "JSON body" });
    throw error;
  }
  return isRecord(body) ? Ok(body) : Err({ kind: "invalid", label: "JSON object" });
}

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

/**
 * Refuses requests that another site's page sent. Apps usually identify users
 * by cookie, which a cross-site request that changes data can carry when it is not SameSite.
 */
function crossSite(request: Request): Response | undefined {
  const site = request.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none"
    ? undefined
    : failure(403, "Cross-site requests are not allowed");
}

/** The relay's route for a path below `relay/`: a sync route, a blob route, or undefined for neither. */
export function relayRoute(name: string): Route<RelayContext> | undefined {
  return Object.hasOwn(syncRoutes, name) ? syncRoutes[name] : blobRoute(name);
}

/** A request's path below `prefix`, a `relayPath`, such as `sync/pull`, or undefined for a path outside it. */
export function routeName(request: Request, prefix: string): string | undefined {
  const { pathname } = new URL(request.url);
  return pathname.startsWith(prefix) ? pathname.slice(prefix.length) : undefined;
}

/**
 * Serves one route: a result object becomes uncached JSON, a missing route a
 * 404 and a missing method a 405, and requests that change data from another
 * site are refused. Handlers refuse invalid input themselves, such as with
 * `invalid`; anything they throw is a bug. `context` is built only once the
 * request is accepted.
 */
export async function serveRoute<C>(
  route: Route<C> | undefined,
  request: Request,
  context: () => Promise<C>,
): Promise<Response> {
  if (!route) return failure(404, "Not found");
  const run = isMethod(request.method) ? route[request.method] : undefined;
  if (!run) return failure(405, "Method not allowed", { allow: Object.keys(route).join(", ") });
  if (request.method !== "GET" && request.method !== "HEAD") {
    const refused = crossSite(request);
    if (refused) return refused;
  }
  const result = await run(await context());
  return result instanceof Response
    ? result
    : Response.json(result, { headers: { "cache-control": "no-store" } });
}
