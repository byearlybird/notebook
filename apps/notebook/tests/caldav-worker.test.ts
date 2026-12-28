import { expect, test } from "bun:test";
import { serveCalDAV } from "../worker/caldav";
import { serveAPI } from "../worker/serve-api";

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

const STARLING = "https://starling.example/";

/** Starling knows Ada's token alone. Every other request goes to the provider. */
function serve(request: Request, fetch: typeof globalThis.fetch) {
  const withStarling: typeof globalThis.fetch = async (input, init) => {
    const { url, headers } = new Request(input, init);
    if (url !== `${STARLING}api/auth/user`) return fetch(input, init);
    const isAda = headers.get("authorization") === "Bearer ada-token";
    return new Response(null, { status: isAda ? 200 : 401 });
  };
  return serveCalDAV(request, { starlingURL: STARLING, fetch: withStarling });
}

const PROPFIND = {
  "starling-token": "ada-token",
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
    expect(JSON.stringify([...request.headers])).not.toContain("ada-token");
  }
});

test("signed-out requests, other methods and other hosts are refused without reaching a provider", async () => {
  const { fetch, sent } = provider();

  const { "starling-token": _, ...signedOut } = PROPFIND;
  expect((await serve(caldavRequest(signedOut), fetch)).status).toBe(401);
  const ended = { ...PROPFIND, "starling-token": "ended-token" };
  expect((await serve(caldavRequest(ended), fetch)).status).toBe(401);
  expect((await serve(caldavRequest(PROPFIND, "GET"), fetch)).status).toBe(405);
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

test("no calendar is read while Starling can't say whose the token is", async () => {
  for (const starling of [
    async () => new Response(null, { status: 503 }),
    async () => Promise.reject(new TypeError("connection reset")),
  ]) {
    const { fetch, sent } = provider();
    const answer = await serveCalDAV(caldavRequest(PROPFIND), {
      starlingURL: STARLING,
      fetch: (input, init) =>
        new Request(input, init).url.startsWith(STARLING) ? starling() : fetch(input, init),
    });
    expect(answer.status).toBe(502);
    expect(sent).toEqual([]);
  }
});

test("AI routes go to earlybird-ai, and other routes to nothing", async () => {
  const asked: string[] = [];
  const services = {
    starlingURL: STARLING,
    AI: {
      async fetch({ url }: Request) {
        asked.push(url);
        return Response.json({ summary: "A week" });
      },
    },
  };
  const recap = new Request("https://notebook.byearlybird.com/api/ai/recap", { method: "POST" });
  expect((await serveAPI(recap, services)).status).toBe(200);
  const keys = new Request("https://notebook.byearlybird.com/api/keys");
  expect((await serveAPI(keys, services)).status).toBe(404);
  expect(asked).toEqual([recap.url]);
});
