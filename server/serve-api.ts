import type { Starling } from "@byearlybird/starling-server";
import { serveCalDAV } from "./caldav";

const CALDAV_PATH = "/api/caldav";
const AI_PATH = "/api/ai/";

export type Services = {
  serveAI: (request: Request) => Promise<Response>;
  /** Starling says who a calendar request's token belongs to. */
  authenticate: Starling["authenticate"];
};

export async function serveAPI(
  request: Request,
  { serveAI, authenticate }: Services,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === CALDAV_PATH) return serveCalDAV(request, { authenticate, fetch });
  if (pathname.startsWith(AI_PATH)) return serveAI(request);
  return Response.json({ error: "Not found" }, { status: 404 });
}
