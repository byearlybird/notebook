import { createServer, signInEmail } from "@byearlybird/starling-server";
import type { ServerOptions } from "@byearlybird/starling-server";
import { serveCalDAV } from "./caldav";

export { DatabaseObject } from "@byearlybird/starling-server";

// One Starling server for every app, so an account signs in to all of them with one email and one
// passphrase, and each app syncs a space of its own. Each request names its app in this header,
// which the app's own Worker sets as it forwards `/api/` (apps/<app>/worker/index.ts). Trusting the
// caller is safe, since the app only chooses which of the session's own spaces a request reaches,
// and which address a sign-in code comes from.
const APP_HEADER = "earlybird-app";

// By the ID each request names. An ID names the app's spaces, so it never changes.
const APPS: Record<
  string,
  { name: string; emailFrom: string; routes?: ServerOptions<Env>["routes"] }
> = {
  notebook: {
    name: "Notebook",
    emailFrom: "notebook@byearlybird.com",
    routes: { caldav: { POST: (context) => serveCalDAV(context, fetch) } },
  },
  plates: { name: "Plates", emailFrom: "plates@byearlybird.com" },
};

const servers = new Map(
  Object.entries(APPS).map(([id, { name, emailFrom, routes }]) => [
    id,
    createServer<Env>({
      databases: (env) => env.DATABASES,
      accounts: (env) => env.ACCOUNTS,
      email: (env) => signInEmail(env, { from: emailFrom }),
      app: { id, name },
      routes,
      // Development lifts the limits, since its codes only print to the console (see wrangler.jsonc)
      codeRequestLimits: (env) => (env.CODE_REQUEST_LIMITS === "off" ? "off" : "enforced"),
    }),
  ]),
);

export default {
  fetch(request, env) {
    const appID = request.headers.get(APP_HEADER);
    const server = appID === null ? undefined : servers.get(appID);
    if (!server) return Response.json({ error: `Unknown app: ${appID}` }, { status: 400 });
    return server.serve(request, env);
  },
} satisfies ExportedHandler<Env>;
