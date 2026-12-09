import { absurd, Err, isRecord, Ok, parseJSON } from "@studio/utils";
import type { Result } from "@studio/utils";
import { descendants, descendantText, parseXml } from "./xml";
import type { XmlElement } from "./xml";

/**
 * Reading an iCloud or Fastmail account over CalDAV, through earlybird-sync's
 * `/api/caldav` (apps/sync/src/caldav.ts), the only way a browser can reach
 * either. Discovery is three PROPFINDs, done once when the account is linked;
 * events are one REPORT per calendar. Both are written by hand: it's a few
 * requests, and a library would bring far more than they need.
 */

export const CALENDAR_PROVIDERS = ["icloud", "fastmail"] as const;
export type CalendarProvider = (typeof CALENDAR_PROVIDERS)[number];

export const PROVIDER_NAMES: Record<CalendarProvider, string> = {
  icloud: "iCloud",
  fastmail: "Fastmail",
};

/** Where discovery starts for each provider. iCloud sends each account on to a host of its own. */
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

/** The provider's answer, and the URL it came from after redirects, which its hrefs resolve against. */
export type CalDAVReply = { readonly status: number; readonly url: string; readonly text: string };

export type CalDAVError =
  /** The provider refused the username and app password. */
  | { readonly kind: "wrong-password" }
  /** earlybird-sync refused the request, such as for a session that ended. */
  | { readonly kind: "refused"; readonly error: string }
  /** The request didn't get through, or the provider answered something unreadable. */
  | { readonly kind: "failed"; readonly detail: string };

/** A sentence for Settings. A failure's detail goes to the console, where it can be read. */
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

/**
 * Sends each request through earlybird-sync with the account's app password.
 * `server` is the notebook's: its `fetch` names the app, as the route requires.
 */
export function sendThroughServer(
  { username, appPassword }: Credentials,
  server: { url: string; fetch: typeof fetch },
): SendCalDAV {
  const authorization = `Basic ${base64(`${username}:${appPassword}`)}`;
  return async ({ method, url, depth, body }) => {
    let answer: Response;
    let text: string;
    try {
      answer = await server.fetch(new URL("caldav", server.url), {
        method: "POST",
        headers: { "caldav-method": method, "caldav-url": url, authorization, depth },
        body,
      });
      text = await answer.text();
    } catch (error) {
      return Err({ kind: "failed", detail: `Couldn't reach earlybird-sync: ${String(error)}` });
    }
    // Only the provider's answers carry it: without it, earlybird-sync refused the request.
    const repliedFrom = answer.headers.get("caldav-url");
    if (repliedFrom !== null) return Ok({ status: answer.status, url: repliedFrom, text });
    const refusal = refusalText(text);
    // Anything else, such as a proxy's error page, never reached earlybird-sync
    return refusal === null
      ? Err({ kind: "failed", detail: `earlybird-sync answered ${answer.status}: ${text}` })
      : Err({ kind: "refused", error: refusal });
  };
}

/** earlybird-sync's `{ error }`, or null when the text isn't that. */
function refusalText(text: string): string | null {
  const body = parseJSON(text, "refusal");
  return body.ok && isRecord(body.value) && typeof body.value.error === "string"
    ? body.value.error
    : null;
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
  /** The account's own addresses, such as `mailto:a@example.com`, to tell which attendee is the user. */
  readonly addresses: readonly string[];
};

const DAV = `xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"`;

/** The account's event calendars: principal, then its calendar home, then what the home holds. */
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

/**
 * A calendar's events that have an occurrence in `[fromMs, toMs)`, each the
 * iCalendar text of one event with its moved and cancelled occurrences. The
 * server finds them; expanding repeats is ical.js's, in `calendar-feed.ts`.
 */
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

/**
 * One `<response>` of a multistatus: its absolute URL, and a `<prop>` holding
 * every prop the server found for it, across its 200 propstats.
 */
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

/** The URL in the first response's `<name><href>`, or null. */
function hrefIn(responses: readonly Found[], name: string): string | null {
  for (const { url, prop } of responses) {
    for (const holder of descendants(prop, name)) {
      const href = descendantText(holder, "href");
      if (href !== null && URL.canParse(href, url)) return new URL(href, url).href;
    }
  }
  return null;
}

/** Whether a calendar holds events, as opposed to only tasks or reminders. Unsaid means it may. */
function holdsEvents(prop: XmlElement): boolean {
  const [supported] = descendants(prop, "supported-calendar-component-set");
  if (supported === undefined) return true;
  return descendants(supported, "comp").some(({ attributes }) => attributes.name === "VEVENT");
}

function unreadable(detail: string): Result<never, CalDAVError> {
  return Err({ kind: "failed", detail });
}

/** `20261208T000000Z`, as CalDAV's time ranges are written. */
function utcStamp(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}
