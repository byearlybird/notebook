import { env } from "cloudflare:workers";
import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import { valid } from "@byearlybird/starling-protocol/test-utils";
import { expect, test } from "vite-plus/test";
import type { User } from "@byearlybird/starling-protocol/account";
import { relayPath } from "@byearlybird/starling-protocol/routes";
import { relayRoute } from "./http";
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
        send("/relay/sync/push", pushBody(spaceID, email, [{ ...opaque, payload }])),
      pull: (spaceID: string) => get(`/relay/sync/pull?space=${spaceID}&device=${email}&after=0`),
    };
  }
  return { serve, request, post, as };
}

/** How many records a space holds, read as an outside observer. */
async function recordCount(spaceID: string) {
  const result = await env.SPACES.getByName(spaceID).pull(valid(parsePull("observer", 0, 1000)));
  if (result.kind !== "page") throw new Error("Expected a page of records");
  return result.page.records.length;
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
  kind: "write",
  label: "record-1",
  base: 0,
  format: 1,
  keyID: "key-1",
  payload: "8a1f…ciphertext…not json",
};
/** A push from a device's first transaction. */
const pushBody = (spaceID: string, deviceID: string, records: unknown[]) => ({
  spaceID,
  deviceID,
  mutationID: 1,
  epoch: 1,
  records,
});
const status = async (response: Promise<Response>) => (await response).status;

test("the relay refuses pushes with plaintext payloads", async () => {
  const ada = testRelay().as("ada@example.com");
  const spaceID = ada.spaceID;
  const plaintext = { ...opaque, label: "record-2", keyID: null, payload: '{"value":{}}' };
  const refused = await ada.post(
    "/relay/sync/push",
    pushBody(spaceID, "device", [opaque, plaintext]),
  );
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({ error: "Invalid key ID: payloads must be encrypted" });
  expect(await recordCount(spaceID)).toBe(0);
  expect(await status(ada.post("/relay/sync/push", pushBody(spaceID, "device", [opaque])))).toBe(
    200,
  );
  expect(await recordCount(spaceID)).toBe(1);
});

test("the server stores payloads it cannot read and rejects only invalid requests", async () => {
  const ada = testRelay().as("ada@example.com");
  const spaceID = ada.spaceID;

  const accepted = await ada.post("/relay/sync/push", pushBody(spaceID, "device", [opaque]));
  expect(await accepted.json()).toEqual({ kind: "applied", head: 1 });
  const pull = await ada.get(`/relay/sync/pull?space=${spaceID}&device=other&after=0`);
  expect(pull.headers.get("cache-control")).toBe("no-store");
  const { kind: _, base: __, ...stored } = opaque;
  expect((await pull.json<{ records: unknown[] }>()).records).toEqual([
    { ...stored, version: 1, deviceID: "device", mutationID: 1, epoch: 1 },
  ]);

  for (const body of [
    { spaceID, deviceID: "device" },
    pushBody(spaceID, "device", [{ ...opaque, payload: { not: "a string" } }]),
    { ...pushBody(spaceID, "device", [opaque]), deviceID: undefined },
    { ...pushBody(spaceID, "device", [opaque]), spaceID: undefined },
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
  expect(await recordCount(spaceID)).toBe(1);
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
  expect(await status(post("/relay/sync/push", pushBody("any", "device", [opaque])))).toBe(401);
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
  expect(await recordCount(ada.spaceID)).toBe(1);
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

test("records sync for the space's own user, announcing each write", async () => {
  const relay = testRelay();
  const ada = relay.as("ada@example.com");
  const grace = relay.as("grace@example.com");
  const id = ada.spaceID;
  const write = {
    kind: "write",
    label: "r1",
    base: 0,
    format: 1,
    keyID: "key-1",
    payload: "opaque",
  };
  const body = (records: unknown[]) => ({
    spaceID: id,
    deviceID: "ada-phone",
    mutationID: 1,
    epoch: 1,
    records,
  });
  const feed = await listen(
    await ada.get(`/relay/sync/events?space=${id}`, { headers: { upgrade: "websocket" } }),
  );
  try {
    const { keyID: _, ...plaintext } = write;
    expect(await status(ada.post("/relay/sync/push", body([plaintext])))).toBe(400);
    expect(await status(grace.post("/relay/sync/push", body([write])))).toBe(403);
    const pushed = await ada.post("/relay/sync/push", body([write]));
    expect(await pushed.json()).toEqual({ kind: "applied", head: 1 });
    expect(await feed.received(1)).toEqual([{ kind: "head", head: 1 }]);

    const pull = `/relay/sync/pull?space=${id}&device=ada-phone&after=0`;
    expect(await status(grace.get(pull))).toBe(403);
    const page = await (await ada.get(pull)).json();
    expect(page).toMatchObject({ from: 0, cursor: 1, acknowledged: 1, records: [{ label: "r1" }] });
    expect(await status(ada.get(pull.replace("after=0", "after=2")))).toBe(400);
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
      body: JSON.stringify(pushBody(ada.spaceID, "device", [opaque])),
    });
  expect(await status(request("cross-site"))).toBe(403);
  expect(await status(request("same-site"))).toBe(403);
  expect(await recordCount(ada.spaceID)).toBe(0);
  expect(await status(request("same-origin"))).toBe(200);
});

test("a base path goes in front of relay/, below which every route stays", async () => {
  const relay = testRelay("/sync");
  const ada = relay.as("ada@example.com");
  expect(
    await status(
      relay.post("/sync/relay/sync/push", pushBody(ada.spaceID, "device", [opaque]), {
        "x-test-user": ada.email,
      }),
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
