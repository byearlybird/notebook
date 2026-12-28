/**
 * `POST /api/caldav`: passes one CalDAV request to iCloud or Fastmail for a signed-in notebook
 * user. A browser can't send it itself, since neither host answers CORS.
 * Nothing is stored or logged.
 *
 * The request names its target in headers, and its body is the XML to send:
 * - `caldav-method`: `PROPFIND` or `REPORT`
 * - `caldav-url`: the absolute URL on an allowed host
 * - `starling-token`: the user's Starling token, never passed on
 * - `authorization`: the user's app password, as Basic, passed on unread
 * - `depth`: passed on when present
 *
 * The answer is the provider's status and body, with `caldav-url` naming where
 * it came from after redirects, which relative hrefs in a multistatus resolve against.
 */
export async function serveCalDAV(
  request: Request,
  { starlingURL, fetch }: { starlingURL: string; fetch: typeof globalThis.fetch },
): Promise<Response> {
  if (request.method !== "POST") return refuse(405, "Method not allowed");
  const token = request.headers.get("starling-token");
  if (token === null) return refuse(401, "Sign in to read calendars");
  const account = await fetch(new URL("/api/auth/user", starlingURL), {
    headers: { authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (account?.status === 401) return refuse(401, "Sign in to read calendars");
  if (!account?.ok) return refuse(502, "Couldn't check your account. Try again in a moment.");

  const method = request.headers.get("caldav-method");
  if (method !== "PROPFIND" && method !== "REPORT") {
    return refuse(400, "caldav-method must be PROPFIND or REPORT");
  }
  const start = allowedURL(request.headers.get("caldav-url"));
  if (start === null) return refuse(400, "caldav-url must be an https URL on an allowed host");

  const headers = new Headers({ "content-type": "application/xml; charset=utf-8" });
  for (const name of ["authorization", "depth"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const body = await request.text();
  let url = start;

  // Followed here rather than by `fetch`, which would drop `authorization` on iCloud's redirect to
  // the account's own host (pNN-caldav.icloud.com), and couldn't check each host against the list.
  for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
    let answer: Response;
    try {
      answer = await fetch(url, { method, headers, body, redirect: "manual" });
    } catch {
      return refuse(502, `Couldn't reach ${url.hostname}`);
    }
    const location = answer.headers.get("location");
    if (answer.status < 300 || answer.status >= 400 || location === null) {
      return new Response(answer.body, {
        status: answer.status,
        headers: {
          "content-type": answer.headers.get("content-type") ?? "application/xml",
          "caldav-url": url.href,
          "cache-control": "no-store",
        },
      });
    }
    const next = allowedURL(location, url.href);
    if (next === null) return refuse(502, `The calendar server redirected to a host not allowed`);
    url = next;
  }
  return refuse(502, "The calendar server redirected too many times");
}

const MAX_REDIRECTS = 3;

function isAllowedHost(hostname: string): boolean {
  return (
    hostname === "caldav.fastmail.com" ||
    hostname === "caldav.icloud.com" ||
    /^p\d+-caldav\.icloud\.com$/.test(hostname)
  );
}

function allowedURL(text: string | null, base?: string): URL | null {
  if (text === null || !URL.canParse(text, base)) return null;
  const url = new URL(text, base);
  const allowed =
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    isAllowedHost(url.hostname);
  return allowed ? url : null;
}

const refuse = (status: number, error: string): Response =>
  Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
