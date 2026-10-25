import { relayPath } from "@byearlybird/starling-protocol/routes";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import type { User } from "@byearlybird/starling-protocol/account";
import { createAuth } from "./auth";
import type { CodeRequestLimits } from "./auth";
import type { EmailSender } from "./email";
import { createKeys } from "./keys";
import { deleteSpaceBlobs, filesContext } from "./relay/files";
import type { FilesOptions } from "./relay/files";
import { relayRoute } from "./relay/routes";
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
  /** Names the app in sign-in emails. */
  appName?: string;
  /**
   * Whether code requests are limited per email and per IP; "enforced" unless
   * given. Only development, where codes are printed rather than sent and
   * every request shares one IP, should ever answer "off".
   */
  codeRequestLimits?: (env: Env) => CodeRequestLimits;
  /** Stores encrypted files in an R2 bucket; without it, the file routes are refused. */
  files?: FilesOptions<Env>;
  /**
   * Goes in front of `relay/`, which every route is below: `/sync` serves them
   * at /sync/relay/. None by default, which serves them at /relay/. The client
   * must be given the same one.
   */
  basePath?: string;
};

/**
 * Everything a Starling app's Worker serves, under `relay/` below `basePath`,
 * by default /relay/: sign-in with emailed codes (`auth/*`), who is signed in
 * (`me`), the account's key bundle (`keys`), and the relay's sync and file routes.
 * Unknown paths there are refused; `serve` returns undefined for any other
 * path, which the app handles.
 */
export function createServer<Env>({
  spaces,
  accounts,
  email,
  appName,
  codeRequestLimits,
  files,
  basePath,
}: ServerOptions<Env>): { serve(request: Request, env: Env): Promise<Response> | undefined } {
  const prefix = relayPath(basePath);

  /** Deletes a space's log and its files, once the account has a new key and can never read them again. */
  async function deleteSpace(env: Env, spaceID: SpaceID): Promise<void> {
    const bucket = files?.bucket(env);
    await Promise.all([
      spaces(env).getByName(spaceID).destroy(),
      bucket && deleteSpaceBlobs(bucket, spaceID),
    ]);
  }

  return {
    serve(request: Request, env: Env): Promise<Response> | undefined {
      const name = routeName(request, prefix);
      if (name === undefined) return undefined;
      const auth = createAuth({
        db: accounts(env),
        sendEmail: email(env),
        appName,
        codeRequestLimits: codeRequestLimits?.(env),
      });
      // Looked up on the first call, so sign-in, which never reads the session, skips the lookup.
      let user: Promise<User | null> | undefined;
      const context = async (): Promise<AccountContext> => ({
        request,
        user: () =>
          (user ??= auth.accountForSession(sessionToken(request)).then((found) => found ?? null)),
        spaces: spaces(env),
        files: files && filesContext(files, env),
        auth,
        keys: createKeys({
          db: accounts(env),
          deleteSpace: (spaceID) => deleteSpace(env, spaceID),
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
