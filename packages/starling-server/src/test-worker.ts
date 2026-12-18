import { consoleEmail } from "./email";
import { createServer } from "./index";

export { DatabaseObject } from "./database";

const server = createServer<Env>({
  databases: (env) => env.DATABASES,
  accounts: (env) => env.ACCOUNTS,
  email: () => consoleEmail,
  app: { id: "test", name: "Test" },
});

export default {
  fetch: (request, env) => server.serve(request, env),
} satisfies ExportedHandler<Env>;
