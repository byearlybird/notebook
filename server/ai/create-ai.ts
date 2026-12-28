import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { onError, ORPCError } from "@orpc/server";
import { API_PATH } from "../../src/api-contract";
import { isCrossSite } from "./is-cross-site";
import { createRateLimit } from "./rate-limit";
import { ai } from "./routes";

const RECAPS_PER_MINUTE = 5;

const handler = new OpenAPIHandler(
  { ai },
  {
    clientInterceptors: [
      onError((error) => {
        // A bug, which oRPC would otherwise answer 500 without a word.
        if (!(error instanceof ORPCError)) console.error(error);
      }),
    ],
  },
);

const refuse = (status: number, error: string): Response => Response.json({ error }, { status });

/** Railway's edge sets this header, over any the request came with. In development nothing does. */
const requesterIP = (request: Request): string => request.headers.get("x-real-ip") ?? "unknown";

/** Answers `/api/ai/`, for the server to pass its requests to. */
export function createAI(openAIKey: string): (request: Request) => Promise<Response> {
  const allowRecapFrom = createRateLimit({ limit: RECAPS_PER_MINUTE, periodMs: 60_000 });

  return async (request) => {
    // No page on another site may spend the model.
    if (request.method !== "GET" && isCrossSite(request)) {
      return refuse(403, "Cross-site requests are not allowed");
    }
    const { response } = await handler.handle(request, {
      prefix: API_PATH,
      context: { openAIKey, allowRecap: () => allowRecapFrom(requesterIP(request)) },
    });
    if (!response) return refuse(404, "Not found");
    response.headers.set("cache-control", "no-store");
    return response;
  };
}
