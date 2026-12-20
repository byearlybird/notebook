import { API_PATH, ROUTES } from "@byearlybird/starling-protocol/routes";
import { isRecord } from "@studio/utils";
import { serveCalDAV } from "./caldav";

// Hands `/api/` to earlybird-sync so sign-in and sync are same-origin for the page: its own
// `fetch` carries the session cookie and passes the server's cross-site check, with no CORS.
// The CalDAV route is the notebook's own, answered here.

const CALDAV_PATH = `${API_PATH}caldav`;

type Sync = { fetch(request: Request): Promise<Response> };
type Env = { SYNC: Sync };

function asNotebook(request: Request): Request {
  const forwarded = new Request(request);
  forwarded.headers.set("earlybird-app", "notebook");
  return forwarded;
}

/** earlybird-sync holds the sessions, so it says whether the request's cookie is one. */
async function signedIn(request: Request, sync: Sync): Promise<boolean> {
  const cookie = request.headers.get("cookie");
  if (cookie === null) return false;
  const answer = await sync.fetch(
    asNotebook(
      new Request(new URL(`${API_PATH}${ROUTES.me}`, request.url), { headers: { cookie } }),
    ),
  );
  if (!answer.ok) throw new Error(`earlybird-sync answered ${ROUTES.me} with ${answer.status}`);
  const body: unknown = await answer.json();
  return isRecord(body) && "me" in body && body.me !== null;
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === CALDAV_PATH) {
      return serveCalDAV(request, { signedIn: () => signedIn(request, env.SYNC), fetch });
    }
    return env.SYNC.fetch(asNotebook(request));
  },
};
