import { ORPCError } from "@orpc/server";
import { absurd } from "@studio/utils";
import { os } from "../orpc";

export const me = os.me.handler(async ({ context }) => {
  const session = await context.identities.renewSession(context.request);
  if (!session) return { me: null };
  const { identity, setCookie } = session;
  if (setCookie !== undefined) context.resHeaders.set("set-cookie", setCookie);
  return { me: { ...identity, spaceID: await context.accounts.openSpace(identity.userID) } };
});

export const auth = os.auth.router({
  requestCode: os.auth.requestCode.handler(async ({ input, context }) => {
    const requesterIP = context.request.headers.get("cf-connecting-ip") ?? "unknown";
    const requested = await context.identities.requestCode(input.email, requesterIP);
    switch (requested.kind) {
      case "sent":
        return { kind: "sent" };
      case "rate-limited": {
        const retryAfterSeconds = Math.ceil(requested.retryAfterMs / 1000);
        context.resHeaders.set("retry-after", String(retryAfterSeconds));
        throw new ORPCError("TOO_MANY_REQUESTS", {
          message: "Too many sign-in codes requested; try again later",
        });
      }
      default:
        return absurd(requested);
    }
  }),

  verifyCode: os.auth.verifyCode.handler(async ({ input, context }) => {
    const { request, identities, accounts } = context;
    const checked = await identities.verifyCode(request, input.email, input.code);
    switch (checked.kind) {
      case "signed-in": {
        const { identity, setCookie } = checked;
        const spaceID = await accounts.openSpace(identity.userID);
        context.resHeaders.set("set-cookie", setCookie);
        return { account: { ...identity, spaceID } };
      }
      case "invalid":
        throw new ORPCError("BAD_REQUEST", { message: "That code is wrong or has expired" });
      default:
        return absurd(checked);
    }
  }),

  signOut: os.auth.signOut.handler(async ({ context }) => {
    context.resHeaders.set("set-cookie", await context.identities.signOut(context.request));
    return {};
  }),

  deleteAccount: os.auth.deleteAccount.handler(async ({ context }) => {
    const { request, identities, accounts } = context;
    const identity = await identities.identify(request);
    if (!identity) {
      throw new ORPCError("UNAUTHORIZED", { message: "Sign in to delete your account" });
    }
    // Sessions end first, so no device can ask `me` for a new space while the account goes:
    // devices that sync every few seconds would, and the user's deletion refuses while a space
    // refers to it. What the account owns refers to the user, so the user goes last. If a step
    // fails, the user signs in again and finds what is left to delete.
    const setCookie = await identities.endSessions(request, identity.userID);
    await accounts.deleteAccount(identity.userID);
    await identities.deleteUser(identity.userID);
    context.resHeaders.set("set-cookie", setCookie);
    return {};
  }),
});
