import { expect, test } from "vite-plus/test";
import type { User } from "@byearlybird/starling-protocol/account";
import { spaceID } from "@byearlybird/starling-protocol/test-utils";
import { serveCalDAV } from "./caldav";

const SIGNED_IN: User = { userID: "user", email: "a@example.com", spaceID: spaceID("space") };

type Sent = { url: string; method: string; headers: Headers; body: string };

/** The provider, answering each request with the next of `answers`, and what it was sent. */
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

function caldavRequest(headers: Record<string, string>) {
  return new Request("https://notebook.byearlybird.com/api/caldav", {
    method: "POST",
    headers,
    body: "<propfind/>",
  });
}

const signedIn = (request: Request, user: User | null = SIGNED_IN) => ({
  request,
  user: async () => user,
});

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
  const answer = await serveCalDAV(signedIn(caldavRequest(PROPFIND)), fetch);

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

test("signed-out requests, other methods and other hosts are refused without reaching a provider", async () => {
  const { fetch, sent } = provider();
  const serve = (request: Request, user: User | null = SIGNED_IN) =>
    serveCalDAV(signedIn(request, user), fetch);

  expect((await serve(caldavRequest(PROPFIND), null)).status).toBe(401);
  expect((await serve(caldavRequest({ ...PROPFIND, "caldav-method": "DELETE" }))).status).toBe(400);
  for (const url of [
    "https://example.com/",
    "http://caldav.icloud.com/",
    "https://caldav.icloud.com:8443/",
    "https://evil.caldav.icloud.com/",
    "https://caldav.icloud.com.example.com/",
    "https://user:pass@caldav.fastmail.com/",
    "not a url",
  ]) {
    expect((await serve(caldavRequest({ ...PROPFIND, "caldav-url": url }))).status).toBe(400);
  }
  expect(sent).toEqual([]);
});

test("a redirect to a host not allowed is refused, not followed", async () => {
  const { fetch, sent } = provider(
    new Response(null, { status: 302, headers: { location: "https://example.com/steal" } }),
  );
  const answer = await serveCalDAV(signedIn(caldavRequest(PROPFIND)), fetch);
  expect(answer.status).toBe(502);
  expect(sent).toHaveLength(1);
});

test("the provider's refusal passes through, so a wrong app password reads as one", async () => {
  const { fetch } = provider(new Response("Unauthorized", { status: 401 }));
  const answer = await serveCalDAV(
    signedIn(caldavRequest({ ...PROPFIND, "caldav-url": "https://caldav.fastmail.com/dav/" })),
    fetch,
  );
  expect(answer.status).toBe(401);
  expect(answer.headers.get("caldav-url")).toBe("https://caldav.fastmail.com/dav/");
});

test("a provider that can't be reached is refused as one, not thrown", async () => {
  const fetch: typeof globalThis.fetch = async () => {
    throw new TypeError("connection reset");
  };
  const answer = await serveCalDAV(signedIn(caldavRequest(PROPFIND)), fetch);
  expect(answer.status).toBe(502);
  expect(await answer.json()).toEqual({ error: "Couldn't reach caldav.icloud.com" });
});
