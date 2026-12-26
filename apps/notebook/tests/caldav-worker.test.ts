import { expect, test } from "bun:test";
import { serveCalDAV } from "../worker/caldav";
import worker from "../worker/index";

type Sent = { url: string; method: string; headers: Headers; body: string };

function provider(...answers: Response[]) {
  const sent: Sent[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { url, method, headers } = request;
    sent.push({ url, method, headers, body: await request.text() });
    const answer = answers.shift();
    if (answer === undefined) throw new Error("The provider was asked more than expected");
    return answer;
  };
  return { fetch, sent };
}

function caldavRequest(headers: Record<string, string>, method = "POST") {
  return new Request("https://notebook.byearlybird.com/api/caldav", {
    method,
    headers,
    body: method === "POST" ? "<propfind/>" : undefined,
  });
}

const serve = (request: Request, fetch: typeof globalThis.fetch, signedIn = true) =>
  serveCalDAV(request, { signedIn: async () => signedIn, fetch });

const PROPFIND = {
  "caldav-method": "PROPFIND",
  "caldav-url": "https://caldav.icloud.com/",
  authorization: "Basic YTpi",
  depth: "0",
};

test("a signed-in request reaches the provider with its auth and depth, following iCloud's redirect", async () => {
  const { fetch, sent } = provider(
    new Response(null, {
      status: 301,
      headers: { location: "https://p42-caldav.icloud.com/123/principal/" },
    }),
    new Response("<multistatus/>", { status: 207, headers: { "content-type": "text/xml" } }),
  );
  const answer = await serve(caldavRequest(PROPFIND), fetch);

  expect(answer.status).toBe(207);
  expect(await answer.text()).toBe("<multistatus/>");
  expect(answer.headers.get("caldav-url")).toBe("https://p42-caldav.icloud.com/123/principal/");
  expect(sent.map(({ url }) => url)).toEqual([
    "https://caldav.icloud.com/",
    "https://p42-caldav.icloud.com/123/principal/",
  ]);
  for (const request of sent) {
    expect(request.method).toBe("PROPFIND");
    expect(request.headers.get("authorization")).toBe("Basic YTpi");
    expect(request.headers.get("depth")).toBe("0");
    expect(request.body).toBe("<propfind/>");
  }
});

test("signed-out and cross-site requests, other methods and other hosts are refused without reaching a provider", async () => {
  const { fetch, sent } = provider();

  expect((await serve(caldavRequest(PROPFIND), fetch, false)).status).toBe(401);
  expect((await serve(caldavRequest(PROPFIND, "GET"), fetch)).status).toBe(405);
  expect(
    (await serve(caldavRequest({ ...PROPFIND, "sec-fetch-site": "cross-site" }), fetch)).status,
  ).toBe(403);
  expect(
    (await serve(caldavRequest({ ...PROPFIND, "caldav-method": "DELETE" }), fetch)).status,
  ).toBe(400);
  for (const url of [
    "https://example.com/",
    "http://caldav.icloud.com/",
    "https://caldav.icloud.com:8443/",
    "https://evil.caldav.icloud.com/",
    "https://caldav.icloud.com.example.com/",
    "https://user:pass@caldav.fastmail.com/",
    "not a url",
  ]) {
    expect((await serve(caldavRequest({ ...PROPFIND, "caldav-url": url }), fetch)).status).toBe(
      400,
    );
  }
  expect(sent).toEqual([]);
});

test("a redirect to a host not allowed is refused, not followed", async () => {
  const { fetch, sent } = provider(
    new Response(null, { status: 302, headers: { location: "https://example.com/steal" } }),
  );
  const answer = await serve(caldavRequest(PROPFIND), fetch);
  expect(answer.status).toBe(502);
  expect(sent).toHaveLength(1);
});

test("the provider's refusal passes through, so a wrong app password reads as one", async () => {
  const { fetch } = provider(new Response("Unauthorized", { status: 401 }));
  const answer = await serve(
    caldavRequest({ ...PROPFIND, "caldav-url": "https://caldav.fastmail.com/dav/" }),
    fetch,
  );
  expect(answer.status).toBe(401);
  expect(answer.headers.get("caldav-url")).toBe("https://caldav.fastmail.com/dav/");
});

test("a provider that can't be reached is refused as one, not thrown", async () => {
  const fetch: typeof globalThis.fetch = async () => {
    throw new TypeError("connection reset");
  };
  const answer = await serve(caldavRequest(PROPFIND), fetch);
  expect(answer.status).toBe(502);
  expect(await answer.json()).toEqual({ error: "Couldn't reach caldav.icloud.com" });
});

test("the Worker asks earlybird-sync who is signed in, and hands on every other route", async () => {
  const asked: Request[] = [];
  const askedAI: Request[] = [];
  const AI = {
    async fetch(request: Request) {
      askedAI.push(request);
      return Response.json({ summary: "A week" });
    },
  };
  const sync = (me: object | null) => ({
    async fetch(request: Request) {
      asked.push(request);
      return Response.json({ me });
    },
  });
  const signedOut = caldavRequest({ ...PROPFIND, cookie: "session=ended" });
  expect((await worker.fetch(signedOut, { SYNC: sync(null), AI })).status).toBe(401);
  expect(asked.map(({ url, headers }) => [url, headers.get("cookie")])).toEqual([
    ["https://notebook.byearlybird.com/api/me", "session=ended"],
  ]);

  // Past the session check, refused for its URL before any provider is asked.
  const signedIn = caldavRequest({ ...PROPFIND, cookie: "session=ada", "caldav-url": "not a url" });
  expect(
    (
      await worker.fetch(signedIn, {
        SYNC: sync({ userID: "ada", email: "ada@example.com", spaceID: "space-ada" }),
        AI,
      })
    ).status,
  ).toBe(400);

  const keys = new Request("https://notebook.byearlybird.com/api/keys");
  await worker.fetch(keys, { SYNC: sync(null), AI });
  expect(asked.at(-1)?.url).toBe(keys.url);
  expect(asked.every(({ headers }) => headers.get("earlybird-app") === "notebook")).toBe(true);

  expect(askedAI).toEqual([]);
  const recap = new Request("https://notebook.byearlybird.com/api/ai/recap", { method: "POST" });
  await worker.fetch(recap, { SYNC: sync(null), AI });
  expect(askedAI.map(({ url }) => url)).toEqual([recap.url]);
  expect(asked.at(-1)?.url).toBe(keys.url);
});
