import type { User } from "@byearlybird/starling-protocol/account";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { createAuth } from "./auth";
import type { CodeRequestLimits } from "./auth";
import type { EmailSender } from "./email";
import { createKeys } from "./keys";
import { failure, routeName, serveRoute } from "./routes/serve";
import type { Route } from "./routes/serve";
import type { DatabaseObject } from "./database";
import { databaseRoutes } from "./routes/database";
import { authRoutes, sessionToken } from "./routes/auth";
import type { AccountContext } from "./routes/context";
import { keyRoutes } from "./routes/keys";

const routes = { ...authRoutes, ...keyRoutes, ...databaseRoutes };

export { DatabaseObject } from "./database";
export { signInEmail } from "./email";

export type ServerOptions<Env> = {
  databases: (env: Env) => DurableObjectNamespace<DatabaseObject>;
  /** Needs this package's `migrations/` applied. */
  accounts: (env: Env) => D1Database;
  email: (env: Env) => EmailSender;
  /**
   * Each account gets a space of its own in each app, named by `id`, which must never change.
   * `name` is for sign-in emails.
   */
  app: { id: string; name: string };
  /**
   * Only development, where codes are printed rather than sent and every request shares one IP,
   * should ever answer "off".
   */
  codeRequestLimits?: (env: Env) => CodeRequestLimits;
  /**
   * Served as Starling's own are, refusing cross-site requests that change data. Starling's routes
   * win a clash of names.
   */
  routes?: Record<string, Route<AppRouteContext>>;
};

export type AppRouteContext = { request: Request; user: () => Promise<User | null> };

export function createServer<Env>({
  databases,
  accounts,
  email,
  app,
  codeRequestLimits,
  routes: appRoutes = {},
}: ServerOptions<Env>): { serve(request: Request, env: Env): Promise<Response> } {
  const served: Record<string, Route<AccountContext>> = { ...appRoutes, ...routes };
  return {
    async serve(request: Request, env: Env): Promise<Response> {
      const name = routeName(request);
      if (name === undefined) return failure(404, "Not found");
      // Destroying a database that was never synced leaves an object that answers 410, which
      // is right for a space nothing names any more.
      const deleteSpace = (spaceID: SpaceID) => databases(env).getByName(spaceID).destroy();
      const auth = createAuth({
        db: accounts(env),
        sendEmail: email(env),
        appID: app.id,
        appName: app.name,
        deleteSpace,
        codeRequestLimits: codeRequestLimits?.(env),
      });
      let user: Promise<User | null> | undefined;
      const context = async (): Promise<AccountContext> => ({
        request,
        user: () =>
          (user ??= auth.accountForSession(sessionToken(request)).then((found) => found ?? null)),
        databases: databases(env),
        auth,
        keys: createKeys({
          db: accounts(env),
          appID: app.id,
          deleteSpace,
        }),
      });
      return serveRoute(Object.hasOwn(served, name) ? served[name] : undefined, request, context);
    },
  };
}
