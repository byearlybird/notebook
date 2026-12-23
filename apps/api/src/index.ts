import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { onError, ORPCError, ValidationError } from "@orpc/server";
import { ResponseHeadersPlugin } from "@orpc/server/plugins";
import { API_PATH, SYNC_PATH } from "@studio/contract";
import { ai } from "./ai/routes";
import { auth, me } from "./auth/routes";
import { createContext } from "./context";
import type { App } from "./context";
import { os } from "./orpc";
import { serveSync } from "./sync/database-routes";
import { keys } from "./sync/key-routes";

export { SyncedDatabase } from "./sync/database";

// Each app's own Worker sets this as it forwards `/api/` (apps/<app>/worker/index.ts). Trusting the
// caller is safe, since the app only chooses which of the session's own spaces a request reaches,
// and which address a sign-in code comes from.
const APP_HEADER = "earlybird-app";

const APPS: readonly App[] = [
  { id: "notebook", name: "Notebook", emailFrom: "notebook@byearlybird.com" },
];

function explainError(error: unknown): void {
  if (!(error instanceof ORPCError)) {
    // A bug, which oRPC would otherwise answer 500 without a word.
    console.error(error);
    return;
  }
  const { code, cause } = error;
  if (!(cause instanceof ValidationError)) return;
  if (code === "BAD_REQUEST") {
    // In place of oRPC's "Input validation failed", as the sign-in form shows the message.
    const message = cause.issues.map((issue) => issue.message).join("; ");
    throw new ORPCError("BAD_REQUEST", { message });
  }
  // Also a bug. Only the issues, as the error itself holds the reply.
  console.error("A reply doesn't fit the contract", cause.issues);
}

const handler = new OpenAPIHandler(os.router({ me, auth, keys, ai }), {
  plugins: [new ResponseHeadersPlugin()],
  clientInterceptors: [onError(explainError)],
});

/**
 * Beside the session cookie's SameSite=Lax: no page on another site may change an account's data,
 * trigger sign-in emails or spend the models.
 */
function isCrossSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}

const refuse = (status: number, error: string): Response => Response.json({ error }, { status });

export default {
  async fetch(request, env) {
    const id = request.headers.get(APP_HEADER) ?? "";
    const app = APPS.find((known) => known.id === id);
    if (!app) return refuse(400, `Unknown app: ${id}`);
    if (request.method !== "GET" && isCrossSite(request)) {
      return refuse(403, "Cross-site requests are not allowed");
    }
    const context = createContext(request, env, app);
    const isSync = new URL(request.url).pathname === `${API_PATH}${SYNC_PATH}`;
    if (isSync && request.method === "POST") return serveSync(context);

    const { response } = await handler.handle(request, { prefix: API_PATH, context });
    if (!response) return refuse(404, "Not found");
    response.headers.set("cache-control", "no-store");
    return response;
  },
} satisfies ExportedHandler<Env>;
