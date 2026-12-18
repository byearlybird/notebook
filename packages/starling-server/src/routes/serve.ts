import { API_PATH } from "@byearlybird/starling-protocol/routes";
import { describeParseError, Err, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

const METHODS = ["GET", "POST"] as const;
type Method = (typeof METHODS)[number];
const isMethod = (method: string): method is Method => METHODS.some((known) => known === method);
export type Route<C> = Partial<Record<Method, (context: C) => Promise<Response | object>>>;

export const failure = (status: number, error: string, headers?: HeadersInit): Response =>
  Response.json({ error }, { status, headers });

export const invalid = (error: ParseError): Response => failure(400, describeParseError(error));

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
 * Apps usually identify users by cookie, which a cross-site request that changes data can carry
 * when it is not SameSite.
 */
function crossSite(request: Request): Response | undefined {
  const site = request.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none"
    ? undefined
    : failure(403, "Cross-site requests are not allowed");
}

export function routeName(request: Request): string | undefined {
  const { pathname } = new URL(request.url);
  return pathname.startsWith(API_PATH) ? pathname.slice(API_PATH.length) : undefined;
}

/**
 * Handlers refuse invalid input themselves, such as with `invalid`; anything they throw is a bug.
 */
export async function serveRoute<C>(
  route: Route<C> | undefined,
  request: Request,
  context: () => Promise<C>,
): Promise<Response> {
  if (!route) return failure(404, "Not found");
  const run = isMethod(request.method) ? route[request.method] : undefined;
  if (!run) return failure(405, "Method not allowed", { allow: Object.keys(route).join(", ") });
  if (request.method !== "GET") {
    const refused = crossSite(request);
    if (refused) return refused;
  }
  const result = await run(await context());
  return result instanceof Response
    ? result
    : Response.json(result, { headers: { "cache-control": "no-store" } });
}
