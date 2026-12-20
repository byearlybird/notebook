import type { User } from "@byearlybird/starling-protocol/account";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { createAccounts } from "./accounts";
import { createIdentities } from "./identity";
import type { CodeRequestLimits } from "./identity";
import type { EmailSender } from "./email";
import { createKeys } from "./keys";
import { failure, routeName, serveRoute } from "./routes/serve";
import type { Route } from "./routes/serve";
import { spaceDatabases } from "./database";
import type { DatabaseObject } from "./database";
import { databaseRoutes } from "./routes/database";
import { authRoutes } from "./routes/auth";
import type { AccountContext } from "./routes/context";
import { keyRoutes } from "./routes/keys";

const routes: Record<string, Route<AccountContext>> = {
  ...authRoutes,
  ...keyRoutes,
  ...databaseRoutes,
};

export { DatabaseObject } from "./database";
export { signInEmail } from "./email";

export type ServerOptions = {
  databases: DurableObjectNamespace<DatabaseObject>;
  /** Needs this package's `migrations/` applied. */
  accounts: D1Database;
  email: EmailSender;
  /**
   * Each account gets a space of its own in each app, named by `id`, which must never change.
   * `name` is for sign-in emails.
   */
  app: { id: string; name: string };
  /**
   * Only development, where codes are printed rather than sent and every request shares one IP,
   * should ever be "off".
   */
  codeRequestLimits?: CodeRequestLimits;
};

/** Answers every request: a 404 for a path that is not one of Starling's routes. */
export async function serve(
  request: Request,
  { databases, accounts, email, app, codeRequestLimits }: ServerOptions,
): Promise<Response> {
  const name = routeName(request);
  if (name === undefined) return failure(404, "Not found");
  const spaces = spaceDatabases({ objects: databases, accounts });
  const deleteSpace = (spaceID: SpaceID) => spaces.deleteSpace(spaceID);
  const identities = createIdentities({
    db: accounts,
    sendEmail: email,
    appName: app.name,
    codeRequestLimits,
  });
  const userAccounts = createAccounts({ db: accounts, appID: app.id, deleteSpace });
  async function signedInAccount(): Promise<User | null> {
    const identity = await identities.identify(request);
    if (!identity) return null;
    const spaceID = await userAccounts.spaceFor(identity.userID);
    return spaceID ? { ...identity, spaceID } : null;
  }
  let user: Promise<User | null> | undefined;
  const context = async (): Promise<AccountContext> => ({
    request,
    user: () => (user ??= signedInAccount()),
    databases: spaces,
    identities,
    accounts: userAccounts,
    keys: createKeys({ db: accounts, appID: app.id, deleteSpace }),
  });
  return serveRoute(Object.hasOwn(routes, name) ? routes[name] : undefined, request, context);
}
