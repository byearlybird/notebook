import { aiRoutes } from "./ai/routes";
import { signInEmail } from "./auth/email";
import { failure, routeName, serveRoute } from "./route";
import { serve } from "./serve";

export { DatabaseObject } from "./sync/database";

// Each app's own Worker sets this as it forwards `/api/` (apps/<app>/worker/index.ts). Trusting the
// caller is safe, since the app only chooses which of the session's own spaces a request reaches,
// and which address a sign-in code comes from.
const APP_HEADER = "earlybird-app";

// An ID names the app's spaces, so it never changes.
const APPS: Record<string, { name: string; emailFrom: string }> = {
  notebook: { name: "Notebook", emailFrom: "notebook@byearlybird.com" },
  plates: { name: "Plates", emailFrom: "plates@byearlybird.com" },
};

export default {
  async fetch(request, env) {
    const id = request.headers.get(APP_HEADER) ?? "";
    const app = Object.hasOwn(APPS, id) ? APPS[id] : undefined;
    if (!app) return failure(400, `Unknown app: ${id}`);
    const name = routeName(request);
    if (name === undefined) return failure(404, "Not found");
    if (Object.hasOwn(aiRoutes, name)) {
      return serveRoute(aiRoutes[name], request, async () => ({ request, ai: env.AI }));
    }
    return serve(request, name, {
      databases: env.DATABASES,
      accounts: env.ACCOUNTS,
      email: signInEmail(env, { from: app.emailFrom }),
      app: { id, name: app.name },
      codeRequestLimits: env.CODE_REQUEST_LIMITS === "off" ? "off" : "enforced",
    });
  },
} satisfies ExportedHandler<Env>;
