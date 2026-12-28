import { API_PATH } from "@studio/contract";
import { serveCalDAV } from "./caldav";

const CALDAV_PATH = `${API_PATH}caldav`;
const AI_PATH = `${API_PATH}ai/`;

export type Services = {
  serveAI: (request: Request) => Promise<Response>;
  /** Starling says who a calendar request's token belongs to. */
  starlingURL: string;
};

/** Answers the page's `/api/`: CalDAV here, and the AI routes through `@studio/ai`. */
export async function serveAPI(
  request: Request,
  { serveAI, starlingURL }: Services,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === CALDAV_PATH) return serveCalDAV(request, { starlingURL, fetch });
  if (pathname.startsWith(AI_PATH)) return serveAI(request);
  return Response.json({ error: "Not found" }, { status: 404 });
}
