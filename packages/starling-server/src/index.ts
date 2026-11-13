import type { User } from "@byearlybird/starling-protocol/account";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { createAuth } from "./auth";
import type { CodeRequestLimits } from "./auth";
import type { EmailSender } from "./email";
import { createKeys } from "./keys";
import { relayRoute } from "./relay/http";
import { routeName, serveRoute } from "./routes/serve";
import type { SpaceObject } from "./relay/space";
import { authRoutes, sessionToken } from "./routes/auth";
import type { AccountContext } from "./routes/context";
import { keyRoutes } from "./routes/keys";

// Matched before the relay's routes, none of which has these names.
const accountRoutes = { ...authRoutes, ...keyRoutes };

export { SpaceObject } from "./relay/space";
export {
  cloudflareEmail,
  consoleEmail,
  signInEmail,
  unconfiguredEmail,
  type Email,
  type EmailSender,
} from "./email";
export type { CodeRequestLimits } from "./auth";

export type ServerOptions<Env> = {
  /** The Durable Object binding holding the spaces, one `SpaceObject` each. */
  spaces: (env: Env) => DurableObjectNamespace<SpaceObject>;
  /** The D1 database for accounts, sessions and key bundles, with this package's `migrations/` applied. */
  accounts: (env: Env) => D1Database;
  /** How sign-in codes are delivered, such as `cloudflareEmail` deployed and `consoleEmail` in development. */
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
};

/**
 * Everything a Starling app's Worker serves, under /api/: sign-in with emailed codes and account deletion (`auth/*`), who is signed in
 * (`me`), the account's key bundle (`keys`), and the relay's sync routes.
 * Unknown paths there are refused; `serve` returns undefined for any other
 * path, which the app handles.
 */
export function createServer<Env>({
  spaces,
  accounts,
  email,
  app,
  codeRequestLimits,
}: ServerOptions<Env>): { serve(request: Request, env: Env): Promise<Response> | undefined } {
  return {
    serve(request: Request, env: Env): Promise<Response> | undefined {
      const name = routeName(request);
      if (name === undefined) return undefined;
      const deleteSpace = (spaceID: SpaceID) => spaces(env).getByName(spaceID).destroy();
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
        spaces: spaces(env),
        auth,
        keys: createKeys({
          db: accounts(env),
          appID: app.id,
          deleteSpace,
        }),
      });
      return serveRoute(
        Object.hasOwn(accountRoutes, name) ? accountRoutes[name] : relayRoute(name),
        request,
        context,
      );
    },
  };
}
