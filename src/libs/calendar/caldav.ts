import * as z from "zod/mini";
import { absurd, Err, Ok } from "../../utils/result";
import type { Result } from "../../utils/result";
import { descendants, descendantText, parseXml } from "./xml";
import type { XmlElement } from "./xml";

/**
 * CalDAV goes through the notebook's server at `/api/caldav` (server/caldav.ts), the only way a
 * browser can reach either provider. The requests are written by hand: there are few, and a library
 * would bring far more than they need.
 */

export const CALENDAR_PROVIDERS = ["icloud", "fastmail"] as const;
export type CalendarProvider = (typeof CALENDAR_PROVIDERS)[number];

export const PROVIDER_NAMES: Record<CalendarProvider, string> = {
  icloud: "iCloud",
  fastmail: "Fastmail",
};

const START_URL: Record<CalendarProvider, string> = {
  icloud: "https://caldav.icloud.com/",
  fastmail: "https://caldav.fastmail.com/dav/",
};

export type CalDAVRequest = {
  readonly method: "PROPFIND" | "REPORT";
  readonly url: string;
  readonly depth: "0" | "1";
  readonly body: string;
};

/** `url` is where the reply came from after redirects, which its hrefs resolve against. */
export type CalDAVReply = { readonly status: number; readonly url: string; readonly text: string };

export type CalDAVError =
  | { readonly kind: "wrong-password" }
  | { readonly kind: "refused"; readonly error: string }
  | { readonly kind: "failed"; readonly detail: string };

export function describeError(error: CalDAVError, provider: CalendarProvider): string {
  const name = PROVIDER_NAMES[provider];
  switch (error.kind) {
    case "wrong-password":
      return `${name} didn't accept this email and app password. It may have been revoked: remove the account and add it with a new one.`;
    case "refused":
      return error.error;
    case "failed":
      console.error(`Couldn't read ${name}'s calendars: ${error.detail}`);
      return `Couldn't reach ${name}'s calendars. They'll be tried again in a few minutes.`;
    default:
      return absurd(error);
  }
}

export type SendCalDAV = (request: CalDAVRequest) => Promise<Result<CalDAVReply, CalDAVError>>;

type Credentials = { readonly username: string; readonly appPassword: string };

export function sendThroughServer(
  { username, appPassword }: Credentials,
  server: { url: string; fetch: typeof fetch; readToken: () => string | null },
): SendCalDAV {
  const authorization = `Basic ${base64(`${username}:${appPassword}`)}`;
  return async ({ method, url, depth, body }) => {
    const token = server.readToken();
    if (token === null) return Err({ kind: "refused", error: "Sign in to read calendars" });
    let answer: Response;
    let text: string;
    try {
      answer = await server.fetch(new URL("caldav", server.url), {
        method: "POST",
        headers: {
          "starling-token": token,
          "caldav-method": method,
          "caldav-url": url,
          authorization,
          depth,
        },
        body,
      });
      text = await answer.text();
    } catch (error) {
      return Err({
        kind: "failed",
        detail: `Couldn't reach the notebook's server: ${String(error)}`,
      });
    }
    // Only the provider's answers carry it: without it, the server refused the request.
    const repliedFrom = answer.headers.get("caldav-url");
    if (repliedFrom !== null) return Ok({ status: answer.status, url: repliedFrom, text });
    const refusal = refusalText(text);
    return refusal === null
      ? Err({ kind: "failed", detail: `The notebook's server answered ${answer.status}: ${text}` })
      : Err({ kind: "refused", error: refusal });
  };
}

const RefusalSchema = z.object({ error: z.string() });

function refusalText(text: string): string | null {
  try {
    return RefusalSchema.parse(JSON.parse(text)).error;
  } catch {
    return null;
  }
}

/** UTF-8 first: `btoa` takes only Latin-1, and a password may hold more. */
function base64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export type DiscoveredCalendar = { readonly url: string; readonly title: string };

export type Discovery = {
  readonly calendars: readonly DiscoveredCalendar[];
  readonly addresses: readonly string[];
};

const DAV = `xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"`;

