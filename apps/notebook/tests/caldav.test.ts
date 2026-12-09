import { expect, test } from "vite-plus/test";
import { Err, Ok } from "@studio/utils";
import { discoverCalendars, readCalendarObjects, sendThroughServer } from "../src/calendar/caldav";
import type { CalDAVReply, CalDAVRequest, SendCalDAV } from "../src/calendar/caldav";

/** A provider answering each request with the next reply, and the requests it was sent. */
function provider(...replies: CalDAVReply[]): { send: SendCalDAV; sent: CalDAVRequest[] } {
  const sent: CalDAVRequest[] = [];
  const send: SendCalDAV = async (request) => {
    sent.push(request);
    const reply = replies.shift();
    if (reply === undefined) throw new Error(`Unexpected ${request.method} ${request.url}`);
    return Ok(reply);
  };
  return { send, sent };
}

const ICLOUD_HOST = "https://p42-caldav.icloud.com";

// As iCloud answers: its own prefixes, the principal on the account's host after a redirect,
// a 404 propstat for what it lacks, and a tasks-only list beside the event calendars.
const PRINCIPAL = `<?xml version="1.0" encoding="UTF-8"?>
<multistatus xmlns="DAV:"><response><href>/</href>
<propstat><prop><current-user-principal><href>/123/principal/</href></current-user-principal></prop>
<status>HTTP/1.1 200 OK</status></propstat></response></multistatus>`;

const HOME = `<?xml version="1.0" encoding="UTF-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
<d:response><d:href>/123/principal/</d:href>
<d:propstat><d:prop>
  <cal:calendar-home-set><d:href>${ICLOUD_HOST}/123/calendars/</d:href></cal:calendar-home-set>
  <cal:calendar-user-address-set><d:href>mailto:me@icloud.com</d:href><d:href>/123/principal/</d:href></cal:calendar-user-address-set>
</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
</d:response></d:multistatus>`;

const CALENDARS = `<?xml version="1.0" encoding="UTF-8"?>
<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
<response><href>/123/calendars/</href>
  <propstat><prop><resourcetype><collection/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat>
  <propstat><prop><displayname/></prop><status>HTTP/1.1 404 Not Found</status></propstat>
</response>
<response><href>/123/calendars/home/</href>
  <propstat><prop>
    <resourcetype><collection/><C:calendar/></resourcetype>
    <displayname>Home &amp; garden</displayname>
    <C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>
  </prop><status>HTTP/1.1 200 OK</status></propstat>
</response>
<response><href>/123/calendars/tasks/</href>
  <propstat><prop>
    <resourcetype><collection/><C:calendar/></resourcetype>
    <displayname>Reminders</displayname>
    <C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set>
  </prop><status>HTTP/1.1 200 OK</status></propstat>
</response>
<response><href>/123/calendars/work/</href>
  <propstat><prop><resourcetype><collection/><C:calendar/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat>
  <propstat><prop><displayname/><C:supported-calendar-component-set/></prop><status>HTTP/1.1 404 Not Found</status></propstat>
</response>
</multistatus>`;

test("discovery follows principal, home and calendar list, keeping calendars that hold events", async () => {
  const { send, sent } = provider(
    { status: 207, url: `${ICLOUD_HOST}/`, text: PRINCIPAL },
    { status: 207, url: `${ICLOUD_HOST}/123/principal/`, text: HOME },
    { status: 207, url: `${ICLOUD_HOST}/123/calendars/`, text: CALENDARS },
  );
  expect(await discoverCalendars(send, "icloud")).toEqual(
    Ok({
      calendars: [
        { url: `${ICLOUD_HOST}/123/calendars/home/`, title: "Home & garden" },
        { url: `${ICLOUD_HOST}/123/calendars/work/`, title: "Untitled calendar" },
      ],
      addresses: ["mailto:me@icloud.com"],
    }),
  );
  expect(sent.map(({ method, url, depth }) => [method, url, depth])).toEqual([
    ["PROPFIND", "https://caldav.icloud.com/", "0"],
    // The principal's href resolves against the host the redirect reached, not the one asked
    ["PROPFIND", `${ICLOUD_HOST}/123/principal/`, "0"],
    ["PROPFIND", `${ICLOUD_HOST}/123/calendars/`, "1"],
  ]);
});

