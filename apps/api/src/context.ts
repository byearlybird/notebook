import type { User } from "@studio/contract";
import type { SpaceID } from "@studio/contract/ids";
import { createAccounts } from "./auth/accounts";
import type { Accounts } from "./auth/accounts";
import { signInEmail } from "./auth/email";
import { createIdentities } from "./auth/identity";
import type { Identities } from "./auth/identity";
import { spaceDatabases } from "./sync/database";
import type { SpaceDatabases } from "./sync/database";
import { createKeys } from "./sync/keys";
import type { Keys } from "./sync/keys";

/** Each account gets a space of its own in each app, named by `id`, which must never change. */
export type App = { readonly id: string; readonly name: string; readonly emailFrom: string };

export type Context = {
  request: Request;
  /** `ResponseHeadersPlugin` adds these to the answer, refusals included. */
  resHeaders: Headers;
  /** Null when signed out, or when a new key made in another app left the user no space in this one. */
  user: () => Promise<User | null>;
  identities: Identities;
  accounts: Accounts;
  keys: Keys;
  databases: SpaceDatabases;
  ai: Ai;
};

export function createContext(request: Request, env: Env, app: App): Context {
  const db = env.ACCOUNTS;
  const databases = spaceDatabases({ objects: env.DATABASES, accounts: db });
  const deleteSpace = (spaceID: SpaceID) => databases.deleteSpace(spaceID);
  const identities = createIdentities({
    db,
    sendEmail: signInEmail(env, { from: app.emailFrom }),
    appName: app.name,
    // Off only in development, where codes are printed rather than sent and every request shares
    // one IP.
    codeRequestLimits: env.CODE_REQUEST_LIMITS === "off" ? "off" : "enforced",
  });
  const accounts = createAccounts({ db, appID: app.id, deleteSpace });
  return {
    request,
    resHeaders: new Headers(),
    async user() {
      const identity = await identities.identify(request);
      if (!identity) return null;
      const spaceID = await accounts.spaceFor(identity.userID);
      return spaceID ? { ...identity, spaceID } : null;
    },
    identities,
    accounts,
    keys: createKeys({ db, appID: app.id, deleteSpace }),
    databases,
    ai: env.AI,
  };
}
