import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { onError, ORPCError } from "@orpc/server";
import { API_PATH } from "@studio/contract";
import { isCrossSite } from "@studio/utils";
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

/**
 * Answers `/api/ai/`, for an app's server to pass its requests to. `requesterIP` limits how many
 * recaps each address gets, so it has to read what the server's host sets and a caller can't.
 */
export function createAI({
  openAIKey,
  requesterIP,
}: {
  openAIKey: string;
  requesterIP: (request: Request) => string;
}): (request: Request) => Promise<Response> {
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
