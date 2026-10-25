import { createServer, signInEmail } from "@byearlybird/starling-server";

export { SpaceObject } from "@byearlybird/starling-server";

// Sign-in, key bundles and sync, all under /relay/ on the app's own origin
const server = createServer<Env>({
  spaces: (env) => env.SPACES,
  accounts: (env) => env.ACCOUNTS,
  email: signInEmail,
  appName: "Notebook",
  // Development lifts the limits, since its codes only print to the console (see wrangler.jsonc)
  codeRequestLimits: (env) => (env.CODE_REQUEST_LIMITS === "off" ? "off" : "enforced"),
});

export default {
  async fetch(request, env) {
    return (
      (await server.serve(request, env)) ?? Response.json({ error: "Not found" }, { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
