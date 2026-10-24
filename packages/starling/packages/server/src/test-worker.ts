import { consoleEmail, createServer } from "./index";

// Spaces that compact after a few entries, which the relay's worker tests rely on.
export { SpaceObject } from "./relay/test-worker";

// A Worker serving everything `createServer` does, for this package's tests,
// with sign-in emails printed as in development.
const server = createServer<Env>({
  spaces: (env) => env.SPACES,
  accounts: (env) => env.ACCOUNTS,
  email: () => consoleEmail,
  files: { bucket: (env) => env.FILES },
});

export default {
  fetch: (request, env) => server.serve(request, env) ?? new Response("Not found", { status: 404 }),
} satisfies ExportedHandler<Env>;
