import { env } from "cloudflare:workers";
import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import { valid } from "@byearlybird/starling-protocol/test-utils";
import { expect, test } from "vite-plus/test";
import type { User } from "@byearlybird/starling-protocol/account";
import { relayPath } from "@byearlybird/starling-protocol/routes";
import { relayRoute } from "./routes";
import { invalid, routeName, serveRoute } from "../routes/serve";
import { parsePull } from "@byearlybird/starling-protocol/sync";

// The relay's routes over real space objects, with users identified by a test
// header. Clients syncing through them are covered by the client's database tests.

function testRelay(basePath?: string) {
  // Users are identified by an `x-test-user` header naming their email. Space
  // objects last for the whole file, so each relay's users have their own spaces.
  const run = crypto.randomUUID();
  const identityOf = (email: string): User => ({
    userID: `user:${email}`,
    email,
    spaceID: valid(parseSpaceID(`personal:${run}:${email}`)),
  });
  const prefix = relayPath(basePath);
  const serve = (path: string, init?: RequestInit) => {
    const request = new Request(new URL(path, "http://localhost"), init);
    const name = routeName(request, prefix);
    if (name === undefined) return undefined;
    const email = request.headers.get("x-test-user");
    return serveRoute(relayRoute(name), request, async () => ({
      request,
      user: async () => (email ? identityOf(email) : null),
      spaces: env.SPACES,
    }));
  };
  const request = async (path: string, init?: RequestInit) => {
    const response = await serve(path, init);
    if (!response) throw new Error(`The relay left ${path} to the app`);
    return response;
  };
  const post = (path: string, body: unknown, headers?: Record<string, string>) =>
    request(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  /** Requests as a signed-in user, by email. */
  function as(email: string) {
    const headers = { "x-test-user": email };
    const get = (
      path: string,
      init?: Omit<RequestInit, "headers"> & { headers?: Record<string, string> },
    ) => request(path, { ...init, headers: { ...headers, ...init?.headers } });
    const send = (path: string, body: unknown) => post(path, body, headers);
    return {
      ...identityOf(email),
      get,
      post: send,
      push: (spaceID: string, payload = "opaque") =>
        send("/relay/sync/push", { spaceID, deviceID: email, mutations: [{ ...opaque, payload }] }),
      pull: (spaceID: string) => get(`/relay/sync/pull?space=${spaceID}&device=${email}&after=0`),
    };
  }
  return { serve, request, post, as };
}

/** The length of a space's log, read as an outside observer. */
async function logLength(spaceID: string) {
  const result = await env.SPACES.getByName(spaceID).pull(valid(parsePull("observer", 0, 1000)));
  if (result.kind !== "page") throw new Error("Expected a page of the log");
  return result.page.cursor;
}

/** Listens to a space's change feed, collecting what it sends. */
async function listen(response: Response) {
  expect(response.status).toBe(101);
  const socket = response.webSocket!;
  const messages: unknown[] = [];
  socket.addEventListener("message", ({ data }) => {
    messages.push(JSON.parse(data as string));
  });
  socket.accept();
  const received = async (count: number) => {
    for (let i = 0; i < 100 && messages.length < count; i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    return messages;
  };
  return { messages, received, close: () => socket.close() };
}

const opaque = {
  mutationID: 1,
  epoch: 1,
  format: 1,
  keyID: "key-1",
  payload: "8a1f…ciphertext…not json",
};
const status = async (response: Promise<Response>) => (await response).status;

test("the relay refuses pushes with plaintext payloads", async () => {
  const ada = testRelay().as("ada@example.com");
  const spaceID = ada.spaceID;
  const plaintext = {
    ...opaque,
    mutationID: 2,
    format: 1,
    keyID: null,
    payload: '{"mutations":[]}',
  };
  const refused = await ada.post("/relay/sync/push", {
    spaceID,
    deviceID: "device",
    mutations: [opaque, plaintext],
  });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({ error: "Invalid key ID: payloads must be encrypted" });
  expect(await logLength(spaceID)).toBe(0);
  expect(
    await status(
      ada.post("/relay/sync/push", { spaceID, deviceID: "device", mutations: [opaque] }),
    ),
  ).toBe(200);
  expect(await logLength(spaceID)).toBe(1);
});

test("the server stores payloads it cannot read and rejects only invalid requests", async () => {
  const ada = testRelay().as("ada@example.com");
  const spaceID = ada.spaceID;

  const accepted = await ada.post("/relay/sync/push", {
    spaceID,
    deviceID: "device",
    mutations: [opaque],
  });
  expect(await accepted.json()).toEqual({ lastMutationID: 1, epoch: 1 });
  const pull = await ada.get(`/relay/sync/pull?space=${spaceID}&device=other&after=0`);
  expect(pull.headers.get("cache-control")).toBe("no-store");
  expect((await pull.json<{ entries: unknown[] }>()).entries).toEqual([
    { kind: "entry", seq: 1, deviceID: "device", ...opaque },
  ]);

  for (const body of [
    { spaceID, deviceID: "device" },
    {
      spaceID,
      deviceID: "device",
      mutations: [{ ...opaque, mutationID: 3, payload: { not: "a string" } }],
    },
    { spaceID, mutations: [] },
    { deviceID: "device", mutations: [] },
  ])
    expect(await status(ada.post("/relay/sync/push", body))).toBe(400);
  expect(await status(ada.get("/relay/sync/push", { method: "POST", body: "not json" }))).toBe(400);
  expect(await status(ada.get(`/relay/sync/pull?space=${spaceID}&device=device&after=9`))).toBe(
    400,
  );
  expect(await status(ada.get("/relay/sync/pull?after=0"))).toBe(400);
  // An empty or non-decimal position is not 0.
  for (const after of ["", "0x0", "1e0", " 0"])
    expect(
      await status(ada.get(`/relay/sync/pull?space=${spaceID}&device=device&after=${after}`)),
    ).toBe(400);
  expect(await status(ada.get(`/relay/sync/events?space=${spaceID}`))).toBe(426);
  expect(await logLength(spaceID)).toBe(1);
});

test("paths outside the routes are left to the app, and unknown paths and methods under them are refused", async () => {
  const { serve, request } = testRelay();
  for (const path of ["/relay", "/relaysync/push", "/elsewhere/sync/push"])
    expect(serve(path)).toBeUndefined();
  for (const path of [
    "/relay/nowhere",
    "/relay/constructor",
    "/relay/sync/constructor",
    "/relay/spaces",
    "/relay/spaces/a/members",
  ]) {
    expect(await status(request(path))).toBe(404);
  }
  const wrongMethod = await request("/relay/sync/push");
  expect(wrongMethod.status).toBe(405);
  expect(wrongMethod.headers.get("allow")).toBe("POST");
});

test("signed out, every sync route refuses with a 401", async () => {
  const { request, post } = testRelay();
  expect(
    await status(
      post("/relay/sync/push", { spaceID: "any", deviceID: "device", mutations: [opaque] }),
    ),
  ).toBe(401);
  expect(await status(request("/relay/sync/pull?space=any&device=device&after=0"))).toBe(401);
});

test("a user syncs only their personal space", async () => {
  const relay = testRelay();
  const ada = relay.as("ada@example.com");
  const grace = relay.as("grace@example.com");
  expect(await status(ada.push(ada.spaceID))).toBe(200);
  expect(await status(grace.push(ada.spaceID))).toBe(403);
  expect(await status(grace.pull(ada.spaceID))).toBe(403);
  expect(
    await status(
      grace.get(`/relay/sync/events?space=${ada.spaceID}`, { headers: { upgrade: "websocket" } }),
    ),
  ).toBe(403);
  expect(await logLength(ada.spaceID)).toBe(1);
});

test("the change feed announces each push's new head", async () => {
  const ada = testRelay().as("ada@example.com");
  const id = ada.spaceID;
  const feed = await listen(
    await ada.get(`/relay/sync/events?space=${id}`, { headers: { upgrade: "websocket" } }),
  );
  try {
    await ada.push(id);
    expect(await feed.received(1)).toEqual([{ kind: "head", head: 1 }]);
    // A resend appends nothing, so it announces nothing.
    await ada.push(id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(feed.messages).toHaveLength(1);
  } finally {
    feed.close();
  }
});

test("posts from other sites are refused before they reach the space", async () => {
  const ada = testRelay().as("ada@example.com");
  const request = (site: string) =>
    ada.get("/relay/sync/push", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": site },
      body: JSON.stringify({ spaceID: ada.spaceID, deviceID: "device", mutations: [opaque] }),
    });
  expect(await status(request("cross-site"))).toBe(403);
  expect(await status(request("same-site"))).toBe(403);
  expect(await logLength(ada.spaceID)).toBe(0);
  expect(await status(request("same-origin"))).toBe(200);
});

test("compaction routes plan, read, upload and commit for the account's own space", async () => {
  const relay = testRelay();
  const [ada, bob] = [relay.as("ada@example.com"), relay.as("bob@example.com")];
  const spaceID = ada.spaceID;
  const mutations = Array.from({ length: 6 }, (_, i) => ({
    ...opaque,
    mutationID: i + 1,
    payload: `entry-${i + 1}`,
  }));
  await ada.post("/relay/sync/push", { spaceID, deviceID: "device", mutations });
  // The relay learns how far a device has read from its next pull.
  for (const after of [0, 6])
    await ada.get(`/relay/sync/pull?space=${spaceID}&device=device&after=${after}`);
  expect(
    await status(bob.post("/relay/sync/compact/plan", { spaceID, epoch: 1, keyID: "key-1" })),
  ).toBe(403);

  const { job } = (await (
    await ada.post("/relay/sync/compact/plan", { spaceID, epoch: 1, keyID: "key-1" })
  ).json()) as { job: { id: string; start: number; end: number } };
  expect(job).toMatchObject({ start: 0, end: 6, input: { kind: "log" } });
  const read = (await (
    await ada.get(`/relay/sync/compact/log?space=${spaceID}&after=0&end=6&limit=4`)
  ).json()) as { entries: { payload: string }[]; hasMore: boolean };
  expect(read).toMatchObject({
    hasMore: true,
    entries: mutations.slice(0, 4).map(({ payload }) => ({ payload })),
  });
  expect(
    await status(
      ada.post("/relay/sync/compact/upload", { spaceID, jobID: job.id, part: 0, payload: 7 }),
    ),
  ).toBe(400);
  expect(
    await status(
      ada.post("/relay/sync/compact/commit", { spaceID, jobID: job.id, parts: 1, format: 1 }),
    ),
  ).toBe(400);
  expect(
    await status(
      ada.post("/relay/sync/compact/upload", {
        spaceID,
        jobID: job.id,
        part: 0,
        payload: "segment",
      }),
    ),
  ).toBe(200);
  expect(
    await status(
      ada.post("/relay/sync/compact/commit", { spaceID, jobID: job.id, parts: 1, format: 1 }),
    ),
  ).toBe(200);
  expect(
    await status(
      ada.post("/relay/sync/compact/commit", { spaceID, jobID: job.id, parts: 1, format: 1 }),
    ),
  ).toBe(409);

  expect(
    await (
      await ada.get(`/relay/sync/compact/segment?space=${spaceID}&start=0&end=6&part=0`)
    ).json(),
  ).toEqual({ payload: "segment" });
  expect(
    await status(ada.get(`/relay/sync/compact/segment?space=${spaceID}&start=0&end=6&part=1`)),
  ).toBe(409);
  // A position the segment replaced gets the whole segment.
  expect(
    await (await ada.get(`/relay/sync/pull?space=${spaceID}&device=device&after=3`)).json(),
  ).toMatchObject({
    from: 3,
    cursor: 6,
    entries: [{ kind: "segment", start: 0, end: 6, part: 0, mutationID: 6 }],
  });
  expect(
    await (await ada.get(`/relay/sync/pull?space=${spaceID}&device=other&after=0`)).json(),
  ).toMatchObject({
    cursor: 6,
    entries: [{ kind: "segment", start: 0, end: 6, part: 0, parts: 1, payload: "segment" }],
  });
  expect(
    await status(
      ada.get(`/relay/sync/pull?space=${spaceID}&device=other&after=0&segmentEnd=0&applied=1`),
    ),
  ).toBe(400);
});

test("a base path goes in front of relay/, below which every route stays", async () => {
  const relay = testRelay("/sync");
  const ada = relay.as("ada@example.com");
  expect(
    await status(
      relay.post(
        "/sync/relay/sync/push",
        { spaceID: ada.spaceID, deviceID: "device", mutations: [opaque] },
        { "x-test-user": ada.email },
      ),
    ),
  ).toBe(200);
  for (const path of ["/relay/sync/push", "/sync/sync/push"])
    expect(relay.serve(path, { method: "POST" })).toBeUndefined();
  expect(() => testRelay("sync")).toThrow('must start with "/"');
});

test("serveRoute serves a route, building their context only when accepted", async () => {
  let built = 0;
  const route = {
    GET: async ({ name }: { name: string }) => ({ hello: name }),
    POST: async () => invalid({ kind: "invalid", label: "greeting" }),
  };
  const context = async () => {
    built++;
    return { name: "ada" };
  };
  const serve = (init?: RequestInit) =>
    serveRoute(route, new Request("http://localhost/greeting", init), context);
  expect(await (await serve()).json()).toEqual({ hello: "ada" });
  const refused = await serve({ method: "POST" });
  expect([refused.status, await refused.json()]).toEqual([400, { error: "Invalid greeting" }]);
  expect(
    (await serve({ method: "POST", headers: { "sec-fetch-site": "cross-site" } })).status,
  ).toBe(403);
  expect((await serve({ method: "PUT" })).headers.get("allow")).toBe("GET, POST");
  expect(
    (await serveRoute(undefined, new Request("http://localhost/missing"), context)).status,
  ).toBe(404);
  expect(built).toBe(2);
});
