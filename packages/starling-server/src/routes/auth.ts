import { failure, invalid, readBody } from "./serve";
import type { Route } from "./serve";
import { absurd } from "@studio/utils";
import type { CodeCheck } from "../auth";
import type { AccountContext, RelayContext } from "./context";

const SESSION_COOKIE = "session";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The request's session token: a bearer token, which clients without a
 * browser's cookies send, such as a CLI, or else the session cookie.
 */
export function sessionToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return authorization.slice("Bearer ".length) || null;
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

/** `me`: who the request's session belongs to, and the space they sync, or null when signed out. */
const meRoute: Route<RelayContext> = {
  async GET({ user }) {
    const me = await user();
    return { me: me && { userID: me.userID, email: me.email, spaceID: me.spaceID } };
  },
};

/** Checks a request's `{ email, code }`, refusing a malformed or wrong one. */
async function checkCode({
  request,
  auth,
}: AccountContext): Promise<Extract<CodeCheck, { kind: "signed-in" }> | Response> {
  const body = await readBody(request);
  if (!body.ok) return invalid(body.error);
  const result = await auth.verifyCode(body.value.email, body.value.code);
  if (!result.ok) return invalid(result.error);
  const checked = result.value;
  switch (checked.kind) {
    case "signed-in":
      return checked;
    case "invalid":
      return failure(400, "That code is wrong or has expired");
    default:
      return absurd(checked);
  }
}

/**
 * Sign-in with emailed one-time codes, and `me`, who a session belongs to.
 * Browsers sign in with `auth/verify`, whose session is a cookie scripts cannot
 * read; clients without a browser's cookies, such as a CLI, with `auth/token`,
 * which answers with the session token for them to send as a bearer token.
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
    async POST(context) {
      const checked = await checkCode(context);
      if (checked instanceof Response) return checked;
      return Response.json(
        { account: checked.account },
        {
          headers: {
            "cache-control": "no-store",
            "set-cookie": sessionCookie(
              context.request,
              checked.sessionToken,
              new Date(checked.expiresAtMs),
            ),
          },
        },
      );
    },
  },
  "auth/token": {
    async POST(context) {
      const checked = await checkCode(context);
      if (checked instanceof Response) return checked;
      const { account, sessionToken, expiresAtMs } = checked;
      return { account, sessionToken, expiresAtMs };
    },
  },
  me: meRoute,
  "auth/sign-out": {
    async POST({ request, auth }) {
      await auth.signOut(sessionToken(request));
      return Response.json(
        {},
        {
          headers: {
            "cache-control": "no-store",
            "set-cookie": sessionCookie(request, "", new Date(0)),
          },
        },
      );
    },
  },
};
