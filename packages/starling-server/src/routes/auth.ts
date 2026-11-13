import { failure, invalid, readBody } from "./serve";
import type { Route } from "./serve";
import { absurd } from "@studio/utils";
import type { AccountContext } from "./context";

const SESSION_COOKIE = "session";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The request's session token, from the session cookie. */
export function sessionToken(request: Request): string | null {
  for (const pair of request.headers.get("cookie")?.split(";") ?? []) {
    const [name, ...value] = pair.trim().split("=");
    if (name === SESSION_COOKIE) return value.join("=") || null;
  }
  return null;
}

/**
 * The session cookie: scripts cannot read it, and SameSite=Lax keeps it off
 * other sites' requests. It is Secure except on loopback hosts, because Safari
 * drops Secure cookies over plain HTTP, even on localhost.
 */
function sessionCookie(request: Request, token: string, expires: Date): string {
  const secure = LOOPBACK_HOSTS.has(new URL(request.url).hostname) ? "" : "; Secure";
  return `${SESSION_COOKIE}=${token}; Path=/; Expires=${expires.toUTCString()}; HttpOnly; SameSite=Lax${secure}`;
}

/** An uncached JSON answer that sets the session cookie. */
const withSessionCookie = (request: Request, body: object, token: string, expires: Date) =>
  Response.json(body, {
    headers: { "cache-control": "no-store", "set-cookie": sessionCookie(request, token, expires) },
  });

/**
 * `me`: who the request's session belongs to, and the space they sync, or null when signed out.
 * Clients ask at each start, so this is where a session in use is extended, with its cookie.
 */
const meRoute: Route<AccountContext> = {
  async GET({ request, auth }) {
    const token = sessionToken(request);
    const session = await auth.renewSession(token);
    if (!token || !session) return { me: null };
    const body = { me: session.account };
    return session.renewedUntilMs === undefined
      ? body
      : withSessionCookie(request, body, token, new Date(session.renewedUntilMs));
  },
};

/**
 * Sign-in with emailed one-time codes, and `me`, who a session belongs to.
 * The session is a cookie scripts cannot read.
 * `serveRoute` refuses cross-site POSTs, so other sites cannot trigger sign-in emails.
 */
export const authRoutes: Record<string, Route<AccountContext>> = {
  "auth/code": {
    async POST({ request, auth }) {
      const body = await readBody(request);
      if (!body.ok) return invalid(body.error);
      // Cloudflare sets this to the client's address on every request it forwards to the Worker.
      const result = await auth.requestCode(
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
  "auth/verify": {
    async POST({ request, auth }) {
      const body = await readBody(request);
      if (!body.ok) return invalid(body.error);
      const result = await auth.verifyCode(body.value.email, body.value.code);
      if (!result.ok) return invalid(result.error);
      const checked = result.value;
      switch (checked.kind) {
        case "signed-in":
          return withSessionCookie(
            request,
            { account: checked.account },
            checked.sessionToken,
            new Date(checked.expiresAtMs),
          );
        case "invalid":
          return failure(400, "That code is wrong or has expired");
        default:
          return absurd(checked);
      }
    },
  },
  me: meRoute,
  "auth/sign-out": {
    async POST({ request, auth }) {
      await auth.signOut(sessionToken(request));
      return withSessionCookie(request, {}, "", new Date(0));
    },
  },
  "auth/delete-account": {
    async POST({ request, auth }) {
      const deletion = await auth.deleteAccount(sessionToken(request));
      switch (deletion.kind) {
        case "deleted":
          return withSessionCookie(request, {}, "", new Date(0));
        case "signed-out":
          return failure(401, "Sign in to delete your account");
        default:
          return absurd(deletion);
      }
    },
  },
};