test("a calendar's events come back as the iCalendar text of each, CDATA or escaped", async () => {
  const { send, sent } = provider({
    status: 207,
    url: "https://caldav.fastmail.com/dav/calendars/user/me/home/",
    text: `<?xml version="1.0" encoding="UTF-8"?>
<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
<D:response><D:href>/dav/calendars/user/me/home/a.ics</D:href>
  <D:propstat><D:prop><C:calendar-data><![CDATA[BEGIN:VCALENDAR
SUMMARY:Fish & chips <3
END:VCALENDAR]]></C:calendar-data></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>
</D:response>
<D:response><D:href>/dav/calendars/user/me/home/b.ics</D:href>
  <D:propstat><D:prop><C:calendar-data>BEGIN:VCALENDAR&#13;
SUMMARY:Q&amp;A&#13;
END:VCALENDAR</C:calendar-data></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>
</D:response>
</D:multistatus>`,
  });
  const fromMs = Date.UTC(2026, 0, 1);
  const toMs = Date.UTC(2027, 0, 1);
  const objects = await readCalendarObjects(
    send,
    "https://caldav.fastmail.com/dav/calendars/user/me/home/",
    fromMs,
    toMs,
  );
  expect(objects).toEqual(
    Ok([
      "BEGIN:VCALENDAR\nSUMMARY:Fish & chips <3\nEND:VCALENDAR",
      "BEGIN:VCALENDAR\r\nSUMMARY:Q&A\r\nEND:VCALENDAR",
    ]),
  );
  expect(sent[0]?.method).toBe("REPORT");
  expect(sent[0]?.body).toContain(
    '<c:time-range start="20260101T000000Z" end="20270101T000000Z"/>',
  );
});

test("a wrong app password, a refusal and an unreadable answer each say which", async () => {
  const wrong = provider({ status: 401, url: "https://caldav.fastmail.com/dav/", text: "" });
  expect(await discoverCalendars(wrong.send, "fastmail")).toEqual(Err({ kind: "wrong-password" }));

  const refused: SendCalDAV = async () =>
    Err({ kind: "refused", error: "Sign in to read calendars" });
  expect(await discoverCalendars(refused, "fastmail")).toEqual(
    Err({ kind: "refused", error: "Sign in to read calendars" }),
  );

  for (const reply of [
    { status: 500, url: "https://caldav.fastmail.com/dav/", text: "" },
    { status: 207, url: "https://caldav.fastmail.com/dav/", text: "<html><body>Oops" },
    { status: 207, url: "https://caldav.fastmail.com/dav/", text: "<multistatus></response>" },
  ]) {
    const result = await discoverCalendars(provider(reply).send, "fastmail");
    expect(result.ok ? null : result.error.kind).toBe("failed");
  }
});

test("earlybird-sync's refusal is read, and an error page in front of it is a failure", async () => {
  const server = (response: Response) => ({
    url: "https://sync.example/api/",
    fetch: async () => response,
  });
  const credentials = { username: "a@example.com", appPassword: "secret" };
  const request: CalDAVRequest = { method: "PROPFIND", url: "https://x/", depth: "0", body: "" };

  const refusing = server(Response.json({ error: "Sign in to read calendars" }, { status: 401 }));
  expect(await sendThroughServer(credentials, refusing)(request)).toEqual(
    Err({ kind: "refused", error: "Sign in to read calendars" }),
  );

  const errorPage = server(new Response("<html>Bad gateway</html>", { status: 502 }));
  const result = await sendThroughServer(credentials, errorPage)(request);
  expect(result.ok ? null : result.error.kind).toBe("failed");
});
