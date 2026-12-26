import { API_PATH } from "@studio/contract";
import { createApiClient } from "@studio/contract/client";
import { serveCalDAV } from "./caldav";

// Hands `/api/` to earlybird-sync so sign-in and sync are same-origin for the page: its own
// `fetch` carries the session cookie and passes the server's cross-site check, with no CORS.
// The AI routes go to earlybird-ai, and the CalDAV route is the notebook's own, answered here.

const CALDAV_PATH = `${API_PATH}caldav`;
const AI_PATH = `${API_PATH}ai/`;

type Service = { fetch(request: Request): Promise<Response> };
type Env = { SYNC: Service; AI: Service };

function asNotebook(request: Request): Request {
  const forwarded = new Request(request);
  forwarded.headers.set("earlybird-app", "notebook");
  return forwarded;
}

/** earlybird-sync holds the sessions, so it says whether the request's cookie is one. */
async function signedIn(request: Request, sync: Service): Promise<boolean> {
  const cookie = request.headers.get("cookie");
  if (cookie === null) return false;
  const api = createApiClient(new URL(API_PATH, request.url), (input, init) => {
    const asked = asNotebook(new Request(input, init));
    asked.headers.set("cookie", cookie);
    return sync.fetch(asked);
  });
  return (await api.me()).me !== null;
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === CALDAV_PATH) {
      return serveCalDAV(request, { signedIn: () => signedIn(request, env.SYNC), fetch });
    }
    if (pathname.startsWith(AI_PATH)) return env.AI.fetch(request);
    return env.SYNC.fetch(asNotebook(request));
  },
};
