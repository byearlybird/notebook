import type { User } from "@byearlybird/starling-protocol/account";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { createAccounts } from "./auth/accounts";
import { createIdentities } from "./auth/identity";
import type { CodeRequestLimits } from "./auth/identity";
import type { EmailSender } from "./auth/email";
import { createKeys } from "./sync/keys";
import { serveRoute } from "./route";
import type { Route } from "./route";
import { spaceDatabases } from "./sync/database";
import type { DatabaseObject } from "./sync/database";
import { databaseRoutes } from "./sync/database-routes";
import { authRoutes } from "./auth/routes";
import type { AccountContext } from "./context";
import { keyRoutes } from "./sync/key-routes";

const routes: Record<string, Route<AccountContext>> = {
  ...authRoutes,
  ...keyRoutes,
  ...databaseRoutes,
};

type ServerOptions = {
  databases: DurableObjectNamespace<DatabaseObject>;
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
  codeRequestLimits: CodeRequestLimits;
};

/** Answers the sign-in, key and sync routes; `name` is the request's path below `API_PATH`. */
export async function serve(
  request: Request,
  name: string,
  { databases, accounts, email, app, codeRequestLimits }: ServerOptions,
): Promise<Response> {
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
