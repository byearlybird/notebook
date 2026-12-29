import { RecapRequestSchema } from "../../src/libs/recaps/recap-api";
import { isCrossSite } from "./is-cross-site";
import { createRateLimit } from "./rate-limit";
import { failureDetail, recapWeek } from "./recap";

const RECAP_PATH = "/api/ai/recap";
const RECAPS_PER_MINUTE = 5;

/**
 * Nothing here reads the session, so anyone who can reach the page can ask. The cap on the
 * text bounds what one request costs, the limit on each IP how many it can send, and refusing
 * cross-site requests keeps other sites from spending the model on their visitors.
 */
export function createAI(openAIKey: string): (request: Request) => Promise<Response> {
  const allowRecapFrom = createRateLimit({ limit: RECAPS_PER_MINUTE, periodMs: 60_000 });

  return async (request) => {
    if (request.method !== "GET" && isCrossSite(request)) {
      return Response.json({ error: "Cross-site requests are not allowed" }, { status: 403 });
    }
    const { pathname } = new URL(request.url);
    if (request.method !== "POST" || pathname !== RECAP_PATH) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    const body: unknown = await request.json().catch(() => undefined);
    const asked = RecapRequestSchema.safeParse(body);
    if (!asked.success) {
      const issues = asked.error.issues.map(({ message, path }) => ({ message, path }));
      return refuseRecap(400, "BAD_REQUEST", "Input validation failed", { issues });
    }
    if (!allowRecapFrom(requesterIP(request))) {
      const message = "Too many recaps requested; try again in a minute";
      return refuseRecap(429, "TOO_MANY_REQUESTS", message);
    }
    try {
      return Response.json(await recapWeek(openAIKey, asked.data.text), { headers: NO_STORE });
    } catch (error) {
      // Never logged, as it may hold the text: it goes back to the sender, and nowhere else.
      const detail = failureDetail(error).slice(0, 500);
      return refuseRecap(502, "BAD_GATEWAY", "Couldn't write a recap of that week", { detail });
    }
  };
}

const NO_STORE = { "cache-control": "no-store" };

/** Shaped as oRPC's errors, which installed pages from before the route left it still read. */
function refuseRecap(status: number, code: string, message: string, data?: object): Response {
  return Response.json(
    { defined: false, code, status, message, data },
    { status, headers: NO_STORE },
  );
}

/** Railway's edge sets this header, over any the request came with. In development nothing does. */
const requesterIP = (request: Request): string => request.headers.get("x-real-ip") ?? "unknown";
