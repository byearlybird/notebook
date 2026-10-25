import { describeParseError, Err, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

// How every route of the server is matched, answered and refused, whether it
// signs in, serves keys or relays sync: one router and one context
// (docs/decisions/starling-packages.md).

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
