import {
  cloudflareEmail,
  consoleEmail,
  createServer,
  unconfiguredEmail,
} from "@byearlybird/starling-server";
import type { EmailSender } from "@byearlybird/starling-server";

export { SpaceObject } from "@byearlybird/starling-server";

/** Picks how sign-in codes are delivered from the Worker's configuration (see wrangler.jsonc). */
function signInEmail(env: Env): EmailSender {
  if (env.SIGN_IN_EMAIL === "console") return consoleEmail;
  if (env.SIGN_IN_EMAIL === "email-service") {
    return cloudflareEmail(env.EMAIL, { from: env.EMAIL_FROM });
  }
  return unconfiguredEmail;
}

// Sign-in, key bundles, sync and recipe photos, all under /relay/ on the app's own origin
const server = createServer<Env>({
  spaces: (env) => env.SPACES,
  accounts: (env) => env.ACCOUNTS,
  files: { bucket: (env) => env.FILES },
  email: signInEmail,
  appName: "Meals",
});

/**
 * Starling allows each email 5 codes an hour and each IP 20, with no option to
 * change that, and every local request shares one IP. In development, where
 * codes only print to the console, forgetting past requests lifts the limit.
 */
async function forgetCodeRequests(request: Request, env: Env) {
  if (env.CODE_REQUEST_LIMITS !== "off") return;
  if (new URL(request.url).pathname !== "/relay/auth/code") return;
  // The table is from starling-server's migrations, which the dev database applies
  await env.ACCOUNTS.prepare("DELETE FROM code_requests").run();
}

export default {
  async fetch(request, env) {
    await forgetCodeRequests(request, env);
    return (
      (await server.serve(request, env)) ?? Response.json({ error: "Not found" }, { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
