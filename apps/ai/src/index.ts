import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { onError, ORPCError } from "@orpc/server";
import { API_PATH } from "@studio/contract";
import { isCrossSite } from "@studio/utils";
import { ai } from "./routes";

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

export default {
  async fetch(request, env) {
    // No page on another site may spend the model.
    if (request.method !== "GET" && isCrossSite(request)) {
      return refuse(403, "Cross-site requests are not allowed");
    }
    const { response } = await handler.handle(request, {
      prefix: API_PATH,
      context: { request, openAIKey: env.OPENAI_API_KEY, recapLimit: env.RECAP_LIMIT },
    });
    if (!response) return refuse(404, "Not found");
    response.headers.set("cache-control", "no-store");
    return response;
  },
} satisfies ExportedHandler<Env>;
