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
  /** The Durable Object binding holding each space's StarlingDB database, one `DatabaseObject` each. */
  databases: (env: Env) => DurableObjectNamespace<DatabaseObject>;
  /** The D1 database for accounts, sessions and key bundles, with this package's `migrations/` applied. */
  accounts: (env: Env) => D1Database;
  /** How sign-in codes are delivered, such as `signInEmail(env, { from })`. */
  email: (env: Env) => EmailSender;
  /**
   * The app this server signs in to. Apps that share `accounts` share
   * accounts and keys, and each account gets a space of its own in each app,
   * named by `id`, which must never change. `name` names the app in sign-in emails.
   */
  app: { id: string; name: string };
  /**
   * Whether code requests are limited per email and per IP; "enforced" unless
   * given. Only development, where codes are printed rather than sent and
   * every request shares one IP, should ever answer "off".
   */
  codeRequestLimits?: (env: Env) => CodeRequestLimits;
  /**
   * The app's own routes under /api/, by name, served as Starling's are: an
   * unknown method is refused, and so is a cross-site request that changes data.
   * Starling's own routes win a clash of names.
   */
  routes?: Record<string, Route<AppRouteContext>>;
};

/** What an app's own route gets: the request, and who sent it, looked up on the first call. */
export type AppRouteContext = { request: Request; user: () => Promise<User | null> };

/**
 * Everything a Starling server's Worker serves, under /api/: sign-in with emailed codes and account deletion (`auth/*`), who is signed in
 * (`me`), the account's key bundle (`keys`), and the sync of the account's StarlingDB database (`database/sync`).
 * Unknown paths, there or elsewhere, are refused with a 404.
 */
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
      // Looked up on the first call, so sign-in, which never reads the session, skips the lookup.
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