export async function discoverCalendars(
  send: SendCalDAV,
  provider: CalendarProvider,
): Promise<Result<Discovery, CalDAVError>> {
  const principal = await propfind(send, START_URL[provider], "0", ["<d:current-user-principal/>"]);
  if (!principal.ok) return principal;
  const principalURL = hrefIn(principal.value, "current-user-principal");
  if (principalURL === null) return unreadable("no current-user-principal");

  const home = await propfind(send, principalURL, "0", [
    "<c:calendar-home-set/>",
    "<c:calendar-user-address-set/>",
  ]);
  if (!home.ok) return home;
  const homeURL = hrefIn(home.value, "calendar-home-set");
  if (homeURL === null) return unreadable("no calendar-home-set");
  const addresses = home.value
    .flatMap(({ prop }) => descendants(prop, "calendar-user-address-set"))
    .flatMap((set) => descendants(set, "href").map(({ text }) => text.trim()))
    // Servers list the principal's own URL too, which no attendee is named by
    .filter((address) => /^mailto:/i.test(address));

  const listed = await propfind(send, homeURL, "1", [
    "<d:resourcetype/>",
    "<d:displayname/>",
    "<c:supported-calendar-component-set/>",
  ]);
  if (!listed.ok) return listed;
  const calendars: DiscoveredCalendar[] = [];
  for (const { url, prop } of listed.value) {
    const [resourceType] = descendants(prop, "resourcetype");
    if (resourceType === undefined || descendants(resourceType, "calendar").length === 0) continue;
    if (!holdsEvents(prop)) continue;
    calendars.push({ url, title: descendantText(prop, "displayname") || "Untitled calendar" });
  }
  return Ok({ calendars, addresses });
}

export async function readCalendarObjects(
  send: SendCalDAV,
  calendarURL: string,
  fromMs: number,
  toMs: number,
): Promise<Result<string[], CalDAVError>> {
  const body = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query ${DAV}>
  <d:prop><c:calendar-data/></d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="${utcStamp(fromMs)}" end="${utcStamp(toMs)}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;
  const reply = await multistatus(send, { method: "REPORT", url: calendarURL, depth: "1", body });
  if (!reply.ok) return reply;
  return Ok(
    reply.value.flatMap(({ prop }) => descendants(prop, "calendar-data").map(({ text }) => text)),
  );
}

type Found = { readonly url: string; readonly prop: XmlElement };

function propfind(
  send: SendCalDAV,
  url: string,
  depth: "0" | "1",
  props: readonly string[],
): Promise<Result<Found[], CalDAVError>> {
  const body = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind ${DAV}><d:prop>${props.join("")}</d:prop></d:propfind>`;
  return multistatus(send, { method: "PROPFIND", url, depth, body });
}

async function multistatus(
  send: SendCalDAV,
  request: CalDAVRequest,
): Promise<Result<Found[], CalDAVError>> {
  const reply = await send(request);
  if (!reply.ok) return reply;
  const { status, url, text } = reply.value;
  if (status === 401 || status === 403) return Err({ kind: "wrong-password" });
  if (status !== 207) return unreadable(`${request.method} ${request.url} answered ${status}`);
  const root = parseXml(text);
  if (!root.ok || root.value.name !== "multistatus") {
    return unreadable(`${request.method} ${request.url} answered unreadable XML`);
  }
  const responses: Found[] = [];
  for (const response of descendants(root.value, "response")) {
    const href = descendantText(response, "href");
    if (href === null || !URL.canParse(href, url)) continue;
    // Props the server lacks come back too, under a 404 propstat, empty.
    const children = descendants(response, "propstat")
      .filter((propstat) => / 200 /.test(descendantText(propstat, "status") ?? ""))
      .flatMap((propstat) => descendants(propstat, "prop"))
      .flatMap((prop) => prop.children);
    responses.push({
      url: new URL(href, url).href,
      prop: { name: "prop", attributes: {}, children, text: "" },
    });
  }
  return Ok(responses);
}

function hrefIn(responses: readonly Found[], name: string): string | null {
  for (const { url, prop } of responses) {
    for (const holder of descendants(prop, name)) {
      const href = descendantText(holder, "href");
      if (href !== null && URL.canParse(href, url)) return new URL(href, url).href;
    }
  }
  return null;
}

function holdsEvents(prop: XmlElement): boolean {
  const [supported] = descendants(prop, "supported-calendar-component-set");
  if (supported === undefined) return true;
  return descendants(supported, "comp").some(({ attributes }) => attributes.name === "VEVENT");
}

function unreadable(detail: string): Result<never, CalDAVError> {
  return Err({ kind: "failed", detail });
}

function utcStamp(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}
