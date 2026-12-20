import { consoleEmail } from "./email";
import { serve } from "./index";

export { DatabaseObject } from "./database";

export default {
  fetch: (request, env) =>
    serve(request, {
      databases: env.DATABASES,
      accounts: env.ACCOUNTS,
      email: consoleEmail,
      app: { id: "test", name: "Test" },
    }),
} satisfies ExportedHandler<Env>;
