import { failure, invalid, readBody } from "../route";
import type { Route } from "../route";
import { ROUTES } from "@byearlybird/starling-protocol/routes";
import { absurd } from "@studio/utils";
import type { AccountContext } from "../context";

const withCookie = (body: object, setCookie: string) =>
  Response.json(body, { headers: { "cache-control": "no-store", "set-cookie": setCookie } });

const meRoute: Route<AccountContext> = {
  async GET({ request, identities, accounts }) {
    const session = await identities.renewSession(request);
    if (!session) return { me: null };
    const { identity, setCookie } = session;
    const body = { me: { ...identity, spaceID: await accounts.openSpace(identity.userID) } };
    return setCookie === undefined ? body : withCookie(body, setCookie);
  },
};

/** `serveRoute` refuses cross-site POSTs, so other sites cannot trigger sign-in emails. */
export const authRoutes: Record<string, Route<AccountContext>> = {
  [ROUTES.requestCode]: {
    async POST({ request, identities }) {
      const body = await readBody(request);
      if (!body.ok) return invalid(body.error);
      const result = await identities.requestCode(
        body.value.email,
        request.headers.get("cf-connecting-ip") ?? "unknown",
      );
      if (!result.ok) return invalid(result.error);
      const requested = result.value;
      switch (requested.kind) {
        case "sent":
          return { kind: "sent" };
        case "rate-limited": {
          const retryAfterSeconds = Math.ceil(requested.retryAfterMs / 1000);
          return failure(429, "Too many sign-in codes requested; try again later", {
            "retry-after": String(retryAfterSeconds),
          });
        }
        default:
          return absurd(requested);
      }
    },
  },
  [ROUTES.verifyCode]: {
    async POST({ request, identities, accounts }) {
      const body = await readBody(request);
      if (!body.ok) return invalid(body.error);
      const result = await identities.verifyCode(request, body.value.email, body.value.code);
      if (!result.ok) return invalid(result.error);
      const checked = result.value;
      switch (checked.kind) {
        case "signed-in": {
          const { identity, setCookie } = checked;
          const spaceID = await accounts.openSpace(identity.userID);
          return withCookie({ account: { ...identity, spaceID } }, setCookie);
        }
        case "invalid":
          return failure(400, "That code is wrong or has expired");
        default:
          return absurd(checked);
      }
    },
  },
  [ROUTES.me]: meRoute,
  [ROUTES.signOut]: {
    async POST({ request, identities }) {
      return withCookie({}, await identities.signOut(request));
    },
  },
  [ROUTES.deleteAccount]: {
    async POST({ request, identities, accounts }) {
      const identity = await identities.identify(request);
      if (!identity) return failure(401, "Sign in to delete your account");
      // Sessions end first, so no device can ask `me` for a new space while the account goes:
      // devices that sync every few seconds would, and the user's deletion refuses while a space
      // refers to it. What the account owns refers to the user, so the user goes last. If a step
      // fails, the user signs in again and finds what is left to delete.
      const setCookie = await identities.endSessions(request, identity.userID);
      await accounts.deleteAccount(identity.userID);
      await identities.deleteUser(identity.userID);
      return withCookie({}, setCookie);
    },
  },
};
